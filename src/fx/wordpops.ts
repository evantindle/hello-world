import { COLORS } from '../config';
import { backOut } from '../core/easing';
import { burstPath, halftone, press, stamp, type Stamp } from '../render/comic';

export interface Pop {
  text: string;
  x: number;
  y: number;
  t: number;
  life: number;
  rot: number;
  size: number;
  color: string;
  rise: number;
}

export interface PopOptions {
  size?: number;
  color?: string;
  life?: number;
  rot?: number;
  rise?: number;
  /** Ignore the rate limit (for important words). */
  force?: boolean;
}

export const POP_FONT = '"Bangers", "Luckiest Guy", Impact, "Arial Black", sans-serif';

/** Words this big and up burst out of a jagged balloon. */
const BURST_SIZE = 36;

/** The balloon behind a word: something its own colour stands out against. */
const BALLOONS: Record<string, string> = {
  '#fff3b0': '#ff4d6d',
  '#ffe45c': '#ff5d8f',
  '#ff8fd0': '#ffe45c',
  '#9ff0ff': '#8e44ec',
  '#b8ff8a': '#3a86ff',
  '#ff8fa3': '#fff8e7',
  '#ff8a1f': '#ffe45c',
  '#a0ecff': '#3a86ff',
};

/** A word, lettered: every other letter stepping up, thick ink, a hard shadow, maybe a balloon. */
function wordStamp(text: string, size: number, color: string): Stamp {
  size = Math.round(size);
  const wide = text.length * size * 0.52;
  const burst = size >= BURST_SIZE && text.length <= 12;
  const w = burst ? wide * 1.4 + size * 1.9 : wide * 1.25 + size * 1.4;
  const h = size * (burst ? 3 : 2);
  return stamp(`word|${text}|${size}|${color}`, w, h, (c) => {
    if (burst) {
      const rx = w / 2 - 7;
      const ry = h / 2 - 7;
      const seed = text.length * 7 + size;
      const n = 11 + Math.min(5, text.length >> 1);
      const back = BALLOONS[color] ?? '#ff5d8f';
      c.save();
      c.translate(4, 5);
      burstPath(c, rx, ry, n, 0.3, seed);
      c.fillStyle = COLORS.ink;
      c.fill();
      c.restore();
      burstPath(c, rx, ry, n, 0.3, seed);
      c.fillStyle = back;
      c.fill();
      // Dots creeping up from the bottom of the balloon.
      c.save();
      c.clip();
      c.fillStyle = halftone(c, 'rgba(28,18,51,0.28)', 8, 2.3);
      c.fillRect(-rx, ry * 0.1, 2 * rx, ry);
      c.restore();
      c.lineWidth = 5;
      c.strokeStyle = COLORS.ink;
      c.stroke();
    }
    c.font = `${size}px ${POP_FONT}`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.transform(1, -0.07, -0.1, 1, 0, 0);
    const letters = [...text];
    const widths = letters.map((ch) => c.measureText(ch).width + size * 0.03);
    const total = widths.reduce((a, b) => a + b, 0);
    const each = (draw: (ch: string, x: number, y: number) => void) => {
      let x = -total / 2;
      letters.forEach((ch, i) => {
        draw(ch, x, (i % 2 ? -1 : 1) * size * 0.045);
        x += widths[i]!;
      });
    };
    c.strokeStyle = COLORS.ink;
    c.fillStyle = COLORS.ink;
    c.lineWidth = size * 0.24;
    each((ch, x, y) => c.strokeText(ch, x + size * 0.07, y + size * 0.1));
    each((ch, x, y) => c.strokeText(ch, x, y));
    c.fillStyle = color;
    each((ch, x, y) => c.fillText(ch, x, y));
  });
}

/** Comic-book onomatopoeia that pop, hang, and snap shut. Rate limited so they stay funny. */
export class WordPops {
  readonly list: Pop[] = [];
  max = 9;
  private cooldown = 0;

  add(text: string, x: number, y: number, rand: () => number, o: PopOptions = {}): boolean {
    if (!o.force && (this.cooldown > 0 || this.list.length >= this.max)) return false;
    if (this.list.length >= this.max) this.list.shift();
    this.cooldown = 0.09;
    this.list.push({
      text,
      x,
      y,
      t: 0,
      life: o.life ?? 0.95,
      rot: o.rot ?? (rand() - 0.5) * 0.45,
      size: o.size ?? 34,
      color: o.color ?? '#ffe45c',
      rise: o.rise ?? 36,
    });
    return true;
  }

  clear(): void {
    this.list.length = 0;
  }

  update(dt: number): void {
    this.cooldown -= dt;
    const l = this.list;
    let w = 0;
    for (const p of l) {
      p.t += dt;
      if (p.t < p.life) l[w++] = p;
    }
    l.length = w;
  }

  draw(ctx: CanvasRenderingContext2D, upright: number): void {
    for (const p of this.list) {
      // Slams in past full size, sits there jittering like a flip book, then snaps shut.
      const left = p.life - p.t;
      const scale = p.t < 0.14 ? 0.55 + 0.45 * backOut(p.t / 0.14) : left < 0.12 ? left / 0.12 : 1;
      if (scale <= 0.02) continue;
      const beat = Math.floor(p.t * 12);
      ctx.save();
      ctx.translate(p.x, p.y - p.rise * Math.min(1, (p.t / p.life) * 1.4));
      ctx.rotate(upright + p.rot + (beat % 2 ? 0.02 : -0.02));
      press(ctx, wordStamp(p.text, p.size, p.color), scale);
      ctx.restore();
    }
  }
}
