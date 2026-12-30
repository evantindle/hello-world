import { COLORS, TABLE_H, TABLE_W } from '../config';
import { TAU } from '../core/vec';
import type { Fx } from '../fx/fx';
import type { Game } from '../game/game';
import type { Camera } from './camera';
import { clearStamps, focusLines, impactStamp, press, puffStamp, setSharpness } from './comic';
import { drawBalls, drawBallShadows, drawBallTrails, star } from './draw_balls';
import { drawCue, drawGuide, drawSpeedLines } from './draw_cue';
import { drawEditOver, drawEditUnder } from './draw_edit';
import { applyFlip, drawFlyingBalls, drawUnderside, FLIP_T, flipPose } from './draw_flip';
import { drawFloorParts } from './draw_floor';
import { PreviewView } from './draw_preview';
import { drawPartShadows, drawRaisedParts } from './draw_parts';
import { TableLayer } from './table_layer';
import { buildVisual, drawHandles, drawPockets, drawTableBody, type HandleView } from './draw_table';

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  private readonly previewView = new PreviewView();
  private readonly table = new TableLayer();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly game: Game,
    private readonly fx: Fx,
    private readonly cam: Camera,
    private readonly view: () => HandleView,
  ) {
    // Transparent canvas: the backdrop (sunburst, glow, vignette) is plain CSS behind it.
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    // Words lettered before the comic font arrived get lettered again.
    void document.fonts?.ready.then(clearStamps);
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.cam.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * this.cam.dpr));
    const h = Math.max(1, Math.round(rect.height * this.cam.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    setSharpness(this.cam.homeScale);
  }

  /**
   * Draws a frame. The physics runs in fixed steps that rarely line up with the screen's, so moving
   * balls are drawn part-way along their latest step: smooth at 60 and 120 Hz, and in slow motion.
   */
  draw(): void {
    const { game } = this;
    const k = game.stepBlend;
    if (k === null) {
      this.paint();
      return;
    }
    const { balls, stepFrom } = game;
    const real = balls.map((b) => [b.x, b.y] as const);
    balls.forEach((b, i) => {
      const dx = b.x - stepFrom[2 * i]!;
      const dy = b.y - stepFrom[2 * i + 1]!;
      // A leap is a portal or a black hole, not a roll.
      if (Math.abs(dx) + Math.abs(dy) > 60) return;
      b.x -= dx * (1 - k);
      b.y -= dy * (1 - k);
    });
    this.paint();
    balls.forEach((b, i) => ([b.x, b.y] = real[i]!));
  }

  private paint(): void {
    const { ctx, game, fx, cam } = this;
    ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
    ctx.clearRect(0, 0, cam.cssW, cam.cssH);
    const vt = buildVisual(game.table, fx.jelly);
    if (fx.flip) {
      this.drawFlip(vt);
      return;
    }
    cam.apply(ctx);
    this.table.draw(ctx, game, fx, vt, cam);
    drawPockets(ctx, game, fx);
    drawFloorParts(ctx, game, fx, cam, vt);
    const view = this.view();
    drawEditUnder(ctx, game, fx, view);
    // Free Play and the Toy Box show the whole chain; elsewhere, the one honest guide line.
    const chain = game.rules.preview === 'chain';
    const preview = game.preview;
    const guide = game.phase === 'plan' && !chain ? game.guide() : undefined;
    this.previewView.sync(preview, fx.time);
    if (chain) this.previewView.drawUnder(ctx, game, fx);
    else drawGuide(ctx, game, fx, cam, 'under', guide);
    drawPartShadows(ctx, game, cam);
    drawBallShadows(ctx, game, fx, cam);
    drawBallTrails(ctx, game, fx);
    drawRaisedParts(ctx, game, fx, cam);
    drawBalls(ctx, game, fx, cam);
    if (chain) this.previewView.drawOver(ctx, game, fx, cam);
    else drawGuide(ctx, game, fx, cam, 'over', guide);
    drawSpeedLines(ctx, fx);
    drawCue(ctx, game, fx, cam);
    drawHandles(ctx, game, fx, vt, view, cam);
    drawEditOver(ctx, game, fx, cam, view);
    drawParticles(ctx, fx, cam.upright);
    fx.pops.draw(ctx, cam.upright);
    this.drawScreenFx();
  }

  /** A lost level: the table flips over and falls away; the balls tumble past it. */
  private drawFlip(vt: ReturnType<typeof buildVisual>): void {
    const { ctx, game, fx, cam } = this;
    const pose = flipPose(fx.flip!.t);
    if (fx.flip!.t < FLIP_T + 0.6) {
      applyFlip(ctx, cam, game, pose);
      if (pose.sy < 0) drawUnderside(ctx, vt);
      else {
        drawTableBody(ctx, game, fx, vt, cam);
        drawPockets(ctx, game, fx);
        drawFloorParts(ctx, game, fx, cam, vt);
        drawPartShadows(ctx, game, cam);
        drawRaisedParts(ctx, game, fx, cam);
      }
    }
    cam.apply(ctx);
    drawFlyingBalls(ctx, game, fx, cam);
    drawParticles(ctx, fx, cam.upright);
    fx.pops.draw(ctx, cam.upright);
    this.drawScreenFx();
  }

  private drawScreenFx(): void {
    const { ctx, fx, cam } = this;
    ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
    const w = cam.cssW;
    const h = cam.cssH;
    if (!fx.calm && (fx.vignette > 0.01 || fx.focus)) {
      // Focus lines: on the last ball in slow motion, or for a moment after a big hit. Drawn on
      // "twos" (12 pictures a second), like a cartoon.
      const at = fx.focus ?? fx.focusOn ?? { x: TABLE_W / 2, y: TABLE_H / 2 };
      const s = cam.worldToScreen(at.x, at.y);
      const k = fx.focus ? 1 - fx.focus.t / fx.focus.dur : fx.vignette;
      const clear = Math.min(w, h) * (0.95 - 0.5 * k);
      focusLines(ctx, w, h, s.x, s.y, clear, Math.floor(fx.realTime * 12) % 24, fx.focus?.color ?? COLORS.ink);
    }
    if (!fx.calm && fx.flash > 0.01) {
      ctx.fillStyle = `rgba(255,250,235,${fx.flash * 0.35})`;
      ctx.fillRect(0, 0, cam.cssW, cam.cssH);
    }
  }
}

function drawParticles(ctx: CanvasRenderingContext2D, fx: Fx, upright: number): void {
  for (const p of fx.particles.list) {
    const k = p.life / p.max; // 1 -> 0
    switch (p.kind) {
      case 'dust': {
        const s = (p.size / 13) * (1.5 - k * 0.6) * Math.min(1, k * 3);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.x + upright);
        press(ctx, puffStamp(p.color), s);
        ctx.restore();
        break;
      }
      case 'impact': {
        // Two drawings: the flash, then a bigger one turned a little.
        const late = k < 0.5;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot + (late ? 0.35 : 0));
        press(ctx, impactStamp(p.color, late ? 1 : 0), (p.size / 208) * (late ? 1.15 : 0.9));
        ctx.restore();
        break;
      }
      case 'spark': {
        // A flying wedge with an ink edge.
        const l = 0.02 + 0.03 * k;
        const n = 3.4 * Math.min(1, k * 1.6);
        const v = Math.hypot(p.vx, p.vy) || 1;
        const sx = (-p.vy / v) * n;
        const sy = (p.vx / v) * n;
        ctx.beginPath();
        ctx.moveTo(p.x + sx, p.y + sy);
        ctx.lineTo(p.x - p.vx * l, p.y - p.vy * l);
        ctx.lineTo(p.x - sx, p.y - sy);
        ctx.closePath();
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.ink;
        ctx.stroke();
        ctx.fillStyle = p.color;
        ctx.fill();
        break;
      }
      case 'confetti': {
        ctx.globalAlpha = Math.min(1, k * 3);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(Math.cos(p.rot * 1.7), 1);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        ctx.restore();
        break;
      }
      case 'star': {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot + upright);
        star(ctx, 0, 0, p.size * (0.6 + 0.4 * k), p.color);
        ctx.restore();
        break;
      }
      case 'sweat':
      case 'drool': {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.vy, p.vx) - Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, p.size * 1.8);
        ctx.quadraticCurveTo(p.size, 0, 0, -p.size * 0.2);
        ctx.quadraticCurveTo(-p.size, 0, 0, p.size * 1.8);
        ctx.arc(0, 0, p.size, 0, TAU);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = COLORS.ink;
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'ring': {
        const e = 1 - k;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.25 + 0.75 * (1 - (1 - e) * (1 - e))), 0, TAU);
        ctx.lineWidth = 8 * k + 4 * Math.min(1, k * 3);
        ctx.strokeStyle = COLORS.ink;
        ctx.stroke();
        ctx.lineWidth = 8 * k;
        ctx.strokeStyle = p.color;
        ctx.stroke();
        break;
      }
      case 'shard': {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.6, p.size * 0.5);
        ctx.lineTo(-p.size * 0.5, p.size * 0.3);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = COLORS.ink;
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'yolk': {
        ctx.globalAlpha = Math.min(1, k * 3);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.2 - 0.2 * k), 0, TAU);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = COLORS.ink;
        ctx.stroke();
        break;
      }
      case 'feather': {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot + Math.sin(p.life * 6) * 0.6);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.35, 0, 0, TAU);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = COLORS.ink;
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'blip': {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.5, p.size * k), 0, TAU);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS.ink;
        ctx.stroke();
        break;
      }
      case 'ember': {
        ctx.globalAlpha = Math.min(1, k * 1.6);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fillStyle = p.color;
        ctx.fill();
        break;
      }
    }
  }
  ctx.globalAlpha = 1;
}
