import { SMALL, TINY, type View } from './camera';

/** The canvas's sizes, in screens across: it only changes between these, because a new size costs a fresh canvas. */
const SIZES = [1, 1.25, 1.5, 2, 2.75, 3.5];
/** The size to use for `across` screens of pixels, from the present one: as big as needed, and smaller again only well below. */
export function canvasSize(now: number, across: number): number {
  const fits = (a: number) => SIZES.find(s => s >= a - 1e-6) ?? SIZES[SIZES.length - 1]!;
  return Math.max(fits(across), Math.min(now, fits(across + 0.25)));
}
/** Canvas pixels to the world's one at size z: fewer below half and quarter size, where more would not show, and more again a little above it. */
export const detail = (now: number, z: number) => z < 0.25 || (z < 0.275 && now === TINY) ? TINY : z < 0.5 || (z < 0.55 && now < 1) ? SMALL : 1;

/**
 * The world for two pilots on one computer: drawn on a canvas of its own as big as what they see, which the browser
 * shrinks to the screen. Drawing it shrunk took three times as long in Firefox (docs/PERFORMANCE.md), and shimmered.
 * It lies between the backdrop and the game's own canvas, which keeps the clouds, the flags and the display. A
 * canvas of its own for the land, slid along, saved nothing: the browser's work on one more layer cost as much.
 */
export class PairCanvas {
  private cv = document.createElement('canvas');
  private size = 0;
  private s = 1;
  readonly g = this.cv.getContext('2d')!;

  constructor(over: HTMLCanvasElement, private screen: { w: number; h: number }) {
    this.cv.setAttribute('aria-hidden', 'true');
    this.cv.style.cssText = 'position: absolute; left: 0; top: 0; width: 100%; height: 100%; transform-origin: 0 0; will-change: transform;';
    over.before(this.cv);
    over.parentElement!.style.overflow = 'hidden';
  }

  /** Ready for one frame; the view to draw it with. */
  fit(view: View): View {
    const z = view.z ?? 1, s = this.s = detail(this.s, z), size = canvasSize(this.size, s / z), { w, h } = this.screen;
    if (size !== this.size) { this.size = size; this.cv.width = w * size; this.cv.height = h * size; }
    this.cv.style.transform = `scale(${size * z / s})`;
    this.cv.style.imageRendering = z === 1 ? 'pixelated' : 'auto'; // hard pixels of uneven sizes would shimmer as it moves
    this.g.setTransform(s, 0, 0, s, 0, 0);
    if (s === 1) return view;
    const step = s === TINY ? 2 : 3, whole = (v: number) => Math.round(v / step) * step; // whole pixels of the canvas too
    return { ...view, x: whole(view.x), y: whole(view.y), s };
  }

  /** Puts the world under what the game's canvas shows, for a still of both. */
  under(g: CanvasRenderingContext2D, { w, h, s = 1 }: View) {
    g.save();
    g.globalCompositeOperation = 'destination-over'; g.imageSmoothingEnabled = true;
    g.drawImage(this.cv, 0, 0, w * s, h * s, 0, 0, this.screen.w, this.screen.h);
    g.restore();
  }
}
