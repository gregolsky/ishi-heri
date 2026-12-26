// The decorative creatures' extra animations (coordinator, 2026-12-25): the wind dino's peek between breaths, the
// pterodactyls' glide, the small dino's run, look and peck. Checked on the built sheet's own pixels: each joins its
// neighbour without a jump, and feet stay on one ground line.
import { describe, expect, it } from 'vitest';
import { frameAt, playBetween, type Anim, type Frame, type Manifest } from '../src/app/sprites';
import { decodePng, type Pixels } from './png';
import { GLIDE_AFTER, gliding, PTERO_BEAT, PTERO_KINDS, pteroKind } from '../src/app/worldLook';
import { Ears } from '../src/app/cues';
import { newWorld } from '../src/core/world';
import { testLevel } from '../src/core/level';
import { TUNING as T } from '../src/core/tuning';

const m = Object.values(import.meta.glob<Manifest>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
const files = import.meta.glob<string>('../public/sprites/*.png', { query: '?inline', import: 'default' });
const load = (f: string) => files[`../public/sprites/${f}`]!().then(decodePng);
const decoded = new Map<string, Promise<Pixels>>(), cached = (f: string) => { if (!decoded.has(f)) decoded.set(f, load(f)); return decoded.get(f)!; };
const sheet = (a: Anim) => cached(m.sheets[a.sheet]!);
/** A frame's opaque pixels as "x,y" from its anchor. */
const mask = (px: Pixels, f: Frame) => { const s = new Set<string>(); for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (px.alpha(f.x + x, f.y + y) > 128) s.add(`${x - f.ax},${y - f.ay}`); return s; };
const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every(k => b.has(k));
const spr = (id: string) => m.sprites[id]!;

describe('playBetween: a loop, then the other anim once', () => {
  const f = (ms: number): Frame => ({ x: 0, y: 0, w: 1, h: 1, ax: 0, ay: 0, ms });
  const a: Anim = { sheet: 0, loop: true, frames: [f(100), f(100)] }, b: Anim = { sheet: 0, loop: false, frames: [f(300)] };
  it('plays a n times, then b, then a again; the same at the same t', () => {
    expect(playBetween(a, 2, b, 0.35).anim).toBe(a);
    expect(playBetween(a, 2, b, 0.45)).toEqual({ anim: b, frame: b.frames[0] });
    expect(playBetween(a, 2, b, 0.75)).toEqual({ anim: a, frame: a.frames[0] });
    expect(playBetween(a, 2, b, -0.05)).toEqual(playBetween(a, 2, b, 0.65));
  });
  it('without b it is the plain loop', () => expect(playBetween(a, 3, undefined, 0.15)).toEqual({ anim: a, frame: frameAt(a, 0.15) }));
});

describe('the pterodactyls glide', () => {
  for (const [id, from] of [['ptero-b', 0], ['ptero-c', 7]] as const) it(`${id}: the glide starts on fly frame ${from}, same size and anchor`, { timeout: 30000 }, async () => {
    const { fly, glide } = spr(id).anims, px = await sheet(glide!);
    expect(glide!.frames.length).toBe(10);
    for (const g of glide!.frames) expect([g.w, g.h, g.ax, g.ay]).toEqual([fly!.frames[0]!.w, fly!.frames[0]!.h, fly!.frames[0]!.ax, fly!.frames[0]!.ay]);
    expect(same(mask(px, glide!.frames[0]!), mask(await sheet(fly!), fly!.frames[from]!))).toBe(true);
  });
});

describe('the glide timing, shared by the art and the sound', () => {
  const len = (a: Anim) => a.frames.reduce((n, f) => n + f.ms, 0) / 1000;
  it('PTERO_BEAT matches each kind\'s fly and glide in the manifest, and gliding() is when playBetween shows the glide', () => {
    for (const k of PTERO_KINDS) {
      const { fly, glide } = spr(k).anims;
      expect([len(fly!), len(glide!)]).toEqual([expect.closeTo(PTERO_BEAT[k].fly, 9), expect.closeTo(PTERO_BEAT[k].glide, 9)]);
      for (let t = 0.013; t < 12; t += 0.05) expect(gliding(k, t), `${k} at ${t}`).toBe(playBetween(fly!, GLIDE_AFTER, glide, t).anim === glide);
    }
  });
  it('no wing-beat sound while it glides, and still some while it flaps', () => {
    const name = 'Glide Test', w = newWorld(testLevel({ name, fares: [], ptero: { points: [{ x: 300, y: 300 }, { x: 900, y: 300 }], speed: 60 } }), ['hero-b'], T);
    const ears = new Ears(), flaps: number[] = [];
    for (let i = 0; i < 60 * 12; i++) { w.t += 1 / 60; if (ears.listen(w, [], 1 / 60).some(c => c.sound === 'ptero-flap')) flaps.push(w.t); }
    expect(flaps.length).toBeGreaterThan(5);
    for (const t of flaps) expect(gliding(pteroKind(name), t), `flap at ${t.toFixed(2)}`).toBe(false);
  });
});

describe('the wind dino peeks between breaths', () => {
  it('its idle is a patch over breath frame 0 that is empty at both ends (the eye shut), so it joins the breath', { timeout: 30000 }, async () => {
    const { breath, idle } = spr('dino-a').anims, px = await sheet(idle!);
    expect(idle!.frames.length).toBe(12);
    for (const i of [0, idle!.frames.length - 1]) expect(mask(px, idle!.frames[i]!).size).toBe(0);
    expect(Math.max(...idle!.frames.map(f => mask(px, f).size))).toBeGreaterThan(50); // the open eye
    expect(breath!.frames.every(f => f.ax === breath!.frames[0]!.ax && f.ay === breath!.frames[0]!.ay)).toBe(true);
  });
});

describe('the small dino', () => {
  const { run, look, peck } = spr('compsognathus').anims;
  it('has run (looping), look and peck (once each)', () => {
    expect([run!.loop, look!.loop, peck!.loop]).toEqual([true, false, false]);
    expect([run!.frames.length, look!.frames.length, peck!.frames.length]).toEqual([8, 9, 12]);
  });
  it('look and peck start and end in the same pose, so either follows the other without a jump', { timeout: 30000 }, async () => {
    const px = await sheet(look!), pose = mask(px, look!.frames[0]!);
    expect(pose.size).toBeGreaterThan(200);
    for (const f of [look!.frames.at(-1)!, peck!.frames[0]!, peck!.frames.at(-1)!]) expect(same(mask(px, f), pose)).toBe(true);
  });
  it('feet on the ground line: look and peck stand on it, the run never sinks below it', { timeout: 30000 }, async () => {
    const px = await sheet(run!), low = (f: Frame) => Math.max(...[...mask(px, f)].map(k => Number(k.split(',')[1])));
    for (const f of [...look!.frames, ...peck!.frames]) expect(low(f)).toBe(-1);
    for (const f of run!.frames) expect(low(f)).toBeLessThanOrEqual(-1);
  });
});
