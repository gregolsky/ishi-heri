// Race courses only (maps with gates): floating islands that taper and hang their biome's dressing, and the gate posts.
// Nothing here runs for a level, so the levels' bakes are untouched.

const noise = (x, y, s) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s); return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
const hash = (a, b, s = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** How far a taper may cut into a rect (px): the rock left uncut there still collides, so this stays small. */
export const MAX_CUT = 12;

/** Solid pieces not touching the map's sides, top or bottom: the floating islands, as lists of px indices with their box. */
export function floatingIslands(S0, W, H) {
  const seen = new Uint8Array(W * H), out = [];
  for (let s = 0; s < W * H; s++) {
    if (!S0[s] || seen[s]) continue;
    const px = [], stack = [s]; seen[s] = 1;
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W; px.push(i);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const n of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (n >= 0 && n < W * H && S0[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
    }
    if (x0 > 0 && x1 < W - 1 && y0 > 0 && y1 < H - 1) out.push({ px, x0, x1, y0, y1 });
  }
  return out;
}

/**
 * Smooths an island's stepped sides (stacked rects narrowing downwards) into a taper: each side's edge, averaged over
 * 25 rows, cuts away at most MAX_CUT px of the steps' lower corners, and the bottom corners round off. The walkable top
 * (8 rows) keeps its width.
 */
export function taperIslands(islands, S0, M, W) {
  for (const isl of islands) {
    const rows = isl.y1 - isl.y0 + 1, L = new Float32Array(rows), R = new Float32Array(rows);
    for (let j = 0; j < rows; j++) { L[j] = isl.x1 + 1; R[j] = isl.x0 - 1; }
    for (const i of isl.px) { const x = i % W, j = (i - x) / W - isl.y0; L[j] = Math.min(L[j], x); R[j] = Math.max(R[j], x); }
    const at = (A, j, d) => (j < rows ? A[j] : A[rows - 1] + d * (j - rows + 1) * 3); // below the bottom: the edge keeps closing in
    for (let j = 8; j < rows; j++) {
      let sl = 0, sr = 0, n = 0;
      for (let k = j - 12; k <= j + 12; k++) { const kk = Math.max(0, k); sl += at(L, kk, 1); sr += at(R, kk, -1); n++; }
      const cl = Math.min(MAX_CUT, sl / n - L[j]), cr = Math.min(MAX_CUT, R[j] - sr / n), y = isl.y0 + j;
      for (let x = L[j]; x < L[j] + cl; x++) M[y * W + x] = 0;
      for (let x = R[j]; x > R[j] - cr; x--) M[y * W + x] = 0;
    }
  }
}

/** Corner radius (px) for race rock: convex corners are cut this far in (still colliding), concave ones filled. */
export const CORNER = 10;
/**
 * Weathered corners on a race course: every convex corner of the rock rounds off (cut inside the rects, so the rock
 * still collides a few px out at the very corner), except on landing pads (`keep`). D0: the rects' edge distances.
 */
export function roundCorners(M, D0, W, H, keep, seed) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!M[i]) continue;
    const R = CORNER + hash(x >> 3, y >> 3, seed + 350) * 4, a = Math.min(D0.lf[i], D0.rt[i]), b = Math.min(D0.up[i], D0.dn[i]);
    if (a > R || b > R) continue;
    const da = R - a + 0.5, db = R - b + 0.5;
    if (da * da + db * db > R * R && !keep(x, y)) M[i] = 0;
  }
}
/** The concave corners: a quarter-round of back rock in each nook (never solid), 14-18 px. S: the rock; DE: edge distances of the open space. */
export function fillNooks(S0, DE, W, H, fill, seed) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (S0[i]) continue;
    const R = CORNER + 4 + hash(x >> 3, y >> 3, seed + 351) * 4, a = Math.min(DE.lf[i], DE.rt[i]), b = Math.min(DE.up[i], DE.dn[i]);
    if (a > R || b > R) continue;
    const da = R - a + 0.5, db = R - b + 0.5;
    if (da * da + db * db > R * R) fill(x, y, DE.lf[i] < DE.rt[i] ? 0.4 : -0.4, DE.up[i] < DE.dn[i] ? 0.4 : -0.4);
  }
}

/**
 * A keel under each floating island: a cone of back rock (drawn darker, behind the play layer, so it never looks like
 * something to hit) tapering from the island's underside to a ragged point, up to about a quarter of its width deep.
 * Its shape by `isl.kind` (a ledge kind): a cone, terraces (chunky) or a shallow belly (hung). `isl.soft` (a level's
 * ledge, which can be flown through): a gentle cone at most 24 px deep, toned near the rock's own dark.
 * `back(x, y, v, nx, ny)` paints one back-rock px; returns each island's new lowest row per column, for the dressing.
 */
export function keelIslands(islands, M, W, H, back, seed) {
  for (const isl of islands) {
    const bot = new Int32Array(isl.x1 - isl.x0 + 1).fill(-1);
    for (let x = isl.x0; x <= isl.x1; x++) { let y = isl.y1; while (y >= isl.y0 && !M[y * W + x]) y--; if (y >= isl.y0 + 8) bot[x - isl.x0] = y; }
    const xs = [...bot.keys()].filter(k => bot[k] >= 0);
    if (!xs.length) { isl.bottom = bot; continue; }
    // the open drop under each column, down to the next rock: keel and dressing share it so a gap between stacked islands stays open
    const free = bot.map((y, k) => { if (y < 0) return 0; let d = 1; while (y + d < H && !M[(y + d) * W + isl.x0 + k]) d++; return d - 1; });
    const a = xs[0], b = xs[xs.length - 1], span = b - a + 1, deep = Math.min(56, 8 + span * 0.22), lowest = Math.max(...xs.map(k => bot[k]));
    const off = (hash(isl.x0, isl.y1, seed + 341) - 0.5) * 0.3; // the point a little off centre
    // each column's point first, then no column more than 1.5 px deeper than its neighbour: no sheer sides
    const tips = new Float32Array(bot.length).fill(-1);
    // inside an arch (island rock well below on both sides) the underside gets no keel: the opening stays open
    const lmax = Int32Array.from(bot), rmax = Int32Array.from(bot);
    for (let k = 1; k < bot.length; k++) lmax[k] = Math.max(lmax[k], lmax[k - 1]);
    for (let k = bot.length - 2; k >= 0; k--) rmax[k] = Math.max(rmax[k], rmax[k + 1]);
    for (let k = a; k <= b; k++) {
      if (bot[k] < 0) continue;
      if (lmax[k] > bot[k] + 24 && rmax[k] > bot[k] + 24) { tips[k] = bot[k]; continue; }
      const u = (k - a + 0.5) / span, c = Math.max(0, 1 - Math.abs(2 * (u - off) - 1)) ** 1.2;
      const jag = Math.abs(Math.sin((isl.x0 + k) * 0.7) + hash(isl.x0 + k >> 2, isl.y0, seed + 340) - 0.5) * 5;
      tips[k] = Math.max(bot[k], Math.min(lowest - deep * 0.2 + deep * 1.2 * c, bot[k] + deep * c, bot[k] + free[k] * 0.25, bot[k] + (isl.soft ? 24 : 1e9)) - jag * c * (isl.soft ? 0.3 : 1));
      if (isl.kind === 'chunky' && !isl.soft) tips[k] = bot[k] + Math.floor((tips[k] - bot[k]) / 10) * 10; // broken into terraces
      else if (isl.kind === 'hung') tips[k] = bot[k] + (tips[k] - bot[k]) * 0.5; // a shallow belly
    }
    tips[a] = bot[a]; tips[b] = bot[b]; // the ends start at the island's own edge
    const slope = isl.kind === 'chunky' && !isl.soft ? 10 : 1.5; // terraces keep their steps
    for (let pass = 0; pass < 2; pass++) {
      for (let k = a + 1; k <= b; k++) if (tips[k] >= 0 && tips[k - 1] >= 0) tips[k] = Math.max(bot[k], Math.min(tips[k], tips[k - 1] + slope));
      for (let k = b - 1; k >= a; k--) if (tips[k] >= 0 && tips[k + 1] >= 0) tips[k] = Math.max(bot[k], Math.min(tips[k], tips[k + 1] + slope));
    }
    for (let k = a; k <= b; k++) {
      if (bot[k] < 0) continue;
      const u = (k - a + 0.5) / span, tip = Math.round(tips[k]);
      for (let y = bot[k] + 1; y <= tip && y < H; y++) {
        const t = (y - bot[k]) / Math.max(1, tip - bot[k]), x = isl.x0 + k, side = 2 * (u - off) - 1;
        if (isl.soft) back(x, y, -0.4 - t * 0.3 + (noise(x / 9, y / 6, seed + 344) - 0.5) * 0.3, -side * 0.3, 0.2);
        else back(x, y, -1.1 - t * 0.7 + hash(x >> 1, y >> 1, seed + 342) * 0.35 + (hash(x >> 2, isl.y0, seed + 343) - 0.5) * 0.4, -side * 0.6, 0.55 + t * 0.25);
      }
      free[k] -= Math.max(0, tip - bot[k]);
      bot[k] = Math.max(bot[k], tip);
    }
    isl.bottom = bot;
    isl.room = free;
  }
}

/**
 * Hangs the biome's dressing under each floating island (never solid; `over` paints only off the rock):
 * roots (plains), roots and vines (jungle), crumbling sandstone and falling grains (desert), icicles (winter),
 * glowing lava drips (volcano).
 */
export function hangIslands(islands, M, W, H, biome, RK, B, over, seed) {
  const n = k => B[k].length;
  for (const isl of islands) for (let x = isl.x0; x <= isl.x1; x++) {
    const y = isl.bottom?.[x - isl.x0] ?? -1; // the underside, or the keel's point (keelIslands)
    if (y < 0) continue;
    const r = k => hash(x, isl.y0, seed + 300 + k);
    const cap = Math.max(2, Math.floor((isl.room?.[x - isl.x0] ?? H) * 0.3)); // no strand longer than 30% of the drop below
    if (biome === 'plains' || biome === 'jungle') {
      if (r(0) < (biome === 'jungle' ? 0.16 : 0.1)) { // a root: a wandering strand, thick at the top, sometimes forked
        const len = Math.min(cap, 8 + Math.floor(r(1) * (biome === 'jungle' ? 50 : 28)));
        let px = x;
        for (let k = 1; k <= len; k++) {
          if (hash(x, k, seed + 310) < 0.3) px += hash(x, k, seed + 311) < 0.5 ? -1 : 1;
          over(px, y + k, RK.soil, Math.max(0, 1.6 - (k / len) * 1.2), -0.3);
          if (k < len * 0.3) over(px + 1, y + k, RK.soil, 0.6, -0.3);
          if (k === Math.floor(len / 2) && r(2) < 0.4) for (let q = 1; q < len / 3; q++) over(px + q, y + k + q, RK.soil, 0.8, -0.3);
        }
      }
      if (biome === 'jungle' && r(3) < 0.05) { // a vine: green, swaying a little, leaves every few rows
        const len = Math.min(cap, 24 + Math.floor(r(4) * 70));
        for (let k = 1; k <= len; k++) {
          const px = Math.round(x + Math.sin(k / 9 + x) * 2);
          over(px, y + k, RK.top, 1 + (k % 5 === 0 ? 1 : 0), -0.2);
          if (k % 6 === 3) { over(px - 1, y + k, RK.top, 2.5); over(px - 2, y + k - 1, RK.top, 2); over(px + 1, y + k + 1, RK.moss_, 2); }
        }
      }
    } else if (biome === 'winter') {
      if (r(0) < 0.14) { // an icicle: pale, tapered, with a bright stripe on the lit side
        const len = Math.min(cap, 5 + Math.floor(r(1) ** 1.5 * 40)), w0 = 1 + (len > 18 ? 1 : 0);
        for (let k = 1; k <= len; k++) {
          const hw = Math.round(w0 * (1 - k / len));
          for (let d = -hw; d <= hw; d++) over(x + d, y + k, RK.top, Math.min(n('top') - 1, n('top') - 2 + (d < 0 ? 1 : 0)), -0.1);
          if (k < len * 0.6) over(x - hw, y + k, RK.flower, 0, -0.1);
        }
      }
    } else if (biome === 'volcano') {
      if (r(0) < 0.07) { // a lava drip: dark red at the root, bright orange at the tip, a drop falling below some
        const len = Math.min(cap, 4 + Math.floor(r(1) * 20));
        for (let k = 1; k <= len; k++) {
          const u = k / len, hw = u < 0.5 ? 1 : 0;
          for (let d = -hw; d <= hw; d++) over(x + d, y + k, u > 0.75 ? RK.flower : RK.ochre, u > 0.75 ? 0 : Math.min(n('ochre') - 1, u * 3), 0);
        }
        if (r(2) < 0.4) { const g = 4 + Math.floor(r(3) * 10); over(x, y + len + g, RK.flower, 0, 0); over(x, y + len + g + 1, RK.ochre, n('ochre') - 1, 0); }
      }
    } else if (r(0) < 0.1) { // desert: a crumbling sandstone lip and grains falling from it
      const len = Math.min(cap, 2 + Math.floor(r(1) * 8));
      for (let k = 1; k <= len; k++) over(x, y + k, RK.top, Math.max(0, n('top') - 2 - k * 0.3), -0.3);
      for (let k = 0; k < 4; k++) if (hash(x, k, seed + 320) < 0.5) over(x + (k % 2), y + len + 4 + k * (5 + Math.floor(hash(x, k, seed + 321) * 6)), RK.top, n('top') - 1, 0);
    }
  }
}

/**
 * The gate posts: one standing on each gate's bottom edge and one hanging from its top, as wide as the gate, reaching
 * down (up) to the rock or 110 px. Pale stone blocks with a red band and a bright cap at the gap, readable at speed;
 * the first gate (start and finish) is chequered. A gate as tall as the course has no room for posts: its pennants mark it.
 */
export function gatePosts(gates, M, W, H, RK, B, over, seed) {
  const nF = B.flag.length, nO = B.ochre.length;
  gates.forEach((g, gi) => {
    const first = gi === 0 || g.n === 1, x0 = Math.round(g.x), x1 = Math.round(g.x + g.w);
    for (const dir of [1, -1]) { // 1: down from the bottom edge; -1: up from the top edge
      const y0 = dir > 0 ? Math.round(g.y + g.h) : Math.round(g.y) - 1;
      let len = 0; while (len < 110 && y0 + dir * len > 0 && y0 + dir * len < H - 1 && !M[(y0 + dir * len) * W + Math.round(g.x + g.w / 2)]) len++;
      const blocks = [];
      for (let k = 0, b = 0; k < len; b++) { const h = 14 + Math.floor(hash(gi, b, seed + 330) * 10); blocks.push([k, Math.min(len, k + h)]); k += h; }
      for (let k = 0; k < len; k++) {
        const bi = blocks.findIndex(([a, b]) => k >= a && k < b), [ba, bb] = blocks[bi], seam = k === ba && k > 0, inset = Math.round(hash(gi, bi, seed + 331) * 2);
        const free = len < 110 ? 0 : Math.max(0, k - len + 12); // a post with no rock to meet ends in a rounded stub
        for (let x = x0 + inset + free; x < x1 - inset - free; x++) {
          const u = (x - x0) / (x1 - x0), lit = u < 0.25 ? 1 : u > 0.8 ? -1.2 : 0, y = y0 + dir * k;
          let r = RK.flag, v = Math.max(0, Math.min(nF - 1, nF / 2 + lit * 1.5 + (hash(x, y, seed + 332) - 0.5) * 0.8));
          if (seam || x === x0 + inset + free || x === x1 - inset - free - 1) v = Math.max(0, v - 2);
          if (k >= 6 && k < 12) { r = RK.ochre; v = Math.max(0, Math.min(nO - 1, nO - 1 + lit)); } // the red band
          if (k < 4) v = nF - 1; // the bright cap at the gap
          if (first && k >= 14 && k < 14 + 24 && ((Math.floor((x - x0) / 8) + Math.floor((k - 14) / 8)) % 2)) { r = RK.rock; v = 0; } // the chequer
          over(x, y, r, v, dir > 0 ? -0.6 : 0.6);
        }
      }
    }
    // a line of pennants down the gap, readable at speed at any height: a cord, and every 32 px a small flag
    const cx = Math.round(g.x + g.w / 2), ya = Math.round(g.y), yb = Math.round(g.y + g.h);
    for (let y = ya; y < yb; y++) {
      if (M[y * W + cx]) continue;
      over(cx, y, RK.soil, 0, 0);
      const k = (y - ya) % 32, F = first ? 13 : 10; // the finish's flags are bigger, chequered in 3 px squares
      if (k < F) for (let d = 1; d <= F - k; d++) {
        const chq = first && (Math.floor(d / 3) + Math.floor(k / 3)) % 2;
        over(cx + d, y, chq ? RK.rock : first ? RK.flag : RK.ochre, chq ? 0 : first ? nF - 1 : Math.min(nO - 1, nO - 1 - (d > 6 ? 1 : 0)), 0);
      }
    }
  });
}

/**
 * The rim of free rock (islands, hanging rocks; not what stands on the floor): calls paint(j, d) for each rock px whose
 * side or underside is open within `depth` px, d = 0 on the very edge. Tops are left alone. `rock(j)` says what counts
 * as rock (the solid mask and the keels). Lets dark rock read against a dark, busy backdrop at speed. `all`: rock standing
 * on the floor too (a level's volcano rock).
 */
export function rimFree(rock, W, H, depth, paint, all = false) {
  const floor = new Uint8Array(W * H), stack = [];
  if (!all) for (let x = 0; x < W; x++) { const j = (H - 1) * W + x; if (rock(j)) { floor[j] = 1; stack.push(j); } }
  while (stack.length) {
    const j = stack.pop(), x = j % W;
    for (const k of [j - W, j + W, x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1]) if (k >= 0 && k < W * H && !floor[k] && rock(k)) { floor[k] = 1; stack.push(k); }
  }
  const open = (x, y) => x >= 0 && x < W && y < H && !rock(y * W + x), rim = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const j = y * W + x;
    if (!rock(j) || floor[j]) continue;
    for (let d = 0; d < depth; d++) if (open(x - d - 1, y) || open(x + d + 1, y) || open(x, y + d + 1)) { rim.push(j, d); break; }
  }
  for (let i = 0; i < rim.length; i += 2) paint(rim[i], rim[i + 1]); // after the scan: painting may change what rock() says
}

/**
 * The lower ends of rock hanging from the top (columns, stalactites, floating arches tied to the top): one pseudo-island
 * per underside run (columns whose lowest rock stays within STEP px), for keelIslands and hangIslands,
 * so leg ends taper to a point instead of looking cut off. A run with lower rock on both sides (the inside of an arch)
 * gets none, so no opening is painted shut.
 */
export function hangingEnds(S0, M, W, H) {
  const STEP = 24, lab = new Int32Array(W * H), out = [];
  let n = 0;
  for (let s = 0; s < W; s++) { // components that touch the top row
    if (!S0[s] || lab[s]) continue;
    const id = ++n, stack = [s]; lab[s] = id; let floor = false, x0 = W, x1 = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W;
      if (i >= (H - 1) * W) floor = true;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      for (const k of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (k >= 0 && k < W * H && S0[k] && !lab[k]) { lab[k] = id; stack.push(k); }
    }
    if (floor) continue;
    const bot = new Int32Array(x1 - x0 + 1).fill(-1);
    for (let x = x0; x <= x1; x++) for (let y = H - 1; y >= 0; y--) { const j = y * W + x; if (lab[j] === id && M[j]) { bot[x - x0] = y; break; } }
    const lmax = Int32Array.from(bot), rmax = Int32Array.from(bot); // the lowest rock at or left (right) of each column
    for (let k = 1; k < bot.length; k++) lmax[k] = Math.max(lmax[k], lmax[k - 1]);
    for (let k = bot.length - 2; k >= 0; k--) rmax[k] = Math.max(rmax[k], rmax[k + 1]);
    for (let a = 0; a < bot.length;) {
      if (bot[a] < 0) { a++; continue; }
      let b = a, lo = bot[a], hi = bot[a]; // a run stays within STEP px overall, so steps do not chain into one slope
      while (b + 1 < bot.length && bot[b + 1] >= 0 && Math.max(hi, bot[b + 1]) - Math.min(lo, bot[b + 1]) <= STEP) { b++; lo = Math.min(lo, bot[b]); hi = Math.max(hi, bot[b]); }
      const run = bot.slice(a, b + 1), top = Math.min(...run), low = Math.max(...run);
      if (!(a > 0 && lmax[a - 1] > low && b + 1 < bot.length && rmax[b + 1] > low)) out.push({ x0: x0 + a, x1: x0 + b, y0: Math.max(0, top - 8), y1: low });
      a = b + 1;
    }
  }
  return out;
}
