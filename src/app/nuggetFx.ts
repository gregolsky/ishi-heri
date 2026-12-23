import type { GameEvent } from '../core/events';
import type { World } from '../core/world';
import type { View } from './camera';
import { enterView, pinned } from './debugRender';
import { drawNugget, GOLD, NUGGET_W } from './nuggets';
import { drawText } from './pixelFont';

/** The handful of nuggets that pops out of a passenger who pays. */

/** Seconds a payment shows. */
export const POP = 1.4;
export interface Pop { x: number; y: number; n: number; age: number }

/** Where nugget i of a payment is after `age` s, from the passenger's head: up in a fan, then falling. */
export function nuggetAt(i: number, n: number, age: number) {
  const fan = n > 1 ? i / (n - 1) - 0.5 : 0;
  return { x: fan * 150 * age, y: -(190 + 22 * ((i * 5) % 7)) * age + 260 * age * age };
}

export class NuggetFx {
  private pops: Pop[] = [];

  update(w: World, events: readonly GameEvent[], dt: number) {
    this.pops = this.pops.map(p => ({ ...p, age: p.age + dt })).filter(p => p.age < POP);
    for (const e of events) if (e.type === 'delivered') {
      const from = w.passengers.find(p => p.id === e.passenger) ?? w.copters.find(c => c.id === e.copter);
      if (from) this.pops.push({ x: from.x, y: from.y - w.T.overboard.body.h, n: e.pay.total, age: 0 });
    }
  }

  draw(g: CanvasRenderingContext2D, view: View) {
    enterView(g, view);
    for (const p of this.pops) {
      g.globalAlpha = Math.min(1, (POP - p.age) / 0.3);
      for (let i = 0; i < Math.min(p.n, 12); i++) { const at = nuggetAt(i, Math.min(p.n, 12), p.age); drawNugget(g, p.x + at.x - NUGGET_W, p.y + at.y, 2); }
      pinned(g, view, p.x, p.y - 50 - 30 * Math.min(1, p.age * 2), (x, y) => drawText(g, `+${p.n}`, x, y, 4, GOLD));
    }
    g.restore();
  }
}
