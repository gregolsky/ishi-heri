import { isAlive, type Copter } from './copter';
import { pteroBox } from './ptero';
import { spidersNow } from './spider';
import type { Tuning } from './tuning';
import { tuningOf } from './upgrades';
import type { World } from './world';

/** Is there anything for it to do now? If not, the press is not spent. */
const WANTED: Record<NonNullable<Tuning['active']>['id'], (w: World) => boolean> = {
  turbo: () => true,
  whistle: w => w.passengers.some(p => p.state === 'waiting'),
  horn: w => !!pteroBox(w) || spidersNow(w).some(p => p.box),
};

/**
 * The gear key: uses the pilot's one active item if it is ready. Runs where the copter is flown, which keeps its cooldown
 * (`wait`); the rules it touches are run by the host, from the event (horn) or the running time (`using`: turbo, whistle).
 */
export function pressGear(w: World, c: Copter) {
  const A = tuningOf(w, c.id).active;
  if (!A || c.wait > 0 || !isAlive(c) || !WANTED[A.id](w)) return;
  c.wait = A.wait;
  w.events.push({ type: 'gearUsed', copter: c.id });
}
