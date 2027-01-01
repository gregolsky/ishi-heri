import { overlaps, type Rect } from '../core/geom';
import type { Level } from '../core/level';
import { flooded, isLeaving } from '../core/passengers';
import { pteroAt } from '../core/ptero';
import { spidersNow } from '../core/spider';
import { riseEnd, RISE_WARN, waterNow } from '../core/water';
import type { World } from '../core/world';
import type { View } from './camera';
import { moodOf, passengerPose } from './look';
import { textHeight, textWidth } from './pixelFont';
import { toRoman } from './roman';

export type MarkerKind = 'me' | 'friend' | 'waiting' | 'impatient' | 'swimming' | 'stone' | 'fruit' | 'ptero' | 'spider' | 'flood';
export interface Marker { kind: MarkerKind; x: number; y: number }
/** A cave's number on the map: its text, its plate, and whether the water has closed the cave. */
export interface Station extends Rect { text: string; px: number; flooded: boolean }

export interface Minimap { w: number; h: number; scale: number; rocks: Rect[]; water: Rect[]; view: Rect; stations: Station[]; markers: Marker[] }

/** How much a level shrinks to fit a box no bigger than maxW×maxH. */
export const mapScale = (lv: { width: number; height: number }, maxW: number, maxH: number) => Math.min(maxW / lv.width, maxH / lv.height);

/** The side of a dot. */
export const DOT = 6;

type Plate = Omit<Station, 'flooded'>;
const plates = new WeakMap<Level, Map<string, Plate[]>>();
/** Where the caves' numbers go: on the map, or `beside` it. */
export function stationsOf(lv: Level, scale: number, beside = false): Plate[] {
  const known = plates.get(lv) ?? new Map<string, Plate[]>(), key = `${scale} ${beside}`, out = known.get(key) ?? (beside ? besideMap : onMap)(lv, scale);
  plates.set(lv, known.set(key, out));
  return out;
}
/** At least so far apart, plate to plate: 2 px more between the letters themselves. */
const APART = 2;
/** Small, under the middle of their pads, or as near to that as they fit, apart from one another and clear of the rows of the pads where the dots stand. */
function onMap(lv: Level, scale: number): Plate[] {
  const W = Math.floor(lv.width * scale), H = Math.floor(lv.height * scale), out: Plate[] = [];
  const dots = lv.caves.map((c): Rect => ({ x: c.x * scale, y: c.floor * scale - DOT - 1, w: c.w * scale, h: DOT + 1 }));
  for (const c of lv.caves) {
    const text = toRoman(c.n), w = textWidth(text, 1) + 2, h = textHeight(1) + 2, x = (c.x + c.w / 2) * scale - w / 2, y = c.floor * scale + 1;
    let best: Rect = { x, y, w, h }, far = Infinity;
    for (let px = 0; px <= W - w; px++) for (let py = 0; py <= H - h; py++) {
      const r = { x: px, y: py, w, h }, d = Math.hypot(px - x, py - y) + (dots.some(o => overlaps(r, o)) ? 1000 : 0); // under a dot only if there is no room elsewhere
      const wide = { x: px - APART, y: py - APART, w: w + 2 * APART, h: h + 2 * APART };
      if (d < far && !out.some(o => overlaps(wide, o))) { best = r; far = d; }
    }
    out.push({ text, px: 1, ...best });
  }
  return out;
}
/** Large, in a column at the side nearer to their pad (from the middle third: at the side with more room), level with it or pushed apart. */
function besideMap(lv: Level, scale: number): Plate[] {
  const h = textHeight(2) + 2, W = lv.width * scale, bottom = lv.height * scale - h, out: Plate[] = [];
  const off = (c: Level['caves'][number]) => (c.x + c.w / 2) / lv.width - 0.5, cols: Level['caves'][] = [[], []];
  for (const c of [...lv.caves].sort((a, b) => Math.abs(off(b)) - Math.abs(off(a)))) {
    const [l, r] = cols.map(col => Math.min(...col.map(k => Math.abs(k.floor - c.floor)))) as [number, number];
    cols[Math.abs(off(c)) < 1 / 6 && l !== r ? +(r > l) : +(off(c) >= 0)]!.push(c);
  }
  for (const [side, col] of cols.entries()) {
    const left = side === 0, ys: number[] = [];
    col.sort((a, b) => a.floor - b.floor);
    for (const c of col) ys.push(Math.max(0, Math.round(c.floor * scale - h / 2), (ys.at(-1) ?? -99) + h + APART));
    for (let i = ys.length - 1, most = bottom; i >= 0; i--) { ys[i] = Math.min(ys[i]!, most); most = ys[i]! - h - APART; }
    col.forEach((c, i) => { const text = toRoman(c.n), w = textWidth(text, 2) + 2; out[lv.caves.indexOf(c)] = { text, px: 2, x: left ? -4 - w : W + 4, y: ys[i]!, w, h }; });
  }
  return out;
}
/** The room a map with its numbers beside it needs at each side. */
export const besideWidth = (lv: Level) => Math.max(...lv.caves.map(c => textWidth(toRoman(c.n), 2))) + 8;

/**
 * The whole level shrunk into a box no bigger than maxW×maxH, with what a pilot needs to find: every cave with its number, both
 * copters (`me`: or both of us, on one computer), the passengers out there, the stone, a fruit, the pterodactyl and the spiders
 * (with `seen`, the caves' lit parts, only where it says yes; not while they are sent up). Where a passenger
 * wants to go is for their thought cloud to say.
 */
export function minimap(w: World, me: number | readonly number[], view: View, maxW: number, maxH: number, beside = false, seen?: (x: number, y: number) => boolean): Minimap {
  const lv = w.level, scale = mapScale(lv, maxW, maxH), here = [me].flat();
  const s = (r: Rect): Rect => ({ x: r.x * scale, y: r.y * scale, w: r.w * scale, h: r.h * scale });
  const at = (kind: MarkerKind, x: number, y: number): Marker => ({ kind, x: x * scale, y: y * scale });
  const markers: Marker[] = [];
  for (const p of w.passengers) {
    if (p.state === 'riding' || p.state === 'hopIn' || isLeaving(p)) continue;
    const { x, y } = passengerPose(p, w), wet = p.state === 'swimming' || p.state === 'drowning';
    // hot once they are impatient: a hint which fare to fetch first; the dot stands on the pad
    markers.push(at(wet ? 'swimming' : p.state === 'waiting' && moodOf(p, w.T.fare) === 'impatient' ? 'impatient' : 'waiting', x, y - (wet ? 0 : DOT / 2 / scale)));
  }
  if (w.stone && w.stone.gone <= 0) markers.push(at('stone', w.stone.x, w.stone.y));
  if (w.fruit) markers.push(at('fruit', w.fruit.x, w.fruit.y));
  if (lv.ptero && w.ptero && w.ptero.out <= 0) { const p = pteroAt(lv.ptero, w.t, w.T); markers.push(at('ptero', p.x, p.y)); }
  for (const p of spidersNow(w)) if (p.box && (seen?.(p.x, p.y + w.T.spider.h / 2) ?? true)) markers.push(at('spider', p.x, p.y + w.T.spider.h / 2));
  // water about to rise or rising, from its rumble until it stops
  for (const b of lv.water) if (b.rise && w.t >= b.rise.delay - RISE_WARN && w.t < riseEnd(b)) markers.push(at('flood', b.x + b.w / 2, waterNow(lv, w.t)[lv.water.indexOf(b)]!.y));
  for (const c of w.copters) markers.push(at(c.id === here[0] ? 'me' : 'friend', c.x, c.y));
  return { w: lv.width * scale, h: lv.height * scale, scale, rocks: lv.solids.map(s), water: waterNow(lv, w.t).map(s), view: s(view), stations: lv.race ? [] : stationsOf(lv, scale, beside).map((p, i) => ({ ...p, flooded: flooded(w, lv.caves[i]!.n) })), markers };
}
