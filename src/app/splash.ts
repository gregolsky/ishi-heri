import { clamp, type Rect } from '../core/geom';
import type { Level } from '../core/level';
import type { Tuning } from '../core/tuning';
import { newWorld, type Passenger, type World } from '../core/world';
import type { View } from './camera';
import { PILOTS } from './menu';
import { drawPixels } from './pixelArt';
import { drawKept, PLAIN, STONE, textHeight, textWidth } from './pixelFont';
import { SpriteRenderer } from './spriteRender';
import type { SpriteSet } from './sprites';
import { DIM, GOLD, SKY, WOOD, type TitleScene } from './titleScene';
import { plate } from './using';

/**
 * What a phone or tablet held upright shows: before a game a poster of it, in a game only that it waits.
 * `place` decides where everything is, `Splash` draws it on a canvas of its own (index.html #turn).
 */

/** 'poster': before a game; 'invite': the same for who follows a friend's link; 'paused': in a game alone; 'going': in a game online, which upright does not stop. */
export type Upright = 'poster' | 'invite' | 'paused' | 'going';
export const uprightScreen = (portrait: boolean, menu: boolean, solo: boolean, invited = false): Upright | null => !portrait ? null : menu ? (invited ? 'invite' : 'poster') : solo ? 'paused' : 'going';

/** The page, in CSS px, with what a notch and bars take from it. */
export interface Page { w: number; h: number; safe: { top: number; bottom: number } }
export interface Line { text: string; px: number; y: number }
/** In px of the canvas, which is `w` by `h` and stretched over the page. */
export interface Places {
  w: number; h: number; lines: Record<string, Line>; phone: Rect; tile: Rect | null;
  /** The poster's: the row of the waiting passenger's ledge, where the picture darkens under the words, and room for each figure. */
  scene: { floor: number; dark: number; waiting: Rect; copter: Rect; ptero: Rect | null } | null;
}

/** Narrowest and lowest canvas: every line fits the one, every part the other. */
const LEAST = { w: 480, h: 800 }, TILE = { w: 432, h: 60, text: 'Tap for full screen' };
const PITCH = ['Fly a stone-age taxi:', 'pick people up, land', 'softly, earn gold.'], FREE = 'Alone or with a friend. Free.', INVITE = 'A friend invites you!';
const poster = (kind: Upright) => kind === 'poster' || kind === 'invite';
const HEAD: Record<Upright, string> = { poster: 'Ishi-heri', invite: 'Ishi-heri', paused: 'Paused', going: 'The game goes on' };
/** The copter with its rotor, from its skids' middle; a person; a cloud over them; the pterodactyl with its bobbing. */
const COPTER = { w: 240, h: 170 }, PERSON = { w: 48, h: 72 }, CLOUD = 60, BIRD = { w: 170, h: 120 };
/** Where the passenger waits and the copter hovers. */
const WAIT_X = 100, HOVER_X = 338;
/** The water stands this far under the ledge, higher than in the level, to be seen over the words. */
const WATER = 70;

export function place(kind: Upright, page: Page, canFull: boolean): Places {
  const w = Math.max(LEAST.w, Math.ceil(LEAST.h * page.w / page.h)), z = w / page.w, h = Math.round(page.h * z);
  const top = Math.max(16, page.safe.top * z + 8), bottom = h - Math.max(16, page.safe.bottom * z + 8);
  const device = Math.min(page.w, page.h) >= 600 ? 'tablet' : 'phone', lines: Record<string, Line> = {};
  // from the bottom up
  let y = poster(kind) ? bottom : Math.round((h + 360) / 2);
  const line = (name: string, text: string, px: number, gap: number) => { y -= textHeight(px); lines[name] = { text, px, y }; y -= gap; };
  const tile = canFull ? { x: Math.round((w - TILE.w) / 2), y: y - TILE.h, w: TILE.w, h: TILE.h } : null;
  if (tile) y -= TILE.h + (poster(kind) ? 16 : 28);
  if (poster(kind)) line('call', `Turn your ${device} to play`, 3, 10);
  else { line('call2', 'to carry on', 3, 9); line('call', `Turn your ${device}`, 3, 10); }
  const phone = { x: w / 2 - 56, y: y - 92, w: 112, h: 92 };
  y -= 92 + (poster(kind) ? 12 : 28);
  if (!poster(kind)) { line('head', HEAD[kind], kind === 'paused' ? 8 : 4, 0); return { w, h, lines, phone, tile, scene: null }; }
  if (kind === 'poster') line('free', FREE, 2, 14);
  for (let i = PITCH.length; i-- > 0;) line(`pitch${i}`, PITCH[i]!, 3, i ? 9 : 20);
  if (kind === 'invite') line('invite', INVITE, 3, 20);
  lines.head = { text: HEAD.poster, px: 8, y: top + 8 };
  lines.sub = { text: 'Flying Taxi!', px: 5, y: top + 78 };
  const under = top + 78 + textHeight(5) + 10, dark = y, floor = Math.round(dark - clamp((dark - under) * 0.3, 60, 150));
  const room = floor - under, feet = Math.round(floor - clamp((room - COPTER.h) * 0.4, 6, 110));
  const copter = { x: HOVER_X - COPTER.w / 2, y: feet - COPTER.h, w: COPTER.w, h: COPTER.h };
  return {
    w, h, lines, phone, tile, scene: {
      floor, dark, copter, waiting: { x: WAIT_X - PERSON.w / 2, y: floor - PERSON.h - CLOUD, w: PERSON.w, h: PERSON.h + CLOUD },
      ptero: copter.y - under >= BIRD.h ? { x: w * 0.3 - BIRD.w / 2, y: Math.round((under + copter.y - BIRD.h) / 2), w: BIRD.w, h: BIRD.h } : null,
    },
  };
}
export const lineRect = (l: Line, w: number): Rect => ({ x: (w - textWidth(l.text, l.px)) / 2, y: l.y, w: textWidth(l.text, l.px), h: textHeight(l.px) });

/** For a screen reader. */
export const uprightSay = (kind: Upright, { lines }: Places) => poster(kind)
  ? `${HEAD.poster}, ${lines.sub!.text} ${kind === 'invite' ? `${INVITE} ` : ''}${PITCH.join(' ')} ${kind === 'invite' ? '' : `${FREE} `}${lines.call!.text}.` : `${HEAD[kind]}. ${lines.call!.text} ${lines.call2!.text}.`;

/** How far the phone is turned after `t` s: from 0, upright, to 1, on its side, and back. */
export function turned(t: number) {
  const p = t % 4, ease = (u: number) => { const k = clamp(u, 0, 1); return k * k * (3 - 2 * k); };
  return ease((p - 0.8) / 0.9) - ease((p - 3.2) / 0.8);
}
/** Which way it turns: at its top right corner, and the other way round at the opposite one. */
const ARROW = ['www....', '...ww..', '.....w.', '..wwwww', '...www.', '....w..'];
/** Without motion it stands still like this. */
const STILL = 0.35;

function drawPhone(g: CanvasRenderingContext2D, r: Rect, turn: number) {
  const x = r.x + r.w / 2, y = r.y + r.h / 2, box = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  g.save(); g.translate(x, y);
  for (const side of [1, -1]) { g.save(); g.scale(side, side); drawPixels(g, ARROW, 22, -42, 4, GOLD.fill); g.restore(); }
  g.rotate((turn - 1) * Math.PI / 2);
  box('#241a1c', -35, -21, 70, 42); box('#d8c8a8', -33, -19, 66, 38);
  box('#44224f', -27, -16, 54, 32); box('#bd5248', -27, -2, 54, 8); box('#f0a656', -27, 4, 54, 6); // the dusk, a ledge, the copter
  box('#241a1c', -27, 8, 24, 8); box('#5a8ab0', -3, 11, 30, 5); box('#f4ead2', -2, -11, 22, 2); box('#e8a860', 3, -7, 12, 6); box('#241a1c', 8, -9, 2, 2);
  g.restore();
}

export class Splash {
  private g: CanvasRenderingContext2D;
  private world: World;
  private renderer: SpriteRenderer | null = null;
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  private at: Places | null = null;
  private laid = '';
  private drawn = '';
  private last = 0;
  /** How far the scene has come in, once its pictures are here. */
  private seen = 0;

  /** `level`, `scene`: the title menu's, whose pictures are loaded anyway; `tile`: the unseen button over the drawn one; `say`: for a screen reader. */
  constructor(private box: HTMLElement, private cv: HTMLCanvasElement, private tile: HTMLElement, private say: HTMLElement, private level: Level, private scene: TitleScene, T: Tuning) {
    this.g = cv.getContext('2d')!;
    const cave = level.caves[0]!, top = cave.floor + WATER, wait = { ...T.walk, edgeGap: cave.x + cave.w - WAIT_X };
    this.level = level = { ...level, water: level.water.map(({ x, w, y, h }) => ({ x, w, y: top, h: y + h - top })) };
    this.world = newWorld(level, [PILOTS[0]!], { ...T, walk: wait });
    const fare = (p: Partial<Passenger>): Passenger => ({ id: 0, from: cave.n, to: 3, weight: 'light', state: 'waiting', copter: null, x: WAIT_X, y: cave.floor, vx: 0, vy: 0, air: 0, value: T.fare.start, back: 0, ...p });
    this.world.passengers = [fare({}), fare({ id: 1, weight: 'normal', from: 2, to: cave.n, state: 'riding', copter: 0 })];
  }

  /** The title level's pictures are here. */
  useSprites(s: SpriteSet) { this.renderer = new SpriteRenderer(s); }

  /** Once a frame while the page is upright. */
  draw(kind: Upright, now: number) {
    const w = this.box.clientWidth, h = this.box.clientHeight, full = document.fullscreenEnabled && !document.fullscreenElement, laid = `${kind} ${w} ${h} ${full}`;
    if (laid !== this.laid || !this.at) { this.laid = laid; this.lay(kind, w, h, full); }
    const at = this.at!, still = this.still.matches, scene = poster(kind) ? this.renderer : null, dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (scene) this.seen = still ? 1 : Math.min(1, this.seen + dt * 3);
    const drawn = `${laid} ${!!scene}`;
    if (still && drawn === this.drawn) return;
    this.drawn = drawn;
    const g = this.g;
    g.imageSmoothingEnabled = false;
    SKY.forEach(([y, c]) => { g.fillStyle = c; g.fillRect(0, y / 540 * at.h, at.w, at.h); });
    if (!scene) this.veil(0.7, at);
    else {
      if (still) for (let i = 0; i <= 10; i++) this.picture(at, scene, i / 10, 0.1); // until the copter has turned and the clouds are open
      else this.picture(at, scene, now / 1000, dt);
      if (this.seen < 1) this.veil(1 - this.seen, at);
    }
    if (at.scene) {
      const dark = g.createLinearGradient(0, at.scene.dark - 24, 0, at.scene.dark + 12);
      dark.addColorStop(0, 'rgba(17, 13, 24, 0)'); dark.addColorStop(1, 'rgba(17, 13, 24, 0.92)');
      g.fillStyle = dark; g.fillRect(0, at.scene.dark - 24, at.w, at.h);
    }
    for (const [name, l] of Object.entries(at.lines)) drawKept(g, l.text, at.w / 2, l.y, l.px, name === 'head' ? STONE : name === 'sub' ? WOOD : name.startsWith('call') || name === 'invite' ? GOLD : name === 'free' ? DIM : PLAIN);
    drawPhone(g, at.phone, still ? STILL : turned(now / 1000));
    if (at.tile) { plate(g, at.tile); drawKept(g, TILE.text, at.w / 2, at.tile.y + (TILE.h - textHeight(3)) / 2, 3, PLAIN); }
  }

  private veil(a: number, at: Places) { this.g.fillStyle = `rgba(17, 13, 24, ${a})`; this.g.fillRect(0, 0, at.w, at.h); }

  private lay(kind: Upright, w: number, h: number, full: boolean) {
    const s = getComputedStyle(this.box), at = this.at = place(kind, { w, h, safe: { top: parseFloat(s.paddingTop) || 0, bottom: parseFloat(s.paddingBottom) || 0 } }, full);
    this.cv.width = at.w; this.cv.height = at.h;
    this.say.textContent = uprightSay(kind, at);
    this.tile.hidden = !at.tile;
    if (at.tile) Object.assign(this.tile.style, { left: `${at.tile.x / at.w * 100}%`, top: `${at.tile.y / at.h * 100}%`, width: `${at.tile.w / at.w * 100}%`, height: `${at.tile.h / at.h * 100}%` });
  }

  private picture(at: Places, r: SpriteRenderer, t: number, dt: number) {
    const s = at.scene!, w = this.world, cave = w.level.caves[0]!, view: View = { x: 0, y: cave.floor - s.floor, w: at.w, h: at.h };
    w.t = t;
    const bird = s.ptero && { points: [{ x: -120, y: view.y + s.ptero.y + s.ptero.h / 2 }, { x: at.w + 120, y: view.y + s.ptero.y + s.ptero.h / 2 }], speed: 45 };
    if (w.level.ptero?.points[0]!.y !== bird?.points[0]!.y) w.level = { ...this.level, ptero: bird };
    w.ptero = bird && { out: 0 };
    Object.assign(w.copters[0]!, { x: HOVER_X + 8 * Math.sin(t * 0.7), y: view.y + s.copter.y + s.copter.h - 6 + 6 * Math.sin(t * 1.7) - w.T.copter.h / 2, vx: 0, vy: 6 * 1.7 * Math.cos(t * 1.7), ang: -4, ground: false });
    this.scene.layers(this.g, w.level, view, t, dt, () => {
      r.update(w, [], dt);
      r.draw(this.g, w, view, ['head', 'sub'].map(k => lineRect(at.lines[k]!, at.w)));
    });
  }
}
