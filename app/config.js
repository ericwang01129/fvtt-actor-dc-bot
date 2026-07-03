// Config loader: parses an INI-style KEY=VALUE settings.cfg file.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Project root is the parent of this /app directory.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Keys that must be present and non-empty for the bot to start.
const REQUIRED_KEYS = ['DISCORD_TOKEN', 'CLIENT_ID'];

/**
 * Parse KEY=VALUE lines. Blank lines and lines starting with '#' are ignored.
 * Inline whitespace around key and value is trimmed. The value keeps '=' chars
 * after the first one (so URLs / tokens with '=' survive).
 *
 * @param {string} text raw file contents
 * @returns {Record<string, string>}
 */
export function parseConfig(text) {
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

/**
 * Load and validate settings.cfg.
 *
 * @param {string} [path] absolute or root-relative path to the config file
 * @returns {Readonly<Record<string, string>>}
 */
export function loadConfig(path = resolve(ROOT, 'settings.cfg')) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read config file at ${path}: ${err.message}`);
  }

  const config = parseConfig(text);

  const missing = REQUIRED_KEYS.filter((k) => !config[k]);
  if (missing.length) {
    throw new Error(`Missing required config keys in ${path}: ${missing.join(', ')}`);
  }

  return Object.freeze(config);
}
