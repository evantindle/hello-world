import { appendFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { rngFor, subSeed, type Rng } from '../src/core/rng';
import { DAILY_BALLS, dailySetupFor, twistsFor } from '../src/game/daily';
import { Game } from '../src/game/game';
import { perform, planGuide, planOracle, type Plan } from './agents';

/**
 * Picks the Daily's tables: deals candidates for each day, has them played ahead of time, and keeps
 * the first one that is kind enough to a casual player and leaves room to beat the house.
 *   npm run daily                       (writes src/game/daily-tables.ts)
 *   DAYS=28 npm run daily               (a shorter list)
 *   SHARD=0/4 OUT=part.txt npm run daily  (every 4th day, as "slot seed house" lines)
 * Rerun it whenever the physics or the remixes change: a unit test says when.
 */
const DAYS = Number(process.env['DAYS'] ?? 364);
/** Casual games per candidate, how many may sink nothing, and the fewest balls they must average. */
const CASUAL = 10;
const MAX_BLANKS = 2;
const MIN_CASUAL = 1.6;
/** The house must do well, but never perfectly: a perfect ten always beats it. */
const HOUSE = [5, DAILY_BALLS - 1] as const;

/** Plays one game through; the balls sunk, or null if a shot never settled down. */
function play(seed: number, twists: number, plan: (g: Game) => Plan): number | null {
  const g = new Game();
  g.load(dailySetupFor(seed, twists));
  for (let t = 0; t < 60 * 300 && g.phase !== 'over'; t++) {
    if (g.phase === 'spin') g.skipSpin();
    if (g.phase === 'plan' && !g.charging) perform(g, plan(g));
    g.update(1 / 60);
    if (g.timedOut) return null;
  }
  return g.phase === 'over' ? g.tally : null;
}

function vet(seed: number, twists: number): { casual: number; house: number } | null {
  const rng = (who: string, k = 0): Rng => rngFor(seed, who, k);
  let total = 0;
  let blanks = 0;
  for (let k = 0; k < CASUAL; k++) {
    const r = rng('casual', k);
    const n = play(seed, twists, (g) => planGuide(g, r, 8));
    if (n === null || (n === 0 && ++blanks > MAX_BLANKS)) return null;
    total += n;
  }
  if (total / CASUAL < MIN_CASUAL) return null;
  const r = rng('house');
  const house = play(seed, twists, (g) => planOracle(g, r, 12, true));
  if (house === null || house < HOUSE[0] || house > HOUSE[1]) return null;
  return { casual: total / CASUAL, house };
}

it('daily', () => {
  const [shard, shards] = (process.env['SHARD'] ?? '0/1').split('/').map(Number) as [number, number];
  const out = process.env['OUT'];
  const rows: string[] = [];
  const t0 = performance.now();
  let casual = 0;
  let house = 0;
  let tried = 0;
  for (let i = shard; i < DAYS; i += shards) {
    for (let k = 0; ; k++) {
      tried++;
      const seed = subSeed(i, 'daily-table', k);
      const v = vet(seed, twistsFor(i));
      if (!v) continue;
      casual += v.casual;
      house += v.house;
      rows.push(`  [${seed}, ${v.house}],`);
      if (out) appendFileSync(out, `${i} ${seed} ${v.house}\n`);
      break;
    }
  }
  const n = rows.length;
  console.log(
    `${n} tables from ${tried} tried · casual ${(casual / n).toFixed(1)} · house ${(house / n).toFixed(1)} · ${((performance.now() - t0) / 1000).toFixed(0)}s`,
  );
  if (!out)
    writeFileSync(
      'src/game/daily-tables.ts',
      `/** The Daily's tables, day by day: [seed, house score]. Made by \`npm run daily\`; do not edit. */
export const DAILY_TABLES: readonly (readonly [seed: number, house: number])[] = [
${rows.join('\n')}
];
`,
    );
});
