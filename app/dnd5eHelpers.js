// Shared pure helpers for dnd5e actor data.
//
// The exported actor JSON stores SOURCE data only: derived values such as
// ability modifiers, proficiency bonus and total level are not present, so we
// compute them here. All functions are pure and null-safe.

/**
 * Safely read a nested property by dot path.
 * @param {object} obj
 * @param {string} path e.g. "system.attributes.hp.value"
 * @param {*} [fallback]
 */
export function get(obj, path, fallback = undefined) {
  let cur = obj;
  for (const key of path.split('.')) {
    if (cur == null) return fallback;
    cur = cur[key];
  }
  return cur == null ? fallback : cur;
}

/**
 * D&D 5e ability modifier from a score: floor((score - 10) / 2).
 * @param {number} score
 * @returns {number|null} null when score is not a finite number
 */
export function abilityMod(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return Math.floor((score - 10) / 2);
}

/**
 * Format a signed modifier for display: 3 -> "+3", -1 -> "-1", null -> "—".
 * @param {number|null} n
 * @returns {string}
 */
export function formatMod(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  return n >= 0 ? `+${n}` : `${n}`;
}

/**
 * Total character level = sum of all class items' levels.
 * @param {object} actor raw actor JSON
 * @returns {number}
 */
export function totalLevel(actor) {
  const items = Array.isArray(actor?.items) ? actor.items : [];
  return items
    .filter((it) => it?.type === 'class')
    .reduce((sum, it) => sum + (Number(it?.system?.levels) || 0), 0);
}

/**
 * D&D 5e proficiency bonus for a given total level: 2 + floor((level - 1) / 4).
 * @param {number} level
 * @returns {number|null} null when level < 1
 */
export function profBonus(level) {
  if (!Number.isFinite(level) || level < 1) return null;
  return 2 + Math.floor((level - 1) / 4);
}

/**
 * Human-readable class summary, e.g. "遊俠 6 / 德魯伊 2".
 * Subclass names are appended in parentheses when detectable.
 * @param {object} actor raw actor JSON
 * @returns {string}
 */
export function classSummary(actor) {
  const items = Array.isArray(actor?.items) ? actor.items : [];
  const classes = items.filter((it) => it?.type === 'class');
  if (!classes.length) return '—';
  return classes
    .map((c) => `${c.name} ${c?.system?.levels ?? '?'}`)
    .join(' / ');
}

/** Fixed display order for the six abilities. */
export const ABILITY_ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Localised (zh-TW) short labels for abilities. */
export const ABILITY_LABELS = {
  str: '力量 STR',
  dex: '敏捷 DEX',
  con: '體質 CON',
  int: '智力 INT',
  wis: '睿智 WIS',
  cha: '魅力 CHA',
};

/** Ability modifier for a given ability key on an actor (null if missing). */
function actorAbilityMod(actor, key) {
  return abilityMod(get(actor, `system.abilities.${key}.value`, null));
}

/**
 * Resolve the ability modifier used by a weapon's attack/damage, following the
 * dnd5e rules: an explicit `system.ability` wins; otherwise melee uses STR,
 * ranged uses DEX, spell attacks use the spellcasting ability, and the "finesse"
 * property lets a melee weapon use the better of STR/DEX.
 *
 * @returns {number|null}
 */
export function weaponAbilityMod(actor, weapon) {
  const sys = weapon?.system ?? {};
  const props = Array.isArray(sys.properties) ? sys.properties : [];
  const finesse = props.includes('fin');

  let key = typeof sys.ability === 'string' && sys.ability ? sys.ability : null;
  if (!key) {
    switch (sys.actionType) {
      case 'mwak': key = 'str'; break;
      case 'rwak': key = 'dex'; break;
      case 'msak':
      case 'rsak': key = get(actor, 'system.attributes.spellcasting', 'int') || 'int'; break;
      default: key = 'str';
    }
  }

  if (finesse) {
    const strMod = actorAbilityMod(actor, 'str');
    const dexMod = actorAbilityMod(actor, 'dex');
    if (strMod != null && dexMod != null) return Math.max(strMod, dexMod);
  }
  return actorAbilityMod(actor, key);
}

/**
 * Turn a raw damage formula into something readable: substitute the numeric
 * ability modifier for "@mod" (or drop it when unknown) and tidy whitespace.
 */
function cleanFormula(formula, mod) {
  if (!formula) return '';
  let f = String(formula);
  if (mod == null) {
    // Remove "@mod" together with a leading + / - operator when present.
    f = f.replace(/\s*[+-]\s*@mod/g, '').replace(/@mod/g, '');
  } else {
    f = f.replace(/@mod/g, String(mod));
  }
  return f
    .replace(/\+\s*-\s*/g, '- ') // "+ -1" -> "- 1"
    .replace(/-\s*-\s*/g, '+ ') // "- -1" -> "+ 1"
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract the actor's weapons for display.
 * @returns {{name: string, equipped: boolean, formula: string, type: string}[]}
 */
export function listWeapons(actor) {
  const items = Array.isArray(actor?.items) ? actor.items : [];
  return items
    .filter((it) => it?.type === 'weapon')
    .map((w) => {
      const parts = get(w, 'system.damage.parts', []);
      const first = Array.isArray(parts) && parts.length ? parts[0] : null;
      const mod = weaponAbilityMod(actor, w);
      return {
        name: w.name ?? '?',
        equipped: !!get(w, 'system.equipped', false),
        formula: first ? cleanFormula(first[0], mod) : '',
        type: first ? first[1] ?? '' : '',
      };
    });
}

/**
 * Extract the actor's "active" spells (cantrips + prepared/always-available),
 * grouped and sorted by spell level.
 * @returns {{name: string, level: number}[]}
 */
export function listActiveSpells(actor) {
  return activeSpellItems(actor).map((sp) => ({
    name: sp.name ?? '?',
    level: Number(get(sp, 'system.level', 0)) || 0,
  }));
}

/**
 * Is a spell "prepared" / usable? Cantrips and always-mode spells count as
 * available; a leveled spell must have preparation.prepared === true.
 * Unprepared leveled spells are excluded.
 */
export function isSpellPrepared(spell) {
  const mode = get(spell, 'system.preparation.mode', 'prepared');
  const prepared = !!get(spell, 'system.preparation.prepared', false);
  const level = Number(get(spell, 'system.level', 0)) || 0;
  return level === 0 || mode === 'always' || prepared;
}

/**
 * Name of the actor's race/background, taken from the corresponding item.
 * @param {object} actor
 * @param {'race'|'background'} type
 * @returns {string}
 */
export function itemTypeName(actor, type) {
  const items = Array.isArray(actor?.items) ? actor.items : [];
  const found = items.find((it) => it?.type === type);
  return found?.name ?? '';
}

/** Raw weapon items on the actor. */
export function weaponItems(actor) {
  const items = Array.isArray(actor?.items) ? actor.items : [];
  return items.filter((it) => it?.type === 'weapon');
}

/** Raw prepared spell items, sorted by level then name. */
export function activeSpellItems(actor) {
  const items = Array.isArray(actor?.items) ? actor.items : [];
  return items
    .filter((it) => it?.type === 'spell' && isSpellPrepared(it))
    .sort(
      (a, b) =>
        (Number(get(a, 'system.level', 0)) || 0) - (Number(get(b, 'system.level', 0)) || 0) ||
        String(a.name).localeCompare(String(b.name)),
    );
}

/** The 18 standard dnd5e skills: display order, zh name, and default ability. */
export const SKILL_META = {
  acr: { name: '特技', ability: 'dex' },
  ani: { name: '馴獸', ability: 'wis' },
  arc: { name: '奧秘', ability: 'int' },
  ath: { name: '運動', ability: 'str' },
  dec: { name: '欺瞞', ability: 'cha' },
  his: { name: '歷史', ability: 'int' },
  ins: { name: '洞察', ability: 'wis' },
  itm: { name: '威嚇', ability: 'cha' },
  inv: { name: '調查', ability: 'int' },
  med: { name: '醫療', ability: 'wis' },
  nat: { name: '自然', ability: 'int' },
  prc: { name: '察覺', ability: 'wis' },
  prf: { name: '表演', ability: 'cha' },
  per: { name: '說服', ability: 'cha' },
  rel: { name: '宗教', ability: 'int' },
  slt: { name: '巧手', ability: 'dex' },
  ste: { name: '隱匿', ability: 'dex' },
  sur: { name: '生存', ability: 'wis' },
};

/**
 * Skill check modifier: ability mod + proficiency value * proficiency bonus.
 * `value` is 0 (none) / 1 (proficient) / 2 (expertise).
 * @returns {number}
 */
export function skillMod(actor, key) {
  const sk = get(actor, `system.skills.${key}`, {}) || {};
  const abilityKey = sk.ability || SKILL_META[key]?.ability || 'int';
  const aMod = abilityMod(get(actor, `system.abilities.${abilityKey}.value`, null)) ?? 0;
  const value = Number(sk.value) || 0;
  const pb = profBonus(totalLevel(actor)) ?? 0;
  return aMod + value * pb;
}

/**
 * List all skills for display, in SKILL_META order.
 * @returns {{ key, name, ability, mod, prof }[]}  prof: 0/1/2
 */
export function listSkills(actor) {
  return Object.entries(SKILL_META).map(([key, meta]) => {
    const sk = get(actor, `system.skills.${key}`, {}) || {};
    return {
      key,
      name: meta.name,
      ability: sk.ability || meta.ability,
      mod: skillMod(actor, key),
      prof: Number(sk.value) || 0,
    };
  });
}

/** zh-TW labels for the standard dnd5e senses. */
const SENSE_LABELS = {
  darkvision: '黑暗視覺',
  blindsight: '盲視',
  tremorsense: '震顫感知',
  truesight: '真實視覺',
};

/**
 * Tool proficiencies for display: names of tool-type items plus any keys listed
 * under system.tools.
 * @returns {string[]}
 */
export function toolProficiencies(actor) {
  const items = Array.isArray(actor?.items) ? actor.items : [];
  const fromItems = items.filter((it) => it?.type === 'tool').map((it) => it.name).filter(Boolean);
  const tools = get(actor, 'system.tools', {});
  const fromSystem = tools && typeof tools === 'object' ? Object.keys(tools) : [];
  // De-duplicate while preserving order.
  return [...new Set([...fromItems, ...fromSystem])];
}

/**
 * Senses for display, e.g. ["黑暗視覺 60 尺"]. Includes the free-text `special`.
 * @returns {string[]}
 */
export function sensesSummary(actor) {
  const senses = get(actor, 'system.attributes.senses', {}) || {};
  const units = senses.units || '尺';
  const out = [];
  for (const [key, label] of Object.entries(SENSE_LABELS)) {
    const range = senses[key];
    if (range != null && range !== '') out.push(`${label} ${range} ${units}`);
  }
  if (senses.special) out.push(String(senses.special));
  return out;
}

/** Ability modifier used for spellcasting (from system.attributes.spellcasting). */
export function spellcastingMod(actor) {
  const key = get(actor, 'system.attributes.spellcasting', 'int') || 'int';
  return actorAbilityMod(actor, key);
}

/** Strip HTML tags/entities from a description into plain text. */
export function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/** Resolve damage parts into [{ formula, type }] with @mod substituted. */
function damageParts(parts, mod) {
  if (!Array.isArray(parts)) return [];
  return parts
    .filter((p) => Array.isArray(p) && p[0])
    .map((p) => ({ formula: cleanFormula(p[0], mod), type: p[1] ?? '' }));
}

/**
 * Everything needed to roll a weapon: proficient to-hit modifier, damage parts,
 * and a plain-text description.
 * @returns {{ name, description, attackMod, damage: {formula,type}[] }}
 */
export function weaponRollData(actor, weapon) {
  const pb = profBonus(totalLevel(actor)) ?? 0;
  const abil = weaponAbilityMod(actor, weapon) ?? 0;
  return {
    name: weapon?.name ?? '?',
    description: stripHtml(get(weapon, 'system.description.value', '')),
    // Assume proficiency with equipped/known weapons.
    attackMod: abil + pb,
    damage: damageParts(get(weapon, 'system.damage.parts', []), abil),
  };
}

/**
 * Everything needed to roll a spell. `isAttack` is true only for spell attack
 * rolls (melee/ranged spell attacks); save-based spells get no roll.
 * @returns {{ name, level, description, isAttack, attackMod, damage: {formula,type}[] }}
 */
export function spellRollData(actor, spell) {
  const pb = profBonus(totalLevel(actor)) ?? 0;
  const scMod = spellcastingMod(actor) ?? 0;
  const actionType = get(spell, 'system.actionType', '');
  const isAttack = actionType === 'msak' || actionType === 'rsak';
  return {
    name: spell?.name ?? '?',
    level: Number(get(spell, 'system.level', 0)) || 0,
    description: stripHtml(get(spell, 'system.description.value', '')),
    isAttack,
    attackMod: scMod + pb,
    damage: damageParts(get(spell, 'system.damage.parts', []), scMod),
  };
}
