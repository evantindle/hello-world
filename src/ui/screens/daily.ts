import {
  DAILY_BALLS,
  DAILY_HITS,
  dayLabel,
  houseScore,
  untilNext,
  type DailyResult,
  type DailyStats,
  type DailyStatus,
} from '../../game/daily';
import { button, el, escapeHtml } from '../dom';
import { TABLE_FLIP, watchButton } from './cards';

/** Where the player stands with one day's table, and overall. */
export interface DailyView {
  day: number;
  status: DailyStatus;
  stats: DailyStats;
}

/** A time left, as h:mm:ss. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** The home screen's line about today. */
export function dailyLine({ day, status, stats }: DailyView): string {
  const streak = stats.streak > 1 ? ` ${stats.streak} days in a row!` : '';
  if (status.state === 'done')
    return `Today: ${status.result.score}/${DAILY_BALLS}.${streak} Next table in ${clockText(untilNext())}`;
  if (status.state === 'going')
    return `#${day}: ${DAILY_HITS - status.hits} of your ${DAILY_HITS} hits to go!`;
  return `#${day}: a new table every day. Three hits, one try. How many can you sink?${streak}`;
}

/** Before the Daily: the day, the table and the rules. */
export function dailyIntroCard(
  { day }: DailyView,
  table: string,
  hooks: { play: () => void; home: () => void },
): HTMLElement {
  const card = el('div', 'over-card intro-card');
  card.innerHTML = `
    <div class="intro-kicker">${dayLabel(day)}</div>
    <h2 class="intro-name">THE DAILY #${day}</h2>
    <div class="intro-teach">${escapeHtml(table)}</div>
    <div><div class="intro-goal">SINK ALL YOU CAN</div></div>
    <div class="intro-limits"><span><b>${DAILY_HITS}</b> hits</span><span><b>${DAILY_BALLS}</b> balls</span><span><b>1</b> try</span></div>
    <p class="intro-blurb">Everyone gets this table and these spins. The arrow up top shows where the cue points next, and a scratch costs a ball.</p>`;
  const row = el('div', 'card-btns');
  row.append(
    button('btn back', 'HOME', 'Home', hooks.home),
    button('btn big play', 'PLAY!', 'Play', hooks.play),
  );
  card.append(row);
  return card;
}

/** After the Daily: the score against the house, each hit, how the days are going, and SHARE. */
export function dailyCard(
  { day, stats }: DailyView,
  result: DailyResult,
  hooks: {
    home: () => void;
    share: () => void;
    watch: (() => void) | null;
    shareShot: (() => void) | null;
  },
): HTMLElement {
  const { score } = result;
  const house = houseScore(day);
  const card = el('div', 'over-card daily-card');
  const verdict =
    score === DAILY_BALLS
      ? 'A PERFECT TEN!'
      : score > house
        ? 'YOU BEAT THE HOUSE!'
        : score === house
          ? 'LEVEL WITH THE HOUSE'
          : score === 0
            ? TABLE_FLIP
            : `THE HOUSE GOT ${house}`;
  const hits = result.hits
    .map((h, i) => {
      const said = `Hit ${i + 1}: ${h.sunk} sunk${h.scratch ? ', and a scratch' : ''}`;
      const balls = h.sunk > 0 ? '<i class="on"></i>'.repeat(h.sunk) : '<i></i>';
      return `<span class="dc-hit" role="img" aria-label="${said}">${balls}${h.scratch ? '<b>-1</b>' : ''}</span>`;
    })
    .join('');
  const most = Math.max(1, ...stats.spread);
  const bars = stats.spread
    .map(
      (n, s) =>
        `<li${s === score ? ' class="now"' : ''} aria-label="${s} sunk: ${n} ${n === 1 ? 'day' : 'days'}"><i style="height:${Math.round((n / most) * 100)}%"></i><span>${s}</span></li>`,
    )
    .join('');
  const stat = (n: string | number, label: string) => `<div><b>${n}</b><span>${label}</span></div>`;
  card.innerHTML = `
    <div class="over-kicker">THE DAILY #${day}</div>
    <div class="over-score"><span class="big">${score}</span><span class="unit">/ ${DAILY_BALLS}</span></div>
    <div class="over-rank${score === 0 ? ' flipped' : ''}">${verdict}</div>
    ${score > 0 && score < house ? '' : `<div class="dc-house">The house got ${house}</div>`}
    <div class="dc-hits">${hits}</div>
    ${result.style > 0 ? `<div class="over-style">STYLE ${result.style.toLocaleString('en-US')}</div>` : ''}
    <div class="dc-stats">${stat(stats.played, 'played')}${stat(stats.average.toFixed(1), 'average')}${stat(stats.streak, 'streak')}${stat(stats.bestStreak, 'best streak')}</div>
    <ol class="dc-spread" aria-label="Your scores">${bars}</ol>
    <div class="dc-next">Next table in <b class="daily-clock">${clockText(untilNext())}</b></div>`;
  const row = el('div', 'card-btns');
  row.append(
    button('btn back', 'HOME', 'Home', hooks.home),
    button('btn big play', 'SHARE', 'Share your score', hooks.share),
  );
  card.append(row);
  const links = el('div', 'dc-links');
  if (hooks.watch) links.append(watchButton(hooks.watch));
  if (hooks.shareShot)
    links.append(button('watch-link', 'send that shot', 'Send a link to that shot', hooks.shareShot));
  card.append(links);
  return card;
}
