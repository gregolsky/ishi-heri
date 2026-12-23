import type { Rect } from '../core/geom';
import { caveByNumber } from '../core/level';
import { pteroAt } from '../core/ptero';
import { riseEnd, RISE_WARN, waterNow } from '../core/water';
import type { World } from '../core/world';
import type { View } from './camera';
import { toRoman } from './roman';
import { moodOf } from './look';

export type MarkerKind = 'me' | 'friend' | 'waiting' | 'impatient' | 'destination' | 'stone' | 'fruit' | 'ptero' | 'flood';
export interface Marker { kind: MarkerKind; x: number; y: number; label?: string }

export interface Minimap { w: number; h: number; scale: number; rocks: Rect[]; water: Rect[]; view: Rect; markers: Marker[] }

/** How much a level shrinks to fit a box no bigger than maxW×maxH. */
export const mapScale = (lv: { width: number; height: number }, maxW: number, maxH: number) => Math.min(maxW / lv.width, maxH / lv.height);

/**
 * The whole level shrunk into a box no bigger than maxW×maxH, with what a pilot needs to find:
 * both copters, waiting passengers, where my rider wants to go (`me`: or both of us, on one computer), the stone, a fruit and the pterodactyl.
 */
export function minimap(w: World, me: number | readonly number[], view: View, maxW: number, maxH: number): Minimap {
  const lv = w.level, scale = mapScale(lv, maxW, maxH), here = [me].flat();
  const s = (r: Rect): Rect => ({ x: r.x * scale, y: r.y * scale, w: r.w * scale, h: r.h * scale });
  const at = (kind: MarkerKind, x: number, y: number, label?: string): Marker => ({ kind, x: x * scale, y: y * scale, ...(label ? { label } : {}) });
  const markers: Marker[] = [];
  for (const p of w.passengers) {
    // waiting passengers, marked hot once they are impatient: a hint which fare to fetch first
    if (p.state === 'waiting') { const c = caveByNumber(lv, p.from); markers.push(at(moodOf(p, w.T.fare) === 'impatient' ? 'impatient' : 'waiting', c.x + c.w / 2, c.floor, toRoman(p.to))); }
    if (p.state === 'riding' && here.includes(p.copter!)) { const c = caveByNumber(lv, p.to); markers.push(at('destination', c.x + c.w / 2, c.floor, toRoman(p.to))); }
  }
  if (w.stone && w.stone.gone <= 0) markers.push(at('stone', w.stone.x, w.stone.y));
  if (w.fruit) markers.push(at('fruit', w.fruit.x, w.fruit.y));
  if (lv.ptero && w.ptero && w.ptero.out <= 0) { const p = pteroAt(lv.ptero, w.t, w.T); markers.push(at('ptero', p.x, p.y)); }
  // water about to rise or rising, from its rumble until it stops
  for (const b of lv.water) if (b.rise && w.t >= b.rise.delay - RISE_WARN && w.t < riseEnd(b)) markers.push(at('flood', b.x + b.w / 2, waterNow(lv, w.t)[lv.water.indexOf(b)]!.y));
  for (const c of w.copters) markers.push(at(c.id === here[0] ? 'me' : 'friend', c.x, c.y));
  return { w: lv.width * scale, h: lv.height * scale, scale, rocks: lv.solids.map(s), water: waterNow(lv, w.t).map(s), view: s(view), markers };
}
