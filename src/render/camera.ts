import { TABLE_H, TABLE_W, VIEW_MARGIN } from '../config';
import { damp } from '../core/easing';
import type { Vec } from '../core/vec';

/** Lands exactly on the target once it is as good as there. */
const settle = (v: number, target: number, eps: number): number => (Math.abs(v - target) < eps ? target : v);

/**
 * Fits the play area to the canvas (rotating 90deg on portrait screens), handles device
 * pixel ratio, cinematic zoom, and screen shake.
 */
export class Camera {
  cssW = 1;
  cssH = 1;
  dpr = 1;
  rotated = false;
  private fitScale = 1;
  /** Cinematic zoom factor (1 = whole play area) and the world point it centres on. */
  zoom = 1;
  focusX = TABLE_W / 2;
  focusY = TABLE_H / 2;
  zoomTarget = 1;
  focusTargetX = TABLE_W / 2;
  focusTargetY = TABLE_H / 2;
  private trauma = 0;
  shakeX = 0;
  shakeY = 0;
  shakeRot = 0;
  /** Extra room reserved for HUD bars and the toy tray, in CSS px. */
  padTop = 0;
  padBottom = 0;
  padLeft = 0;
  padRight = 0;

  /** Drawing resolution, 0..1 of the usual: turned down on devices that cannot keep up. */
  quality = 1;

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    // Cap the backing store around 3.6 megapixels: huge high-DPI screens stay smooth, and the
    // cartoon art does not need more.
    const cap = Math.sqrt(3.6e6 / (this.cssW * this.cssH));
    this.dpr = Math.max(1, Math.min(2, dpr, cap) * this.quality);
    this.rotated = this.cssH > this.cssW * 1.15;
    const vw = TABLE_W + 2 * VIEW_MARGIN;
    const vh = TABLE_H + 2 * VIEW_MARGIN;
    const availH = Math.max(1, this.cssH - this.padTop - this.padBottom);
    const availW = Math.max(1, this.cssW - this.padLeft - this.padRight);
    const w = this.rotated ? vh : vw;
    const h = this.rotated ? vw : vh;
    this.fitScale = Math.min(availW / w, availH / h);
  }

  /** World units -> CSS px. */
  get scale(): number {
    return this.fitScale * this.zoom;
  }

  /** A screen-space direction (shadows fall down-right, confetti falls down) in world axes. */
  screenToWorldDir(x: number, y: number): Vec {
    return this.rotated ? { x: y, y: -x } : { x, y };
  }

  /** Angle to counter-rotate text and faces so they stay upright on screen. */
  get upright(): number {
    return this.rotated ? -Math.PI / 2 : 0;
  }

  private get centerY(): number {
    return this.padTop + (this.cssH - this.padTop - this.padBottom) / 2;
  }

  private get centerX(): number {
    return this.padLeft + (this.cssW - this.padLeft - this.padRight) / 2;
  }

  /** Scales every shake (turned down for players who prefer reduced motion). */
  shakeScale = 1;

  addShake(amount: number): void {
    this.trauma = Math.min(1.2, this.trauma + amount * this.shakeScale);
  }

  update(dt: number, rand: () => number): void {
    this.zoom = settle(damp(this.zoom, this.zoomTarget, 5, dt), this.zoomTarget, 4e-4);
    this.focusX = settle(damp(this.focusX, this.focusTargetX, 5, dt), this.focusTargetX, 0.1);
    this.focusY = settle(damp(this.focusY, this.focusTargetY, 5, dt), this.focusTargetY, 0.1);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma;
    const mag = 28 * s;
    this.shakeX = (rand() * 2 - 1) * mag;
    this.shakeY = (rand() * 2 - 1) * mag;
    this.shakeRot = (rand() * 2 - 1) * 0.02 * s;
  }

  /** Apply the world transform (including shake) to a context whose canvas is css*dpr sized. */
  apply(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.applyOn(ctx);
  }

  /** The world transform on top of whatever screen-space transform the context already has. */
  applyOn(ctx: CanvasRenderingContext2D): void {
    const s = this.scale;
    ctx.translate(this.centerX + this.shakeX, this.centerY + this.shakeY);
    if (this.rotated) ctx.rotate(Math.PI / 2);
    ctx.rotate(this.shakeRot);
    ctx.scale(s, s);
    ctx.translate(-this.focusX, -this.focusY);
  }

  /** At rest: no zoom, no shake, centred on the table. */
  get atHome(): boolean {
    return (
      this.zoom === 1 &&
      this.focusX === TABLE_W / 2 &&
      this.focusY === TABLE_H / 2 &&
      this.shakeX === 0 &&
      this.shakeY === 0 &&
      this.shakeRot === 0
    );
  }

  /** Changes whenever the view at rest does (a resize, new HUD bars). */
  get homeKey(): string {
    return [this.cssW, this.cssH, this.dpr, this.fitScale, this.centerX, this.centerY].join();
  }

  /** The world transform with the camera at rest. */
  applyHome(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.translate(this.centerX, this.centerY);
    if (this.rotated) ctx.rotate(Math.PI / 2);
    ctx.scale(this.fitScale, this.fitScale);
    ctx.translate(-TABLE_W / 2, -TABLE_H / 2);
  }

  /** Undoes applyHome: canvas px with the camera at rest -> world units, as a 2D matrix. */
  homeInverse(): [number, number, number, number, number, number] {
    const k = 1 / (this.fitScale * this.dpr);
    const cx = this.centerX * this.dpr * k;
    const cy = this.centerY * this.dpr * k;
    return this.rotated
      ? [0, -k, k, 0, TABLE_W / 2 - cy, TABLE_H / 2 + cx]
      : [k, 0, 0, k, TABLE_W / 2 - cx, TABLE_H / 2 - cy];
  }

  /** Canvas px per world unit with the camera at rest. */
  get homeScale(): number {
    return this.fitScale * this.dpr;
  }

  /** CSS px (relative to the canvas) -> world units. Ignores shake on purpose. */
  screenToWorld(sx: number, sy: number): Vec {
    const s = this.scale;
    let x = (sx - this.centerX) / s;
    let y = (sy - this.centerY) / s;
    if (this.rotated) {
      const t = x;
      x = y;
      y = -t;
    }
    return { x: x + this.focusX, y: y + this.focusY };
  }

  /** Where a world point sits on screen with the camera at rest (no zoom, centred). */
  homeToScreen(wx: number, wy: number): Vec {
    const s = this.fitScale;
    let x = (wx - TABLE_W / 2) * s;
    let y = (wy - TABLE_H / 2) * s;
    if (this.rotated) {
      const t = x;
      x = -y;
      y = t;
    }
    return { x: x + this.centerX, y: y + this.centerY };
  }

  worldToScreen(wx: number, wy: number): Vec {
    const s = this.scale;
    let x = (wx - this.focusX) * s;
    let y = (wy - this.focusY) * s;
    if (this.rotated) {
      const t = x;
      x = -y;
      y = t;
    }
    return { x: x + this.centerX, y: y + this.centerY };
  }
}
