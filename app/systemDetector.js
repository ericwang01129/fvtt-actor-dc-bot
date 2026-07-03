// Game-system detection for actor JSON.
//
// Centralises "which system does this actor belong to?" so new systems can be
// added in one place. Card rendering (app/cards/index.js) dispatches on the id
// returned here.

/** Known system ids this bot can recognise. */
export const SYSTEM = {
  DND5E: 'dnd5e',
  UNKNOWN: 'unknown',
};

/**
 * Detect the game system of a raw actor JSON object.
 *
 * Strategy (most reliable first):
 *   1. actor._stats.systemId              (present in v11/v12 exports)
 *   2. actor.flags.exportSource.system    (present in JSON exports)
 *   3. heuristic: dnd5e actors have system.abilities.str
 *
 * @param {object} actor raw actor JSON
 * @returns {string} a SYSTEM.* id
 */
export function detectSystem(actor) {
  if (!actor || typeof actor !== 'object') return SYSTEM.UNKNOWN;

  const explicit = actor?._stats?.systemId || actor?.flags?.exportSource?.system;
  if (typeof explicit === 'string' && explicit) {
    // Normalise to a known id when possible; otherwise return as-is so the
    // dispatcher can report the unsupported system name.
    return explicit;
  }

  // Heuristic fallback for dnd5e.
  if (actor?.system?.abilities?.str) return SYSTEM.DND5E;

  return SYSTEM.UNKNOWN;
}
