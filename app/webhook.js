// Shared "speak as a character" webhook helper (tupper-box style).
//
// Used by /fvtt-say and by the dice-roll buttons so a character can post
// messages / roll results under its own name and avatar. Centralised here to
// avoid duplicating the webhook lookup and avatar resolution.

// Name given to webhooks this bot creates, so we can find and reuse them.
const WEBHOOK_NAME = 'fvtt-actor-bot';

/**
 * Build the character's avatar URL from the FVTT url + the actor's (relative)
 * img path, e.g. http://host:30000/下載%20(3).png. Returns null when there is no
 * image, or when the FVTT url can't be parsed.
 *
 * @param {string} fvttUrl the FVTT url the user supplied (any path; only its origin is used)
 * @param {object} actor raw actor JSON (uses actor.img)
 * @returns {string|null}
 */
export function actorImageUrl(fvttUrl, actor) {
  const img = actor?.img;
  if (!img) return null;
  if (/^https?:\/\//i.test(img)) return img; // already absolute
  try {
    const origin = new URL(fvttUrl).origin; // e.g. http://trpg.asuscomm.com:30000
    return `${origin}/${String(img).replace(/^\/+/, '')}`;
  } catch {
    return null;
  }
}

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
 * Post a message in `channel` as the given character. The webhook username is
 * the actor's name and the avatar is built from `url` + the actor's img path.
 *
 * @param {import('discord.js').GuildTextBasedChannel} channel
 * @param {import('discord.js').Client} client
 * @param {string} url FVTT url the user supplied (origin used for the avatar)
 * @param {object} actor raw actor JSON (provides the name and img)
 * @param {{ content?: string, embeds?: any[] }} payload
 * @returns {Promise<import('discord.js').Message>}
 */
export async function speakAs(channel, client, url, actor, payload) {
  const { webhook, threadId } = await getCharacterWebhook(channel, client);
  const avatarURL = actorImageUrl(url, actor);
  return webhook.send({
    username: actor?.name ?? '?',
    avatarURL: avatarURL ?? undefined,
    threadId,
    ...payload,
  });
}
