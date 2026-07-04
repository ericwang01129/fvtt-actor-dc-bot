// FVTT data interface.
//
// Fetches actor JSON from a live Foundry VTT instance by driving a headless
// browser (see app/fvtt-api/fvtt-client.js). Flow for getActorByName(url, name):
//
//   1. Look up `url` in login-config.json.
//   2. Detect whether the recorded session is still valid (page open + game
//      world `ready`). If valid -> reuse it.
//   3. Otherwise log in: credentials come from the url's entry, or the "default"
//      entry when the url isn't recorded.
//   4. The login flow waits until the world has finished loading (game ready)
//      before returning, then persists the token back to login-config.json.
//   5. Run a console command in the game to read the named actor's JSON.
//      (No failure-retry: validity is checked up front, so a re-login only
//      happens when the session is actually invalid.)
//
// The fvtt-api/*.js files are CommonJS; bridge them into this ESM module.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID, createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const { launchBrowser, executeInFVTT } = require('./fvtt-api/fvtt-client.js');
const sessions = require('./fvtt-api/session-manager.js');

// Project root is the parent of this /app directory.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = resolve(ROOT, 'login-config.json');

const DEFAULT_URL = 'default';

// --- login-config.json helpers ----------------------------------------------

/** Read login-config.json as an array (empty array on any problem). */
function readConfig() {
  try {
    const data = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Persist the config array, preserving the file's 4-space indentation. */
function writeConfig(config) {
  writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, 4)}\n`, 'utf8');
}

const findEntry = (config, url) => config.find((e) => e?.url === url) ?? null;
const defaultEntry = (config) => findEntry(config, DEFAULT_URL);

/**
 * Resolve the credentials to use for a url: the url's own entry if present,
 * otherwise the "default" entry. Returns null if neither exists.
 */
function resolveCreds(config, url) {
  const entry = findEntry(config, url) ?? defaultEntry(config);
  if (!entry) return null;
  return { username: entry.username, password: entry.password };
}

/**
 * Record a token for a url: update the matching entry, or append a new one that
 * mirrors the default shape ({ url, token, username, password }).
 */
function upsertToken(url, token, creds) {
  const config = readConfig();
  const entry = findEntry(config, url);
  if (entry) {
    entry.token = token;
    entry.username = creds.username;
    entry.password = creds.password;
  } else {
    config.push({ url, token, username: creds.username, password: creds.password });
  }
  writeConfig(config);
}

const sha256 = (s) => createHash('sha256').update(String(s ?? '')).digest('hex');

// --- session acquisition ----------------------------------------------------

// Per-url mutex so concurrent requests don't launch duplicate browsers.
const loginLocks = new Map();

// Expression that is truthy only once the Foundry game world is fully ready.
const GAME_READY_EXPR = 'window.game && window.game.ready === true';
// How long to wait for a freshly-logged-in world to finish loading.
const READY_TIMEOUT_MS = 60000;

/**
 * Is this page a live, fully-loaded FVTT session? True only when the page is
 * still open and the game world has reached the `ready` state.
 */
async function isSessionReady(page) {
  if (!page || (typeof page.isClosed === 'function' && page.isClosed())) return false;
  try {
    return (await page.evaluate(GAME_READY_EXPR)) === true;
  } catch {
    // Page dead / navigating / no globals -> not usable.
    return false;
  }
}

/**
 * Log in fresh and wait until the world has finished loading before returning,
 * so callers can immediately run console commands.
 * @returns {Promise<{ token: string, page: import('puppeteer').Page }>}
 */
async function login(url, creds) {
  const { browser, page } = await launchBrowser(url, creds.username, creds.password);

  // Wait for the session to finish loading (game ready) before continuing.
  try {
    await page.waitForFunction(GAME_READY_EXPR, { timeout: READY_TIMEOUT_MS });
  } catch (err) {
    await browser.close().catch(() => {});
    throw new Error(`登入後等待世界載入逾時（${READY_TIMEOUT_MS / 1000}s）：${err.message}`);
  }

  const token = randomUUID();
  sessions.setBrowserInstance(url, browser, page, sha256(creds.password));
  sessions.addToken(token, url, creds.username);
  upsertToken(url, token, creds);

  return { token, page };
}

/**
 * Get a usable session for `url`: first check whether the recorded session is
 * still valid; only log in again when it isn't.
 * @returns {Promise<{ token: string, page: import('puppeteer').Page }>}
 */
async function getSession(url) {
  const config = readConfig();
  const entry = findEntry(config, url);

  // 1. Detect whether the existing session is still valid.
  if (entry?.token) {
    const tokenData = sessions.getTokenData(entry.token);
    const instance = sessions.getInstance(url);
    if (tokenData && instance?.page && (await isSessionReady(instance.page))) {
      return { token: entry.token, page: instance.page };
    }
    // Invalid -> drop the stale token/browser before re-logging in.
    await sessions.deleteToken(entry.token);
  }

  // 2. Not valid -> log in again.
  const creds = resolveCreds(config, url);
  if (!creds) {
    throw new Error(`login-config.json 中找不到「${url}」或 default 的登入設定。`);
  }
  return login(url, creds);
}

/** Serialize getSession per url via a simple promise-chained mutex. */
function ensureSession(url) {
  const prev = loginLocks.get(url) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => getSession(url));
  // Keep the chain alive but don't leak rejections into the next waiter.
  loginLocks.set(url, next.catch(() => {}));
  return next;
}

// --- actor fetch ------------------------------------------------------------

/**
 * Run the console command that returns the named actor's source JSON.
 * Throws on an eval failure; returns null when the actor simply doesn't exist.
 */
async function runGetActor(page, name) {
  const cmd = `game.actors.getName(${JSON.stringify(name)})?.toObject() ?? null`;
  const res = await executeInFVTT(page, cmd);
  if (typeof res === 'string' && res.startsWith('執行錯誤')) {
    throw new Error(`FVTT console 執行失敗：${res}`);
  }
  return res ?? null;
}

/**
 * Fetch a single actor by its (display) name from a given FVTT source.
 *
 * @param {string} url FVTT url / source provided by the user (key into login-config.json)
 * @param {string} name character name to look up
 * @returns {Promise<object|null>} raw actor JSON object, or null if not found
 */
export async function getActorByName(url, name) {
  const session = await ensureSession(url);
  return runGetActor(session.page, name);
}
