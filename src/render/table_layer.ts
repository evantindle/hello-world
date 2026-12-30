import { RAIL_W } from '../config';
import type { Fx } from '../fx/fx';
import { Jelly } from '../fx/jelly';
import type { Game } from '../game/game';
import type { TableGeom } from '../geom/table';
import type { Camera } from './camera';
import { buildVisual, drawFeltShade, drawTableShadow, drawTableTop, type VisualTable } from './draw_table';

/** A table that does not wobble. */
const STILL = new Jelly();

/** World units the rail and its shadow reach out past the table's outline. */
const REACH = RAIL_W + 52;

/** Frames a table must hold its shape before it is worth keeping a picture of it. */
const SETTLE = 3;

/**
 * The table, kept as pictures while nothing about it changes. Painting it from scratch is most of
 * the work in a frame, and nearly always it looks exactly as it did the frame before. The pictures
 * are drawn with the camera at rest, so they land pixel for pixel; under zoom and
 * shake they are moved about whole.
 *
 * While the rails wobble (every bank shot) the table is painted live, but the shading on the
 * felt, by far the slowest part, still comes from a picture.
 */
export class TableLayer {
  private readonly shade = new Picture();
  private readonly whole = new Picture();
  private geom: TableGeom | null = null;
  private view = '';
  private still = 0;

  draw(ctx: CanvasRenderingContext2D, game: Game, fx: Fx, vt: VisualTable, cam: Camera): void {
    const view = cam.homeKey;
    if (game.geom !== this.geom || view !== this.view) {
      this.geom = game.geom;
      this.view = view;
      this.still = 0;
      this.shade.ready = this.whole.ready = false;
    }
    // The shape at rest, however much it wobbles just now.
    const rest = buildVisual(game.table, STILL);
    const calm = !fx.jelly.active && fx.ripples.length === 0;
    if (this.still < SETTLE) this.still++;
    else if (!this.shade.ready) {
      this.shade.paint(cam, rest, 2, (c) => drawFeltShade(c, rest, cam));
    } else if (calm && !this.whole.ready) {
      this.whole.paint(cam, rest, REACH, (c) => {
        drawTableShadow(c, rest, cam);
        drawTableTop(c, game, fx, rest, cam, () => drawFeltShade(c, rest, cam));
      });
    }
    if (calm && this.whole.ready) {
      this.whole.show(ctx, cam);
      return;
    }
    drawTableShadow(ctx, vt, cam);
    drawTableTop(ctx, game, fx, vt, cam, () => {
      if (this.shade.ready) this.shade.show(ctx, cam);
      else drawFeltShade(ctx, vt, cam, true);
    });
  }
}

/** One picture of (part of) the table, painted with the camera at rest, as big as it needs to be. */
class Picture {
  ready = false;
  private canvas: HTMLCanvasElement | null = null;
  /** Where its top left corner goes on the screen, in canvas px. */
  private x = 0;
  private y = 0;

  /** Paints the table's outline and everything within `reach` of it. */
  paint(cam: Camera, vt: VisualTable, reach: number, draw: (c: CanvasRenderingContext2D) => void): void {
    const canvas = (this.canvas ??= document.createElement('canvas'));
    const c = canvas.getContext('2d');
    if (!c) return;
    cam.applyHome(c);
    const m = c.getTransform();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of [...vt.pts, ...vt.ctrl]) {
      const x = m.a * p.x + m.c * p.y + m.e;
      const y = m.b * p.x + m.d * p.y + m.f;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const pad = reach * cam.homeScale;
    this.x = Math.floor(x0 - pad);
    this.y = Math.floor(y0 - pad);
    const w = Math.max(1, Math.ceil(x1 + pad) - this.x);
    const h = Math.max(1, Math.ceil(y1 + pad) - this.y);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(m.a, m.b, m.c, m.d, m.e - this.x, m.f - this.y);
    draw(c);
    this.ready = true;
  }

  show(ctx: CanvasRenderingContext2D, cam: Camera): void {
    ctx.save();
    if (cam.atHome) ctx.setTransform(1, 0, 0, 1, 0, 0);
    else {
      cam.apply(ctx);
      ctx.transform(...cam.homeInverse());
    }
    ctx.drawImage(this.canvas!, this.x, this.y);
    ctx.restore();
  }
}
