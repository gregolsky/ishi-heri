import { blockers, hitAny } from '../core/collide';
import { boxAt, grow, overlaps, type Point, type Rect } from '../core/geom';
import { padCentre, type Level } from '../core/level';
import { canopy, fruitAt } from '../core/stone';
import { spiderBox, spiderRound } from '../core/spider';
import { fall, poolOf } from '../core/overboard';
import { doorAt } from '../core/passengers';
import type { Tuning } from '../core/tuning';
import { inWater, riseEnd, waterNow } from '../core/water';
import { sheltered, weatherTimes } from '../core/weather';
import type { Passenger, World } from '../core/world';

/** Rules every level follows, from the copter's size and the level-design method. */
export const RULES = {
  /** In the dark caves, the farthest a torch may stand from a landing strip it lights (px: a lit torch's pool, sight 240, then lights 80 px of the strip or more). */
  torchToStrip: 160,
  /** Room to spare on a pad besides the whole copter and the waiting passenger's spot. */
  padMargin: 80,
  /** Free air a copter needs around it to fly a passage, each side. */
  flyMargin: 20,
  /** Free air above a pad, over the copter's height, so it can come straight down. */
  headroom: 40,
  maxScreens: 6,
  grid: 10,
  /** Pacing: the first fare teaches (low), and no more than this many hard fares in a row. */
  firstBeatMax: 0.3,
  high: 0.7,
  maxHighRun: 2,
  /** Open water a copter lands on to rescue a swimmer: room each side of the drawn copter, and air above the surface. */
  rescueMargin: 20,
  rescueAir: 140,
  /** A rescue must be possible this fast (the drown limit is 12 s): flight at `rescueSpeed` along the path plus `rescueSetup`, then the swim. */
  rescueTime: 5,
  rescueSpeed: 200,
  rescueSetup: 1,
  /** Air between the pterodactyl (at the top or bottom of its bob) and a copter parked anywhere on a pad. */
  pteroClear: 30,
  /** Spiders: the most on a level; a copter flying `spiderCross` px/s needs a clear moment at every height it can cross a
   * thread at; a spider is seen (its eyes, at the screen's edge) at least `spiderWarn` s before it can reach a copter. */
  maxSpiders: 8,
  spiderCross: 150,
  spiderWarn: 1,
  /** A race course: somewhere in every screen, a free column this tall (two copters with flying room) for passing. */
  passRun: 260,
  /** Race legs: the clearance a copter's box needs on the way from gate to gate. */
  lineRoom: 160,
  /** Race courses: anywhere a copter fits must be this close to a line with lineRoom, or it is a trap. */
  pocketReach: 100,
  /**
   * The tree (user, 2026-12-24: "not right below the platform"): no rock over the canopy, widened by a copter on the side it
   * is thrown from and `treeEdge` on the other, down to the ground, unless it is `treeAbove` over the canopy; open air
   * `treeSide` each side of the trunk.
   */
  treeAbove: 400,
  treeEdge: 20,
  treeSide: 100,
  /** Fetching fruit is a small detour: the flight from the nearest pad to above the tree, and from the stone to above it. */
  treeDetour: 1400,
  stoneReach: 1000,
  /** With rising water, the fruit and the stone stay dry this long at least. */
  treeDry: 90,
  /** A waiting passenger stands this far from the trunk at least (a stone thrown at the canopy stuns whoever is under it). */
  treeWait: 280,
  /** Room between a copter landed beside the stone and a pad's waiting passenger (a touch knocks them off). */
  stoneWait: 40,
};

/**
 * The narrowest landing pad (with knock-offs, pads were far too small): the whole drawn copter lands
 * beside the waiting passenger's spot with `padMargin` to spare, on the grid. 360 for the v5 copter.
 */
export const minPad = (T: Tuning) => Math.ceil((T.copter.drawn + T.walk.stand + RULES.padMargin) / RULES.grid) * RULES.grid;

const sitsOn = (p: { x: number; w: number; y: number }, solids: Rect[]) =>
  solids.some(s => s.y === p.y && s.x <= p.x && s.x + s.w >= p.x + p.w);

/**
 * Flight distance (px, along a 4-way grid path with flying room) from `from` to every grid point a copter's centre can
 * reach without touching rock; read it with `at(p)`, -1 for unreachable. With `water` (where it stands), not under its surface.
 */
const rockGrid = new WeakMap<Level, { T: Tuning; at: Int8Array }>();
export function flightDistances(level: Level, T: Tuning, from: Point, water: readonly Rect[] = []): (p: Point) => number {
  const g = RULES.grid, cols = Math.floor(level.width / g) + 1, rows = Math.floor(level.height / g) + 1;
  const rocks = blockers(level), w = T.copter.w + 2 * RULES.flyMargin, h = T.copter.h + 2 * RULES.flyMargin;
  const wet = (x: number, y: number) => water.some(b => x >= b.x && x <= b.x + b.w && y > b.y && y < b.y + b.h);
  // the rock test per cell, worked out once per level (rising water re-runs this search at every height)
  // shortcut: assumes a level's rock never changes after the first search; key on the solids too if one ever does.
  let rock = rockGrid.get(level);
  if (!rock || rock.T !== T) rockGrid.set(level, rock = { T, at: new Int8Array(cols * rows) }); // 0 unknown, 1 free, 2 rock
  const clear = (c: number, r: number) => { const i = r * cols + c; if (!rock!.at[i]) rock!.at[i] = hitAny(boxAt({ x: c * g, y: r * g }, w, h), rocks) ? 2 : 1; return rock!.at[i] === 1; };
  const free = (c: number, r: number) => clear(c, r) && !wet(c * g, r * g);
  const dist = new Int32Array(cols * rows).fill(-2); // -2 unseen, -1 rock
  const sc = Math.round(from.x / g), sr = Math.floor(from.y / g);
  const queue: number[] = [];
  if (sc >= 0 && sc < cols && sr >= 0 && sr < rows && free(sc, sr)) { dist[sr * cols + sc] = 0; queue.push(sr * cols + sc); }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!, c = i % cols, r = (i - c) / cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nc = c + dc, nr = r + dr, j = nr * cols + nc;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || dist[j] !== -2) continue;
      dist[j] = free(nc, nr) ? dist[i]! + g : -1;
      if (dist[j]! >= 0) queue.push(j);
    }
  }
  return p => {
    const c = Math.round(p.x / g), r = Math.floor(p.y / g);
    return c >= 0 && r >= 0 && c < cols && r < rows ? Math.max(-1, dist[r * cols + c]!) : -1;
  };
}

/** Every grid point a copter's centre can reach from the start without touching rock (with flying room). */
export function reachable(level: Level, T: Tuning): (p: Point) => boolean {
  const d = flightDistances(level, T, { x: level.start.x, y: level.start.y - RULES.flyMargin });
  return p => d(p) >= 0;
}

/** The water body a swimmer at (x, surface y) is in, as the game picks it (list a basin's surface rect first). */
export const waterBodyAt = (level: Level, x: number, y: number) => poolOf({ level, t: 0 } as World, { x, y });

/** Where a copter's centre can float on this water body to rescue: open surface with room each side, air above, no updraft. */
export function rescueSpots(level: Level, T: Tuning, body: Rect): Point[] {
  const half = T.copter.drawn / 2 + RULES.rescueMargin, out: Point[] = [];
  const rocks = [...blockers(level), ...level.wind.filter(w => w.ay < 0).map(w => w.area)]; // an updraft would lift it off
  const y = body.y - T.copter.h / 2 - RULES.flyMargin - 1;
  for (let x = Math.ceil((body.x + half) / RULES.grid) * RULES.grid; x <= body.x + body.w - half; x += RULES.grid) {
    if (!hitAny({ x: x - half, y: body.y - RULES.rescueAir, w: 2 * half, h: RULES.rescueAir + T.copter.h / 2 }, rocks)) out.push({ x, y });
  }
  return out;
}

/** Where a passenger knocked off this cave's waiting spot lands, pushed left (-1) or right (1): in water or on rock. */
export function knockedLanding(level: Level, T: Tuning, cave: { x: number; w: number; floor: number }, dir: 1 | -1): { x: number; y: number; water: boolean } {
  const O = T.overboard, w = { T, level, t: 0, copters: [] } as unknown as World; // no copters: the base breath
  const p = { x: cave.x + cave.w - T.walk.edgeGap, y: cave.floor, vx: dir * O.knockVx, vy: -O.knockVy, state: 'knocked' } as Passenger;
  for (let i = 0; i < 1200 && p.state === 'knocked'; i++) fall(w, p);
  return { x: p.x, y: p.y, water: p.state === 'swimming' };
}

/** Seconds from a passenger splashing in at (x, y) to boarding a copter that flew from `pad` (Infinity if it cannot). */
export function rescueSeconds(level: Level, T: Tuning, pad: Point, x: number, y: number): number {
  const body = waterBodyAt(level, x, y);
  if (!body) return Infinity;
  const fly = flightDistances(level, T, { x: pad.x, y: pad.y - RULES.flyMargin - 1 });
  let best = Infinity;
  for (const s of rescueSpots(level, T, body)) {
    const d = fly(s);
    if (d < 0) continue;
    best = Math.min(best, RULES.rescueSetup + d / RULES.rescueSpeed + Math.max(0, Math.abs(s.x - x) - T.walk.reach) / T.overboard.speed);
  }
  return best;
}

/** Rock, the level's side or bottom edge, or water of the same surface (a deeper step or a joined body) at this point. */
function holds(level: Level, x: number, y: number, surface: number): boolean {
  if (x < 0 || x > level.width || y > level.height) return true;
  const inside = (r: Rect) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  return level.solids.some(inside) || level.water.some(r => r.y === surface && inside(r));
}

/** Where a water rect is not held: open air beside it below its surface, or under its bed (sampled every grid step). */
export function leaks(level: Level, r: Rect): string[] {
  const g = RULES.grid, out: string[] = [];
  for (const [side, x] of [['left', r.x - 1], ['right', r.x + r.w + 1]] as const) {
    for (let y = r.y + g / 2; y < r.y + r.h; y += g) if (!holds(level, x, y, r.y)) { out.push(`${side} side at y ${y}`); break; }
  }
  for (let x = r.x + g / 2; x < r.x + r.w; x += g) if (!holds(level, x, r.y + r.h + 1, r.y)) { out.push(`bed at x ${x}`); break; }
  return out;
}

/**
 * Rising water (2026-12-22): it rises somewhere (riseTo above its surface, riseSpeed > 0), its top leaves a reachable
 * open surface for a floating copter, and no air a copter could fly in at the start is ever sealed off by it (a cavern or
 * chamber whose way out floods), sampled as it rises.
 */
function risingWater(level: Level, T: Tuning): string[] {
  const out: string[] = [], risers = level.water.filter(b => b.rise);
  for (const b of risers) {
    const r = b.rise!, name = `water at ${b.x},${b.y}`;
    if (!(r.speed > 0)) out.push(`${name}: riseSpeed must be above 0, got ${r.speed}`);
    if (!(r.to < b.y)) out.push(`${name}: riseTo ${r.to} must be above its surface (${b.y})`);
    else if (r.speed > 0) {
      const top = { x: b.x, y: r.to, w: b.w, h: b.y + b.h - r.to }, fly = flightDistances(level, T, { x: level.start.x, y: level.start.y - RULES.flyMargin }, waterNow(level, riseEnd(b)));
      if (!rescueSpots(level, T, top).some(p => fly(p) >= 0)) out.push(`${name}: riseTo ${r.to} leaves no reachable open surface for a floating copter (${RULES.rescueAir} px of air)`);
      for (const l of leaks(level, top)) out.push(`${name}: at riseTo ${r.to} it is not held by rock: open ${l}`);
    }
  }
  if (!risers.length || out.length) return out;
  // a rider whose cave floods is taken to a dry one, and never back where they got in: with fewer than two they could not get out
  const top = waterNow(level, Math.max(...risers.map(riseEnd))), dry = level.caves.filter(c => !inWater(doorAt(c), top));
  if (dry.length < 2) out.push(`rising water: ${dry.length} caves stay dry, riders need 2`);
  // the rescue rule holds at every height on the way up, not only at the top (eighths of the rise)
  for (const b of risers) for (let k = 1; k < 8; k++) {
    const t = b.rise!.delay + (riseEnd(b) - b.rise!.delay) * k / 8, water = waterNow(level, t), now = water[level.water.indexOf(b)]!;
    const fly = flightDistances(level, T, { x: level.start.x, y: level.start.y - RULES.flyMargin }, water);
    if (!rescueSpots(level, T, now).some(p => fly(p) >= 0)) out.push(`water at ${b.x},${b.y}: at ${Math.round(now.y)} (t ${Math.round(t)} s) it leaves no reachable open surface for a floating copter`);
  }
  if (out.length) return out;
  const g = RULES.grid, end = Math.max(...risers.map(riseEnd)), step = g / Math.max(...risers.map(b => b.rise!.speed));
  const from = { x: level.start.x, y: level.start.y - RULES.flyMargin }, first = flightDistances(level, T, from);
  for (let t = Math.min(...risers.map(b => b.rise!.delay)); t <= end + step; t += step) {
    const water = waterNow(level, Math.min(t, end)), now = flightDistances(level, T, from, water);
    for (let y = 0; y <= level.height; y += g) for (let x = 0; x <= level.width; x += g) {
      const dry = !water.some(b => x >= b.x && x <= b.x + b.w && y > b.y && y < b.y + b.h);
      if (dry && first({ x, y }) >= 0 && now({ x, y }) < 0) return [`rising water: a copter at ${x},${y} is cut off when it reaches ${Math.round(water.find(b => x >= b.x && x <= b.x + b.w)?.y ?? 0)} (a pocket with no way out)`];
    }
  }
  return out;
}

/** Weather (docs/WEATHER.md): shelter, a push the heaviest load can beat, a load that still climbs, warnings and calm. */
export function weatherProblems(level: Level, T: Tuning): string[] {
  if (!level.weather) return [];
  const out: string[] = [], W = T.weather, { warn, spell, calm, strength } = weatherTimes(level, T), kind = level.weather.kind;
  if (!(strength > 0 && strength <= 1)) out.push(`weather: strength must be in 0..1, got ${strength}`);
  if (warn < 2 || calm < warn || !(spell > 0)) out.push(`weather: needs a warning of 2 s or more, a spell, and calm at least as long as the warning`);
  const C = T.copter;
  if (!level.caves.some(c => sheltered(level, padCentre(c, C.h).x, c.floor - C.h))) out.push(`weather: no cave pad has rock overhead to shelter under`);
  const soak = kind === 'downpour' || kind === 'blizzard' ? W.soakMax * strength : 0;
  const lift = T.lift / (1 + T.weight.heavy + T.weight.stone + soak);
  if (lift < 1.1 * T.gravity) out.push(`weather: a heavy fare with the stone and full ${kind} weight cannot climb (lift ${Math.round(lift)}, needs ${Math.round(1.1 * T.gravity)})`);
  const push = strength * (kind === 'storm' ? W.gust : kind === 'sandstorm' ? W.sand : 0), most = lift * Math.sin(T.maxTilt * Math.PI / 180);
  if (push > 0.6 * most) out.push(`weather: a ${kind} push of ${push} is more than 60% of what a loaded copter can lean against (${Math.round(most)})`);
  return out;
}

/**
 * The pterodactyl must never reach a copter parked on a pad: its shove knocks a parked copter
 * off as its passenger boards, again on every pass. Checked along the whole path, at either end of the bob.
 */
export function pteroProblems(level: Level, T: Tuning): string[] {
  const path = level.ptero;
  if (!path) return [];
  const P = T.ptero, C = T.copter, out: string[] = [];
  for (const cave of level.caves) {
    let near = Infinity;
    path.points.slice(1).forEach((b, i) => {
      const a = path.points[i]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 10));
      for (let k = 0; k <= n; k++) {
        const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n;
        const dx = Math.max(0, cave.x - C.w / 2 - (x + P.w / 2), x - P.w / 2 - (cave.x + cave.w + C.w / 2));
        const dy = Math.max(0, cave.floor - C.h - (y + P.h / 2 + P.bobAmp), y - P.h / 2 - P.bobAmp - cave.floor);
        near = Math.min(near, Math.hypot(dx, dy));
      }
    });
    if (near < RULES.pteroClear) out.push(`cave ${cave.n}: the pterodactyl passes within ${Math.round(near)} px of a copter parked on the pad (keep ${RULES.pteroClear})`);
  }
  return out;
}

/**
 * Spiders (the caves): each hangs from rock and slides clear of rock; at the bottom of its slide it stays the pterodactyl's
 * margin from a copter parked on any pad (and so from anyone waiting there); at every height a copter can cross its thread it leaves a
 * gap or a moment long enough to pass (copter and spider side by side, a flying margin each side, at `spiderCross` px/s:
 * rotor and a rider are inside the copter's box); and it slides slowly enough to be seen `spiderWarn` s before it reaches.
 */
export function spiderProblems(level: Level, T: Tuning): string[] {
  const all = level.spiders ?? [], out: string[] = [], C = T.copter, S = T.spider, R = RULES, rocks = blockers(level);
  if (all.length > R.maxSpiders) out.push(`${all.length} spiders, the most is ${R.maxSpiders}`);
  all.forEach((s, i) => {
    const name = `spider ${i + 1} at ${s.x},${s.top}`, reach = { x: s.x - S.w / 2, y: s.top, w: S.w, h: s.low + S.h - s.top };
    if (!level.solids.some(r => r.y + r.h === s.top && r.x <= s.x && r.x + r.w >= s.x)) out.push(`${name}: hangs from no rock (its point must sit on a rock's underside)`);
    if (!(s.high >= s.top && s.low > s.high && s.speed > 0)) { out.push(`${name}: needs top <= high < low and a speed`); return; }
    if (hitAny({ ...reach, y: s.top + 1, h: reach.h - 1 }, rocks)) out.push(`${name}: its slide runs into rock`);
    const gap = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h));
    for (const c of level.caves) { // a copter parked anywhere on the pad, as for the pterodactyl: whoever waits there stands inside it
      const parked = { x: c.x - C.w / 2, y: c.floor - C.h, w: c.w + C.w, h: C.h };
      if (gap(reach, parked) < R.pteroClear) out.push(`${name}: comes within ${Math.round(gap(reach, parked))} px of a copter parked on pad ${c.n} or the one waiting there (keep ${R.pteroClear})`);
    }
    // every height a copter's box fits across the thread: the longest clear moment over one round
    const cross = (S.w + C.w + 2 * R.flyMargin) / R.spiderCross, round = 2 * (S.rest + (s.low - s.high) / s.speed), step = T.dt * 6;
    for (let cy = s.top + C.h / 2; cy + C.h / 2 <= level.height; cy += 10) {
      const band = { x: reach.x - C.w, y: cy - C.h / 2 - R.flyMargin, w: S.w + 2 * C.w, h: C.h + 2 * R.flyMargin };
      if (hitAny(boxAt({ x: s.x, y: cy }, C.w, C.h), rocks)) continue;
      let best = 0, run = 0;
      for (let t = 0; t < 2 * round; t += step) { // twice round: a clear moment across the round's end counts whole
        run = overlaps(band, spiderBox(s.x, spiderRound(s, t, T).y, T)) ? 0 : run + step;
        best = Math.max(best, run);
      }
      if (best < cross) { out.push(`${name}: no moment to pass at height ${cy} (clear ${best.toFixed(1)} s, a copter needs ${cross.toFixed(1)})`); break; }
    }
    const peak = Math.PI / 2 * s.speed, seen = T.screen.h / 2 - C.h / 2;
    if (peak * R.spiderWarn > seen) out.push(`${name}: slides at up to ${Math.round(peak)} px/s, too fast to see coming (at most ${Math.round(seen / R.spiderWarn)})`);
  });
  return out;
}

/** Problems with a race course (docs/RACE.md); empty for a level that is not one. */
export function courseProblems(level: Level, T: Tuning): string[] {
  const race = level.race;
  if (!race) return [];
  const out: string[] = [], C = T.copter, m = RULES.flyMargin, rocks = [...blockers(level), ...level.water];
  const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  if (race.gates.length < 2) out.push('needs at least two gates');
  race.gates.forEach((gate, i) => {
    const c = centre(gate);
    if (hitAny(boxAt(c, C.w + 2 * m, C.h + 2 * m), rocks)) out.push(`gate ${i + 1}: a copter respawned at its centre would touch rock or water`);
    const from = i ? centre(race.gates[i - 1]!) : { x: race.starts[0]!.x, y: race.starts[0]!.y - m };
    if (flightDistances(level, T, from)(c) < 0) out.push(i ? `gate ${i + 1}: cannot be reached from gate ${i}` : 'gate 1: cannot be reached from the start');
  });
  // a line with real room on every leg, both ways (the search is symmetric), counting rocks that overlap sideways
  const grow = RULES.lineRoom - C.h - 2 * m, roomy = { ...T, copter: { ...C, w: C.w + grow, h: C.h + grow } };
  race.gates.forEach((gate, i) => {
    const from = i ? centre(race.gates[i - 1]!) : { x: race.starts[0]!.x, y: race.starts[0]!.y - m - grow };
    if (flightDistances(level, roomy, from)(centre(gate)) < 0) out.push(`gate ${i + 1}: no line with ${RULES.lineRoom} px of room from ${i ? `gate ${i}` : 'the start'}`);
  });
  // no trap: wherever the bare copter fits, a roomy line is near, so nothing looks open and is a dead end
  const line = flightDistances(level, roomy, centre(race.gates[0]!)), g0 = RULES.grid * 2, R = RULES.pocketReach;
  const near = (x: number, y: number) => { for (let dy = -R; dy <= R; dy += RULES.grid) for (let dx = -R; dx <= R; dx += RULES.grid) if (dx * dx + dy * dy <= R * R && line({ x: x + dx, y: y + dy }) >= 0) return true; return false; };
  const pockets: Point[] = [];
  for (let y = C.h / 2; y <= level.height - C.h / 2; y += g0) for (let x = C.w / 2; x <= level.width - C.w / 2; x += g0)
    if (!hitAny(boxAt({ x, y }, C.w, C.h), rocks) && !near(x, y) && !pockets.some(p => Math.abs(p.x - x) < 200 && Math.abs(p.y - y) < 200)) pockets.push({ x, y });
  for (const p of pockets) out.push(`pocket at ${p.x},${p.y}: a copter fits there, but no line with ${RULES.lineRoom} px of room is within ${R} px`);
  if (race.starts.length !== 2 || Math.abs(race.starts[0]!.x - race.starts[1]!.x) > 1) out.push('starts: not fair, both start spots must share one x');
  race.starts.forEach((s, i) => {
    if (!level.solids.some(r => s.x >= r.x && s.x <= r.x + r.w && r.y - (s.y + C.h / 2) >= 0 && r.y - (s.y + C.h / 2) <= 2)) out.push(`start ${i + 1}: not standing on rock`);
  });
  for (const cave of level.caves) if (cave.w < minPad(T)) out.push(`pad ${cave.n}: ${cave.w} wide, needs ${minPad(T)}`);
  // passing room: in every screen-wide slice, a copter-wide strip with a tall enough free run
  const g = RULES.grid, wide = C.w + 2 * m;
  const n = Math.max(1, Math.round(level.width / T.screen.w)), slice = level.width / n;
  for (let k = 0; k < n; k++) {
    const x0 = Math.round(k * slice);
    let best = 0;
    for (let x = x0 + wide / 2; x <= x0 + slice - wide / 2; x += g) {
      let run = 0;
      for (let y = 0; y < level.height; y += g) { run = hitAny({ x: x - wide / 2, y, w: wide, h: g }, rocks) ? 0 : run + g; best = Math.max(best, run); }
    }
    if (best < RULES.passRun) out.push(`screen at x ${x0}: no room for two copters to pass (tallest free run ${best}, needs ${RULES.passRun})`);
  }
  return out;
}

/** Where a copter lands beside the stone to pick it up (its centre), either side: all of it on the stone's rock, clear of rock. */
export function stoneSides(level: Level, T: Tuning): Point[] {
  const s = level.stone, C = T.copter;
  if (!s) return [];
  // ground under the whole copter, which may span two rock rects
  const rocks = blockers(level), top = level.solids.filter(r => r.y === s.y);
  const on = (x0: number, x1: number) => { for (let x = x0; x <= x1; x += 4) if (!top.some(r => r.x <= x && r.x + r.w >= x)) return false; return true; };
  return [-1, 1].map(k => ({ x: s.x + k * (C.w / 2 + T.stone.w / 2 + 4), y: s.y - C.h / 2 - 1 }))
    .filter(p => !hitAny(boxAt(p, C.w, C.h), rocks) && on(p.x - C.w / 2, p.x + C.w / 2));
}

/**
 * Where a copter lets go of the stone to shake a fruit loose: over the trunk, the stone just inside the top of the leaves.
 * Under rock (a level marked `treeUnderRock`) it may hang lower in the leaves and off the trunk, as long as the copter fits
 * there with `flyMargin` all round, also 30 px either side (a pilot's aim); undefined if it fits nowhere.
 */
export function hangSpot(level: Level, T: Tuning): Point | undefined {
  const L = canopy(level, T);
  if (!L) return undefined;
  const C = T.copter, below = C.h / 2 + T.stone.rope + T.stone.h / 2, rocks = blockers(level), m = RULES.flyMargin, aim = 30;
  const fits = (x: number, y: number) => !hitAny({ x: x - C.w / 2 - m - aim, y: y - C.h / 2 - m, w: C.w + 2 * (m + aim), h: C.h + 2 * m }, rocks);
  const t = level.tree!, top = { x: t.x, y: L.y + 10 - below };
  if (!level.treeUnderRock || fits(top.x, top.y)) return top;
  for (let sy = L.y + 10; sy <= L.y + L.h - 10; sy += 4) for (let dx = 0; dx <= L.w / 2 - aim; dx += 4)
    for (const x of dx ? [t.x - dx, t.x + dx] : [t.x]) if (fits(x, sy - below)) return { x, y: sy - below };
  return undefined;
}

/**
 * The stone and the tree (user, 2026-12-24: "make sure the tree is accessible enough and not right below the platform").
 * Open air above and beside the tree, the fruit landing dry on its rock where a copter can fly into it, the stone on rock
 * with room to land beside it, both a short flight from the pads, off the pads, and dry for a good part of a flood.
 */
export function treeProblems(level: Level, T: Tuning): string[] {
  const t = level.tree, s = level.stone, out: string[] = [];
  if (!t && !s) return out;
  if (!t || !s) return [t ? 'a tree needs a stone to shake its fruit loose' : 'a stone without a tree'];
  const rocks = blockers(level), C = T.copter, R = RULES, wet = (r: Rect) => level.water.some(w => overlaps(r, w));
  const name = `tree at ${t.x},${t.y}`, under = (x0: number, x1: number, y: number) => level.solids.some(r => r.y === y && r.x <= x0 && r.x + r.w >= x1);
  const fx = fruitAt(canopy(level, T)!).x;
  if (!under(Math.min(t.x - 20, fx - T.fruit.size), Math.max(t.x + 20, fx + T.fruit.size), t.y)) out.push(`${name}: the trunk and the fruit's landing spot need rock under them`);
  const L = canopy(level, T)!, top = Math.max(0, L.y - R.treeAbove), // open sky over the map's top edge counts as air
    air = { x: t.x - R.treeSide, y: L.y, w: 2 * R.treeSide, h: t.y - L.y - 1 };
  const column = (dir: 1 | -1) => { const x0 = L.x - (dir > 0 ? R.treeEdge : C.w), x1 = L.x + L.w + (dir > 0 ? C.w : R.treeEdge); return { x: x0, y: top, w: x1 - x0, h: t.y - top - 1 }; };
  const shut = ([1, -1] as const).every(d => hitAny(column(d), rocks)), hang = hangSpot(level, T);
  if (hitAny(air, rocks) || (shut && !(level.treeUnderRock && hang))) out.push(`${name}: rock above or beside it (none within ${R.treeAbove} over the canopy, widened by a copter on one side, nor ${R.treeSide} beside the trunk)`);
  if (wet(air) || wet({ x: fx - T.fruit.size / 2, y: t.y - T.fruit.size, w: T.fruit.size, h: T.fruit.size })) out.push(`${name}: water over it or where the fruit lands`);
  // under rock: reached at the spot it lets go from; in the open: the air over the canopy
  const throwAt = shut && level.treeUnderRock && hang ? hang : { x: t.x, y: L.y - C.h / 2 - R.flyMargin - 1 };
  const fromPads = Math.min(...level.caves.map(c => flightDistances(level, T, { x: c.x + c.w / 2, y: c.floor - C.h / 2 - R.flyMargin - 1 })(throwAt)).filter(d => d >= 0));
  if (!Number.isFinite(fromPads)) out.push(`${name}: a copter cannot reach the air above it from any pad`);
  else if (fromPads > R.treeDetour) out.push(`${name}: ${fromPads} px from the nearest pad, the detour is at most ${R.treeDetour}`);
  for (const c of level.caves) {
    const half = T.tree.canopy.w / 2, wx = c.x + c.w - T.walk.edgeGap;
    if (Math.abs(wx - t.x) < R.treeWait && c.floor > L.y - 150 && c.floor < t.y + 100) out.push(`${name}: pad ${c.n}'s waiting passenger stands ${Math.round(Math.abs(wx - t.x))} px from the trunk, in the throwing line (at least ${R.treeWait})`);
    if (c.floor === t.y && t.x + half > c.x && t.x - half < c.x + c.w) out.push(`${name}: stands on pad ${c.n}`);
    if (c.floor === s.y && s.x + T.stone.w / 2 > c.x && s.x - T.stone.w / 2 < c.x + c.w) out.push(`stone at ${s.x},${s.y}: lies on pad ${c.n}`);
  }
  // the stone: on rock, a copter lands beside it (either side), and carries it to the tree in a short flight
  const beside = stoneSides(level, T);
  if (!under(s.x - T.stone.w / 2, s.x + T.stone.w / 2, s.y)) out.push(`stone at ${s.x},${s.y}: needs rock under it`);
  else if (!beside.length) out.push(`stone at ${s.x},${s.y}: no room to land beside it`);
  for (const c of level.caves) {
    const wx = c.x + c.w - T.walk.edgeGap;
    if (c.floor === s.y && beside.some(p => Math.abs(p.x - wx) < C.w / 2 + R.stoneWait)) out.push(`stone at ${s.x},${s.y}: a copter landing beside it touches pad ${c.n}'s waiting passenger`);
  }
  const carry = Math.max(...beside.map(p => flightDistances(level, T, { x: p.x, y: s.y - C.h / 2 - R.flyMargin - 1 })(throwAt)).filter(d => d >= 0), -1);
  if (carry < 0) out.push(`stone at ${s.x},${s.y}: cannot be carried to the tree`);
  else if (carry > R.stoneReach) out.push(`stone at ${s.x},${s.y}: ${carry} px from the tree, at most ${R.stoneReach}`);
  // rising water: both stay dry for a good part of the level
  for (const b of level.water) if (b.rise) for (const [what, p] of [['the fruit', { x: fx, y: t.y }], ['the stone', s]] as const) {
    if (p.x < b.x || p.x > b.x + b.w || p.y < b.rise.to) continue;
    const wetAt = b.rise.delay + Math.max(0, b.y - p.y) / b.rise.speed;
    if (wetAt < R.treeDry) out.push(`${what} goes under the rising water at ${Math.round(wetAt)} s, keep it dry for ${R.treeDry} s`);
  }
  return out;
}

/**
 * The caves' pictures stand on the rock: torches, crystals and giant mushrooms on a rock's top or side, a crystal may hang
 * from its underside; none inside rock, none on a landing strip (people walk there). In the caves every strip has a torch
 * near enough to light it once lit, so each landing place can be found and seen.
 */
export function pictureProblems(level: Pick<Level, 'solids' | 'caves' | 'torches' | 'marks' | 'biome'>): string[] {
  const out: string[] = [], within = (v: number, a: number, b: number) => v >= a && v <= b;
  const things = [...(level.torches ?? []).map(t => ({ kind: 'torch', x: t.x, y: t.y })), ...(level.marks ?? [])];
  for (const p of things) {
    const at = `${p.kind} at ${p.x},${p.y}`;
    if (level.solids.some(r => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h)) { out.push(`${at} is inside rock`); continue; }
    const top = level.solids.some(r => p.y === r.y && within(p.x, r.x, r.x + r.w)), side = level.solids.some(r => (p.x === r.x || p.x === r.x + r.w) && within(p.y, r.y, r.y + r.h));
    const under = p.kind === 'crystal' && level.solids.some(r => p.y === r.y + r.h && within(p.x, r.x, r.x + r.w));
    if (!top && !side && !under) out.push(`${at} stands on no rock (a top or a side${p.kind === 'crystal' ? ', or an underside to hang under' : ''})`);
    const pad = level.caves.find(c => p.y === c.floor && within(p.x, c.x, c.x + c.w));
    if (pad) out.push(`${at} is on landing strip ${pad.n}`);
  }
  if (level.biome === 'caves') for (const c of level.caves) {
    const near = (level.torches ?? []).some(t => Math.hypot(Math.max(c.x - t.x, 0, t.x - c.x - c.w), t.y - c.floor) <= RULES.torchToStrip);
    if (!near) out.push(`landing strip ${c.n} has no torch within ${RULES.torchToStrip} px to light it`);
  }
  return out;
}

/** Problems with a level; empty means it passes. Each message names the thing to fix. */
export function validateLevel(level: Level, T: Tuning): string[] {
  const out: string[] = [], { solids } = level, S = T.screen, C = T.copter;
  const screens = (level.width * level.height) / (S.w * S.h);
  if (level.width < S.w || level.height < S.h) out.push(`smaller than one screen (${level.width}×${level.height})`);
  if (screens > RULES.maxScreens + 1e-9) out.push(`${screens.toFixed(1)} screens big, the most is ${RULES.maxScreens}`);

  for (const r of solids) if (Math.min(r.w, r.h) < T.minRock) out.push(`rock at ${r.x},${r.y} is thinner than ${T.minRock}`);
  for (const w of level.water) if (w.h < C.h) out.push(`water at ${w.x},${w.y} is shallower than a copter (${C.h})`);
  // water sits in a basin, never stands as a wall beside open air or over a gap
  for (const w of level.water) for (const l of leaks(level, w)) out.push(`water at ${w.x},${w.y} is not held by rock: open ${l}`);

  const numbers = level.caves.map(c => c.n).sort((a, b) => a - b);
  if (numbers.some((n, i) => n !== i + 1)) out.push(`caves must be numbered 1..${numbers.length} once each, got ${numbers.join(',')}`);
  const canReach = reachable(level, T);
  for (const cave of level.caves) {
    const name = `cave ${cave.n}`;
    if (cave.w < minPad(T)) out.push(`${name}: pad is ${cave.w} wide, needs ${minPad(T)}`);
    if (!sitsOn({ x: cave.x, w: cave.w, y: cave.floor }, solids)) out.push(`${name}: pad does not sit on one rock`);
    const air = { x: cave.x, y: cave.floor - C.h - RULES.headroom, w: cave.w, h: C.h + RULES.headroom };
    if (hitAny(air, blockers(level))) out.push(`${name}: not enough headroom above the pad`);
    const hover = padCentre(cave, C.h);
    if (!canReach({ x: hover.x, y: hover.y - RULES.flyMargin - 1 })) out.push(`${name}: a copter cannot fly there from the start`);
  }
  // wherever there is water there is a way to land on it and pick the passenger up
  for (const body of level.water) {
    if (waterBodyAt(level, body.x + body.w / 2, body.y) !== body) continue; // a deeper step of an earlier basin
    if (!rescueSpots(level, T, body).some(canReach)) out.push(`water at ${body.x},${body.y}: no reachable open surface ${T.copter.drawn + 2 * RULES.rescueMargin} px wide with ${RULES.rescueAir} px of air above`);
  }
  out.push(...risingWater(level, T));
  out.push(...weatherProblems(level, T));
  out.push(...pteroProblems(level, T));
  out.push(...spiderProblems(level, T));
  out.push(...treeProblems(level, T));
  out.push(...pictureProblems(level));
  for (const cave of level.caves) for (const dir of [1, -1] as const) {
    const land = knockedLanding(level, T, cave, dir);
    if (!land.water) continue;
    const t = rescueSeconds(level, T, padCentre(cave, C.h), land.x, land.y);
    if (t > RULES.rescueTime) out.push(`cave ${cave.n}: a passenger knocked ${dir > 0 ? 'right' : 'left'} into water at ${Math.round(land.x)} needs ${t === Infinity ? 'an impossible' : t.toFixed(1) + ' s'} rescue (most ${RULES.rescueTime} s)`);
  }
  if (hitAny(grow(boxAt(level.start, C.w, C.h), 0), blockers(level))) out.push('start: the copter starts inside rock');

  for (const f of level.fares) {
    for (const n of [f.from, f.to]) if (!numbers.includes(n)) out.push(`fare ${f.from}-${f.to}: there is no cave ${n}`);
    if (f.from === f.to) out.push(`fare ${f.from}-${f.to}: goes nowhere`);
  }
  if (!level.fares.length) out.push('no fares');
  if (level.mayLose !== undefined && !(Number.isInteger(level.mayLose) && level.mayLose > 0 && level.mayLose < level.fares.length)) out.push(`mayLose must be a whole number from 1 to ${level.fares.length - 1}, got ${level.mayLose}`);

  const b = level.beats;
  if (b.length !== level.fares.length) out.push(`beats: ${b.length} beats for ${level.fares.length} fares`);
  if (b.length && b[0]! > RULES.firstBeatMax) out.push(`beats: the first fare should teach (≤ ${RULES.firstBeatMax}), got ${b[0]}`);
  let run = 0;
  b.forEach((v, i) => { run = v >= RULES.high ? run + 1 : 0; if (run > RULES.maxHighRun) out.push(`beats: fare ${i + 1} makes ${run} hard fares in a row`); });

  for (const [name, p] of [['stone', level.stone], ['tree', level.tree]] as const) {
    if (p && !sitsOn({ x: p.x, w: 0, y: p.y }, solids)) out.push(`${name} does not stand on rock`);
  }
  // the sleeping dino that blows a sideways wind lies at the level edge, body off the level (art/pieces/world)
  for (const w of level.wind) if (Math.abs(w.ax) > Math.abs(w.ay) && !(w.ax > 0 ? w.area.x <= 0 : w.area.x + w.area.w >= level.width))
    out.push(`wind at ${w.area.x},${w.area.y}: a sideways wind must start at the level edge it blows from (${w.ax > 0 ? 'left' : 'right'})`);
  for (const p of level.ptero?.points ?? []) if (p.x < 0 || p.y < 0 || p.x > level.width || p.y > level.height) out.push(`pterodactyl path leaves the level at ${p.x},${p.y}`);
  return out;
}
