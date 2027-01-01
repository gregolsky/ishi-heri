import { BIOMES, type Level, type Scene } from '../core/level';
import { hash } from '../core/geom';
import { CAST } from './look';

/**
 * Race-course scenes: small groups of our passengers at the spots the course map marks (layer "scenes", parsed into
 * level.scenes). Decor only: they take no part in play, wear no thought clouds, and are drawn a little hazed (decorLayer).
 */
/** stand: idle; chat: idle with a nod now and then; cheer: arm up (P2); stone: seated on a stone; edge: seated on a
 *  ledge end, legs over it; fish: seated on a bank with a rod; prop: the scene's tree (a sprite, or `decor:<image>`). */
export type Pose = 'stand' | 'chat' | 'cheer' | 'stone' | 'edge' | 'fish' | 'prop';
/** x, y: the feet (standing) or the floor point under the seat; face: +1 looks right (the art's way), -1 left. */
export interface Figure { sprite: string; x: number; y: number; pose: Pose; face: 1 | -1; phase: number }

/** The tree a 'tree' scene's people sit by, per biome, and how far its trunk stands from the seat. */
const LOG: Tree = ['decor:fallentree', 64, 49, 33]; // the small one, where a standing tree has no room
type Tree = [sprite: string, trunk: number, halfWidth: number, height: number];
const TREE: Record<Level['biome'], Tree[]> = { // by biome, the biggest first
  plains: [['tree-a', 44, 85, 253], LOG], jungle: [['tree-a', 44, 85, 253], LOG], desert: [LOG], winter: [['decor:deadtree', 34, 49, 103], LOG], volcano: [['decor:chartree', 30, 43, 114], LOG], caves: [LOG],
};
const PEOPLE = [...CAST.light, ...CAST.normal, ...CAST.heavy]; // 12: stepping by 5 never repeats within a scene

/** Every figure of the level's scenes. Deterministic: the level is the only input. */
export function sceneFigures(level: Level): Figure[] {
  const out: Figure[] = [];
  const gates = level.race?.gates ?? [];
  for (const [i, s] of (level.scenes ?? []).entries()) {
    const h = hash(Math.round(s.x) + BIOMES.indexOf(level.biome) * 7919, Math.round(s.y) + i), ph = (h % 100) / 25;
    const inGate = (x: number) => gates.some(g => x > g.x - 10 && x < g.x + g.w + 10 && s.y > g.y && s.y < g.y + g.h + 10);
    const rock = (x: number, m: number) => level.solids.some(r => Math.abs(r.y - s.y) <= 4 && x >= r.x + m && x <= r.x + r.w - m);
    const add = (k: number, dx: number, pose: Pose, face: 1 | -1, sprite = PEOPLE[(h + k * 5) % PEOPLE.length]!) => {
      const x = Math.round(s.x + dx);
      const held = pose === 'edge' || pose === 'fish' || pose === 'prop' || rock(pose === 'stone' ? x - face * 3 : x, pose === 'stone' ? 13 : 8); // seat stone 26 px wide; edge and bank sitters hang over on purpose
      if (held && !inGate(x)) out.push({ sprite, x, y: s.y, pose, face, phase: ph + k * 0.7 }); // a group's wing never stands in a gate
    };
    const ground = (x: number) => !inGate(x) && rock(x, 12);
    switch (s.kind) {
      case 'campfire': add(0, -56, 'stone', 1); add(1, 40, 'stand', -1); if (h % 2) add(2, 72, 'stand', -1); break; // the fire itself is a decor piece (decor.ts)
      case 'point': // nobody's art really points: these spots are trees too (every course gets one)
      case 'tree': { // they sit with their back to a tree
        // the tree on rock, its box clear of gates and of all other rock (a crown hiding rock is a trap), the sitter on rock beside it facing away;
        // the pair slides along the rock (up to ~200 px) to find room, and takes a smaller tree where a big one has none
        let tx = 0, seat = 0, tree = '', found = false;
        for (const [sprite, d0, hw, ht] of TREE[level.biome]) {
          const clear = (x: number) => !gates.some(g => g.y + g.h + 20 > s.y - ht && x - hw < g.x + g.w + 20 && x + hw > g.x - 20)
            && !level.solids.some(r => r.y < s.y - 4 && r.y + r.h > s.y - ht && x - hw < r.x + r.w && x + hw > r.x);
          for (let k = 0; k < 50 && !found; k++) {
            tx = (k % 2 ? 1 : -1) * 8 * ((k + 1) >> 1);
            if (!ground(s.x + tx) || !clear(s.x + tx)) continue;
            for (const sd of tx > 0 ? [-1, 1] : [1, -1]) { seat = tx + sd * d0; if (rock(s.x + seat - sd * 3, 13) && !inGate(s.x + seat)) { found = true; break; } } // the stone sits 3 px behind the hip
          }
          if (found) { tree = sprite; break; }
        }
        if (!found) { add(0, 0, 'stone', 1); break; } // no room for any tree here: just a sitter (if on rock)
        const face = Math.sign(seat - tx) as 1 | -1;
        add(9, tx, 'prop', 1, tree); add(0, seat, 'stone', face);
        if (h % 2 && ground(s.x + seat + face * 34)) add(1, seat + face * 34, 'stand', -face as 1 | -1); // a friend stands facing the sitter
        break;
      }
      case 'edgeL': case 'edgeR': { // on the ledge's very end, wherever near it the spot was put
        const L = s.kind === 'edgeL', r = level.solids.find(r => Math.abs(r.y - s.y) < 8 && s.x > r.x - 40 && s.x < r.x + r.w + 40);
        if (r) add(0, (L ? r.x : r.x + r.w) - s.x, 'edge', L ? -1 : 1); break; // no ledge there: nobody sits in the air
      }
      case 'cheer': for (let k = 0; k < 3; k++) add(k, (k - 1) * 36, 'cheer', k === 2 ? -1 : 1); break;
      case 'fish': {
        const w = [...level.water].sort((a, b) => Math.abs(a.x + a.w / 2 - s.x) - Math.abs(b.x + b.w / 2 - s.x))[0];
        add(0, 0, 'fish', w && w.x + w.w / 2 < s.x ? -1 : 1); break;
      }
      case 'chat': add(0, -18, 'chat', 1); add(1, 18, 'chat', -1); break;
    }
  }
  return out.sort((a, b) => +(b.pose === 'prop') - +(a.pose === 'prop') || a.x - b.x); // trees first: behind the people
}

/** A copter close enough for a figure to turn to it and wave (within 180 px across, up to 300 px above). */
export const nearCopter = (f: Pick<Figure, 'x' | 'y'>, copters: readonly { x: number; y: number; dead: number }[]) =>
  copters.find(c => c.dead <= 0 && Math.abs(c.x - f.x) < 180 && c.y > f.y - 300 && c.y < f.y + 40);
