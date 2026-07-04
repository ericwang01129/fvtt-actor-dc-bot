// Shared "speak as a character" webhook helper (tupper-box style).
//
// Used by /fvtt-say and by the dice-roll buttons so a character can post
// messages / roll results under its own name and avatar. Centralised here to
// avoid duplicating the webhook lookup and avatar resolution.

import { resolveAvatarURL } from './avatarManager.js';

// Name given to webhooks this bot creates, so we can find and reuse them.
const WEBHOOK_NAME = 'fvtt-actor-bot';

/**
 * Get (or create) a bot-owned webhook for a channel. Threads are handled by
 * webhooking the parent channel and posting with a threadId.
 *
 * @param {import('discord.js').GuildTextBasedChannel} channel
 * @param {import('discord.js').Client} client
 * @returns {Promise<{ webhook: import('discord.js').Webhook, threadId?: string }>}
 */
export async function getCharacterWebhook(channel, client) {
  const isThread = typeof channel?.isThread === 'function' && channel.isThread();
  const parent = isThread ? channel.parent : channel;
  if (!parent || typeof parent.fetchWebhooks !== 'function') {
    throw new Error('此頻道類型不支援 webhook 發言。');
  }

  const hooks = await parent.fetchWebhooks();
  let webhook = hooks.find((h) => h.owner?.id === client.user.id && h.name === WEBHOOK_NAME);
  if (!webhook) {
    webhook = await parent.createWebhook({ name: WEBHOOK_NAME });
  }

  return { webhook, threadId: isThread ? channel.id : undefined };
}

/**
 * Post a message in `channel` as the given character (name + resolved avatar).
 *
 * @param {import('discord.js').GuildTextBasedChannel} channel
 * @param {import('discord.js').Client} client
 * @param {Record<string,string>} config
 * @param {string} url FVTT url / source (passed to the image interface)
 * @param {string} name character display name (webhook username)
 * @param {{ content?: string, embeds?: any[] }} payload
 * @returns {Promise<import('discord.js').Message>}
 */
export async function speakAs(channel, client, config, url, name, payload) {
  const { webhook, threadId } = await getCharacterWebhook(channel, client);
  const avatarURL = await resolveAvatarURL(client, config, url, name);
  return webhook.send({
    username: name,
    avatarURL: avatarURL ?? undefined,
    threadId,
    ...payload,
  });
}
