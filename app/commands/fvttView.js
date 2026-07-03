// /fvtt-view "角色名稱"
// Read the actor, render a system-appropriate embed, and reply with it.

import { getActorByName } from '../fvttInterface.js';
import { renderCard } from '../cards/index.js';
import { buildRollComponents } from '../rollActions.js';

/** Slash command metadata consumed by main.js when registering commands. */
export const meta = {
  name: 'fvtt-view',
  description: '讀取 FVTT 角色資料並輸出角色卡',
  option: { name: '角色名稱', description: '要查看的角色名稱', required: true },
};

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {{ client: import('discord.js').Client, config: Record<string,string> }} ctx
 */
export async function execute(interaction, ctx) {
  const name = interaction.options.getString(meta.option.name, true);

  await interaction.deferReply();

  let actor;
  try {
    actor = await getActorByName(name);
  } catch (err) {
    await interaction.editReply(`讀取角色資料時發生錯誤：${err.message}`);
    return;
  }

  if (!actor) {
    await interaction.editReply(`找不到名稱為「${name}」的角色。`);
    return;
  }

  const embed = renderCard(actor, { fvttBaseUrl: ctx.config.FVTT_BASE_URL });

  // Roll controls (ability buttons + weapon/spell selects) attach to the same
  // message, directly below the embed.
  const components = buildRollComponents(actor);
  await interaction.editReply({ embeds: [embed], components });
}
