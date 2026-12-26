import type { State } from './files';
import { inkCells, textHeight, textWidth } from './pixelFont';
import { using } from './using';

export const failedText = () => ['Some pictures did not arrive', using.touch ? 'Tap to try again' : 'Press Enter to try again'];
/** A wait shorter than this (ms) shows no loading screen, which would only flash. The wait itself is never made longer. */
export const BRIEF = 150;
/** The bar's length (canvas px); index.html frames it. */
const BAR = 388;

/** `text` in the game's letters as an SVG path, centred on x, top at y; index.html's title is made with it. */
export function letters(text: string, x: number, y: number, px: number): string {
  const ink = new Set(inkCells(text).map(([i, j]) => `${i},${j}`)), left = x - textWidth(text, px) / 2, cols = textWidth(text, 1), rows = textHeight(1);
  let d = '';
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let n = 0;
    while (ink.has(`${i + n},${j}`)) n++;
    if (n) { d += `M${left + i * px} ${y + j * px}h${n * px}v${px}h-${n * px}z`; i += n; }
  }
  return d;
}

type Part = { hidden?: unknown; setAttribute(name: string, value: string): void };
/**
 * The loading screen: index.html's own #loading over the canvas, there before any script or picture, so it is on when
 * the page opens. `update` once a frame: how far what we wait for is, or null when there is nothing to wait for.
 */
export class LoadingScreen {
  /** When the wait began. */
  private since: number | null = -Infinity;
  private most = 0;
  private failed = false;
  constructor(private find: (id: string) => Part, private say: (text: string) => void) {}
  update(state: State | null, now: number) {
    if (!state) {
      if (this.since === null) return;
      this.since = null; this.most = 0; this.fail(false); this.find('loading').hidden = true;
      return;
    }
    if (this.since === null) { this.since = now; this.bar(); }
    if (now - this.since < BRIEF) return;
    this.find('loading').hidden = false;
    this.most = Math.max(this.most, state.progress);
    this.bar(); this.fail(state.failed);
  }
  private bar() { this.find('load-bar').setAttribute('width', String(Math.floor(this.most * BAR / 4) * 4)); }
  private fail(on: boolean) {
    if (on === this.failed) return;
    this.failed = on;
    this.find('load-say').setAttribute('d', on ? failedText().map((l, i) => letters(l, 480, 380 + i * 30, 2)).join('') : '');
    this.say(on ? `${failedText().join('. ')}.` : '');
  }
}
