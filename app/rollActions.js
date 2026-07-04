// Dice-roll controls for the character card.
//
// These components attach to the SAME message as the /fvtt-view embed. To fit
// Discord's limit of 5 component rows per message, abilities are buttons while
// weapons and spells are dropdown select menus:
//   - abilities: 6 buttons over 2 rows
//   - weapons:   1 select menu (row)
//   - spells:    1 select menu (row), options tagged with spell level
//
// Responsibilities:
//   1. buildRollComponents(actor) — the rows attached under the card.
//   2. handleRollInteraction() — on click/select, re-fetch the actor, roll, and
//      post the result via the character's webhook.
//
// Component identity is encoded in the custom_id as
//   DR <US> type <US> contextId <US> key   (US = unit separator)
// where contextId points at an in-memory {url, name} entry (see context store
// below). For select menus the chosen item id arrives in interaction.values
// instead of `key`.

import {
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  EmbedBuilder,
} from 'discord.js';

import { roll } from './dice-roller.js';
import { getActorByName } from './fvttInterface.js';
import { speakAs } from './webhook.js';
import {
  get,
  formatMod,
  abilityMod,
  totalLevel,
  profBonus,
  weaponItems,
  activeSpellItems,
  weaponRollData,
  spellRollData,
  listSkills,
  skillMod,
  SKILL_META,
  ABILITY_ORDER,
} from './dnd5eHelpers.js';

// --- custom_id encoding -----------------------------------------------------

const SEP = String.fromCharCode(0x1f); // ASCII unit separator; never appears in names/ids.
const PREFIX = 'DR';
const TYPE = { ABILITY: 'a', SKILL: 'k', WEAPON: 'w', SPELL: 's' };

// --- context store ----------------------------------------------------------
//
// A custom_id caps at 100 chars, which an FVTT url would blow past. Instead we
// keep {url, name} in memory keyed by a short id and put only that id in the
// custom_id. Bounded to the most recent cards; older entries are evicted (their
// buttons then report "expired"). Cleared on restart.

const CONTEXTS = new Map();
let contextSeq = 0;
const MAX_CONTEXTS = 500;

/** Store a card's {url, name} and return a short id to embed in custom_ids. */
function putContext(url, name) {
  const id = (contextSeq++).toString(36);
  CONTEXTS.set(id, { url, name });
  while (CONTEXTS.size > MAX_CONTEXTS) {
    CONTEXTS.delete(CONTEXTS.keys().next().value); // evict oldest
  }
  return id;
}

function getContext(id) {
  return CONTEXTS.get(id) ?? null;
}

function encodeId(type, contextId, key) {
  return [PREFIX, type, contextId, key].join(SEP);
}

/** Parse a roll component's custom_id, or return null if it is not ours. */
export function decodeId(customId) {
  if (typeof customId !== 'string' || !customId.startsWith(PREFIX + SEP)) return null;
  const [prefix, type, contextId, key] = customId.split(SEP);
  if (prefix !== PREFIX) return null;
  return { type, contextId, key };
}

// Short zh labels for ability buttons.
const ABILITY_BTN = { str: '力量', dex: '敏捷', con: '體質', int: '智力', wis: '睿智', cha: '魅力' };

// Colours per roll type.
const COLOR = { ability: 0x3b6fb0, weapon: 0xa41e22, spell: 0x6b3fa0 };

// --- small utilities --------------------------------------------------------

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Discord button labels cap at 80 chars. */
function label80(s) {
  const t = String(s ?? '');
  return t.length > 80 ? `${t.slice(0, 79)}…` : t;
}

/** Trim a description to fit an embed body. */
function clip(s, max = 800) {
  const t = String(s ?? '');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function toRow(buttons) {
  return new ActionRowBuilder().addComponents(buttons);
}

// --- component building -----------------------------------------------------

function abilityButtons(actor, contextId) {
  return ABILITY_ORDER.map((key) =>
    new ButtonBuilder()
      .setCustomId(encodeId(TYPE.ABILITY, contextId, key))
      .setLabel(ABILITY_BTN[key] ?? key)
      .setStyle(ButtonStyle.Primary),
  );
}

/** Skill dropdown: pick a skill to roll a 1d20 check with its modifier. */
function skillSelectRow(actor, contextId) {
  const skills = listSkills(actor);
  if (!skills.length) return null;

  const profText = { 1: '・熟練', 2: '・專精' };
  const options = skills.slice(0, 25).map((s) => ({
    label: label80(s.name),
    value: s.key,
    description: `${ABILITY_BTN[s.ability] ?? s.ability}　${formatMod(s.mod)}${profText[s.prof] ?? ''}`,
  }));

  const menu = new StringSelectMenuBuilder()
    .setCustomId(encodeId(TYPE.SKILL, contextId, ''))
    .setPlaceholder('選擇技能…')
    .addOptions(options);

  return toRow(menu);
}

/** Weapon dropdown: pick a weapon to roll its attack + damage. */
function weaponSelectRow(actor, contextId) {
  const weapons = weaponItems(actor);
  if (!weapons.length) return null;

  const options = weapons.slice(0, 25).map((w) => {
    const dmg = weaponRollData(actor, w).damage[0];
    const desc = dmg ? `${dmg.formula}${dmg.type ? ` ${dmg.type}` : ''}` : undefined;
    return {
      label: label80(w.name),
      value: w._id,
      description: desc ? label80(desc) : undefined,
    };
  });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(encodeId(TYPE.WEAPON, contextId, ''))
    .setPlaceholder('選擇武器…')
    .addOptions(options);

  return toRow(menu);
}

/** Spell dropdown: options tagged with spell level; pick one to cast/roll. */
function spellSelectRow(actor, contextId) {
  const spells = activeSpellItems(actor);
  if (!spells.length) return null;

  const options = spells.slice(0, 25).map((sp) => {
    const lvl = Number(get(sp, 'system.level', 0)) || 0;
    return {
      label: label80(sp.name),
      value: sp._id,
      description: lvl === 0 ? '戲法' : `${lvl} 環`,
    };
  });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(encodeId(TYPE.SPELL, contextId, ''))
    .setPlaceholder('選擇法術…')
    .addOptions(options);

  return toRow(menu);
}

/**
 * Build all roll components for a character card, to attach to the SAME message
 * as the embed. Returns at most 5 ActionRows (2 ability + skill + weapon + spell).
 *
 * @param {object} actor raw actor JSON
 * @param {string} url FVTT url, stored so clicks can re-fetch the actor
 * @returns {ActionRowBuilder[]}
 */
export function buildRollComponents(actor, url) {
  const contextId = putContext(url, actor?.name ?? '');
  const rows = chunk(abilityButtons(actor, contextId), 3).map(toRow);

  const skillRow = skillSelectRow(actor, contextId);
  if (skillRow) rows.push(skillRow);

  const weaponRow = weaponSelectRow(actor, contextId);
  if (weaponRow) rows.push(weaponRow);

  const spellRow = spellSelectRow(actor, contextId);
  if (spellRow) rows.push(spellRow);

  return rows;
}

// --- click handling ---------------------------------------------------------

/** Ability: one d20, two lines (plain check, then save with proficiency). */
function rollAbilityContent(actor, key) {
  const abilName = ABILITY_BTN[key] ?? key;
  const score = get(actor, `system.abilities.${key}.value`, null);
  const mod = abilityMod(score) ?? 0;
  const pb = profBonus(totalLevel(actor)) ?? 0;
  const proficientSave = !!get(actor, `system.abilities.${key}.proficient`, 0);

  const r = roll('1d20');
  const raw = r.dice[0] ?? r.total; // the single shared d20 face

  const check = raw + mod;
  const save = raw + mod + (proficientSave ? pb : 0);
  const savProf = proficientSave ? ` ${formatMod(pb)}(熟練)` : '';

  return (
    `**${abilName} 檢定**：d20[${raw}] ${formatMod(mod)} = **${check}**\n` +
    `**${abilName} 豁免**：d20[${raw}] ${formatMod(mod)}${savProf} = **${save}**`
  );
}

/** Skill: a single d20 check with the skill's modifier. */
function rollSkillContent(actor, key) {
  const name = SKILL_META[key]?.name ?? key;
  const mod = skillMod(actor, key);
  const r = roll('1d20');
  const raw = r.dice[0] ?? r.total;
  return `**${name} 檢定**：d20[${raw}] ${formatMod(mod)} = **${raw + mod}**`;
}

function damageFieldValue(damage) {
  return damage
    .map((d) => {
      const dr = roll(d.formula);
      return `${dr.detail} = **${dr.total}**${d.type ? ` ${d.type}` : ''}`;
    })
    .join('\n');
}

/** Weapon: to-hit + damage + description. */
function rollWeaponEmbed(actor, weapon) {
  const data = weaponRollData(actor, weapon);
  const atk = roll('1d20');
  const raw = atk.dice[0] ?? atk.total;

  const embed = new EmbedBuilder().setColor(COLOR.weapon).setTitle(data.name);
  embed.addFields({
    name: '命中',
    value: `d20[${raw}] ${formatMod(data.attackMod)} = **${raw + data.attackMod}**`,
  });
  if (data.damage.length) {
    embed.addFields({ name: '傷害', value: damageFieldValue(data.damage) });
  }
  if (data.description) embed.setDescription(clip(data.description));
  return embed;
}

/** Spell: attack roll + damage + effect when it is a spell attack; else name + effect. */
function rollSpellEmbed(actor, spell) {
  const data = spellRollData(actor, spell);
  const levelText = data.level === 0 ? '戲法' : `${data.level} 環`;

  const embed = new EmbedBuilder()
    .setColor(COLOR.spell)
    .setTitle(data.name)
    .setFooter({ text: levelText });

  if (data.isAttack) {
    const atk = roll('1d20');
    const raw = atk.dice[0] ?? atk.total;
    embed.addFields({
      name: '法術攻擊',
      value: `d20[${raw}] ${formatMod(data.attackMod)} = **${raw + data.attackMod}**`,
    });
    if (data.damage.length) {
      embed.addFields({ name: '傷害', value: damageFieldValue(data.damage) });
    }
  }

  // Effect (description) is shown for both attack and non-attack spells.
  if (data.description) embed.setDescription(clip(data.description));
  return embed;
}

/**
 * Handle a roll interaction (ability button, or weapon/spell select): re-fetch
 * the actor and post the result as the character. No-op for components that are
 * not ours.
 *
 * @param {import('discord.js').ButtonInteraction|import('discord.js').StringSelectMenuInteraction} interaction
 * @param {{ client: import('discord.js').Client, config: Record<string,string> }} ctx
 */
export async function handleRollInteraction(interaction, ctx) {
  const decoded = decodeId(interaction.customId);
  if (!decoded) return;

  // Acknowledge without altering the card; the roll appears as a webhook post.
  await interaction.deferUpdate();

  const context = getContext(decoded.contextId);
  if (!context) {
    await interaction.followUp({
      content: '此角色卡已過期（機器人可能重啟過），請重新執行 /fvtt-view。',
      ephemeral: true,
    });
    return;
  }

  let actor;
  try {
    actor = await getActorByName(context.url, context.name);
  } catch (err) {
    await interaction.followUp({ content: `讀取角色資料失敗：${err.message}`, ephemeral: true });
    return;
  }
  if (!actor) {
    await interaction.followUp({ content: `找不到角色「${context.name}」。`, ephemeral: true });
    return;
  }

  const name = actor?.name ?? context.name;
  // For select menus the chosen item id is in interaction.values; buttons carry
  // their key in the custom_id.
  const selectedId = interaction.values?.[0];
  let payload;

  try {
    if (decoded.type === TYPE.ABILITY) {
      payload = { content: rollAbilityContent(actor, decoded.key) };
    } else if (decoded.type === TYPE.SKILL) {
      if (!selectedId) throw new Error('未選擇技能。');
      payload = { content: rollSkillContent(actor, selectedId) };
    } else if (decoded.type === TYPE.WEAPON) {
      const w = (actor.items ?? []).find((it) => it._id === selectedId);
      if (!w) throw new Error('找不到該武器。');
      payload = { embeds: [rollWeaponEmbed(actor, w)] };
    } else if (decoded.type === TYPE.SPELL) {
      const sp = (actor.items ?? []).find((it) => it._id === selectedId);
      if (!sp) throw new Error('找不到該法術。');
      payload = { embeds: [rollSpellEmbed(actor, sp)] };
    } else {
      return;
    }

    await speakAs(interaction.channel, ctx.client, ctx.config, context.url, name, payload);
  } catch (err) {
    await interaction.followUp({ content: `擲骰失敗：${err.message}`, ephemeral: true });
  }
}
