// Dice rolling engine (base module).
//
// Parses and evaluates simple dice expressions such as "1d20", "2d6+3",
// "1d8 + 4 + 2", "1d6-1". Returns the total plus a human-readable breakdown so
// callers can show what was rolled. Kept generic and system-agnostic.

/** Matches a single die term like "d20", "2d6" (captures count, sides). */
const DIE_RE = /^(\d*)[dD](\d+)$/;

/**
 * Roll a single die.
 * @param {number} sides
 * @returns {number} 1..sides
 */
export function rollDie(sides) {
  return 1 + Math.floor(Math.random() * sides);
}

/**
 * Evaluate a dice expression.
 *
 * @param {string} expression e.g. "2d6 + 3"
 * @returns {{ total: number, detail: string, dice: number[] }}
 *   total  - summed result
 *   detail - readable breakdown, e.g. "d20[15] + 4 + 2"
 *   dice   - flat list of every individual die face rolled
 */
export function roll(expression) {
  const expr = String(expression ?? '').trim();
  const dice = [];
  const pieces = [];
  let total = 0;

  if (expr) {
    // Each match is an optional sign followed by a term body (no spaces/signs).
    const termRe = /([+-]?)\s*([^+\-\s]+)/g;
    let m;
    while ((m = termRe.exec(expr)) !== null) {
      const sign = m[1] === '-' ? -1 : 1;
      const body = m[2];

      const dm = DIE_RE.exec(body);
      if (dm) {
        const count = dm[1] ? parseInt(dm[1], 10) : 1;
        const sides = parseInt(dm[2], 10);
        const values = [];
        for (let i = 0; i < count; i++) values.push(rollDie(sides));
        const sub = values.reduce((a, b) => a + b, 0);
        total += sign * sub;
        dice.push(...values);
        pieces.push({ sign, label: `${count > 1 ? count : ''}d${sides}[${values.join(',')}]` });
      } else {
        const num = Number(body);
        if (Number.isFinite(num)) {
          total += sign * num;
          pieces.push({ sign, label: String(Math.abs(num)) });
        }
      }
    }
  }

  const detail = pieces
    .map((p, i) => {
      if (i === 0) return (p.sign < 0 ? '-' : '') + p.label;
      return (p.sign < 0 ? ' - ' : ' + ') + p.label;
    })
    .join('') || '0';

  return { total, detail, dice };
}
