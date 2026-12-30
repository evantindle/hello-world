import { rngFor } from '../core/rng';
import { DAILY_TABLES } from './daily-tables';
import { Game, type GameSetup } from './game';
import { playStroke, runUntil, strokeOf, type SolutionStroke } from './levels/solution';
import { makeRemix } from './remix';
import { DAILY_RULES } from './ruleset';

/**
 * The Daily: one table a day, the same for everyone, three hits and one try. Tables come from a
 * hand-vetted list (tools/daily.tool.ts plays each one ahead of time), so the day's number is all
 * it takes to deal one. What a player has done lives in localStorage: today's strokes as they are
 * played (closing the page never gives a hit back), and every finished day's result.
 */

/** Day 1, a Monday: weeks run from an easy table to a busy one. Set it to the launch week. */
const FIRST_DAY = Date.UTC(2026, 11, 28);
const DAY_MS = 86_400_000;
/** Balls on a daily table, and hits to sink them with. */
export const DAILY_BALLS = 10;
export const DAILY_HITS = DAILY_RULES.shotLimit!;
/** Twists on each day's table, Monday to Sunday. */
const TWISTS = [1, 1, 2, 2, 2, 3, 3];

/** Which Daily is on, by the player's own calendar: the first is 1. */
export function dayNumber(now = new Date()): number {
  const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(1, Math.round((day - FIRST_DAY) / DAY_MS) + 1);
}

/** Milliseconds until the next Daily (the player's midnight). */
export function untilNext(now = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

/** Day n's date, as "WED 30 DEC". */
export function dayLabel(n: number): string {
  const d = new Date(FIRST_DAY + (n - 1) * DAY_MS);
  const part = (o: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }).toUpperCase();
  return `${part({ weekday: 'short' })} ${d.getUTCDate()} ${part({ month: 'short' })}`;
}

/** Twists on the table in slot i of the list. */
export const twistsFor = (i: number): number => TWISTS[i % 7]!;

/** The game a seed deals: a remixed table, and three angles everyone gets. */
export function dailySetupFor(seed: number, twists: number): GameSetup {
  const { name, table, balls, tray } = makeRemix(seed, twists);
  const rng = rngFor(seed, 'daily');
  const deg = Array.from({ length: DAILY_HITS }, () => rng.int(360));
  return {
    rules: { ...DAILY_RULES, angles: { kind: 'sequence', deg } },
    seed,
    table,
    balls,
    tray,
    name,
  };
}

/** Day n's slot in the list (which goes round again once it runs out). */
const slot = (n: number): number => (n - 1) % DAILY_TABLES.length;

export function dailySetup(n: number): GameSetup {
  return dailySetupFor(DAILY_TABLES[slot(n)]![0], twistsFor(slot(n)));
}

/** What the house (the solver) scored on day n's table. */
export function houseScore(n: number): number {
  return DAILY_TABLES[slot(n)]![1];
}

/**
 * Plays a saved game back up to where it was left, in silence, then lets everyone know there is a
 * new game on. Shots replay exactly, so this is the very same table.
 */
export function resumeGame(game: Game, setup: GameSetup, strokes: readonly SolutionStroke[]): void {
  game.events.muted = true;
  try {
    game.load(setup);
    runUntil(game, () => game.phase === 'plan');
    for (const s of strokes) {
      if (game.phase !== 'plan') break;
      playStroke(game, s);
    }
  } finally {
    game.events.muted = false;
  }
  game.events.emit('newGame', { seed: game.seed });
}

// ------------------------------------------------------------------ results

/** One hit: how many balls it sank, and whether the cue ball went in too. */
export interface HitResult {
  sunk: number;
  scratch: boolean;
}

export interface DailyResult {
  /** Balls sunk, less one per scratch. */
  score: number;
  style: number;
  hits: HitResult[];
}

/** A finished game's result. */
export function resultOf(game: Game): DailyResult {
  return {
    score: game.tally,
    style: game.style,
    hits: game.history.map(({ log }) => ({
      sunk: log.pots.filter((p) => p.ball !== 0).length,
      scratch: log.scratch !== null,
    })),
  };
}

/** The result as a message with no spoilers: a line of balls per hit. */
export function resultText(n: number, r: DailyResult): string {
  const house = houseScore(n);
  const vs = r.score > house ? ' · beat the house! 🏆' : r.score === house ? ' · tied the house 🤝' : '';
  const hits = r.hits.map((h) => ('🎱'.repeat(h.sunk) || '💨') + (h.scratch ? '🕳️' : ''));
  return [`Bendy Billiards #${n} · ${r.score}/${DAILY_BALLS}${vs}`, ...hits].join('\n');
}

export interface DailyStats {
  played: number;
  average: number;
  /** Days in a row up to today (or yesterday, while today's is still to play). */
  streak: number;
  bestStreak: number;
  /** How many days ended on each score, 0 to 10. */
  spread: number[];
}

export function dailyStats(results: Readonly<Record<number, DailyResult>>, today: number): DailyStats {
  const days = Object.keys(results)
    .map(Number)
    .sort((a, b) => a - b);
  const spread = Array<number>(DAILY_BALLS + 1).fill(0);
  let total = 0;
  let run = 0;
  let bestStreak = 0;
  days.forEach((d, i) => {
    const { score } = results[d]!;
    spread[score]!++;
    total += score;
    run = i > 0 && days[i - 1] === d - 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
  });
  const last = days[days.length - 1] ?? -1;
  return {
    played: days.length,
    average: days.length ? total / days.length : 0,
    streak: last === today || last === today - 1 ? run : 0,
    bestStreak,
    spread,
  };
}

// ------------------------------------------------------------------ the save

interface DailySave {
  /** The last day started, and the hits taken so far. */
  attempt: { day: number; strokes: SolutionStroke[] } | null;
  results: Record<number, DailyResult>;
}

const KEY = 'bendy-billiards.daily';

function isResult(r: unknown): r is DailyResult {
  const q = r as DailyResult | null;
  return (
    typeof q === 'object' &&
    q !== null &&
    Number.isInteger(q.score) &&
    q.score >= 0 &&
    q.score <= DAILY_BALLS &&
    Number.isFinite(q.style) &&
    Array.isArray(q.hits)
  );
}

function read(): DailySave {
  const save: DailySave = { attempt: null, results: {} };
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    if (!raw) return save;
    const s = JSON.parse(raw) as Partial<DailySave>;
    if (Number.isInteger(s.attempt?.day) && Array.isArray(s.attempt?.strokes)) save.attempt = s.attempt!;
    for (const [day, r] of Object.entries(s.results ?? {})) if (isResult(r)) save.results[Number(day)] = r;
  } catch {
    // Unreadable or blocked: start afresh.
  }
  return save;
}

/** Where the player stands with a day's table. */
export type DailyStatus =
  { state: 'new' } | { state: 'going'; hits: number } | { state: 'done'; result: DailyResult };

/** The player's Dailies: today's strokes, results and streaks (kept for the session if storage is blocked). */
export class DailyBook {
  private save: DailySave = { attempt: null, results: {} };

  /** With `persist` off nothing is read or kept (trying out other days). */
  constructor(private readonly persist = true) {
    this.refresh();
  }

  /** Catches up with the save, which another tab may have played on. */
  refresh(): void {
    if (!this.persist) return;
    this.save = read();
    this.settle();
  }

  status(day: number): DailyStatus {
    const result = this.save.results[day];
    if (result) return { state: 'done', result };
    const hits = this.strokes(day).length;
    return hits > 0 ? { state: 'going', hits } : { state: 'new' };
  }

  stats(today: number): DailyStats {
    return dailyStats(this.save.results, today);
  }

  /** The hits taken on `day` so far. */
  strokes(day: number): readonly SolutionStroke[] {
    return this.save.attempt?.day === day ? this.save.attempt.strokes : [];
  }

  /** A hit was struck: it counts from now on, whatever happens to the page. */
  struck(day: number, game: Game): void {
    if (this.save.results[day]) return;
    this.save.attempt = { day, strokes: game.strokesSoFar.map(strokeOf) };
    this.write();
  }

  /** The game is over (the first finish is the one that counts). */
  finished(day: number, game: Game): void {
    if (this.save.results[day]) return;
    this.save.results[day] = resultOf(game);
    this.write();
  }

  /** The page was closed during the last hit: work out how it went. */
  private settle(): void {
    const a = this.save.attempt;
    if (!a || this.save.results[a.day]) return;
    try {
      const g = new Game();
      resumeGame(g, dailySetup(a.day), a.strokes);
      if (g.phase === 'over') this.finished(a.day, g);
    } catch {
      this.save.attempt = null;
    }
  }

  private write(): void {
    if (!this.persist) return;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(this.save));
    } catch {
      // Storage blocked: this session only.
    }
  }
}
