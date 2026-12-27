// The rotor and the worn gear turn with the body (user, 2026-12-24: "pillows dont move with the copter; moving rotors
// stay horizontal even if theres tilt"), checked on the built sprite sheet's own pixels.
import { describe, expect, it } from 'vitest';
import type { Anim, Frame, Manifest } from '../src/app/sprites';
import { bodyPose, CABIN, gearSpots, HOOK_AT, onBody, SKID } from '../src/app/gearArt';
import { decodePng, type Pixels } from './png';

const m = Object.values(import.meta.glob<Manifest>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
const sheets = import.meta.glob<string>('../public/sprites/*.png', { query: '?inline', import: 'default' });
const cop = m.sprites[m.copter]!, views = cop.views!;
const PITCH = Object.keys(views).filter(v => v.startsWith('p')), TURN = Object.keys(views).filter(v => v.startsWith('y'));
const decoded = new Map<number, Promise<Pixels>>();
const sheet = (a: Anim) => { if (!decoded.has(a.sheet)) decoded.set(a.sheet, sheets[`../public/sprites/${m.sheets[a.sheet]}`]!().then(decodePng)); return decoded.get(a.sheet)!; };
/** Opaque pixels of a frame, from the anchor. */
const opaque = (px: Pixels, f: Frame, min = 128) => {
  const pts: [number, number][] = [];
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (px.alpha(f.x + x, f.y + y) > min) pts.push([x - f.ax, y - f.ay]);
  return pts;
};
/** The slope of the line through each column's middle (least squares), in degrees, clockwise on screen. */
const slope = (pts: [number, number][]) => {
  const cols = new Map<number, number[]>();
  for (const [x, y] of pts) cols.set(x, [...(cols.get(x) ?? []), y]);
  const xy = [...cols].map(([x, ys]) => [x, ys.reduce((s, y) => s + y, 0) / ys.length] as const);
  const mx = xy.reduce((s, p) => s + p[0], 0) / xy.length, my = xy.reduce((s, p) => s + p[1], 0) / xy.length;
  const k = xy.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / xy.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  return Math.atan(k) * 180 / Math.PI;
};
const tiltOf = (v: string) => views[v]!.tilt?.[0] ?? 0;

describe('the rotor turns with the body', () => {
  it('every pitch view: the body sits turned by its pitch (fitted to its pixels at build)', () => {
    for (const v of PITCH) expect(tiltOf(v), v).toBe(v === 'p0' ? 0 : Number(v.slice(1)));
  });
  it('blades and blur slope as the body does, at every pitch and in every turn view', { timeout: 30000 }, async () => {
    for (const v of [...PITCH, ...TURN]) for (const layer of ['rotor', 'blur']) {
      const a = cop.anims[`${layer}:${v}`]!, px = await sheet(a);
      for (const [i, f] of a.frames.entries()) {
        const pts = opaque(px, f, 24), xs = pts.map(p => p[0]); // the blur is see-through
        if (Math.max(...xs) - Math.min(...xs) < 120) continue; // a blade seen end on has no slope to read
        expect(Math.abs(slope(pts) - tiltOf(v)), `${layer}:${v} frame ${i}`).toBeLessThan(1.2);
      }
    }
  });
  it('the hub stays on the mast top', { timeout: 30000 }, async () => {
    for (const v of [...PITCH, ...TURN]) {
      const body = cop.anims[`body:${v}`]!, rotor = cop.anims[`rotor:${v}`]!, bf = body.frames[0]!, rf = rotor.frames[0]!;
      const top = opaque(await sheet(body), bf).filter(([, y]) => y <= -bf.ay + 2), mastX = top.reduce((s, p) => s + p[0], 0) / top.length;
      const blades = opaque(await sheet(rotor), rf), xs = blades.map(p => p[0]), hubX = (Math.min(...xs) + Math.max(...xs)) / 2;
      expect(Math.abs(hubX - mastX), `${v}: hub ${hubX}, mast top ${mastX}`).toBeLessThanOrEqual(3);
    }
  });
});

describe('worn gear stays on the body', () => {
  const gear = { rudder: 2, pillows: 1, pontoons: 1, sling: 1, pouch: 1, horn: 1, hook: 1, plates: 2, cushions: 2, snorkel: 2, chute: 2, whistle: 0, seat: 1, frame: 3, turbo: 0 }; // everything, so the three badges too
  it('the skids and cabin sides are where the gear assumes, in the front view', async () => {
    const a = cop.anims['body:y90']!, f = a.frames[0]!, pts = opaque(await sheet(a), f);
    const row = (y: number) => pts.filter(p => p[1] === y).map(p => p[0]);
    const skid = row(-8), left = skid.filter(x => x < 0), right = skid.filter(x => x > 0);
    expect(Math.abs((Math.min(...left) + Math.max(...left)) / 2 + SKID)).toBeLessThanOrEqual(1.5);
    expect(Math.abs((Math.min(...right) + Math.max(...right)) / 2 - SKID)).toBeLessThanOrEqual(1.5);
    const cabin = row(-40);
    expect(Math.abs(Math.max(...cabin) - CABIN)).toBeLessThanOrEqual(1);
  });
  it('every item hangs from a point on the body picture, at every pitch, in every turn view', async () => {
    for (const v of [...PITCH, ...TURN]) {
      const a = cop.anims[`body:${v}`]!, f = a.frames[0]!, px = await sheet(a), b = bodyPose(v, views[v]);
      const on = (x: number, y: number) => [-1, 0, 1].some(dy => [-1, 0, 1].some(dx => px.alpha(f.x + f.ax + x + dx, f.y + f.ay + y + dy) > 128));
      for (const s of [...gearSpots(gear, 2), { id: 'hook line', at: HOOK_AT }]) {
        const p = onBody(b, ...s.at);
        expect(on(Math.round(p.x), Math.round(p.y)), `${v}: ${s.id} at ${s.at} → ${Math.round(p.x)},${Math.round(p.y)}`).toBe(true);
      }
    }
  });
  it('in the level side view each item is where it always was (its art top left from its point)', () => {
    const spot = (id: string) => gearSpots(gear, 2).filter(s => s.id === id).map(s => [s.at[0] + s.off[0], s.at[1] + s.off[1], s.at[2]]);
    expect(spot('pillows').map(p => p.slice(0, 2))).toEqual([[-58, -8], [26, -8], [-58, -8], [26, -8]]);
    expect(spot('plates')).toEqual([[34, -30, CABIN], [4, -30, CABIN]]);
    expect(spot('rudder')).toEqual([[-118, -84, 0]]);
    expect(spot('horn').map(p => p.slice(0, 2))).toEqual([[-30, -104]]);
  });
  it('the badges hang side by side under the tail and cover no other item', () => {
    const boxes = gearSpots(gear, 3).map(s => ({ id: s.id, x: s.at[0] + s.off[0], y: s.at[1] + s.off[1], w: s.rows[0]!.length * 2, h: s.rows.length * 2 })), badges = boxes.filter(b => b.id.startsWith('badge-'));
    expect(badges.map(b => b.id)).toEqual(['badge-host', 'badge-nut', 'badge-legs']);
    // the string (one cell of the art's top 7 rows) is all that may pass another item's edge
    for (const b of badges) for (const o of boxes) if (o !== b) expect(b.x + b.w <= o.x || o.x + o.w <= b.x || b.y + b.h <= o.y || o.y + o.h <= b.y + 14, `${b.id} / ${o.id}`).toBe(true);
    expect(gearSpots({ ...gear, chute: 1 }, 2).map(s => s.id)).not.toContain('badge-host');
  });
  it('far-side pillows and pontoons go behind the body; the near ones and the middle in front', () => {
    const b = bodyPose('p0', views.p0);
    const depth = (id: string) => gearSpots(gear, 2).filter(s => s.id === id).map(s => Math.sign(onBody(b, ...s.at).depth));
    expect(depth('pillows').sort()).toEqual([-1, -1, 1, 1]);
    expect(depth('sling')).toEqual([0]);
    const y90 = bodyPose('y90', views.y90);
    expect(onBody(y90, ...gearSpots(gear, 2).find(s => s.id === 'rudder')!.at).depth, 'the tail faces away').toBeLessThan(0);
  });
});
