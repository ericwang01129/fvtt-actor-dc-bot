// /fvtt-say "fvtt連結" "角色名稱" "訊息"
// Speak in the current channel AS the character, tupper-box style, using a
// webhook with the character's name and portrait as the avatar.

import { getActorByName } from '../fvttInterface.js';
import { speakAs } from '../webhook.js';

/** Slash command metadata consumed by main.js when registering commands. */
export const meta = {
  name: 'fvtt-say',
  description: '以角色的身分在此頻道發言',
  options: [
    { name: 'fvtt連結', description: 'FVTT 連結 / 來源', required: true },
    { name: '角色名稱', description: '要以其身分發言的角色名稱', required: true },
    { name: '訊息', description: '要發送的訊息內容', required: true },
  ],
};

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {{ client: import('discord.js').Client, config: Record<string,string> }} ctx
 */
export async function execute(interaction, ctx) {
  const url = interaction.options.getString('fvtt連結', true);
  const name = interaction.options.getString('角色名稱', true);
  const message = interaction.options.getString('訊息', true);

  // Reply ephemerally; the visible message is the webhook post itself.
  await interaction.deferReply({ ephemeral: true });

  let actor;
  try {
    actor = await getActorByName(url, name);
  } catch (err) {
    await interaction.editReply(`讀取角色資料時發生錯誤：${err.message}`);
    return;
  }

  if (!actor) {
    await interaction.editReply(`找不到名稱為「${name}」的角色。`);
    return;
  }

  const displayName = actor?.name ?? name;

  try {
    await speakAs(interaction.channel, ctx.client, ctx.config, url, displayName, { content: message });
  } catch (err) {
    await interaction.editReply(`發言失敗：${err.message}`);
    return;
  }

  await interaction.editReply(`已以「${displayName}」的身分發言。`);
}
