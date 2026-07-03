// Card dispatcher: turns a raw actor JSON into a Discord embed for /fvtt-view.
//
// This is the extension point for new game systems: detect the system, then
// route to the matching renderer. To add a system, write a new renderer module
// and register it in RENDERERS below.

import { EmbedBuilder } from 'discord.js';
import { detectSystem, SYSTEM } from '../systemDetector.js';
import { renderDnd5eCard } from './dnd5eCard.js';

/** Map of system id -> renderer function (actor, opts) => EmbedBuilder. */
const RENDERERS = {
  [SYSTEM.DND5E]: renderDnd5eCard,
};

/**
 * Render an actor into a Discord embed, dispatching by detected system.
 *
 * @param {object} actor raw actor JSON
 * @param {{ fvttBaseUrl?: string }} [opts]
 * @returns {import('discord.js').EmbedBuilder}
 */
export function renderCard(actor, opts = {}) {
  const system = detectSystem(actor);
  const renderer = RENDERERS[system];

  if (!renderer) {
    return new EmbedBuilder()
      .setTitle(actor?.name ?? '未知角色')
      .setColor(0x99aab5)
      .setDescription(`尚未支援此遊戲系統：\`${system}\`。\n目前僅支援：${Object.keys(RENDERERS).join(', ')}`);
  }

  return renderer(actor, opts);
}
