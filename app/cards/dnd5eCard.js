// D&D 5e character card renderer.
//
// LAYOUT LIVES HERE. To change how the /fvtt-view card looks, edit this file.
// The card is built from small, self-contained sections so fields can be
// reordered, added or removed without touching the rest of the bot.

import { EmbedBuilder } from 'discord.js';
import {
  get,
  abilityMod,
  formatMod,
  totalLevel,
  profBonus,
  classSummary,
  itemTypeName,
  toolProficiencies,
  sensesSummary,
  ABILITY_ORDER,
  ABILITY_LABELS,
} from '../dnd5eHelpers.js';

// Accent colour for the embed (D&D red).
const CARD_COLOR = 0xa41e22;

/**
 * Build a full image URL from the actor's (relative, URL-encoded) img path.
 * Returns null when there is no image or no base URL to resolve against.
 */
function resolveImageUrl(actor, fvttBaseUrl) {
  const img = actor?.img;
  if (!img) return null;
  // Already absolute?
  if (/^https?:\/\//i.test(img)) return img;
  if (!fvttBaseUrl) return null;
  const base = fvttBaseUrl.endsWith('/') ? fvttBaseUrl : `${fvttBaseUrl}/`;
  // Actor img paths are URL-encoded; keep them as-is so the URL stays valid.
  return base + img.replace(/^\/+/, '');
}

/**
 * Render the six ability scores as a single field block. Each line notes whether
 * the ability has a saving-throw proficiency.
 */
function abilitiesField(actor) {
  const lines = ABILITY_ORDER.map((key) => {
    const score = get(actor, `system.abilities.${key}.value`, null);
    const mod = formatMod(abilityMod(score));
    const shown = score == null ? '—' : score;
    const saveProf = get(actor, `system.abilities.${key}.proficient`, 0) ? '　*豁免熟練*' : '';
    return `**${ABILITY_LABELS[key]}**  ${shown} (${mod})${saveProf}`;
  });
  return { name: '能力值', value: lines.join('\n'), inline: false };
}

/**
 * Render a D&D 5e actor into a Discord embed.
 *
 * @param {object} actor raw actor JSON
 * @param {{ fvttBaseUrl?: string }} [opts]
 * @returns {EmbedBuilder}
 */
export function renderDnd5eCard(actor, opts = {}) {
  const level = totalLevel(actor);
  const pb = profBonus(level);

  const hpValue = get(actor, 'system.attributes.hp.value', null);
  const hpMax = get(actor, 'system.attributes.hp.max', null);
  const hp = hpMax != null ? `${hpValue ?? '—'} / ${hpMax}` : `${hpValue ?? '—'}`;

  // AC: exports usually only carry the calc mode, not a final number.
  const acFlat = get(actor, 'system.attributes.ac.flat', null);
  const ac = acFlat != null ? `${acFlat}` : '—';

  const languages = get(actor, 'system.traits.languages.value', []);
  const langText = Array.isArray(languages) && languages.length ? languages.join(', ') : '—';

  const tools = toolProficiencies(actor);
  const toolText = tools.length ? tools.join('、') : '無';

  const senses = sensesSummary(actor);
  const senseText = senses.length ? senses.join('、') : '無';

  // Title: 名字（種族 / 背景）; the parenthetical is omitted when neither exists.
  const name = actor?.name ?? '未知角色';
  const race = itemTypeName(actor, 'race');
  const background = itemTypeName(actor, 'background');
  const heritage = [race, background].filter(Boolean).join(' / ');
  const title = heritage ? `${name}（${heritage}）` : name;

  const embed = new EmbedBuilder()
    .setColor(CARD_COLOR)
    .setTitle(title)
    .setFooter({ text: `dnd5e${level ? ` · 等級 ${level}` : ''}` });

  const thumb = resolveImageUrl(actor, opts.fvttBaseUrl);
  if (thumb) embed.setThumbnail(thumb);

  // --- Field layout (edit / reorder these to change the card) ---
  embed.addFields(
    { name: '職業', value: classSummary(actor), inline: true },
    { name: '等級', value: level ? `${level}` : '—', inline: true },
    { name: '熟練加值', value: formatMod(pb), inline: true },
    { name: 'HP', value: hp, inline: true },
    { name: 'AC', value: ac, inline: true },
    { name: '施法屬性', value: `${get(actor, 'system.attributes.spellcasting', '—') || '—'}`, inline: true },
    abilitiesField(actor),
    { name: '工具熟練', value: toolText, inline: false },
    { name: '特殊感官', value: senseText, inline: false },
    { name: '語言', value: langText, inline: false },
  );

  return embed;
}
