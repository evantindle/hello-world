import { COLORS } from '../config';
import { TAU } from '../core/vec';

/**
 * The comic book's ink and dots: halftone screens, jagged bursts, and a cache of little pictures.
 * Anything fiddly is drawn once and stamped from then on: phones paint a stamp far faster than
 * outlined text or a clipped pattern.
 */

export interface Stamp {
  img: HTMLCanvasElement;
  /** Size in world units (the picture is centred on where it is stamped). */
  w: number;
  h: number;
}

/** How sharp stamps are, in pixels per world unit: the table's scale at rest, set on resize. */
let sharp = 2;
const stamps = new Map<string, Stamp>();
const screens = new Map<string, CanvasPattern>();
const MAX_STAMPS = 90;

export function setSharpness(scale: number): void {
  if (Math.abs(scale - sharp) < 1e-3) return;
  sharp = scale;
  stamps.clear();
  screens.clear();
}

export function clearStamps(): void {
  stamps.clear();
}

/** The picture called `key`, drawn (centred on 0, 0) the first time it is needed. */
export function stamp(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): Stamp {
  const hit = stamps.get(key);
  if (hit) return hit;
  const img = document.createElement('canvas');
  img.width = Math.max(1, Math.ceil(w * sharp));
  img.height = Math.max(1, Math.ceil(h * sharp));
  const c = img.getContext('2d');
  if (c) {
    c.setTransform(sharp, 0, 0, sharp, img.width / 2, img.height / 2);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    draw(c);
  }
  // The oldest go first (a Map keeps the order things went in).
  if (stamps.size >= MAX_STAMPS) stamps.delete(stamps.keys().next().value!);
  const s: Stamp = { img, w: img.width / sharp, h: img.height / sharp };
  stamps.set(key, s);
  return s;
}

/** Stamps a picture centred on the context's origin. */
export function press(ctx: CanvasRenderingContext2D, s: Stamp, scale = 1): void {
  const w = s.w * scale;
  const h = s.h * scale;
  ctx.drawImage(s.img, -w / 2, -h / 2, w, h);
}

/** Ben-Day dots: a screen of round dots of radius `r` on a slanted grid, `gap` apart. */
export function halftone(
  ctx: CanvasRenderingContext2D,
  color: string,
  gap: number,
  r: number,
): CanvasPattern | string {
  const key = `${color}|${gap}|${r}`;
  const hit = screens.get(key);
  if (hit) return hit;
  const px = Math.max(4, Math.round(gap * sharp));
  const tile = document.createElement('canvas');
  tile.width = px;
  tile.height = px;
  const t = tile.getContext('2d');
  if (!t) return 'transparent';
  t.scale(px / gap, px / gap);
  t.beginPath();
  // One dot at each corner and one in the middle: a grid at 45 degrees, as printed.
  for (const [x, y] of [
    [0, 0],
    [gap, 0],
    [0, gap],
    [gap, gap],
    [gap / 2, gap / 2],
  ] as const) {
    t.moveTo(x + r, y);
    t.arc(x, y, r, 0, TAU);
  }
  t.fillStyle = color;
  t.fill();
  const p = ctx.createPattern(tile, 'repeat');
  if (!p) return 'transparent';
  p.setTransform(new DOMMatrix([gap / px, 0, 0, gap / px, 0, 0]));
  screens.set(key, p);
  return p;
}

/** Always the same scatter for the same i: jagged shapes that hold still between frames. */
export const jag = (i: number): number => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A jagged explosion outline filling a rx by ry ellipse. */
export function burstPath(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  points: number,
  depth: number,
  seed = 0,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = ((i + (jag(seed + i) - 0.5) * 0.5) / (points * 2)) * TAU;
    const k = i % 2 ? 1 - depth * (0.75 + 0.5 * jag(seed + i + 50)) : 1 - 0.16 * jag(seed + i + 90);
    const x = Math.cos(a) * rx * k;
    const y = Math.sin(a) * ry * k;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** The flash where something got hit: a spiky star, white hot in the middle. */
export function impactStamp(color: string, variant: number): Stamp {
  return stamp(`impact|${color}|${variant}`, 230, 230, (c) => {
    burstPath(c, 104, 104, 11, 0.52, variant * 31);
    c.fillStyle = color;
    c.fill();
    c.lineWidth = 7;
    c.strokeStyle = COLORS.ink;
    c.stroke();
    burstPath(c, 62, 62, 9, 0.45, variant * 17 + 5);
    c.fillStyle = '#ffffff';
    c.fill();
  });
}

/** A cartoon puff of dust: three lobes with an ink edge. */
export function puffStamp(color: string): Stamp {
  return stamp(`puff|${color}`, 48, 48, (c) => {
    const lobes = [
      [-8, 3, 10],
      [7, 5, 9],
      [0, -6, 11],
    ] as const;
    for (const grow of [2.4, 0]) {
      c.beginPath();
      for (const [x, y, r] of lobes) {
        c.moveTo(x + r + grow, y);
        c.arc(x, y, r + grow, 0, TAU);
      }
      c.fillStyle = grow ? COLORS.ink : color;
      c.fill();
    }
  });
}

/**
 * Focus lines: ink wedges rushing in from the edges of the screen toward (x, y), leaving `clear`
 * px around it alone. `frame` picks the drawing, so they flicker like a flip book.
 */
export function focusLines(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
  clear: number,
  frame: number,
  color: string,
): void {
  const far = w + h;
  const n = 46;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = ((i + jag(i + frame * 57)) / n) * TAU;
    const half = 0.008 + 0.022 * jag(i * 3 + frame * 91);
    const r = clear * (0.9 + 0.75 * jag(i * 7 + frame * 23));
    ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(a - half) * far, y + Math.sin(a - half) * far);
    ctx.lineTo(x + Math.cos(a + half) * far, y + Math.sin(a + half) * far);
    ctx.closePath();
  }
  ctx.fillStyle = color;
  ctx.fill();
}
