// FVTT image interface (STUB).
//
// Separate from fvttInterface.js on purpose: fetching the character portrait may
// use a different mechanism (reading a file, downloading via HTTP, etc.). The
// user fills in the body; the rest of the bot only relies on the contract below.
//
// The returned image is uploaded to Discord by app/avatarManager.js to obtain a
// cdn.discordapp.com URL, which becomes the webhook avatar for /fvtt-say.

/**
 * Fetch the character portrait image from a given FVTT source.
 *
 * Contract:
 *   - Input:  `url` is the FVTT url typed by the user; `name` is the character
 *             name.
 *   - Output: an image the bot can upload to Discord. Return either:
 *       * a Buffer of the image bytes, or
 *       * a string local file path to the image,
 *     and null if there is no image (caller falls back to the default avatar).
 *   - Optionally return `{ data, name }` where `data` is a Buffer/path and
 *     `name` is the desired filename (with extension). A bare Buffer/path/null
 *     is also accepted.
 *
 * @param {string} url FVTT url / source provided by the user
 * @param {string} name character name to look up
 * @returns {Promise<Buffer|string|{data: Buffer|string, name?: string}|null>}
 */
export async function getActorImage(url, name) {
  // TODO: implemented by the user; output is an img file, uploaded by avatarManager.
  throw new Error('getActorImage not implemented');
}
