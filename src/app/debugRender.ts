import type { Copter, PilotInput } from '../core/copter';
import { caveByNumber, type Level } from '../core/level';
import { grow, overlaps, type Rect } from '../core/geom';
import { payment } from '../core/fare';
import { tally } from '../core/goal';
import { isLeaving, ridersOf } from '../core/passengers';
import { pteroAt, pteroBox } from '../core/ptero';
import { spidersNow } from '../core/spider';
import { suppliesFor, tuningOf } from '../core/upgrades';
import { canopy } from '../core/stone';
import { waterNow } from '../core/water';
import type { World } from '../core/world';
import type { View } from './camera';
import { drawText } from './bubble';
import { toRoman } from './roman';
import { FRUIT, ICONS, LEAFLET, SUPPLY_MARKS } from './gearArt';
import { leavesLeft } from '../core/overboard';
import { drawAmount } from './nuggets';
import { RED } from './failed';
import { drawPixels } from './pixelArt';
import { drawKept, drawText as drawPixelText, PLAIN, textWidth, type TextStyle } from './pixelFont';
import { pilotName } from './menu';
import { MARKS } from './pilotMarks';
import { passengerPose } from './look';
import { using } from './using';
import { besideWidth, DOT, mapScale, minimap, type MarkerKind } from './minimap';
import { SEEN_CELL, seenAt, seenOf, type Seen } from './terrain/caveLight';

/** Moves the context into world coordinates for one view; undo with g.restore(). */
export function enterView(g: CanvasRenderingContext2D, view: View) {
  g.save();
  g.translate(-Math.round(view.x), -Math.round(view.y));
}

/** Draws at a point of the world, but at screen size however small the view will be shown; `draw` gets the point to draw at. The context must be in the view. */
export function pinned(g: CanvasRenderingContext2D, view: View, x: number, y: number, draw: (x: number, y: number) => void) {
  const z = view.z ?? 1;
  if (z === 1) return draw(x, y);
  g.save();
  g.translate(Math.round(x), Math.round(y));
  g.scale(1 / z, 1 / z);
  draw(0, 0);
  g.restore();
}

/**
 * The backdrop: rock, water, wind and caves (tree, stone, fruit and pterodactyl are sprites; their boxes are in drawDebugActors).
 * `clear` false keeps whatever sky is already drawn behind it (the title menu's).
 */
export function drawWorld(g: CanvasRenderingContext2D, w: World, view: View, clear = true) {
  const T = w.T, lv = w.level;
  if (clear) { g.fillStyle = '#2b2440'; g.fillRect(0, 0, view.w, view.h); }
  enterView(g, view);

  g.fillStyle = 'rgba(120,200,255,0.10)';
  for (const z of lv.wind) g.fillRect(z.area.x, z.area.y, z.area.w, z.area.h);
  g.fillStyle = '#6b5a4a';
  for (const r of lv.solids) g.fillRect(r.x, r.y, r.w, r.h);
  g.fillStyle = 'rgba(60,120,200,0.7)';
  for (const r of waterNow(lv, w.t)) g.fillRect(r.x, r.y, r.w, r.h);

  for (const c of lv.caves) {
    g.fillStyle = '#e8c070'; g.fillRect(c.x, c.floor - 4, c.w, 4);
    g.fillStyle = '#1a1420'; g.fillRect(c.x + c.w / 2 - 35, c.floor - 120, 70, 120);
    drawPixelText(g, toRoman(c.n), c.x + c.w / 2, c.floor - 144, 2, PLAIN);
  }
  g.restore();
}

/** Placeholder boxes for the tree, stone, fruit, ptero, passengers and copters: the fallback before the sprites load, and the ?debug overlay. */
export function drawDebugActors(g: CanvasRenderingContext2D, w: World, me: number, view: View) {
  const T = w.T, lv = w.level;
  enterView(g, view);
  const leaves = canopy(lv, T);
  if (leaves && lv.tree) {
    g.fillStyle = '#5a3a22'; g.fillRect(lv.tree.x - 10, leaves.y + leaves.h, 20, lv.tree.y - leaves.y - leaves.h);
    g.fillStyle = '#3f7a3a'; g.fillRect(leaves.x, leaves.y, leaves.w, leaves.h);
  }
  if (w.fruit) { g.fillStyle = '#e04040'; g.fillRect(w.fruit.x - 8, w.fruit.y - 8, 16, 16); }
  if (w.stone && w.stone.gone <= 0) {
    const s = w.stone, S = T.stone;
    if (s.heldBy !== null) { g.strokeStyle = '#c8b890'; g.beginPath(); g.moveTo(s.x, s.y - S.h / 2 - S.rope); g.lineTo(s.x, s.y - S.h / 2); g.stroke(); }
    g.fillStyle = '#9a9a9a'; g.fillRect(s.x - S.w / 2, s.y - S.h / 2, S.w, S.h);
  }
  if (lv.ptero && w.ptero && w.ptero.out <= 0) {
    const p = pteroAt(lv.ptero, w.t, T);
    g.fillStyle = '#b05030'; g.fillRect(p.x - T.ptero.w / 2, p.y - 8, T.ptero.w, 16);
    g.fillRect(p.x + p.dir * 50 - 15, p.y - 25, 30, 25);
  }
  spidersNow(w).forEach((p, i) => { // the thread, the body's box, and its eyes
    g.fillStyle = '#d8cfb8'; g.fillRect(p.x, lv.spiders![i]!.top, 1, p.y - lv.spiders![i]!.top);
    g.fillStyle = p.up ? '#6a4a30' : '#8a5a30'; g.fillRect(p.x - T.spider.w / 2, p.y, T.spider.w, T.spider.h);
    g.fillStyle = '#e0fff6'; g.fillRect(p.x - 8, p.y + 46, 4, 4); g.fillRect(p.x + 4, p.y + 46, 4, 4);
  });
  for (const p of w.passengers) {
    if (p.state === 'riding' || p.state === 'walking') continue;
    const c = caveByNumber(lv, isLeaving(p) ? p.to : p.from), x = p.x;
    g.fillStyle = p.weight === 'heavy' ? '#d070d0' : p.weight === 'light' ? '#f0a0a0' : '#f0d0a0';
    g.fillRect(x - 12, c.floor - 80, 24, 80);
    if (p.state === 'waiting') drawPixelText(g, `>${toRoman(p.to)}`, x, c.floor - 104, 2, PLAIN);
  }
  for (const c of w.copters) {
    if (c.dead > 0) continue;
    g.save(); g.translate(c.x, c.y); g.rotate(c.ang * Math.PI / 180);
    g.globalAlpha = c.hurt > 0 && Math.floor(w.t * 10) % 2 ? 0.4 : 1;
    g.fillStyle = c.id === me ? '#e0a040' : '#40a0e0';
    g.fillRect(-T.copter.w / 2, T.copter.h / 2 - 26, T.copter.w, 8);
    g.fillRect(-T.copter.w / 2, T.copter.h / 2 - 4, T.copter.w, 4);
    g.fillRect(-3, -T.copter.h / 2, 6, T.copter.h - 26);
    g.fillRect(-84, -T.copter.h / 2 - 4, 168, 4);
    const rider = w.passengers.find(p => p.state === 'riding' && p.copter === c.id);
    if (rider) { g.fillStyle = '#f0d0a0'; g.fillRect(-40, T.copter.h / 2 - 60, 20, 34); }
    g.restore();
  }
  g.restore();
}

const MARK: Record<MarkerKind, string> = { me: '#e0a040', friend: '#40a0e0', waiting: '#f0d0a0', impatient: '#ff6040', swimming: '#ffffff', stone: '#c0c0c0', fruit: '#e04040', ptero: '#b05030', spider: '#b05030', flood: '#80e0ff' };

/** The minimap's largest size and its gap to the screen's edges. */
const MAP = { w: 240, h: 140, gap: 12 };
/** For two on one computer: top centre, small, with their panels in the corners. */
const PAIR = { w: 240, h: 100, panel: 346 };
/** The most room for two's map, and the room at each side for the caves' numbers: on so small a map they would crowd. A race's has none. */
export const pairMap = (lv: Level) => ({ w: PAIR.w, h: PAIR.h, side: lv.race ? 0 : besideWidth(lv) });
/** Is the game's picture shown with fewer pixels than it has (a small window or phone)? Strokes 1 px wide are lost there. */
export const fewPixels = (win: Pick<Window, 'innerWidth' | 'innerHeight' | 'devicePixelRatio'>) => Math.min(win.innerWidth, win.innerHeight * 16 / 9) * win.devicePixelRatio < 960;
/** Kept between changes: asking the browser for the window's size several times a frame is slow. */
let isSmall = false;
if (typeof window !== 'undefined') { const look = () => { isSmall = fewPixels(window); }; look(); window.addEventListener?.('resize', look); }
/** The same for a pilot alone. On a shrunk picture, and on a phone, its numbers are large and beside it too, in the same room. */
export const soloMap = (lv: Level, small = isSmall || using.touch) => { const side = small && !lv.race ? besideWidth(lv) : 0; return { w: MAP.w - 2 * side, h: MAP.h, side }; };
/** The caves' numbers on the map: no colour a dot has. */
const STATION: TextStyle = { fill: '#cfc6f2', outline: '#241a1c' };
/** The level, the fares, and how many passengers may still be lost. */
export const title = (w: World) => {
  const { total, spare } = tally(w);
  return `${w.level.name}   fares ${w.delivered}/${total}   ${spare < 0 ? 'too many lost' : spare ? `may lose ${spare}` : 'lose nobody'}`;
};

/** How far a pilot's row of stamina and nuggets reaches, from 10: to the gear key's item, or without one to the end of the number. */
const rowWidth = (w: World, id: number) => tuningOf(w, id).active ? 330 : 248 + textWidth(String(nuggetsOf(w, id)), 2);
const nuggetsOf = (w: World, id: number) => w.stats.pilots.find(p => p.id === id)?.nuggets ?? 0;

/** The screen boxes drawHud fills, for the passengers' clouds to keep clear of. */
export function hudBoxes(w: World, me: number): Rect[] {
  const box = soloMap(w.level), s = mapScale(w.level, box.w, box.h), mw = w.level.width * s + 2 * box.side, mh = w.level.height * s, riders = ridersOf(w, me).length;
  const map = { x: w.T.screen.w - mw - MAP.gap - 4, y: MAP.gap - 4, w: mw + 8, h: mh + 8 };
  if (w.level.race) return [{ x: 10, y: 8, w: 330, h: 64 }, { x: w.T.screen.w / 2 - 92, y: 8, w: 184, h: 44 }, map]; // place, lap and stamina; the clock
  return [
    { x: 10, y: 8, w: textWidth(title(w), 2) + 12, h: 26 },
    { x: 10, y: 34, w: rowWidth(w, me), h: 34 }, // stamina, nuggets, bumpers, pouch, the gear key's item
    ...(riders ? [{ x: 10, y: 60, w: 180, h: 30 + (riders - 1) * 26 }] : []),
    map,
  ];
}

/** The same for two on one computer: each pilot's panel, then the map and the line under it. */
export const pairBoxes = (w: World): Rect[] => pairParts(w).flat();
/** Only the two panels. */
export const pairPanels = (w: World): Rect[] => pairParts(w).slice(0, 2).flat();
function pairParts(w: World): [Rect[], Rect[], Rect[]] {
  const m = w.T.screen.w, box = pairMap(w.level), s = mapScale(w.level, box.w, box.h), mw = w.level.width * s + 8 + 2 * box.side, mh = w.level.height * s, tw = (w.level.race ? 180 : textWidth(pairTitle(w), 2)) + 8;
  const panel = (id: number, x: number) => { const n = ridersOf(w, id).length; return [{ x: x + 10, y: 6, w: w.level.race ? 328 : Math.min(328, rowWidth(w, id)), h: w.level.race ? 90 : 64 }, // a race's bar is lower
     ...(n ? [{ x: x + 10, y: 70, w: 180, h: 20 + (n - 1) * 26 }] : [])]; };
  return [panel(0, 0), panel(1, m - PAIR.panel), [{ x: (m - mw) / 2, y: MAP.gap - 4, w: mw, h: mh + 8 }, { x: (m - tw) / 2, y: MAP.gap + mh + 4, w: tw, h: 26 }]];
}

/** How solid a part of the display is: see-through with a copter behind it, solid again 40 px away. */
export function seeThrough(w: World, view: View, part: Rect): number {
  const z = view.z ?? 1, half = w.T.copter.drawn / 2 * z;
  const gap = Math.min(...w.copters.map(c => { // up to its flag, which keeps its size, and down to its skids
    const x = (c.x - view.x) * z, y = (c.y - view.y) * z;
    return Math.max(part.x - x - half, x - half - part.x - part.w, part.y - y - 75 * z, y - 100 * z - 30 - part.y - part.h);
  }));
  return Math.min(1, Math.max(0.35, 0.35 + gap / 60));
}

const onScreen = (rects: readonly Rect[], view: View): Rect[] => { const z = view.z ?? 1; return rects.map(r => ({ x: (r.x - view.x) * z, y: (r.y - view.y) * z, w: r.w * z, h: r.h * z })); };
/** Everyone on foot or in the water, and the pterodactyl with its wings, on the screen. */
function alive(w: World, view: View): Rect[] {
  const bird = pteroBox(w), out = [...(bird ? [grow(bird, 24)] : []), ...spidersNow(w).flatMap(p => p.box ? [grow(p.box, 24)] : [])];
  for (const p of w.passengers) { const q = passengerPose(p, w); if (q.copter === null) out.push({ x: q.x - 20, y: q.y - 84, w: 40, h: 84 }); }
  return onScreen(out, view);
}
/** What else a pilot looks for, on the screen: all of them, the tree, the stone and a fruit. */
export function lookedFor(w: World, view: View): Rect[] {
  const T = w.T, leaves = canopy(w.level, T), out: Rect[] = [];
  if (leaves && w.level.tree) out.push({ ...leaves, h: w.level.tree.y - leaves.y });
  if (w.stone && w.stone.gone <= 0) out.push({ x: w.stone.x - T.stone.w / 2, y: w.stone.y - T.stone.h / 2, w: T.stone.w, h: T.stone.h });
  if (w.fruit) out.push({ x: w.fruit.x - 12, y: w.fruit.y - 12, w: 24, h: 24 });
  return [...onScreen(out, view), ...alive(w, view)];
}
/** The copters on the screen, up to their flags and down to their skids. */
export const copterBoxes = (w: World, view: View): Rect[] => w.copters.map(c => {
  const z = view.z ?? 1, half = w.T.copter.drawn / 2 * z;
  return { x: (c.x - view.x) * z - half, y: (c.y - view.y) * z - 100 * z - (view.z ? 30 : 0), w: 2 * half, h: 175 * z + (view.z ? 30 : 0) };
});
/** How solid the map should be: see-through with a copter behind it, and half so with anything else that matters, the `clouds` (screen px) too. `two`: with the line under it. */
export function mapSolid(w: World, view: View, clouds: readonly Rect[], two: boolean): number {
  const parts = two ? pairBoxes(w).slice(-2) : hudBoxes(w, -1).slice(-1), hides = [...lookedFor(w, view), ...clouds].some(r => parts.some(p => overlaps(r, p)));
  return Math.min(hides ? 0.5 : 1, seeThrough(w, view, two ? midPart(w) : parts[0]!));
}
/** How solid the backing of a pilot's own text, `parts`, should be: see-through with a copter behind it, half so with someone or the pterodactyl. */
const textSolid = (w: World, view: View, living: readonly Rect[], parts: readonly Rect[]): number =>
  Math.min(living.some(r => parts.some(p => overlaps(r, p))) ? 0.5 : 1, ...parts.map(p => seeThrough(w, view, p)));
/** How solid each part of the display should be: the map, then the text of the pilot, or of each of two. */
export function hudSolid(w: World, view: View, clouds: readonly Rect[], crew: readonly number[]): number[] {
  const two = crew.length > 1, living = alive(w, view), texts = two ? pairParts(w).slice(0, 2) : [hudBoxes(w, crew[0]!).slice(0, -1)];
  return [mapSolid(w, view, clouds, two), ...texts.map(parts => textSolid(w, view, living, parts))];
}
/** How solid the text and marks on a part `solid` this much are: they stay readable when it is see-through. */
const ink = (solid: number) => 0.7 + 0.3 * solid;
/** A dark backing for text over the scenery, one shape however the boxes overlap. */
export function backing(g: CanvasRenderingContext2D, boxes: readonly Rect[], solid: number) {
  g.save(); g.globalAlpha = solid; g.fillStyle = 'rgba(16, 10, 24, 0.65)';
  g.beginPath(); for (const b of boxes) g.rect(b.x, b.y, b.w, b.h); g.fill();
  g.restore();
}
/** What `draw` writes over the scenery: on a backing that is `solid` this much, itself readable whatever is behind it. */
export function written(g: CanvasRenderingContext2D, boxes: readonly Rect[], solid: number, draw: () => void) {
  backing(g, boxes, solid);
  g.save(); g.globalAlpha = ink(solid); draw(); g.restore();
}
/** The map's next solidity on its way to `to`: quickly out of the way, slowly back, so that what comes and goes does not make it flicker. */
export const calmly = (now: number, to: number, dt: number): number => to < now ? Math.max(to, now - 4 * dt) : Math.min(to, now + 0.8 * dt);

/** Did this tick's press of the gear key come to nothing: still recovering, or nothing for it to do (gearKey.ts)? */
export const gearRefused = (w: World, me: number, inp: Pick<PilotInput, 'useGear'>) =>
  inp.useGear && !!tuningOf(w, me).active && !w.events.some(e => e.type === 'gearUsed' && e.copter === me);
/** Seconds the gear icon shakes, crossed out, after a refused press. */
export const REFUSED = 0.5;

/** `refused`: seconds left of the sign for a refused gear press; `solid`: how solid the map and the text are (hudSolid). */
export function drawHud(g: CanvasRenderingContext2D, w: World, me: number, view: View, refused = 0, solid: readonly number[] = [1, 1]) {
  written(g, hudBoxes(w, me).slice(0, -1), solid[1]!, () => {
    drawKept(g, title(w), 16, 14, 2, PLAIN, 'left');
    drawPanel(g, w, me, refused);
  });
  drawFailing(g, w);
  drawMap(g, w, me, view, solid[0]);
}
const drawFailing = (g: CanvasRenderingContext2D, w: World) => { if (w.failing > 0) drawPixelText(g, 'Too many passengers lost!', w.T.screen.w / 2, 150, 4, RED); };

const pairTitle = (w: World) => { const { total, spare } = tally(w); return `Fares ${w.delivered}/${total} · ${spare < 0 ? 'too many lost' : spare ? `may lose ${spare}` : 'lose nobody'}`; };
/** Two pilots on one computer: pilot 1's panel top left, pilot 2's top right, the map between them. `refused`: as above, for each. */
export function drawPairHud(g: CanvasRenderingContext2D, w: World, crew: readonly number[], view: View, refused: readonly number[], solid: readonly number[] = [1, 1, 1]) {
  crew.forEach((id, i) => inCorner(g, w, i, solid[i + 1]!, () => drawPanel(g, w, id, refused[i])));
  drawFailing(g, w);
  underMap(g, w, crew, view, solid[0]!, y => drawKept(g, pairTitle(w), w.T.screen.w / 2, y + 6, 2, PLAIN));
}
/** Two's map, and what `draw` writes under it, from the row it is given. */
export function underMap(g: CanvasRenderingContext2D, w: World, crew: readonly number[], view: View, solid: number, draw: (y: number) => void) {
  const y = drawMap(g, w, crew, view, solid);
  written(g, pairBoxes(w).slice(-1), solid, () => draw(y));
}
/** The map and the line under it. */
export const midPart = (w: World): Rect => { const [map, line] = pairBoxes(w).slice(-2) as [Rect, Rect]; return { x: Math.min(map.x, line.x), y: map.y, w: Math.max(map.w, line.w), h: line.y + line.h - map.y }; };
/** Pilot `i`'s name on their colour, and what `draw` puts under it, as if in the left corner. */
export function inCorner(g: CanvasRenderingContext2D, w: World, i: number, solid: number, draw: () => void) {
  backing(g, pairParts(w)[i]!, solid);
  g.save(); g.globalAlpha = ink(solid); g.translate(i ? w.T.screen.w - PAIR.panel : 0, 0);
  const name = `${i + 1} ${pilotName(w.copters.find(c => c.id === i)?.pilot ?? '')}`;
  g.fillStyle = '#241a1c'; g.fillRect(14, 8, textWidth(name, 2) + 16, 24);
  g.fillStyle = MARKS[i]!.cloth; g.fillRect(16, 10, textWidth(name, 2) + 12, 20);
  drawKept(g, name, 22, 13, 2, PLAIN, 'left');
  draw();
  g.restore();
}

/** One pilot's nuggets, gear, stamina, and where their riders go. */
function drawPanel(g: CanvasRenderingContext2D, w: World, me: number, refused = 0) {
  const c = w.copters.find(k => k.id === me), T = w.T;
  drawAmount(g, nuggetsOf(w, me), 236, 38, 2);
  if (c) {
    const A = tuningOf(w, me).active;
    if (A) { // dim while it recovers, the bar filling up until it is ready
      const icon = ICONS[A.id]!, x = 308 + (refused > 0 ? (Math.floor(refused * 20) % 2 ? 3 : -3) : 0);
      const solid = g.globalAlpha;
      if (c.wait > 0 && !refused) g.globalAlpha = solid * 0.45;
      drawPixels(g, icon, x, 34, 2);
      g.globalAlpha = solid;
      if (refused > 0) {
        const x1 = x + icon[0]!.length * 2, y1 = 34 + icon.length * 2;
        g.save(); g.lineCap = 'round';
        for (const [colour, width] of [['#241a1c', 7], ['#ff8070', 3]] as const) {
          g.strokeStyle = colour; g.lineWidth = width;
          g.beginPath(); g.moveTo(x, 34); g.lineTo(x1, y1); g.moveTo(x1, 34); g.lineTo(x, y1); g.stroke();
        }
        g.restore();
      }
      g.fillStyle = '#000a'; g.fillRect(304, 60, 32, 6);
      g.fillStyle = c.wait > 0 ? '#e0a040' : '#60d060'; g.fillRect(306, 62, Math.round(28 * (1 - c.wait / A.wait)), 2);
    }
    if (c.pouch > 0) drawPixels(g, FRUIT, 62, 56, 2);
    for (let i = 0; i < c.plates; i++) { g.fillStyle = '#f4ead2'; g.fillRect(18 + i * 14, 58, 10, 5); }
    const leaves = leavesLeft(w);
    for (let i = 0; i < leaves; i++) drawPixels(g, LEAFLET, 98 + i * 18, 56, 2); // both pilots' together
    suppliesFor(w, me).forEach((id, i) => drawPixels(g, SUPPLY_MARKS[id]!, 102 + leaves * 18 + i * 14, 57, 2)); // one-time items at work, after the leaves
    drawStamina(g, c, 40, tuningOf(w, c.id));
    ridersOf(w, me).forEach((r, i) => { drawKept(g, 'to', 16, 70 + i * 26, 2, PLAIN, 'left'); drawText(g, toRoman(r.to), 45, 66 + i * 26, '#1a1420'); drawText(g, toRoman(r.to), 44, 65 + i * 26, '#fff6e0'); drawAmount(g, payment(r, tuningOf(w, me)).total, 126, 71 + i * 26, 2); });
  }
}

/** Where on the stamina bar (px from its left end) resting stops refilling; null when a rest fills it (a race). */
export const restNotch = (T: Pick<World['T'], 'stamina'>) => T.stamina.restTo < T.stamina.max ? 2 * T.stamina.restTo : null;

export function drawStamina(g: CanvasRenderingContext2D, c: Copter, y: number, T: Pick<World['T'], 'stamina'>) {
  g.fillStyle = '#000a'; g.fillRect(16, y, 204, 14);
  g.fillStyle = c.stamina > 30 ? '#60d060' : '#e06040'; g.fillRect(18, y + 2, 2 * c.stamina, 10);
  const notch = restNotch(T); // how far a rest refills: the rest of the bar is the tree's fruit
  if (notch !== null) { g.fillStyle = '#fff6e0'; g.fillRect(17 + notch, y - 2, 2, 18); }
}

const paths = new WeakMap<Seen, { count: number; scale: number; path: Path2D }>();
/** The seen cells as one path on the map (made again only when more is seen). */
function seenPath(s: Seen, scale: number): Path2D {
  let p = paths.get(s);
  if (!p || p.count !== s.count || p.scale !== scale) {
    const path = new Path2D(), c = SEEN_CELL * scale;
    for (let j = 0; j < s.rows; j++) for (let i = 0; i < s.cols; i++) if (s.cells[j * s.cols + i]) path.rect(i * c, j * c, c + 0.5, c + 0.5);
    paths.set(s, p = { count: s.count, scale, path });
  }
  return p.path;
}

/** The minimap: in the top right corner, or for two on one computer top centre. Gives back the row it ends on. */
export function drawMap(g: CanvasRenderingContext2D, w: World, me: number | readonly number[], view: View, solid = 1): number {
  const seen = w.level.biome === 'caves' ? seenOf.get(w) : undefined; // the caves: only what light has shown
  const two = typeof me !== 'number', box = two ? pairMap(w.level) : soloMap(w.level), line = two || !box.side ? 1 : 2, m = minimap(w, me, view, box.w, box.h, box.side > 0, w.level.biome === 'caves' ? (x, y) => !!seen && seenAt(seen, x, y) : undefined), ox = two ? Math.round((w.T.screen.w - m.w) / 2) : w.T.screen.w - m.w - MAP.gap - box.side, oy = MAP.gap;
  g.save(); g.translate(ox, oy); g.globalAlpha = solid;
  g.fillStyle = '#000a'; g.fillRect(-2 - box.side, -2, m.w + 4 + 2 * box.side, m.h + 4);
  if (box.side) g.fillRect(-2, -2, m.w + 4, m.h + 4); // the level itself darker than the strips of numbers
  if (seen) { g.save(); g.clip(seenPath(seen, m.scale)); }
  g.fillStyle = '#6b5a4a'; for (const r of m.rocks) g.fillRect(r.x, r.y, Math.max(1, r.w), Math.max(1, r.h));
  g.fillStyle = '#3c78c8'; for (const r of m.water) g.fillRect(r.x, r.y, r.w, r.h);
  if (seen) g.restore();
  // two pilots' picture may reach past the level: only what is of the level is framed
  const v = m.view, x0 = Math.max(0, v.x), y0 = Math.max(0, v.y);
  g.globalAlpha = ink(solid); // only the land fades far
  g.strokeStyle = '#fff6'; g.lineWidth = line; g.strokeRect(x0, y0, Math.min(m.w, v.x + v.w) - x0, Math.min(m.h, v.y + v.h) - y0);
  // from a number beside the map to its pad
  if (box.side) { g.fillStyle = STATION.fill; g.globalAlpha = ink(solid) * 0.5; m.stations.forEach((k, i) => { const c = w.level.caves[i]!, x = c.x * m.scale, end = (c.x + c.w) * m.scale, y = Math.round(c.floor * m.scale); if (k.x < 0) g.fillRect(-2, y, x + 2, line); else g.fillRect(end, y, m.w + 2 - end, line); }); }
  for (const k of m.stations) { g.globalAlpha = ink(solid) * (k.flooded ? 0.45 : 1); drawKept(g, k.text, k.x + 1, k.y + 1, k.px, STATION, 'left'); }
  g.globalAlpha = ink(solid);
  for (const k of m.markers) {
    g.fillStyle = '#241a1c'; g.fillRect(k.x - DOT / 2 - 1, k.y - DOT / 2 - 1, DOT + 2, DOT + 2); // stands out on a number too
    g.fillStyle = two && (k.kind === 'me' || k.kind === 'friend') ? MARKS[k.kind === 'me' ? 0 : 1].cloth : MARK[k.kind]; g.fillRect(k.x - DOT / 2, k.y - DOT / 2, DOT, DOT);
  }
  g.restore();
  return oy + m.h;
}
