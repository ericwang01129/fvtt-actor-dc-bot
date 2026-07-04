// FVTT data interface.
//
// Fetches actor JSON from a live Foundry VTT instance by driving a headless
// browser (see app/fvtt-api/fvtt-client.js). Flow for getActorByName(url, name):
//
//   1. Look up `url` in login-config.json.
//   2. If a token is recorded AND its live session still exists -> reuse it.
//   3. Otherwise log in with that entry's credentials.
//   4. If the url isn't recorded -> use the "default" entry's credentials.
//   5. After login, persist the token back to login-config.json.
//   6. Run a console command in the game to read the named actor's JSON.
//   7. If that fails (token/session likely expired) -> re-login once and retry.
//   8. If it still fails -> throw.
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

/** Reuse a live session for `url`, or log in fresh. Returns { token, page }. */
async function acquireSession(url, forceLogin) {
  const config = readConfig();
  const entry = findEntry(config, url);

  // Reuse a recorded token only if its in-memory session is still alive.
  if (!forceLogin && entry?.token) {
    const tokenData = sessions.getTokenData(entry.token);
    const instance = sessions.getInstance(url);
    if (tokenData && instance?.page) {
      return { token: entry.token, page: instance.page };
    }
  }

  const creds = resolveCreds(config, url);
  if (!creds) {
    throw new Error(`login-config.json 中找不到「${url}」或 default 的登入設定。`);
  }

  // Drop the stale token/browser before re-logging in.
  if (forceLogin && entry?.token) {
    await sessions.deleteToken(entry.token);
  }

  const { browser, page } = await launchBrowser(url, creds.username, creds.password);
  const token = randomUUID();
  sessions.setBrowserInstance(url, browser, page, sha256(creds.password));
  sessions.addToken(token, url, creds.username);
  upsertToken(url, token, creds);

  return { token, page };
}

/** Serialize acquireSession per url via a simple promise-chained mutex. */
function ensureSession(url, forceLogin) {
  const prev = loginLocks.get(url) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => acquireSession(url, forceLogin));
  // Keep the chain alive but don't leak rejections into the next waiter.
  loginLocks.set(url, next.catch(() => {}));
  return next;
}

// --- actor fetch ------------------------------------------------------------

/**
 * Run the console command that returns the named actor's source JSON.
 * Throws on a session/eval failure (so the caller can retry); returns null when
 * the actor simply doesn't exist.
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
  let session = await ensureSession(url, false);
  try {
    return await runGetActor(session.page, name);
  } catch {
    // Console command failed -> token/session likely expired: re-login and retry once.
    session = await ensureSession(url, true);
    return await runGetActor(session.page, name);
  }
}
