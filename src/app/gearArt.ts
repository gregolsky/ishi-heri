import type { Tuning } from '../core/tuning';
import { isActive, levelOf, type Gear } from '../core/upgrades';
import { drawPixels } from './pixelArt';

/** The upgrades as pictures: an icon for each in the workshop, and what shows on the copter itself. */

const PILLOW = ['..wwwwwwwwwwww..', '.wwwwwwwwwwwwww.', 'wwwWwwwwwwwwWwww', '.WWWWWWWWWWWWWW.'];
const BONE = ['.ww......ww.', 'wwwwwwwwwwww', 'WwwwwwwwwwwW', '.WW......WW.'];
const LOG = ['.bbbbbbbbbbbbbb.', 'tbbBbbbbbBbbbbbt', 'kbbbbbBbbbbbBbbk', '.BBBBBBBBBBBBBB.'];
export const FRUIT = ['..g.', '.rr.', 'rrrr', 'rrrR', '.RR.'];
const LEAF = ['..ggg.....', '.gggggg...', 'gggGggggg.', 'ggGGGGGGgb', 'gggGggggg.', '.gggggg...', '..ggg.....'];

export const ICONS: Record<string, readonly string[]> = {
  pillows: ['..............', '...wwwwwwww...', '..wwwwwwwwWw..', '..wWwwwwwwWw..', '...WWWWWWWW...', '.rrrrrrrrrrrr.', 'rrrrrrrrrrrRrr', 'rrRrrrrrrrrRrr', '.RRRRRRRRRRRR.'],
  plates: ['.ww.......', 'wwww......', 'wwwww.....', '.wwwww....', '...wwww...', '....wwww..', '.....wwwww', '......wwww', '......Wwww', '.......WW.'],
  frame: ['.........ww', '.......wwwW', '.....wwwwW.', '....wwwwWW.', '...wwwwWW..', '..wwwbWW...', '..wwbWW....', '..wbWW.....', '..b........', '.b.........', 'b..........'],
  rudder: ['....g.....', '...ggg....', '..ggGgg...', '.gggGggg..', '.gggGgggg.', 'ggggGggggg', '.gggGgggg.', '..ggGggg..', '....b.....', '....b.....', '....b.....'],
  seat: ['bb.........', 'bt.........', 'bt.........', 'bt.........', 'bt.rrrrrr..', 'btrrrrrrrr.', 'bttttttttt.', 'bbbbbbbbbb.', '.b.......b.', '.b.......b.'],
  cushions: ['t..........t', '.tttttttttt.', '.ttbttttttt.', '.ttttttbbtt.', '.tbbttttttt.', '.tttttttbtt.', '.tttbbttttt.', '.bttttttttb.', '.bbbbbbbbbb.', 'b..........b'],
  hook: ['.....tt....', '.....bb....', '.....tt....', '.....bb....', '.....ww....', '.....ww....', '.....ww....', 'w....ww....', 'ww...ww....', '.wwwwww....', '..WWWW.....'],
  snorkel: ['..g......cc', '..g......cc', '..g...c....', '..gg....c..', '..g........', '..g...cc...', '..g...cc...', '..G........', '..GG....gg.', '...GGGGGG..'],
  pontoons: ['..............', '.bbbbbbbbbbbb.', 'tkbbbBbbbbbbkt', 'ktbbbbbbBbbbtk', '.BBBBBBBBBBBB.', '...w......w...', '.bbbbbbbbbbbb.', 'tkbbBbbbbBbbkt', 'ktbbbbbbbbbbtk', '.BBBBBBBBBBBB.'],
  pouch: ['....gg....', '...grrr...', '..rrrrrr..', '.wwwwwwww.', '..tttttt..', '.tttttttt.', 'ttbtttttbt', 'tttttttttt', 'btttttttbb', '.bbbbbbbb.'],
  sling: ['bb......bb', 'bbb....bbb', 'wbb....bbw', 'w.bb..bb.w', 'w..bbbb..w', 'w..sbbs..w', '.wssssssw.', '..sSssSs..', '...bbbb...', '...bbbb...', '...BBBB...'],
  turbo: ['......yy..', '.....yyk..', '....yyk...', '...yyk....', '..yyyyyyy.', '..kkkyyyk.', '....yyk...', '...yyk....', '..yyk.....', '..yk......', '..k.......'],
  whistle: ['.......wwww', '.......wWWw', 'wwwwwwwwwww', 'wWnnWWwwwWw', 'wwwwwwwwWw.', '.WW.wwwwW..', '....WWWW...', '....b......', '...b.......', '..b........'],
  horn: ['..........ww', '.........www', 'ww......wwwW', 'wnw....wwwW.', 'wnnw.wwwwW..', 'wnnwwwwwW...', 'wnnwbwwW....', 'wnwwbWW.....', 'wwWW........', '.WW.........'],
};

/** How far the hook line hangs out of the belly in flight. */
export const HOOK_HANG = 14;

/**
 * What the copter wears, with the context at the ground point under its mast, nose to the right (g is already mirrored).
 * `plates`: bumpers left. `line`: how far the hook line hangs (0: coiled away).
 */
export function drawGear(g: CanvasRenderingContext2D, gear: Gear | undefined, plates: number, line: number) {
  if (!gear) return;
  if (levelOf(gear, 'rudder')) drawPixels(g, LEAF, -118, -84, 2);
  if (levelOf(gear, 'pillows')) for (const x of [-58, 26]) drawPixels(g, PILLOW, x, -8, 2);
  for (let i = 0; i < plates; i++) drawPixels(g, BONE, 34 - i * 30, -30, 2);
  if (levelOf(gear, 'pontoons')) for (const x of [-66, 34]) drawPixels(g, LOG, x, -6, 2);
  if (levelOf(gear, 'sling')) drawPixels(g, ['t....t', '.t..t.', '.bbbb.', '..BB..'], 8, -12, 2);
  if (levelOf(gear, 'pouch')) drawPixels(g, ICONS.pouch!, -44, -40, 2);
  const inUse = Object.keys(gear).find(isActive); // tied to the mast, within the pilot's reach
  if (inUse) drawPixels(g, ICONS[inUse]!, -30, -104, 2);
  if (levelOf(gear, 'hook')) {
    g.fillStyle = '#c8b890'; g.fillRect(-8, -HOOK_HANG, 2, line);
    drawPixels(g, ['.ww', '.ww', 'w.w', '.w.'], -11, line - HOOK_HANG, 2);
  }
}

/** What everyone sees of the gear key's item at work (`wait`: seconds until it is ready again), with the context at the ground point under the mast. */
export function drawUse(g: CanvasRenderingContext2D, active: Tuning['active'], wait: number) {
  if (!active || wait <= 0) return;
  const age = active.wait - wait;
  if (active.id === 'turbo') { // puffs blown down from the rotor
    if (age >= active.time) return;
    g.fillStyle = '#fff0a0';
    for (let i = 0; i < 9; i++) { const k = (age * 3 + i * 0.37) % 1; g.fillRect(-88 + i * 21, Math.round(-90 + 130 * k), 4, Math.round(18 * (1 - k)) + 2); }
    return;
  }
  if (age >= 0.9) return; // sound rings, going out
  g.fillStyle = active.id === 'horn' ? '#f4ead2' : '#ffd040';
  g.globalAlpha = 1 - age / 0.9;
  for (const late of [0, 0.15, 0.3]) if (age > late) for (let i = 0; i < 36; i++) {
    const a = i / 36 * 2 * Math.PI, r = 30 + (age - late) * 320;
    g.fillRect(Math.round(Math.cos(a) * r / 4) * 4, Math.round((Math.sin(a) * r - 60) / 4) * 4, 8, 8);
  }
  g.globalAlpha = 1;
}
