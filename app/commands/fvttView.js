// /fvtt-view "fvtt連結" "角色名稱"
// Read the actor from the given FVTT url, render a system-appropriate embed,
// and reply with it.

import { getActorByName } from '../fvttInterface.js';
import { renderCard } from '../cards/index.js';
import { buildRollComponents } from '../rollActions.js';
import { actorImageUrl } from '../webhook.js';

/** Slash command metadata consumed by main.js when registering commands. */
export const meta = {
  name: 'fvtt-view',
  description: '讀取 FVTT 角色資料並輸出角色卡',
  options: [
    { name: 'fvtt連結', description: 'FVTT 連結 / 來源', required: true },
    { name: '角色名稱', description: '要查看的角色名稱', required: true },
  ],
};

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {{ client: import('discord.js').Client, config: Record<string,string> }} ctx
 */
export async function execute(interaction, ctx) {
  const url = interaction.options.getString('fvtt連結', true);
  const name = interaction.options.getString('角色名稱', true);

  await interaction.deferReply();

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

  // Portrait URL = FVTT url origin + the actor's img path (same as the webhook avatar).
  const imageUrl = actorImageUrl(url, actor);
  const embed = renderCard(actor, { imageUrl });

  // Roll controls (ability buttons + skill/weapon/spell selects) attach to the
  // same message, directly below the embed. The FVTT url is carried with them
  // so button/select clicks can re-fetch the actor.
  const components = buildRollComponents(actor, url);
  await interaction.editReply({ embeds: [embed], components });
}
