import type { Tuning } from '../core/tuning';
import { allSteps, isActive, levelOf, SHELVES, stepsOf, type Gear, type Shelf } from '../core/upgrades';
import { drawPixels, drawPixelsAt } from './pixelArt';

/** The upgrades as pictures: an icon for each in the workshop, and what shows on the copter itself. */

const PILLOW = ['..wwwwwwwwwwww..', '.wwwwwwwwwwwwww.', 'wwwWwwwwwwwwWwww', '.WWWWWWWWWWWWWW.'];
const BONE = ['.ww......ww.', 'wwwwwwwwwwww', 'WwwwwwwwwwwW', '.WW......WW.'];
const LOG = ['.bbbbbbbbbbbbbb.', 'tbbBbbbbbBbbbbbt', 'kbbbbbBbbbbbBbbk', '.BBBBBBBBBBBBBB.'];
export const FRUIT = ['..g.', '.rr.', 'rrrr', 'rrrR', '.RR.'];
/** The HUD's mark for a leaf parachute left. */
export const LEAFLET = ['.ggg..', 'gGggg.', 'ggGggb', '.ggg..'];
/** The HUD's marks for one-time items at work in this level, by id. */
export const SUPPLY_MARKS: Record<string, readonly string[]> = {
  cake: ['.yy.', 'tttt', 'yyyy', 'tttt'],
  drum: ['w..w', 'wwww', 'brbr', 'BBBB'],
  feather: ['...y', '..rR', '.rR.', 'bw..'],
};
const SLING = ['t....t', '.t..t.', '.bbbb.', '..BB..'];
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
  chute: ['....gggg....', '..gggGgggg..', '.ggggGgggGg.', 'gGgggGggGggg', 'ggGggGgGgggg', 'g..gGGGGg..g', '.t........t.', '..t......t..', '...t....t...', '....t..t....', '.....tt.....'],
  turbo: ['......yy..', '.....yyk..', '....yyk...', '...yyk....', '..yyyyyyy.', '..kkkyyyk.', '....yyk...', '...yyk....', '..yyk.....', '..yk......', '..k.......'],
  whistle: ['.......wwww', '.......wWWw', 'wwwwwwwwwww', 'wWnnWWwwwWw', 'wwwwwwwwWw.', '.WW.wwwwW..', '....WWWW...', '....b......', '...b.......', '..b........'],
  cake: ['....yy....', '...yYYy...', '.tttttttt.', 'tyyyyyyyyt', 'tykyyykyyt', 'tttttttttt', 'tbttttbttt', 'tyyyyyyyyt', 'tttttttttt', '.BBBBBBBB.'],
  drum: ['w........w', '.w......w.', '..wwwwww..', '.wWwwwwWw.', 'brbbrbbrbb', 'bbrbbrbbrb', 'brbbrbbrbb', 'bbrbbrbbrb', '.BBBBBBBB.'],
  // red and gold, so it is not the light frame's white feather
  feather: ['........yy', '.......yrr', '......yrRr', '.....yrRrr', '....yrRrr.', '...yrRrr..', '..yrRrr...', '..wRrr....', '.bw.......', 'b.........'],
  horn: ['..........ww', '.........www', 'ww......wwwW', 'wnw....wwwW.', 'wnnw.wwwwW..', 'wnnwwwwwW...', 'wnnwbwwW....', 'wnwwbWW.....', 'wwWW........', '.WW.........'],
};

/** The shelves' signs: a heart, an acorn, a boot. On their tabs in the workshop, and on a copter that has a whole shelf. */
export const BADGES: Record<Shelf['id'], readonly string[]> = {
  host: ['.rr...rr.', 'rwwr.rrrr', 'rwrrrrrrr', 'rrrrrrrrr', '.rrrrrrr.', '..rrrrR..', '...rrR...', '....R....'],
  nut: ['....b....', '..BBbBB..', '.BbbbbbB.', 'BbBbBbBbB', '.tttttttt', '.twttttk.', '.ttttttk.', '..ttttk..', '....k....'],
  legs: ['wwwwww...', 'wWwwWw...', '.gggG....', '.gggG....', '.gggG....', '.ggggGG..', '.gggggggG', '.ggggggGG', '.BBBBBBBB'],
};
/** The same on a string, to hang from the tail. */
const HUNG = Object.fromEntries(Object.entries(BADGES).map(([id, rows]) => [id, [...Array<string>(7).fill('....W....'), ...rows]]));

/** A big leaf, seen from the side as a dome, its veins running from the stalk in the middle. */
const CANOPY = ['..........gggggg..........', '......gggggggGgggggg......', '...ggGggggggGGgggggGgggg..', '..ggggGgggggGgggggGggggggg', '.gGggggGggggGggggGggggGgg.', 'ggGGgggGGgggGgggGgggGGgggg', 'gggGGgggGgggGggGGggGGggggg', 'GGGGGGGGGGGGGGGGGGGGGGGGGG', '.GG...GG...bb...GG...GG...'];
/** The leaf parachute over someone whose feet are at (x, y), unfolded `u` 0..1, with its vines down to their shoulders. */
export function drawLeaf(g: CanvasRenderingContext2D, x: number, y: number, u: number) {
  const px = 3, half = CANOPY[0]!.length * px / 2, wide = 0.35 + 0.65 * u, top = Math.round(y - 88 - 40 * u), rim = top + 24;
  g.fillStyle = '#6b8a3a';
  for (const k of [-0.9, -0.45, 0.45, 0.9]) for (let v = 0, n = 22; v <= n; v++) { // vines in whole pixels, like the rest
    const from = k * half * wide, to = Math.sign(k) * 9;
    g.fillRect(Math.round(x + from + (to - from) * v / n) - 1, Math.round(rim + (y - 54 - rim) * v / n), 2, 3);
  }
  drawPixelsAt(g, CANOPY, px, (i, j) => [Math.round(x + (i * px - half) * wide), top + j * px]);
}

/** How far the hook line hangs out of the belly in flight. */
export const HOOK_HANG = 14;

/** Half the gap between the skids, and the cabin's half width, from the anchor (measured on the front view, body:y90). */
export const SKID = 18, CABIN = 23;
type Pt3 = readonly [x: number, y: number, z: number];

/** How a copter view shows the body: turned `deg` clockwise and moved (tx, ty) for a pitch, turned `yaw` degrees about the mast. */
export interface BodyPose { deg: number; tx: number; ty: number; yaw: number }
const LEVEL: BodyPose = { deg: 0, tx: 0, ty: 0, yaw: 0 };
/** The body pose of a copter view: a pitch view's fitted tilt, a turn view's yaw from its name (y22p5: 22.5). */
export function bodyPose(name: string, v?: { tilt?: readonly [number, number, number] }): BodyPose {
  const turn = /^y(\d+)(p5)?$/.exec(name), [deg, tx, ty] = v?.tilt ?? [0, 0, 0];
  return { deg, tx, ty, yaw: turn ? Number(turn[1]) + (turn[2] ? 0.5 : 0) : 0 };
}
/**
 * Where a point of the level side view (from the anchor, nose right, z toward the viewer) shows in a view, and its
 * `depth` toward the viewer there (below 0: behind the body's middle).
 */
export function onBody(b: BodyPose, x: number, y: number, z: number) {
  const r = b.yaw * Math.PI / 180, t = b.deg * Math.PI / 180, xs = x * Math.cos(r) - z * Math.sin(r);
  return { x: xs * Math.cos(t) - y * Math.sin(t) + b.tx, y: xs * Math.sin(t) + y * Math.cos(t) + b.ty, depth: z * Math.cos(r) + x * Math.sin(r) };
}

/** A worn item: its art, the point on the body it hangs from (`at`), and its art's top left from there in the level side view. */
export interface GearSpot { id: string; rows: readonly string[]; at: Pt3; off: readonly [number, number] }
/** What the copter wears, near skid and far skid both (the far ones behind the body). */
export function gearSpots(gear: Gear, plates: number): GearSpot[] {
  const out: GearSpot[] = [], add = (id: string, rows: readonly string[], at: Pt3, off: readonly [number, number]) => out.push({ id, rows, at, off });
  if (levelOf(gear, 'rudder')) add('rudder', LEAF, [-100, -77, 0], [-18, -7]); // on the tail fin
  for (const z of [SKID, -SKID]) {
    if (levelOf(gear, 'pillows')) for (const x of [-42, 42]) add('pillows', PILLOW, [x, -6, z], [-16, -2]); // under the skids
    if (levelOf(gear, 'pontoons')) for (const x of [-50, 50]) add('pontoons', LOG, [x, -4, z], [-16, -2]);
  }
  for (let i = 0; i < plates; i++) add('plates', BONE, [46 - i * 30, -26, CABIN], [-12, -4]); // on the cabin's near side
  if (levelOf(gear, 'sling')) add('sling', SLING, [14, -26, 0], [-6, 14]); // hung from the belly
  if (levelOf(gear, 'pouch')) add('pouch', ICONS.pouch!, [-34, -30, CABIN], [-10, -10]);
  const inUse = Object.keys(gear).find(id => isActive(id) && gear[id]); // tied to the mast, within the pilot's reach
  if (inUse) add(inUse, ICONS[inUse]!, [-9, -93, 0], [-21, -11]);
  SHELVES.forEach((s, i) => { if (stepsOf(gear, s) >= allSteps(s)) add(`badge-${s.id}`, HUNG[s.id]!, [-66 - i * 22, -68, 0], [-8, 0]); }); // in a row under the tail, before the pouch and clear of the rudder
  return out;
}
/** Where a lantern hangs from each copter's nose, in the level side view from the anchor: just inside the underside of its tip (measured on body:p0; copter-v3b, with no nose, on its front post). */
export const LAMP_HOOK: Record<string, Pt3> = { 'copter-v5': [84, -58, 0], 'copter-v4': [84, -58, 0], 'copter-v3b': [66, -56, 0] };
/** Where the hook line comes out of the belly, and how far below that the coiled hook sits. */
export const HOOK_AT: Pt3 = [-7, -26, 0];
const HOOK_DROP = 12;

/**
 * What the copter wears, with the context at the ground point under its mast, nose to the right (g is already mirrored),
 * in the view's `body` pose: each item on its point of the body, turned with it and squeezed in a turn. `behind`: only
 * the items behind the body (drawn before it), else the rest. `plates`: bumpers left. `line`: how far the hook line
 * hangs (0: coiled away), straight down from where it leaves the belly.
 */
export function drawGear(g: CanvasRenderingContext2D, gear: Gear | undefined, plates: number, line: number, body: BodyPose = LEVEL, behind = false) {
  if (!gear) return;
  const t = body.deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), k = Math.cos(body.yaw * Math.PI / 180);
  const sx = Math.abs(k) < 0.3 ? 0.3 : k; // seen end on in a turn, an item keeps a sliver
  const turning = Math.abs(k) < 0.999;
  for (const sp of gearSpots(gear, plates)) {
    const p = onBody(body, ...sp.at);
    if ((p.depth < 0) !== behind || (!turning && p.depth < 0 && Math.abs(sp.at[2]) === SKID)) continue; // side on, the far skid's sit exactly behind the near one's
    // each cell's middle, squeezed, then turned about the item's point
    drawPixelsAt(g, sp.rows, 2, (i, j) => { const u = (sp.off[0] + 2 * i + 1) * sx, v = sp.off[1] + 2 * j + 1; return [Math.round(p.x + u * c - v * s - 1), Math.round(p.y + u * s + v * c - 1)]; });
  }
  if (levelOf(gear, 'hook') && !behind) {
    const p = onBody(body, ...HOOK_AT), x = Math.round(p.x), y = Math.round(p.y);
    g.fillStyle = '#c8b890'; if (line) g.fillRect(x - 1, y, 2, HOOK_DROP + line);
    drawPixels(g, ['.ww', '.ww', 'w.w', '.w.'], x - 4, y + HOOK_DROP + line, 2);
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
