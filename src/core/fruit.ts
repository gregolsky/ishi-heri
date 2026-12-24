import { eat, isAlive } from './copter';
import { fall } from './falling';
import { inWater, waterNow } from './water';
import { boxAt, overlaps } from './geom';
import { tuningOf } from './upgrades';
import type { System } from './world';

/** A fallen fruit drops to the ground; flying into it refills stamina, or fills a pouch if more than half of it would go to waste. Lost in water. */
export const fruit: System = w => {
  const f = w.fruit;
  if (!f) return;
  const T = w.T, size = { w: T.fruit.size, h: T.fruit.size };
  fall(f, size, T.fruit.gravity, w.level, T.dt, T.maxSubstep);
  if (inWater(f, waterNow(w.level, w.t))) { w.fruit = null; return; }
  const box = boxAt(f, size.w, size.h);
  const eater = w.copters.find(c => isAlive(c) && overlaps(box, boxAt(c, T.copter.w, T.copter.h)));
  if (!eater) return;
  w.fruit = null;
  if (eater.pouch < tuningOf(w, eater.id).pouch && eater.stamina > T.stamina.max - T.tree.fruitRefill / 2) {
    eater.pouch++;
    w.events.push({ type: 'fruitKept', copter: eater.id });
    return;
  }
  eat(eater, T);
  w.events.push({ type: 'fruitEaten', copter: eater.id });
};
