import type { Prize } from './baskets';
import type { Pay } from './fare';
import type { Weight } from './level';

/** Things that happened during one tick, for sound, effects and the HUD. Cleared every tick. */
export type GameEvent =
  | { type: 'crash'; copter: number }
  | { type: 'hardLanding'; copter: number }
  | { type: 'landed'; copter: number }
  | { type: 'perfectLanding'; copter: number }
  | { type: 'boarded'; copter: number; passenger: number }
  | { type: 'delivered'; copter: number; passenger: number; pay: Pay }
  | { type: 'passengerLost'; passenger: number }
  | { type: 'passengerKnocked'; copter: number; passenger: number }
  | { type: 'passengerRescued'; copter: number; passenger: number }
  | { type: 'passengerDrowned'; passenger: number }
  /** Gone the moment it happens: `weight`, `x` and `y` are for their ghost. */
  | { type: 'passengerFell'; passenger: number; weight: Weight; x: number; y: number }
  | { type: 'pteroHit'; copter: number; dir: 1 | -1 }
  | { type: 'pteroKnockedOut' }
  | { type: 'stoneGrabbed'; copter: number }
  | { type: 'stoneDropped'; copter: number }
  | { type: 'stoneSunk' }
  | { type: 'fruitFell' }
  | { type: 'fruitEaten'; copter: number }
  | { type: 'fruitKept'; copter: number }
  | { type: 'snack'; copter: number }
  | { type: 'gearUsed'; copter: number }
  | { type: 'zapped'; copter: number }
  /** A basket was opened: what came out (an item already working, or a prank while another is on, turns to nuggets). */
  | { type: 'basketCaught'; copter: number; prize: Prize }
  | { type: 'levelClear' }
  | { type: 'levelFailed' };

export type Events = GameEvent[];
