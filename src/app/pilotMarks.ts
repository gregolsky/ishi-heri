import { approach, clamp, type Rect } from '../core/geom';
import { drawText, type TextStyle } from './pixelFont';

/** What tells two pilots on one computer apart: a flag with their number, and the colour of the wings, the tail, the rotor tips and the flag. */

/** The id of pilot 2's copter on show in the workshop, to have their colours there too. */
export const SHOWN_2 = -2;
export const MARKS = [{ cloth: '#d8402c', dark: '#7c1c18' }, { cloth: '#2c7cd8', dark: '#183c7c' }] as const;
const INK: TextStyle = { fill: '#fff6e0', outline: '#241a1c' };
/** The flag's cloth on screen, whatever the view's size; the pole is under its middle. */
export const FLAG = { w: 20, h: 20, pole: 10 };

/** A flag on the screen: whose, its pole's foot at (x, y), and the top of its cloth, outline and all. */
export interface Flag { id: number; x: number; y: number; top: number }
/** The cloth with its outline is a square of this side. */
const SIDE = FLAG.h + 4;
export const clothOf = (f: Flag): Rect => ({ x: f.x - SIDE / 2, y: f.top, w: SIDE, h: SIDE });
/** Room between a flag and what it keeps clear of; how far to the side it starts to give way; px a second it slides. */
const ROOM = 2, SOON = 40, SLIDE = 600;
/**
 * Keeps both flags readable: each slides down its mast, clear of the pilots' panels at the top of the screen and of the other flag.
 * Where it goes changes evenly with the copters' places, and what cannot (which of the two gives way) is slid to, so nothing jumps.
 */
export class Flags {
  private slid = new Map<number, number>();
  /** The one that gives way, for as long as they are close. */
  private lower = 0;
  /** `feet`: where the poles stand; `dt`: seconds since the last time. */
  place(feet: readonly Omit<Flag, 'top'>[], panels: readonly Rect[], height: number, dt: number): Flag[] {
    const share = (gap: number) => clamp((SOON - gap) / (SOON - ROOM), 0, 1), own = (f: { y: number }) => f.y - FLAG.pole - FLAG.h - 2, last = height - SIDE - ROOM;
    const tops = feet.map(f => clamp(Math.max(...panels.map(r => own(f) + share(Math.max(r.x - f.x, f.x - r.x - r.w) - SIDE / 2) * Math.max(0, r.y + r.h + ROOM - own(f))), own(f)), ROOM, last));
    if (feet.length === 2) {
      const near = share(Math.abs(feet[0]!.x - feet[1]!.x) - SIDE), down = tops[1]! - tops[0]!;
      if (!near || Math.abs(down) > SIDE) this.lower = down > 0 ? 1 : 0;
      const low = this.lower, high = 1 - low, clash = () => near * Math.max(0, tops[high]! + SIDE + ROOM - tops[low]!);
      tops[low] = Math.min(last, tops[low]! + clash());
      tops[high]! -= clash(); // only at the bottom of the screen, where the lower one has no room
    }
    const was = this.slid; this.slid = new Map();
    return feet.map((f, i) => {
      const to = tops[i]! - own(f), by = approach(was.get(f.id) ?? to, to, SLIDE * dt);
      this.slid.set(f.id, by);
      return { ...f, top: own(f) + by };
    });
  }
}

export function drawFlag(g: CanvasRenderingContext2D, f: Flag) {
  const m = MARKS[f.id] ?? MARKS[0], { w, h } = FLAG; // the cloth centred on the pole, so it is the same whichever way the copter faces
  const x0 = Math.round(f.x) - w / 2, y0 = Math.round(f.top) + 2, pole = Math.max(0, Math.round(f.y) - y0 - h); // none left once it has slid past the foot
  g.fillStyle = '#241a1c'; g.fillRect(x0 - 2, y0 - 2, w + 4, h + 4); g.fillRect(x0 + w / 2 - 3, y0 + h, 6, pole);
  g.fillStyle = '#c8a070'; g.fillRect(x0 + w / 2 - 1, y0 + h + 2, 2, Math.max(0, pole - 2));
  g.fillStyle = m.cloth; g.fillRect(x0, y0, w, h);
  g.fillStyle = m.dark; g.fillRect(x0, y0 + h - 3, w, 3);
  drawText(g, String(f.id + 1), x0 + w / 2, y0 + 2, 2, INK);
}

/** Pure reds made blue, wood and skin left alone: pilot 2's wings, tail and rotor tips. `px`: RGBA, changed in place. */
export function redToBlue(px: Uint8ClampedArray) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i]!, gr = px[i + 1]!, b = px[i + 2]!;
    if (r > 100 && r > gr * 3 && r > b * 3) { px[i] = b; px[i + 1] = Math.min(255, gr + (r - gr) * 0.35); px[i + 2] = r; }
  }
}
/** Dark to light, by brightness: [up to, red, green, blue]. */
const GOLD_RAMP = [[62, 104, 58, 10], [84, 158, 96, 14], [104, 204, 138, 24], [130, 240, 184, 44], [170, 255, 220, 96], [256, 255, 242, 170]] as const;
/** Wood and rope made gold; the dark outline, skins, bone and the pilots' red or blue are left alone. `px`: RGBA, changed in place. */
export function woodToGold(px: Uint8ClampedArray) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i]!, gr = px[i + 1]!, b = px[i + 2]!, light = 0.3 * r + 0.59 * gr + 0.11 * b;
    if (light < 32 || r <= gr || gr <= b || r - b < r * 0.4 || r > gr * 2.2) continue;
    const [, R, G, B] = GOLD_RAMP.find(([to]) => light < to)!;
    px[i] = R; px[i + 1] = G; px[i + 2] = B;
  }
}
/** A sprite sheet painted over by `paint`; the sheet itself if its pixels cannot be read. */
export function repainted(img: ImageBitmap, paint: (px: Uint8ClampedArray) => void): HTMLCanvasElement | ImageBitmap {
  try {
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height); paint(d.data); g.putImageData(d, 0, 0);
    return c;
  } catch { return img; }
}
