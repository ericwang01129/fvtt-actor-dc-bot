// Avatar resolution for /fvtt-say.
//
// Flow:
//   1. Ask the (user-implemented) image interface for the character's portrait.
//   2. Upload it to a configured Discord channel to obtain a cdn.discordapp.com
//      URL (webhooks need a public URL for the avatar, not raw bytes).
//   3. Validate that URL is reachable.
//   4. Return the URL, or null so the caller falls back to the default avatar.
//
// Every step is defensive: any failure resolves to null rather than throwing,
// because a missing avatar must never block the character from speaking.

import { readFileSync } from 'node:fs';
import { AttachmentBuilder } from 'discord.js';
import { getActorImage } from './fvttImageInterface.js';

/**
 * Normalise whatever getActorImage returned into { buffer, name } or null.
 * Accepts a Buffer, a local file path string, or { data, name }.
 */
function toAttachmentInput(result) {
  if (!result) return null;

  let data = result;
  let name = 'avatar.png';

  if (typeof result === 'object' && !Buffer.isBuffer(result)) {
    data = result.data;
    if (result.name) name = result.name;
  }

  if (!data) return null;

  let buffer;
  if (Buffer.isBuffer(data)) {
    buffer = data;
  } else if (typeof data === 'string') {
    // Treat as a local file path.
    buffer = readFileSync(data);
    // Preserve the file extension if the caller didn't set a name.
    if (name === 'avatar.png') {
      const ext = data.split('.').pop();
      if (ext && ext.length <= 5) name = `avatar.${ext}`;
    }
  } else {
    return null;
  }

  return { buffer, name };
}

/** HEAD-check a URL to confirm it is reachable. */
async function isUrlReachable(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Resolve a usable avatar URL for a character, or null to use the default.
 *
 * @param {import('discord.js').Client} client logged-in Discord client
 * @param {Record<string,string>} config loaded settings
 * @param {string} url FVTT url / source provided by the user
 * @param {string} name character name
 * @returns {Promise<string|null>}
 */
export async function resolveAvatarURL(client, config, url, name) {
  try {
    const raw = await getActorImage(url, name);
    const input = toAttachmentInput(raw);
    if (!input) return null;

    const channelId = config.ASSET_CHANNEL_ID;
    if (!channelId) return null;

    const channel = await client.channels.fetch(channelId);
    if (!channel || typeof channel.send !== 'function') return null;

    const attachment = new AttachmentBuilder(input.buffer, { name: input.name });
    const msg = await channel.send({ files: [attachment] });
    const url = msg.attachments.first()?.url ?? null;
    if (!url) return null;

    // Validate before handing it to the webhook.
    if (!(await isUrlReachable(url))) return null;

    return url;
  } catch {
    // Any failure -> fall back to the default avatar.
    return null;
  }
}
