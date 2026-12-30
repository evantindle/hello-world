/** Resolutions to fall back through, as a share of the usual. */
const STEPS = [1, 0.8, 0.65, 0.5];
/** Frames looked at together, and how many of them must be late. */
const WINDOW = 60;
const LATE = 20;
/** A frame is late if it took longer than this: 60 a second is the least the game settles for. */
const LIMIT = 1 / 48;
/** Frames to let go by first: loading is always bumpy. */
const WARM_UP = 120;
/** A lower resolution must cut the time per frame to this share of what it was, or it is undone. */
const WORTH = 0.9;

/**
 * Keeps the frame rate up on slow devices: when too many frames in a row come late, it asks for a
 * lower drawing resolution. If that does not help, the drawing was not the problem (phones saving
 * power hold every page to 30 frames a second), so it goes back up and leaves things alone from
 * then on. Long gaps (another app, a busy page) do not count.
 */
export class Pace {
  private step = 0;
  private frames = -WARM_UP;
  private late = 0;
  private time = 0;
  /** Average frame time before the latest step down, while that step is on trial. */
  private before = 0;
  private done = false;

  get quality(): number {
    return STEPS[this.step]!;
  }

  /** Notes a frame that took `dt` seconds; true if the resolution should change now. */
  changed(dt: number): boolean {
    if (this.done) return false;
    if (dt > 0.25) {
      this.restart();
      return false;
    }
    if (++this.frames <= 0) return false;
    this.time += dt;
    if (dt > LIMIT) this.late++;
    if (this.frames < WINDOW) return false;
    const mean = this.time / this.frames;
    const behind = this.late >= LATE;
    this.restart();
    if (this.before && mean > this.before * WORTH) {
      this.step--;
      this.done = true;
      return true;
    }
    this.before = 0;
    if (!behind || this.step === STEPS.length - 1) return false;
    this.before = mean;
    this.step++;
    return true;
  }

  private restart(): void {
    this.frames = Math.min(this.frames, 0);
    this.late = 0;
    this.time = 0;
  }
}
