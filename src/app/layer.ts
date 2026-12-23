import { TUNING } from '../core/tuning';

/** A screen-sized picture kept between frames: painting a card letter by letter every frame costs over 10 ms in Firefox. */
export class Layer {
  private key: string | null = null;
  private cv: HTMLCanvasElement | null = null;
  constructor(private make = () => document.createElement('canvas')) {}

  /** Paints only when `key` (everything the picture shows) has changed, then puts it on `g`, `y` px down. */
  draw(g: CanvasRenderingContext2D, key: string, paint: (g: CanvasRenderingContext2D) => void, y = 0) {
    if (!this.cv) { this.cv = this.make(); this.cv.width = TUNING.screen.w; this.cv.height = TUNING.screen.h; }
    if (key !== this.key) {
      const own = this.cv.getContext('2d')!;
      own.clearRect(0, 0, this.cv.width, this.cv.height);
      paint(own);
      this.key = key;
    }
    g.drawImage(this.cv, 0, y);
  }

  /** Takes `g`'s own picture the first time, and replaces `g` with that still from then on. */
  keep(g: CanvasRenderingContext2D) {
    g.save();
    g.globalCompositeOperation = 'copy'; // replaces what is there, see-through parts too
    this.draw(g, 'still', own => own.drawImage(g.canvas, 0, 0, TUNING.screen.w, TUNING.screen.h));
    g.restore();
  }
}
