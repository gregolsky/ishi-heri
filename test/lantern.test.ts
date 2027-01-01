// The caves' lantern hangs from the copter's nose in every picture of it (user, 2027-01-01: "lantern is often dangling in
// the air with no attachment to the copter"; "while copter tilts it stays in place"), checked on the built sheets' pixels.
import { describe, expect, it } from 'vitest';
import type { Anim, Frame, Manifest, Sprite } from '../src/app/sprites';
import { lampHook } from '../src/app/spriteRender';
import { LOOK, newLook, poseOf, TURN_VIEWS } from '../src/app/look';
import { TUNING } from '../src/core/tuning';
import type { Copter } from '../src/core/copter';
import { decodePng, type Pixels } from './png';

const m = Object.values(import.meta.glob<Manifest>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
const sheets = import.meta.glob<string>('../public/sprites/*.png', { query: '?inline', import: 'default' });
const decoded = new Map<number, Promise<Pixels>>();
const sheet = (a: Anim) => { if (!decoded.has(a.sheet)) decoded.set(a.sheet, sheets[`../public/sprites/${m.sheets[a.sheet]}`]!().then(decodePng)); return decoded.get(a.sheet)!; };
const COPTERS = Object.entries(m.sprites).filter(([, s]) => s.views) as [string, Sprite][];
/** Is the copter drawn opaque at (x, y) from its anchor in this view (its body or the tub front over it, mirrored as drawn)? 1 px of slack either way, as the lantern's art is. */
async function solid(cop: Sprite, view: string, flip: boolean, x: number, y: number) {
  for (const layer of ['body', 'front']) {
    const a = cop.anims[`${layer}:${view}`];
    if (!a) continue;
    const f: Frame = a.frames[0]!, px = await sheet(a);
    if ([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => { const lx = flip ? -(x + dx) - 1 : x + dx; return px.alpha(f.x + f.ax + lx, f.y + f.ay + y + dy) > 128; }))) return true;
  }
  return false;
}
/** The underside of the nose over column x (drawn facing right): its lowest opaque pixel above the skids, in the body picture. */
async function underside(cop: Sprite, view: string, x: number) {
  const a = cop.anims[`body:${view}`]!, f = a.frames[0]!, px = await sheet(a);
  for (let y = -40; y > -f.ay; y--) if (px.alpha(f.x + f.ax + x, f.y + f.ay + y) > 128) return y;
  return NaN;
}

describe('the lantern hangs from the nose', () => {
  it('in every view of every copter, both ways round, its hook is on the copter picture', async () => {
    const off: string[] = [];
    for (const [name, cop] of COPTERS) for (const view of Object.keys(cop.views!)) for (const flip of [false, true]) {
      const [x, y] = lampHook(name, cop, view, flip);
      if (!await solid(cop, view, flip, x, y)) off.push(`${name} ${view}${flip ? ' flipped' : ''}: hook ${x},${y}`);
    }
    expect(off).toEqual([]);
  });
  it('tilting, the hook rises and dips with the nose (both ways round)', async () => {
    for (const [name, cop] of COPTERS) {
      const pitch = Object.keys(cop.views!).filter(v => v.startsWith('p') && v !== 'p0');
      if (!pitch.length) continue;
      const [x0, y0] = lampHook(name, cop, 'p0', false), u0 = await underside(cop, 'p0', x0);
      for (const v of pitch) for (const flip of [false, true]) {
        const [x, y] = lampHook(name, cop, v, flip), u = await underside(cop, v, flip ? -x : x);
        // the nose's underside where the hook is moved as much as the hook (the art tilted about the anchor)
        expect(Math.abs((y - y0) - (u - u0)), `${name} ${v}${flip ? ' flipped' : ''}: hook moved ${y - y0}, nose underside ${u - u0}`).toBeLessThanOrEqual(3);
        expect(Math.abs(y - y0), `${name} ${v}: it moves`).toBeGreaterThan(Math.abs(Number(v.slice(1))) * 0.9);
      }
    }
  });
  it('through a whole turn, either way, it keeps with the nose: no jump, no going back', () => {
    const name = m.copter, cop = m.sprites[name]!, c = { ang: 0, vx: 0, vy: 0, ground: false } as Copter;
    for (const facing of [1, -1] as const) {
      const xs: number[] = [];
      for (let t = 0; t <= LOOK.turnTime; t += 1 / 60) { const p = poseOf({ ...newLook(), facing, turnT: t }, c, TUNING.maxTilt); xs.push(lampHook(name, cop, p.view, p.flip)[0]); }
      const most = Math.max(...xs.slice(1).map((x, i) => Math.abs(x - xs[i]!)));
      // a turn view is 22.5° on from the last: the nose moves at most that chord
      expect(most, `facing ${facing}`).toBeLessThanOrEqual(Math.ceil(2 * 84 * Math.sin(Math.PI / 16)) + 1);
      expect(xs.slice(1).every((x, i) => Math.sign(x - xs[i]!) !== -facing), `facing ${facing}: ${xs}`).toBe(true);
      // from the nose as it faced before the turn to the nose as it faces after
      expect(xs[0], `facing ${facing}: start`).toBe(lampHook(name, cop, TURN_VIEWS[facing === 1 ? 8 : 0]!, false)[0]);
      expect(xs[xs.length - 1], `facing ${facing}: end`).toBe(lampHook(name, cop, 'p0', facing === -1)[0]);
      expect(Math.sign(xs[xs.length - 1]! - xs[0]!)).toBe(facing);
    }
  });
});
