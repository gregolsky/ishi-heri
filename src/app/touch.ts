import type { Pic } from './bubble';
import { clamp, overlaps, type Rect } from '../core/geom';
import type { Level } from '../core/level';
import { TUNING } from '../core/tuning';
import { ICONS } from './gearArt';
import { ALL_SETS, TOUCH_SET } from './keyboard';
import { keyAction } from './menu';
import { drawPixels } from './pixelArt';
import { drawText, PLAIN } from './pixelFont';
import { plate, using } from './using';

/**
 * Buttons on a touch screen. Like a gamepad (gamepad.ts) they press keys of their own, TouchUp and so on, so flying, pause
 * and menus know nothing of them. They show only in flight; menus are tapped on the picture itself.
 */

export type Button = 'Up' | 'Left' | 'Right' | 'Down' | 'Drop' | 'Gear' | 'Menu';
export type Buttons = Partial<Record<Button, Rect>>;

// ---------- where they are, in CSS px ----------

/** The page, what the phone's notch and bars take at each side, and where the game's picture is on it. */
export interface Space { w: number; h: number; safe: { left: number; right: number; top: number; bottom: number }; picture: Rect }
/** From the edges, where a phone's own swipes begin; between two buttons; the pause button. */
const EDGE = 14, GAP = 6, PAUSE = 48;
/** What must stay clear, in the picture's own px: level, stamina and riders at the left, the map at the right. */
export const KEEP: readonly [text: Rect, map: Rect] = [{ x: 10, y: 8, w: 560, h: 116 }, { x: 704, y: 8, w: 248, h: 148 }];

/** Steering under the left thumb, the pedal and what goes with it under the right one: from the corners inwards, so mostly in the empty strips beside the picture. */
export function layout({ w, h, safe, picture: p }: Space, gear: boolean, stone: boolean): Buttons {
  const u = clamp(h * 0.16, 52, 72), big = u * 1.6, z = p.w / TUNING.screen.w;
  const l = Math.max(safe.left, EDGE), r = w - Math.max(safe.right, EDGE), b = h - Math.max(safe.bottom, 8);
  const [text, map] = KEEP.map(k => ({ x: p.x + k.x * z, y: p.y + k.y * z, w: k.w * z, h: k.h * z })) as [Rect, Rect];
  const steer = (x: number): Rect => ({ x, y: b - 1.5 * u, w: u, h: 1.5 * u }), small = (x: number, y: number): Rect => ({ x, y, w: u, h: u });
  const stoneY = b - big - GAP - u, above = small(r - u, stoneY - GAP - u), pause: Rect = { x: l, y: safe.top + 8, w: PAUSE, h: PAUSE };
  return {
    Left: steer(l), Right: steer(l + u + GAP),
    Up: { x: r - big, y: b - big, w: big, h: big }, Down: small(r - big - GAP - u, b - u), ...(stone ? { Drop: small(r - u, stoneY) } : {}),
    ...(gear ? { Gear: !stone ? small(r - u, stoneY) : above.y < 8 || overlaps(above, map) ? small(r - 2 * u - GAP, stoneY) : above } : {}),
    Menu: overlaps(pause, text) ? { ...pause, y: text.y + text.h } : pause,
  };
}

/** Is there a stone to pick up, and so a button for it? */
export const hasStone = (level: Level) => !level.race && !!level.stone;

// ---------- which button a finger is on ----------

/** Thumbs slide between these; the others count only where a finger comes down, or a slip would drop the stone. */
const SLIDES: readonly (readonly Button[])[] = [['Left', 'Right'], ['Up', 'Down']];
/** How far beside a button a finger still means it: coming down, and once it is on one. */
const NEAR = 10, DRIFT = 60;
/** The nearest of `among` within `reach` of a point, or null. */
export function under(at: Buttons, x: number, y: number, reach = NEAR, among = Object.keys(at) as readonly Button[]): Button | null {
  let best: Button | null = null, least = reach;
  for (const k of among) {
    const r = at[k];
    if (!r) continue;
    const d = Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
    if (d < least || (d === 0 && best === null)) { best = k; least = d; }
  }
  return best;
}

/** Every finger on the buttons; a button is down while any finger is on it. `send`: a key goes down or up. */
export class Fingers {
  at: Buttons = {};
  readonly down = new Set<Button>();
  private on = new Map<number, { among: readonly Button[]; button: Button | null }>();
  constructor(private send: (type: 'keydown' | 'keyup', code: string) => void) {}

  /** A finger comes down; false if on no button. */
  press(id: number, x: number, y: number): boolean {
    const button = under(this.at, x, y);
    if (!button) return false;
    this.on.set(id, { among: SLIDES.find(s => s.includes(button)) ?? [button], button });
    this.sync();
    return true;
  }
  move(id: number, x: number, y: number) {
    const f = this.on.get(id);
    if (f) { f.button = under(this.at, x, y, DRIFT, f.among); this.sync(); }
  }
  /** It is lifted, or the browser took it away; false if it was on no button. */
  lift(id: number): boolean { const was = this.on.delete(id); this.sync(); return was; }
  clear() { this.on.clear(); this.sync(); }

  private sync() {
    const now = new Set([...this.on.values()].map(f => f.button));
    for (const b of [...this.down]) if (!now.has(b)) { this.down.delete(b); this.send('keyup', `Touch${b}`); }
    for (const b of now) if (b && !this.down.has(b)) { this.down.add(b); this.send('keydown', `Touch${b}`); }
  }
}

/** Is this one of the game's keys on a keyboard or a gamepad? Then the player has left the touch screen. */
export const isOtherKey = (code: string) => !code.startsWith('Touch') && (keyAction(code) !== null || ALL_SETS.some(s => s !== TOUCH_SET && Object.values(s).includes(code)));

// ---------- on the page ----------

const ICON: Record<Button, readonly string[]> = {
  Up: ['.....w.....', '....www....', '...wwwww...', '..wwwwwww..', '.wwwwwwwww.', 'wwwwwwwwwww', '...WWWWW...', '...WWWWW...', '...WWWWW...'],
  Left: ['.....w', '....ww', '...www', '..wwww', '.wwwww', 'wwwwww', '.WWWWW', '..WWWW', '...WWW', '....WW', '.....W'],
  Right: ['w.....', 'ww....', 'www...', 'wwww..', 'wwwww.', 'wwwwww', 'WWWWW.', 'WWWW..', 'WWW...', 'WW....', 'W.....'],
  Down: ['...www...', '...www...', '...www...', 'wwwwwwwww', '.WWWWWWW.', '..WWWWW..', '...WWW...', '....W....'],
  Drop: ['...ssss...', '..ssssss..', '.ssssssss.', 'ssssssssSs', 'sssssssSSs', 'ssssssSSSS', '.sSSSSSSS.', '..SSSSSS..'],
  Gear: [], Menu: ['www..www', 'www..www', 'www..www', 'www..www', 'www..www', 'WWW..WWW', 'WWW..WWW', 'WWW..WWW'],
};
/** A button's side in the cells of its picture; the steering ones are half as tall again. */
/** The violet over Left and Right while they are swapped. */
const SWAPPED = 'rgba(150, 70, 220, 0.45)';
const CELLS: Record<Button, [number, number]> = { Up: [35, 35], Left: [22, 33], Right: [22, 33], Down: [22, 22], Drop: [22, 22], Gear: [22, 22], Menu: [16, 16] };

const PORTRAIT = '(orientation: portrait) and (pointer: coarse)';
const quietly = (f: () => Promise<unknown> | undefined) => { try { f()?.catch(() => {}); } catch { /* not in this browser */ } };

/** Is a finger the main way to point here: a phone or tablet, no laptop, even one with a touch screen? */
const coarse = () => matchMedia('(pointer: coarse)').matches;
/** The whole screen and landscape, where a browser allows it; only a tap may ask. */
export function widen() {
  if (!coarse() || matchMedia('(display-mode: fullscreen)').matches) return;
  quietly(async () => {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  });
}

export class Touch {
  readonly fingers = new Fingers((type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true })));
  /** The parts of the picture under the buttons shown, in its own px. */
  over: Rect[] = [];
  /** What the buttons shown were laid out for: '' for none, null: lay them out anew. */
  private shown: string | null = null;
  private faces = new Map<Button, { cv: HTMLCanvasElement; look: string }>();
  private portrait = matchMedia(PORTRAIT);
  private kind = '';
  /** When a finger last left a button: the click that follows is not for the picture under it. */
  private left = -Infinity;
  private lock: { release(): Promise<void> } | null = null;
  private flying = false;

  /** `layer`: holds the buttons; `stage`: the picture; `turn`: covers it all in portrait (splash.ts); `away`: the page was hidden, turned to portrait or left the whole screen. */
  constructor(private layer: HTMLElement, private stage: HTMLElement, turn: HTMLElement, away: () => void) {
    using.touch = coarse();
    const gone = () => { this.fingers.clear(); this.shown = null; if (using.touch) away(); };
    const look = () => { stage.inert = this.portrait.matches; if (this.portrait.matches) gone(); };
    this.portrait.addEventListener('change', look); look();
    turn.addEventListener('click', widen);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.flying = false; gone(); } });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) gone(); });
    window.addEventListener('blur', () => this.fingers.clear());
    window.addEventListener('resize', () => { this.fingers.clear(); this.shown = null; });
    window.addEventListener('contextmenu', e => { if (using.touch) e.preventDefault(); });

    window.addEventListener('pointerdown', e => { this.kind = e.pointerType; if (this.shown && this.fingers.press(e.pointerId, e.clientX, e.clientY)) e.preventDefault(); });
    window.addEventListener('pointermove', e => this.fingers.move(e.pointerId, e.clientX, e.clientY));
    for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, e => { if (this.fingers.lift(e.pointerId)) this.left = performance.now(); });
    window.addEventListener('click', e => { if (performance.now() - this.left < 100) e.stopImmediatePropagation(); }, { capture: true });
    // after the picture has had the click: what was tapped is what was shown
    window.addEventListener('click', e => {
      if (this.kind) using.touch = this.kind === 'touch' || (this.kind === 'pen' && using.touch);
      if (using.touch && !(e.target instanceof Element && e.target.closest('#join-box'))) widen();
    });
    window.addEventListener('keydown', e => { if (isOtherKey(e.code) && !(e.target instanceof HTMLInputElement)) using.touch = false; }, { capture: true });
  }

  /** Is a phone or tablet held upright? */
  get upright() { return this.portrait.matches; }

  /** Left and right swapped (a basket's mushroom): the two buttons tinted violet, each keeping its own arrow, and the sign above them once. */
  private swapped: HTMLCanvasElement | null = null;
  /**
   * Once a frame: `flying`: does the pilot fly now; `gear`: what their gear button uses, if they have it; `stone`: is there one;
   * `swap`: while left and right are swapped, the sign with its time bar (basketArt.ts swapSign).
   */
  show(flying: boolean, gear: string | null, stone: boolean, swap: Pic | null = null) {
    const on = flying && using.touch, want = on ? `on ${gear} ${stone}` : '';
    if (on !== this.flying) { this.flying = on; this.awake(on); }
    if (want !== this.shown) {
      this.shown = want;
      if (!on) this.fingers.clear();
      this.layer.hidden = !on;
      this.place(on, gear, stone);
    }
    if (on) this.paint(gear, !!swap);
    this.sign(on ? swap : null);
  }

  /** The swap sign, drawn anew each frame (its bar runs down), centred above the Left and Right buttons, at their scale. */
  private sign(swap: Pic | null) {
    const l = this.fingers.at.Left, r = this.fingers.at.Right;
    if (!swap || !l || !r) { if (this.swapped) this.swapped.hidden = true; return; }
    const cv = this.swapped ??= this.layer.appendChild(document.createElement('canvas')), k = 0.6 * l.w / CELLS.Left[0]; // smaller than the buttons: a sign, not one more button
    cv.hidden = false; cv.width = swap.w; cv.height = swap.h;
    const g = cv.getContext('2d')!;
    g.imageSmoothingEnabled = false; swap.draw(g, 0, 0);
    const mid = (Math.min(l.x, r.x) + Math.max(l.x + l.w, r.x + r.w)) / 2;
    Object.assign(cv.style, { left: `${mid - swap.w * k / 2}px`, top: `${Math.min(l.y, r.y) - swap.h * k - 6}px`, width: `${swap.w * k}px`, height: `${swap.h * k}px`, pointerEvents: 'none' });
  }

  private place(on: boolean, gear: string | null, stone: boolean) {
    this.over = [];
    if (!on) return;
    const s = getComputedStyle(this.layer), p = this.stage.getBoundingClientRect(), z = TUNING.screen.w / p.width, px = (v: string) => parseFloat(v) || 0;
    const at = this.fingers.at = layout({ w: innerWidth, h: innerHeight, safe: { left: px(s.paddingLeft), right: px(s.paddingRight), top: px(s.paddingTop), bottom: px(s.paddingBottom) }, picture: { x: p.x, y: p.y, w: p.width, h: p.height } }, gear !== null, stone);
    for (const [b, f] of this.faces) if (!at[b]) { f.cv.remove(); this.faces.delete(b); }
    for (const b of Object.keys(at) as Button[]) {
      const r = at[b]!, covers = overlaps(r, { x: p.x, y: p.y, w: p.width, h: p.height });
      let f = this.faces.get(b);
      if (!f) { const cv = document.createElement('canvas'); [cv.width, cv.height] = CELLS[b]; this.layer.append(cv); this.faces.set(b, f = { cv, look: '' }); }
      Object.assign(f.cv.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, opacity: covers ? '0.6' : '1' });
      if (covers) this.over.push({ x: (r.x - p.x) * z, y: (r.y - p.y) * z, w: r.w * z, h: r.h * z });
    }
  }

  private paint(gear: string | null, swapped: boolean) {
    for (const [b, f] of this.faces) {
      const tint = swapped && (b === 'Left' || b === 'Right'), down = this.fingers.down.has(b), look = `${down} ${b === 'Gear' ? gear : ''} ${tint}`;
      if (look === f.look) continue;
      f.look = look;
      const g = f.cv.getContext('2d')!, { width: w, height: h } = f.cv, icon = b === 'Gear' ? ICONS[gear!]! : ICON[b];
      g.clearRect(0, 0, w, h);
      g.save(); g.scale(1 / 3, 1 / 3); plate(g, { x: 0, y: 0, w: 3 * w, h: 3 * h }, down); g.restore();
      drawPixels(g, icon, (w - icon[0]!.length) / 2, (h - icon.length) / 2 - (b === 'Up' ? 5 : 0), 1);
      if (b === 'Up') drawText(g, 'PEDAL', w / 2, 23, 1, PLAIN);
      if (tint) { g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = SWAPPED; g.fillRect(0, 0, w, h); g.restore(); }
    }
  }

  /** Keeps the screen on in flight, where a browser can. It lets go by itself when the page is hidden. */
  private awake(on: boolean) {
    quietly(async () => {
      if (!on) { const was = this.lock; this.lock = null; return was?.release(); }
      const lock = await navigator.wakeLock?.request('screen');
      if (this.flying) this.lock = lock ?? null; else await lock?.release();
    });
  }
}
