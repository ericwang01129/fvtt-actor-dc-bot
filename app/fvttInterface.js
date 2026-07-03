// FVTT data interface (STUB / TEST MODE).
//
// This is the single entry point the rest of the bot uses to fetch actor data
// from Foundry VTT (v12). The real implementation is left for the user to fill
// in — it may use HTTP, a socket, a REST module, etc.
//
// TEST MODE: to exercise the bot without a live FVTT connection, this stub
// currently returns fixed test data from ref/*.json regardless of the requested
// name. Replace the body below with the real lookup when ready.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Project root is the parent of this /app directory.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Fixed test fixture used until the real interface is implemented.
const TEST_ACTOR_PATH = resolve(ROOT, 'ref/fvtt-Actor-薩雅爾-E6ZRBvIwX4FvCMk1.json');

/**
 * Fetch a single actor by its (display) name.
 *
 * Contract:
 *   - Input:  the character name typed by the Discord user.
 *   - Output: the raw actor JSON object (same shape as a FVTT actor export,
 *             see ref/*.json), or `null` if no matching actor is found.
 *   - Throwing is allowed for hard errors (connection failure, etc.); the caller
 *     will surface a friendly message.
 *
 * @param {string} name character name to look up
 * @returns {Promise<object|null>} raw actor JSON object, or null if not found
 */
export async function getActorByName(name) {
  // TEST MODE: always return the fixed reference actor.
  // TODO: replace with the real FVTT lookup (use `name` to select the actor).
  const raw = readFileSync(TEST_ACTOR_PATH, 'utf8');
  return JSON.parse(raw);
}
