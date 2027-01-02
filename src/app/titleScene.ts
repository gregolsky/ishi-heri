import type { Level, Weight } from '../core/level';
import { RACES } from '../level/races';
import { Backdrop, BACKDROP } from './backdrop';
import { TUNING, type Tuning } from '../core/tuning';
import { newWorld, type Passenger, type World } from '../core/world';
import type { View } from './camera';
import { drawWorld } from './debugRender';
import { terrainFiles } from './terrain/key';
import { TerrainImages } from './terrain/terrainImages';
import { WaterPainter } from './terrain/water';
import { drawArt, GLYPHS } from './glyphs';
import { pilotSprite } from './look';
import { PAD_ACTIONS, type Setup } from './gamepad';
import { plate, using } from './using';
import { drawPixels } from './pixelArt';
import { BACK, CONTROLS, CONTROLS_TOUCH, copterWord, CREDIT_LINES, EITHER_SIDE, goesBack, itemLabels, itemRects, itemSubs, LAYOUT, leads, levelLine, padLines, PILOT_NAMES, PILOTS, pilotX, SHARED, START_HEAD, SWAP, swaps, type Copters, type Screen } from './menu';
import { MARKS } from './pilotMarks';
import type { Rect } from '../core/geom';
import { caps, stoneKey } from './seats';
import { drawText, PLAIN, STONE, textHeight, textWidth, type TextStyle } from './pixelFont';
import { SpriteRenderer } from './spriteRender';
import { drawFrame, frameAt, type SpriteSet } from './sprites';

/** Draws the title menu on the game canvas. Reads a Screen, never changes it: the logic is in menu.ts. */

const W = 960, H = 540;
export const WOOD: TextStyle = { fill: '#e8a860', low: '#a8603a', outline: '#241a1c', lowFrom: 4 };
export const GOLD: TextStyle = { fill: '#ffe890', low: '#e8a840', outline: '#241a1c', lowFrom: 4 };
export const DIM: TextStyle = { fill: '#b8a8c8', outline: '#241a1c' };
const ERROR: TextStyle = { fill: '#ff8070', outline: '#241a1c' };

/** Dusk sky behind the level, top to bottom: [first row, colour]. */
export const SKY: readonly [number, string][] = [
  [0, '#1c1430'], [70, '#2a1a44'], [140, '#44224f'], [205, '#6a2c55'], [265, '#93394f'],
  [320, '#bd5248'], [370, '#de7a44'], [412, '#f0a656'], [460, '#f8c070'],
];
/** Rows of 2×2 checker dither where one band meets the next. */
export const DITHER_ROWS = 2, CELL = 2;

/** The band colour at row y, with the upper band's colour on every other cell just below each edge. */
export function skyAt(x: number, y: number): string {
  let k = 0;
  while (k + 1 < SKY.length && y >= SKY[k + 1]![0]) k++;
  const below = y - SKY[k]![0], cell = Math.floor(below / CELL);
  const dither = k > 0 && cell < DITHER_ROWS && (Math.floor(x / CELL) + cell) % 2 === 0;
  return SKY[dither ? k - 1 : k]![1];
}

/**
 * The level behind the menu: tree and water, then the most caves. The camera follows its bottom row.
 */
export function scenicLevel(levels: readonly Level[], screenH: number): Level {
  const ok = levels.filter(l => l.tree && l.water.length > 0 && l.height >= screenH);
  return ok.reduce<Level | undefined>((best, l) => (!best || l.caves.length > best.caves.length ? l : best), undefined) ?? levels[0]!;
}

/** The camera's x after t s of panning back and forth across `span` px (level width minus view width) at `speed` px/s. */
export function panX(t: number, span: number, speed = 15): number {
  if (span <= 0) return 0;
  const p = (t * speed) % (2 * span);
  return p <= span ? p : 2 * span - p;
}

/** One fare waiting at every cave, bound for the next cave, with weights in turn, so the cast varies. */
export function waitingAt(level: Level): Passenger[] {
  const weights: Weight[] = ['light', 'normal', 'heavy'];
  return level.caves.map((c, i) => ({
    id: i, from: c.n, to: level.caves[(i + 1) % level.caves.length]!.n, weight: weights[i % 3]!,
    state: 'waiting', copter: null, x: c.x + c.w - TUNING.walk.edgeGap, y: c.floor, vx: 0, vy: 0, air: 0, value: TUNING.fare.start, back: 0, // fresh fares: calm, not impatient
  }));
}

/** The copter's path across the title: left to right every `period` s, bobbing. Speeds are what its wings and rotor read. */
export function titleFlight(t: number, period = 14) {
  const x0 = -200, span = W + 400, u = ((t % period) + period) % period;
  return { x: x0 + span * u / period, y: 150 + 12 * Math.sin(t * 1.7), vx: span / period, vy: 12 * 1.7 * Math.cos(t * 1.7), ang: 4 };
}

/** The pilot under the cursor hops: pixels up at time t (whole pixels, never down). */
export const hop = (t: number) => Math.round(Math.abs(Math.sin(t * 5)) * 10);

/** The board under each screen's texts: [top, bottom, width]. Solid, so that nothing of the level behind runs into a word; the level shows all around it. */
const BOARDS: Record<Screen['s'], [number, number, number]> = { title: [214, 484, 580], online: [156, 392, 640], start: [156, 392, 640], course: [200, 482, 580], race: [200, 456, 580], pair: [146, 486, 952], pilot: [146, 442, 740], host: [156, 480, 580], join: [156, 380, 580], code: [156, 380, 580], controls: [156, 489, 936], sound: [156, 489, 936], pad: [156, 476, 780] };
/** Wider under tiles for a finger. */
const WIDE: Partial<Record<Screen['s'], number>> = { title: 760, online: 760, start: 760, host: 716, race: 760, course: 936 };
/** All boards of a screen: the title's, its own (wider for a long message), and the hint row's. */
export function boards(sc: Screen, message: string, hint: string, copters: Copters = []): Rect[] {
  const resumed = sc.s === 'title' && !!sc.resume, [top0, low, narrow] = BOARDS[sc.s], top = resumed ? 150 : top0;
  const bottom = swaps(sc, copters) ? 486 : sc.s === 'start' || sc.s === 'online' || resumed ? Math.max(...itemRects(sc).map(r => r.y + r.h)) + (message ? 40 : 16) : low, least = using.touch ? Math.max(narrow, WIDE[sc.s] ?? 0) : narrow, mid = (w: number, y: number, h: number): Rect => ({ x: W / 2 - w / 2, y, w, h });
  return [mid(380, 20, 124), mid(Math.max(least, textWidth(message, 2) + 48), top, bottom - top), mid(Math.min(952, textWidth(hint, 2) + 40), 490, 34)];
}
/** A small line as it is, or in two at the space nearest its middle when it is wider than `max` (a tile half the width). */
export function inTwo(text: string, max: number): string[] {
  if (textWidth(text, 2) <= max) return [text];
  const spaces = [...text.matchAll(/ /g)].map(m => m.index), at = spaces.sort((a, b) => Math.abs(a - text.length / 2) - Math.abs(b - text.length / 2))[0];
  return at === undefined ? [text] : [text.slice(0, at), text.slice(at + 1)];
}
/** The mark of who has flown the whole game: the golden copter, beside the game's name. */
const PRIZE: Rect = { x: 690, y: 34, w: 250, h: 96 };
const COPTER = ['.yyyyyYyyyyy.', '......k......', '......k......', 'r....kkkkk...', 'rrkkkkYyyyk..', 'r....yyyyyyk.', '.....kyyyyk..', '....k.k..k.k.', '....kkkkkkk..'];
function board(g: CanvasRenderingContext2D, r: Rect) {
  g.fillStyle = '#241a1c'; g.fillRect(r.x, r.y, r.w, r.h);
  g.fillStyle = '#3a2c34'; g.fillRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8);
  g.fillStyle = '#4a3840'; g.fillRect(r.x + 4, r.y + 4, r.w - 8, 4);
}

/** The code box and its button; index.html lays the real ones over them. */
export const CODE_BOX = { x: 289, y: 259, w: 250, h: 44, bx: 551, bw: 120, pad: 12 } as const;
/** The row of the link to copy by hand, on the host screen (index.html #link). */
export const linkY = () => using.touch ? 440 : 404;
/** What is typed in the code box, the part of it that is marked (or where the cursor stands), and whether the keys go there. */
export interface Typed { text: string; from: number; to: number; on: boolean }

export class TitleScene {
  private bands: HTMLCanvasElement | null = null;
  private renderer: SpriteRenderer | null = null;
  private world: World;
  private waiting: Passenger[];
  private set: SpriteSet | null = null;

  private terrain = new TerrainImages();
  private water = new WaterPainter();

  /** `mapFile`: the level's map, for its baked terrain image (without it, the debug rectangles). */
  constructor(level: Level, T: Tuning, private mapFile?: string) {
    this.world = newWorld(level, [PILOTS[0]!], T);
    this.waiting = waitingAt(level);
  }

  /** The level's biome backdrop (the scenic level is winter), before the fallback sky. */
  private backdrop = new Backdrop();

  /** The golden copters of the pilots here. */
  copters: Copters = [];

  useSprites(s: SpriteSet) { this.set = s; this.renderer = new SpriteRenderer(s); this.renderer.thoughts = false; }

  /** `note`: a line in the hint row, on the title screen, or the best time on a course; `trouble`: why the co-op room cannot be reached; `held`: the keys down now, for two to try theirs. */
  draw(g: CanvasRenderingContext2D, sc: Screen, t: number, dt: number, note = '', trouble = '', held: ReadonlySet<string> = new Set(), typed: Typed = { text: '', from: 0, to: 0, on: false }) {
    g.imageSmoothingEnabled = false;
    const lv = this.world.level, view: View = { x: panX(t, lv.width - W), y: Math.max(0, lv.height - H), w: W, h: H };
    this.world.t = t;
    const low = hintOf(sc, note, this.copters), message = ('error' in sc && sc.error) || (sc.s === 'host' || sc.s === 'join' ? trouble : ''), won = this.copters.some(c => c !== null), all = [...boards(sc, message, low, this.copters), ...(won ? [PRIZE] : [])];
    this.layers(g, lv, view, t, dt, () => this.actors(g, sc, view, t, dt));
    for (const r of all) board(g, r);
    if (won) this.prize(g);
    drawText(g, low, W / 2, 500, 2, sc.s === 'title' && note ? GOLD : DIM);
    drawText(g, 'Ishi-heri', W / 2, 34, 6, STONE);
    drawText(g, 'Flying Taxi!', W / 2, 92, 4, WOOD);
    if (goesBack(sc)) { plate(g, BACK); drawText(g, 'Back', BACK.x + BACK.w / 2, BACK.y + 32, 3, PLAIN); }
    switch (sc.s) {
      case 'title': this.items(g, sc, sc.cursor, t); break;
      case 'online': case 'start':
        drawText(g, sc.s === 'online' ? 'Online co-op' : START_HEAD[sc.mode], W / 2, 172, 3, GOLD);
        this.items(g, sc, sc.cursor, t);
        if ('error' in sc && sc.error) drawText(g, sc.error, W / 2, all[1]!.y + all[1]!.h - 28, 2, ERROR);
        break;
      case 'course': case 'race':
        drawText(g, sc.s === 'race' ? RACES[sc.course]!.name : 'Choose a course', W / 2, 216, 3, STONE);
        this.items(g, sc, sc.cursor, t);
        if (sc.s === 'race' && sc.error) drawText(g, sc.error, W / 2, 428, 2, ERROR); else if (note) drawText(g, note, W / 2, sc.s === 'race' ? 428 : 454, 2, GOLD);
        break;
      case 'pair': this.pair(g, sc, t, held); break;
      case 'pilot':
        this.pilots(g, sc, t);
        if (swaps(sc, this.copters)) { const gold = this.copters[0]!; plate(g, SWAP); drawText(g, copterWord(gold), SWAP.x + SWAP.w / 2, SWAP.y + 17, 3, gold ? GOLD : WOOD); }
        break;
      case 'host': this.host(g, sc, t, trouble); break;
      case 'join':
        if (sc.invited) this.guest(g, sc.invited, sc.error ?? trouble, t);
        else this.codeBox(g, 'Room code', 'Type or paste the code your friend gives you', sc.error ?? (trouble || null), 'Join', typed, sc.connecting && `Connecting to ${sc.connecting}...`);
        break;
      case 'code': this.codeBox(g, 'Level code', 'Type the code a cleared level gave you', sc.error, 'Go', typed); break;
      case 'controls': this.controls(g, sc, sc.cursor, t); break;
      case 'sound':
        drawText(g, note, W / 2, 178, 4, GOLD);
        this.items(g, sc, sc.cursor, t);
        CREDIT_LINES.forEach((line, i) => drawText(g, line, W / 2, 406 + i * 22, 2, DIM));
        break;
      case 'pad': this.pad(g, sc.setup); break;
    }
  }

  private prize(g: CanvasRenderingContext2D) {
    drawPixels(g, COPTER, PRIZE.x + 101, PRIZE.y + 18, 4);
    drawText(g, 'All levels cleared', PRIZE.x + PRIZE.w / 2, PRIZE.y + 70, 2, GOLD);
  }

  /** The level behind the words, with `actors` drawn at their depth in it. */
  layers(g: CanvasRenderingContext2D, lv: Level, view: View, t: number, dt: number, actors: () => void) {
    const k = Math.max(1, view.h / BACKDROP.high); // a view taller than the painting has it larger
    g.save(); g.scale(k, k);
    if (!this.backdrop.draw(g, lv.biome, { ...view, w: view.w / k, h: view.h / k }, lv)) this.sky(g);
    g.restore();
    const art = this.mapFile && terrainFiles(this.mapFile);
    const baked = !!art && (!art.back || this.terrain.draw(g, art.back, view)) && (this.water.drawUnder(g, lv, view, undefined, t), this.terrain.draw(g, art.png, view)); // back, water, rock (terrainLayer.ts)
    if (!baked) drawWorld(g, this.world, view, false);
    actors();
    if (baked) { this.water.draw(g, lv, view, dt, undefined, t); this.terrain.draw(g, art.fringe, view, undefined, true); } // see-through water over the actors
  }

  /** The sky behind the level: a painted image if the manifest lists one, else the dusk bands (drawn once). */
  private sky(g: CanvasRenderingContext2D) {
    if (this.set?.backdrop) { g.drawImage(this.set.backdrop, 0, 0, W, H); return; }
    if (!this.bands) {
      this.bands = document.createElement('canvas'); this.bands.width = W; this.bands.height = H;
      const s = this.bands.getContext('2d')!;
      SKY.forEach(([y0, c], k) => { s.fillStyle = c; s.fillRect(0, y0, W, (SKY[k + 1]?.[0] ?? H) - y0); });
      for (const [y0] of SKY.slice(1)) for (let y = y0; y < y0 + DITHER_ROWS * CELL; y += CELL) for (let x = 0; x < W; x += CELL) {
        s.fillStyle = skyAt(x, y); s.fillRect(x, y, CELL, CELL);
      }
    }
    g.drawImage(this.bands, 0, 0);
  }

  /** The level's fares breathing at their caves, and the title copter flying across the screen over them. */
  private actors(g: CanvasRenderingContext2D, sc: Screen, view: View, t: number, dt: number) {
    if (!this.renderer) return;
    const c = this.world.copters[0]!, f = titleFlight(t);
    c.pilot = sc.s === 'pilot' ? PILOTS[sc.cursor]! : sc.s === 'pair' ? PILOTS[sc.at[0]]! : 'pilot' in sc ? sc.pilot : PILOTS[0]!;
    Object.assign(c, f, { x: view.x + f.x, y: view.y + f.y, ground: false });
    this.world.passengers = this.waiting;
    this.renderer.gold = new Set(this.copters[0] ? [0] : []);
    this.renderer.update(this.world, [], dt);
    this.renderer.draw(g, this.world, view);
  }

  /** Text items with a highlight bar and a flint cursor on the chosen one; the usual choice of a screen on a plate. */
  private items(g: CanvasRenderingContext2D, sc: Screen, cursor: number, t: number) {
    const labels = itemLabels(sc), subs = itemSubs(sc), lead = leads(sc);
    itemRects(sc).forEach((r, i) => {
      if (!r.w) return;
      const on = i === cursor, first = lead && i === 0, plated = using.touch || first, sub = subs[i], mid = r.x + r.w / 2;
      const big = first && textWidth(labels[i]!, 4) <= r.w - 24 ? 4 : LAYOUT.px, px = using.touch && textWidth(labels[i]!, big) > r.w - 24 ? 2 : big;
      const said = sub ? inTwo(sub, r.w - 16) : [], y = plated ? r.y + (r.h - textHeight(px) - said.length * 26) / 2 : r.y + LAYOUT.pad;
      if (plated) plate(g, r, first && (on || using.touch));
      else if (on) { g.fillStyle = 'rgba(20, 12, 28, 0.55)'; g.fillRect(r.x - 40, r.y, r.w + 80, r.h); }
      if (on && !using.touch) drawText(g, '>', r.x - 22 + Math.round(Math.sin(t * 6) * 1.5) * 2, y, LAYOUT.px, STONE, 'left');
      drawText(g, labels[i]!, mid, y, px, on && !using.touch ? GOLD : PLAIN);
      said.forEach((l, k) => drawText(g, l, mid, y + textHeight(px) + 12 + k * 20, 2, plated ? PLAIN : DIM));
    });
  }

  private pilots(g: CanvasRenderingContext2D, sc: Extract<Screen, { s: 'pilot' }>, t: number) {
    drawText(g, sc.mode === 'solo' ? 'Choose your pilot' : `${sc.mode === 'host' ? 'Invite' : 'Join'} a friend: choose your pilot`, W / 2, 156, 3, PLAIN);
    if (sc.level !== undefined) drawText(g, levelLine(sc.level), W / 2, 184, 2, GOLD);
    this.lineUp(g, i => i === sc.cursor, t);
  }

  /** The four pilots; those `on` hop. */
  private lineUp(g: CanvasRenderingContext2D, on_: (i: number) => boolean, t: number) {
    const L = LAYOUT;
    PILOTS.forEach((p, i) => {
      const x = pilotX(i), on = on_(i);
      g.fillStyle = on ? '#d8c8a8' : '#5a4a5a'; g.fillRect(x - 44, L.pilotFeet - 4, 88, 10); // stone slab
      g.fillStyle = '#241a1c'; g.fillRect(x - 44, L.pilotFeet + 6, 88, 4);
      if (this.set) {
        const a = this.set.m.sprites[pilotSprite(p)]!.anims.idle!, f = frameAt(a, t + i * 0.37), y = L.pilotFeet - (on ? hop(t) : 0);
        g.save(); g.translate(x, y); g.scale(L.pilotScale, L.pilotScale);
        drawFrame(g, this.set, a, f, 0, 0);
        g.restore();
        if (on) { const n = GLYPHS.note; g.save(); g.translate(x + 38, y - f.h * L.pilotScale + 14); g.scale(2, 2); drawArt(g, n, 0, 0, t); g.restore(); } // a happy note beside the head, clear of the line above
      }
      drawText(g, PILOT_NAMES[i]!, x, L.pilotFeet + 22, 2, on ? GOLD : DIM);
    });
  }

  /** Two choose at once: a numbered flag over each one's pilot, and their keys, lit while the computer sees them held. */
  private pair(g: CanvasRenderingContext2D, sc: Extract<Screen, { s: 'pair' }>, t: number, held: ReadonlySet<string>) {
    drawText(g, sc.trying ? 'Try your keys together' : 'Choose your pilots', W / 2, 156, 3, PLAIN);
    if (sc.level !== undefined) drawText(g, levelLine(sc.level), W / 2, 184, 2, GOLD);
    this.lineUp(g, i => sc.at.some((p, k) => p === i && !sc.ready[k]), t);
    sc.seats.forEach((sets, k) => {
      const mark = MARKS[k]!, x = pilotX(sc.at[k]!) - 58, keys = caps(sets), left = k ? 490 : 14, stone = stoneKey(sets);
      g.fillStyle = '#241a1c'; g.fillRect(x - 2, 208, 28, 28);
      g.fillStyle = mark.cloth; g.fillRect(x, 210, 24, 24);
      drawText(g, String(k + 1), x + 12, 215, 2, PLAIN);
      drawText(g, `${k + 1} ${PILOT_NAMES[sc.at[k]!]}${this.copters[k] == null ? '' : this.copters[k] ? ', golden' : ', wooden'}: ${sc.ready[k] ? 'ready' : `${stone} ${sc.trying ? 'to fly' : 'when ready'}`}`, left, 428, 2, sc.ready[k] ? GOLD : PLAIN, 'left');
      let at = left;
      for (const c of keys) {
        const w = textWidth(c.label, 2) + 12, lit = c.codes.some(code => held.has(code));
        g.fillStyle = lit ? '#fff6e0' : '#241a1c'; g.fillRect(at, 452, w, 26);
        g.fillStyle = lit ? mark.cloth : '#4a3840'; g.fillRect(at + 2, 454, w - 4, 22);
        drawText(g, c.label, at + w / 2, 458, 2, lit ? PLAIN : DIM);
        at += w + 6;
      }
    });
  }

  private bigCode(g: CanvasRenderingContext2D, code: string) {
    const w = textWidth(code, 9);
    drawText(g, 'Room code', W / 2, 168, 3, GOLD);
    g.fillStyle = 'rgba(20, 12, 28, 0.55)'; g.fillRect(W / 2 - w / 2 - 24, 196, w + 48, textHeight(9) + 24);
    drawText(g, code, W / 2, 208, 9, STONE);
  }

  private host(g: CanvasRenderingContext2D, sc: Extract<Screen, { s: 'host' }>, t: number, trouble: string) {
    this.bigCode(g, sc.code);
    drawText(g, 'The game starts when your friend is in', W / 2, 296, 2, PLAIN);
    this.items(g, sc, sc.cursor, t);
    drawText(g, trouble || (sc.shared ? SHARED[sc.shared] : 'Or tell them the code'), W / 2, linkY() - 21, 2, trouble ? ERROR : sc.shared ? GOLD : DIM); // a refused link is under it (index.html #link)
  }

  /** A guest whose link names the room: nothing to type. */
  private guest(g: CanvasRenderingContext2D, code: string, error: string, t: number) {
    this.bigCode(g, code);
    const wait = 'Looking for your friend';
    if (error) drawText(g, error, W / 2, 318, 2, ERROR); else drawText(g, wait + '...'.slice(0, Math.floor(t * 2) % 4), W / 2 - textWidth(wait, 3) / 2, 316, 3, PLAIN, 'left');
  }

  /** The code box and its button, with what is typed (the real ones, main.ts shows them on these screens, are clear). */
  private codeBox(g: CanvasRenderingContext2D, heading: string, prompt: string, error: string | null, verb: string, typed: Typed, busy = '') {
    drawText(g, heading, W / 2, 170, 3, GOLD);
    drawText(g, prompt, W / 2, 214, 2, PLAIN);
    const B = CODE_BOX, ty = B.y + 8, at = (n: number) => B.x + B.pad + n * 24;
    for (const [x, w] of [[B.x, B.w], [B.bx, B.bw]] as const) { g.fillStyle = '#d8c8a8'; g.fillRect(x, B.y, w, B.h); g.fillStyle = '#241a1c'; g.fillRect(x + 4, B.y + 4, w - 8, B.h - 8); }
    if (typed.on) { g.fillStyle = typed.to > typed.from ? '#8a5a30' : '#ffe890'; g.fillRect(at(typed.from) - 4, ty - 2, typed.to > typed.from ? (typed.to - typed.from) * 24 + 4 : 3, 32); }
    if (typed.text) drawText(g, typed.text, at(0), ty, 4, PLAIN, 'left'); else drawText(g, heading, at(0), ty + 4, 3, { ...DIM, fill: '#7a6a78' }, 'left');
    drawText(g, verb, B.bx + B.bw / 2, ty, 4, PLAIN);
    if (error || busy) drawText(g, error || busy, W / 2, 352, 2, error ? ERROR : PLAIN);
  }

  private pad(g: CanvasRenderingContext2D, s: Setup) {
    const [now, more] = padLines(s);
    drawText(g, 'Set up a gamepad', W / 2, 170, 3, GOLD);
    drawText(g, now, W / 2, 214, 4, STONE);
    drawText(g, more, W / 2, 256, 2, PLAIN);
    PAD_ACTIONS.forEach((a, i) => {
      const x = s.got[i], on = i === s.got.length && s.pad !== null;
      drawText(g, a.ask, 250, 290 + i * 26, 2, on ? GOLD : x ? PLAIN : DIM, 'left');
      drawText(g, !x ? on ? '...' : '-' : 'b' in x ? `Button ${x.b}` : `Axis ${x.a} ${x.dir > 0 ? '+' : '-'}`, 580, 290 + i * 26, 2, on ? GOLD : x ? PLAIN : DIM, 'left');
    });
  }

  private controls(g: CanvasRenderingContext2D, sc: Screen, cursor: number, t: number) {
    const [what, left, right] = CONTROL_X;
    drawText(g, 'Controls', what, 170, 3, GOLD, 'left');
    if (using.touch) {
      CONTROLS_TOUCH.forEach(([label, how], i) => { drawText(g, label, what, 204 + i * 31, 3, DIM, 'left'); drawText(g, how, 500, 204 + i * 31, 3, PLAIN, 'left'); });
      return this.items(g, sc, cursor, t);
    }
    drawText(g, 'Left pilot', left, 170, 3, GOLD, 'left');
    drawText(g, 'Right pilot', right, 170, 3, GOLD, 'left');
    CONTROLS.forEach((row, i) => row.forEach((text, k) => drawText(g, text, CONTROL_X[k]!, 204 + i * 30, 3, k ? PLAIN : DIM, 'left')));
    this.items(g, sc, cursor, t);
  }
}

/** Where the columns of the controls screen start: what, left pilot, right pilot. */
export const CONTROL_X = [36, 510, 732] as const;
const CHOOSE = 'Up/Down: move · Enter: choose';
/** The title's hint: a browser shows no gamepad before its first button press. */
export const WAKE = `${CHOOSE} · Gamepad: press a button`;
/** The title's note for a pad the browser knows. */
export const PAD_READY = 'Gamepad: d-pad or stick flies · A: stone, choose · B: gear · Start: menu';
/** The same with touch. */
export const TOUCH_HINT: Record<Screen['s'], string> = {
  title: 'Tap to choose', online: 'Tap to choose', start: 'Tap to choose', course: 'Tap to choose', race: 'Tap to choose', pilot: 'Tap a pilot to fly', pair: 'This needs two keyboards or gamepads', host: 'Send the link, or tell your friend the code',
  join: 'Type the code, then tap Join', code: 'Type the code, then tap Go', controls: 'The buttons show in flight', sound: 'Tap to change', pad: 'The gamepad answers here',
};
/** The row at the bottom: the keys, or on the title screen a `note`. */
export function hintOf(sc: Screen, note = '', copters: Copters = []): string {
  if (sc.s === 'join' && sc.invited) return using.touch ? 'Hold on, or tap Back' : 'Esc: back';
  if (using.touch && swaps(sc, copters)) return 'Tap a pilot to fly · Tap the button for the other copter';
  if (using.touch) return (sc.s === 'title' && note) || TOUCH_HINT[sc.s];
  switch (sc.s) {
    case 'title': return note || WAKE;
    case 'online': case 'start': case 'course': case 'race': case 'host': return `${CHOOSE} · Esc: back`;
    case 'pilot': return `Left/Right: choose · ${swaps(sc, copters) ? 'Up/Down: copter · ' : ''}Enter: fly · Esc: back`;
    case 'pair': return sc.trying ? 'Hold pedal and lean, both, then your stone. Dark keys are lost: use a gamepad' : copters.some(c => c !== null) ? 'Left/Right: choose · Up/Down: golden or wooden copter · Esc: back' : 'Left/Right: choose · Esc: back · Gamepad: press a button for pilot 2';
    case 'join': return 'Enter: join · Esc: back';
    case 'code': return 'Enter: go · Esc: back';
    case 'controls': return `${EITHER_SIDE} · M: sound on or off · Esc: back`;
    case 'sound': return 'Left/Right: softer, louder · M: on or off, anywhere · Esc: back';
    case 'pad': return sc.setup.got.length === PAD_ACTIONS.length ? 'Stone or Enter: title' : 'Esc on the keyboard: back';
  }
}
