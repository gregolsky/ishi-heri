import { isAlive, type Copter } from './copter';
import { boxAt, overlaps, type Point, type Rect } from './geom';
import type { PteroPath } from './level';
import type { Tuning } from './tuning';
import { tuningOf } from './upgrades';
import type { System, World } from './world';

/** Where the pterodactyl is at time t: back and forth along its path, bobbing. A pure function of time, so every machine agrees. */
export function pteroAt(path: PteroPath, t: number, T: Tuning): Point & { dir: 1 | -1 } {
  const pts = path.points, lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y));
  const total = lens.reduce((a, b) => a + b, 0);
  const d = (t * path.speed) % (2 * total), forward = d < total;
  let s = forward ? d : 2 * total - d, i = 0;
  while (i < lens.length - 1 && s > lens[i]!) s -= lens[i++]!;
  const a = pts[i]!, b = pts[i + 1] ?? a, k = lens[i] ? s / lens[i]! : 0;
  const goingRight = (b.x - a.x) * (forward ? 1 : -1) >= 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k + Math.sin(t * T.ptero.bobRate) * T.ptero.bobAmp, dir: goingRight ? 1 : -1 };
}

/** The pterodactyl's body box now, or nothing while it is knocked out or the level has none. */
export function pteroBox(w: World): Rect | undefined {
  if (!w.ptero || !w.level.ptero || w.ptero.out > 0) return undefined;
  return boxAt(pteroAt(w.level.ptero, w.t, w.T), w.T.ptero.w, w.T.ptero.h);
}

/** What a pterodactyl hit does to a copter. Shared, so a guest can apply the host's hit to its own copter. */
export function shove(c: Copter, dir: 1 | -1, T: Tuning) {
  c.vx += dir * T.ptero.knockback;
  c.vy += T.ptero.knockback * 0.45;
  c.stamina = Math.max(0, c.stamina - T.ptero.stamina);
  c.hurt = T.invulnerableTime;
}

/** It flies its path and shoves any copter it touches, costing stamina. A bone horn scares it away for a while. */
export const ptero: System = w => {
  if (!w.ptero) return;
  w.ptero.out = Math.max(0, w.ptero.out - w.T.dt);
  for (const e of w.events) {
    const A = e.type === 'gearUsed' ? tuningOf(w, e.copter).active : null;
    if (A?.id === 'horn') w.ptero.out = Math.max(w.ptero.out, A.time);
  }
  const box = pteroBox(w);
  if (!box) return;
  for (const c of w.copters) {
    if (!isAlive(c) || c.hurt > 0 || !overlaps(box, boxAt(c, w.T.copter.w, w.T.copter.h))) continue;
    const dir = c.x >= box.x + box.w / 2 ? 1 : -1;
    shove(c, dir, w.T);
    w.events.push({ type: 'pteroHit', copter: c.id, dir });
  }
};
