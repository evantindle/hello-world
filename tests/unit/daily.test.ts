import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHYSICS_VERSION } from '../../src/config';
import {
  DAILY_BALLS,
  DailyBook,
  dailySetup,
  dailyStats,
  dayLabel,
  dayNumber,
  houseScore,
  resultOf,
  resultText,
  resumeGame,
  untilNext,
  type DailyResult,
} from '../../src/game/daily';
import { DAILY_TABLES } from '../../src/game/daily-tables';
import { Game, type GameSetup } from '../../src/game/game';
import { playStroke, runUntil, strokeOf, type SolutionStroke } from '../../src/game/levels/solution';
import { hashBoard, StateHash } from '../../src/game/serialize';
import { decodeShot, encodeShot, sharedFromRecord } from '../../src/game/share';
import { buildGeom, validateTable } from '../../src/geom/table';
import { ball } from './helpers';

const hit = (dial: number, ex = 0, ey = 0): SolutionStroke => ({ edits: [], dial, ex, ey });
const HITS = [hit(900), hit(500, 0.5), hit(700, 0, -0.5)];

function play(setup: GameSetup, strokes: readonly SolutionStroke[]): Game {
  const g = new Game();
  g.load(setup);
  runUntil(g, () => g.phase === 'plan');
  for (const s of strokes) if (g.phase === 'plan') playStroke(g, s);
  return g;
}

/** The cue rolls straight into the right-hand pocket every time, sinking a ball on the way if there is one. */
function straightInto(balls: [number, number][]): GameSetup {
  const s = dailySetup(1);
  return {
    ...s,
    rules: { ...s.rules, angles: { kind: 'sequence', deg: [315] } },
    table: undefined,
    tray: [],
    balls: [ball(0, 860, 140), ...balls.map(([x, y], i) => ball(i + 1, x, y))],
  };
}

describe('the calendar', () => {
  it('counts days by the player’s own midnight, starting at 1', () => {
    expect(dayNumber(new Date(2026, 11, 28, 0, 0))).toBe(1);
    expect(dayNumber(new Date(2026, 11, 28, 23, 59))).toBe(1);
    expect(dayNumber(new Date(2026, 11, 29, 0, 0))).toBe(2);
    expect(dayNumber(new Date(2027, 11, 28, 12))).toBe(366);
    expect(dayNumber(new Date(2020, 0, 1))).toBe(1);
  });

  it('names the day, and counts down to the next', () => {
    expect(dayLabel(1)).toBe('MON 28 DEC');
    expect(dayLabel(5)).toBe('FRI 1 JAN');
    expect(untilNext(new Date(2026, 11, 28, 23, 59, 0))).toBe(60_000);
  });
});

describe('the tables', () => {
  it('are whole weeks of different tables, each with a score to beat', () => {
    expect(DAILY_TABLES.length).toBeGreaterThanOrEqual(364);
    expect(DAILY_TABLES.length % 7).toBe(0);
    expect(new Set(DAILY_TABLES.map(([seed]) => seed)).size).toBe(DAILY_TABLES.length);
    for (const [, house] of DAILY_TABLES) {
      expect(house).toBeGreaterThanOrEqual(5);
      expect(house).toBeLessThan(DAILY_BALLS);
    }
    // Round again after the last one.
    expect(dailySetup(DAILY_TABLES.length + 1).seed).toBe(dailySetup(1).seed);
  });

  it('are still the ones that were vetted (if not, run `npm run daily` and update this)', () => {
    const h = new StateHash().num(PHYSICS_VERSION);
    for (let n = 1; n <= DAILY_TABLES.length; n++) {
      const { table, balls, tray, rules } = dailySetup(n);
      expect(validateTable(table!, buildGeom(table!)).ok).toBe(true);
      expect(balls!.filter((b) => b.kind === 'object')).toHaveLength(DAILY_BALLS);
      h.num(hashBoard(table!, balls!)).str(JSON.stringify([tray, rules.angles]));
    }
    expect(h.value).toBe(1782511095);
  });
});

describe('a daily game', () => {
  it('is three hits at the same angles for everyone, then it is over for good', () => {
    const a = play(dailySetup(1), HITS);
    const b = play(dailySetup(1), HITS);
    expect(a.phase).toBe('over');
    expect(a.shots).toBe(3);
    expect(a.history.map((r) => r.postHash)).toEqual(b.history.map((r) => r.postHash));
    expect(a.history.map((r) => r.aim)).toEqual(b.history.map((r) => r.aim));
    // Free Play's best is not touched.
    expect(a.lastOver).toMatchObject({ isBest: false, best: null, tally: a.tally });
    a.restart();
    expect(a.phase).toBe('over');
  });

  it('shows where the cue points next', () => {
    const g = play(dailySetup(1), []);
    const next = g.nextAngle;
    playStroke(g, hit(300));
    expect(g.aim).toBe(next);
  });

  it('takes a ball back for a scratch, and never goes below nothing', () => {
    const g = play(straightInto([[200, 250]]), [hit(600), hit(0)]);
    expect(g.history[0]!.log.scratch).not.toBeNull();
    expect(g.tally).toBe(0);
    // One ball in, then the cue ball after it: one, less one.
    const [near, far] = [
      [930, 70],
      [200, 250],
    ] as [number, number][];
    const h = play(straightInto([near!, far!]), [hit(600, 0, -0.9)]);
    expect([h.sunk, h.penalties, h.tally]).toEqual([1, 1, 0]);
  });

  it('ends early on a cleared table', () => {
    const g = play(straightInto([[930, 70]]), [hit(600)]);
    expect(g.phase).toBe('over');
    expect(g.shots).toBe(1);
  });

  it('flips the table if nothing went in', () => {
    const g = play(straightInto([[200, 250]]), [hit(0), hit(0), hit(0)]);
    expect(g.phase).toBe('over');
    expect(g.lastOver!.result).toBe('fail');
  });

  it('picks up exactly where it was left, in silence', () => {
    const a = play(dailySetup(2), HITS.slice(0, 2));
    const b = new Game();
    const heard: string[] = [];
    b.events.on('phase', ({ to }) => heard.push(to));
    b.events.on('newGame', () => heard.push('newGame'));
    resumeGame(b, dailySetup(2), a.strokesSoFar.map(strokeOf));
    expect(heard).toEqual(['newGame']);
    expect(b.phase).toBe('plan');
    expect(b.shots).toBe(2);
    expect(b.aim).toBe(a.aim);
    expect(hashBoard(b.table, b.balls)).toBe(hashBoard(a.table, a.balls));
  });

  it('can share a shot as a link', async () => {
    const g = play(dailySetup(7), [hit(800)]);
    const shot = sharedFromRecord(g.history[0]!, 'daily', g.tableName);
    expect(await decodeShot(await encodeShot(shot))).toEqual(shot);
  });
});

describe('results', () => {
  const r = (score: number, hits: [number, boolean][] = []): DailyResult => ({
    score,
    style: 0,
    hits: hits.map(([sunk, scratch]) => ({ sunk, scratch })),
  });

  it('share as text that gives nothing away', () => {
    const house = houseScore(1);
    expect(
      resultText(
        1,
        r(3, [
          [3, false],
          [0, false],
          [1, true],
        ]),
      ),
    ).toBe('Bendy Billiards #1 · 3/10\n🎱🎱🎱\n💨\n🎱🕳️');
    expect(resultText(1, r(house))).toContain('tied the house');
    expect(resultText(1, r(10))).toContain('beat the house');
  });

  it('add up to stats and streaks', () => {
    const days = { 1: r(2), 2: r(4), 3: r(0), 5: r(6), 6: r(4) };
    expect(dailyStats(days, 6)).toMatchObject({ played: 5, average: 3.2, streak: 2, bestStreak: 3 });
    expect(dailyStats(days, 7).streak).toBe(2);
    expect(dailyStats(days, 8).streak).toBe(0);
    expect(dailyStats(days, 6).spread).toEqual([1, 0, 1, 0, 2, 0, 1, 0, 0, 0, 0]);
    expect(dailyStats({}, 1)).toMatchObject({ played: 0, average: 0, streak: 0, bestStreak: 0 });
  });
});

describe('the save', () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => (store[k] = v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('counts every hit from the moment it is struck', () => {
    const book = new DailyBook();
    expect(book.status(3).state).toBe('new');
    const g = play(dailySetup(3), []);
    g.events.on('strike', () => book.struck(3, g));
    playStroke(g, HITS[0]!);
    expect(new DailyBook().status(3)).toEqual({ state: 'going', hits: 1 });
    expect(new DailyBook().strokes(3)).toEqual([HITS[0]]);
    // Another day starts afresh.
    expect(new DailyBook().status(4).state).toBe('new');
  });

  it('works out a last hit that was never watched, and keeps the first result', () => {
    const book = new DailyBook();
    const g = play(dailySetup(3), HITS.slice(0, 2));
    g.events.on('strike', () => book.struck(3, g));
    g.setDial(HITS[2]!.dial / 1000);
    g.setEnglish(HITS[2]!.ex, HITS[2]!.ey);
    g.shoot();
    runUntil(g, () => g.phase === 'sim');
    // The page is closed here, and opened again.
    const later = new DailyBook();
    const full = play(dailySetup(3), HITS);
    expect(later.status(3)).toEqual({ state: 'done', result: resultOf(full) });
    later.finished(3, play(dailySetup(3), [hit(0), hit(0), hit(0)]));
    expect(new DailyBook().status(3)).toEqual({ state: 'done', result: resultOf(full) });
  });

  it('knows what another tab has played', () => {
    const here = new DailyBook();
    const there = new DailyBook();
    there.finished(1, play(dailySetup(1), HITS));
    expect(here.status(1).state).toBe('new');
    here.refresh();
    expect(here.status(1).state).toBe('done');
    here.finished(2, play(dailySetup(2), HITS));
    expect(new DailyBook().stats(2).played).toBe(2);
  });

  it('shrugs off a broken save, and keeps nothing when told not to', () => {
    for (const bad of ['{', 'null', '{"attempt":{"day":1,"strokes":[{}]},"results":{"1":{"score":99}}}']) {
      store = { 'bendy-billiards.daily': bad };
      expect(new DailyBook().status(1).state).toBe('new');
    }
    store = {};
    const book = new DailyBook(false);
    book.finished(1, play(dailySetup(1), HITS));
    expect(book.status(1).state).toBe('done');
    expect(store).toEqual({});
  });
});
