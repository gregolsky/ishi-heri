// Collects the approved art into public/sprites/: packed sheets plus manifest.json. Run: npm run build:sprites
// Manifest: { copter: <sprite id>, sheets: [file], sprites: { id: { anims: { name: { sheet, loop, frames: [{ x, y, w, h, ax, ay, ms }] } }, ...extras } } }
// (x, y, w, h) is the frame's rect in its sheet; (ax, ay) its anchor inside that rect: the foot point when standing,
// the hip on the seat row when seated, and for copter layers the ground point under the mast (so all layers share one grid).
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const P = createRequire(import.meta.url)(`${homedir()}/.claude/skills/codixel/core/pixel.js`);
const ROOT = new URL('..', import.meta.url).pathname, ART = `${ROOT}art`, OUT = `${ROOT}public/sprites`;
const json = f => JSON.parse(readFileSync(f, 'utf8'));

const CAST = ['oldman-a', 'oldman-b', 'midman-a-v2', 'midman-b-v2', 'mother-a', 'mother-b', 'youngwoman-a', 'youngwoman-b',
  'youngwoman-d', 'dinoman-a', 'dinoman-b', 'pigman-a'];
const PILOTS = ['hero-b-3h', 'hero-c-3h', 'heroine-b-3h', 'heroine-c-3h'];
const REACTIONS = ['bonk', 'scared', 'cheer', 'cheer2', 'panting'];
const PEDAL_JSON = `${ART}/pieces/pedal/pedal.json`;

/** Frames of one anim cut to their shared opaque bounds; `anchor` is in source-frame px. */
function anim(bufs, anchor, ms, loop) {
  const b = bufs.map(P.bounds).filter(Boolean);
  const x0 = Math.min(...b.map(r => r.x)), y0 = Math.min(...b.map(r => r.y));
  const x1 = Math.max(...b.map(r => r.x + r.w)), y1 = Math.max(...b.map(r => r.y + r.h));
  const a = typeof anchor === 'function' ? anchor({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }) : anchor;
  return { loop, frames: bufs.map((f, i) => { const pt = Array.isArray(a[0]) ? a[i] : a; return { buf: P.crop(f, x0, y0, x1 - x0, y1 - y0), ax: pt[0] - x0, ay: pt[1] - y0, ms: Array.isArray(ms) ? ms[i] : ms }; }) };
}
/** Blending `top` over `base` at `alpha` (same size, same anchor), into a new buffer. */
function ghost(base, top, alpha) {
  const out = new P.Buf(base.w, base.h);
  for (let i = 0; i < base.px.length; i++) {
    const b = base.px[i] >>> 0, t = top.px[i] >>> 0, ta = (t >>> 24) / 255 * alpha;
    if (!ta) { out.px[i] = b; continue; }
    const ba = (b >>> 24) / 255, a = ta + ba * (1 - ta), ch = k => Math.round((((t >>> k) & 255) * ta + ((b >>> k) & 255) * ba * (1 - ta)) / a);
    out.px[i] = ((Math.round(a * 255) << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0;
  }
  return out;
}
/**
 * The painted blur frames barely differ, so at full spin the rotor looked frozen. Four phases that visibly
 * move: each blur bar with a faint blade at a quarter-turn further on.
 */
const BLUR_PHASES = 4;
const blurPhases = (blurs, blades) => [...Array(BLUR_PHASES)].map((_, j) => ghost(blurs[j % blurs.length], blades[(j * blades.length / BLUR_PHASES) | 0], 0.45));
const feet = r => [Math.round(r.x + r.w / 2), r.y + r.h]; // standing: centre of the figure, on the row under the feet
/**
 * The row under what a sprite stands on: its lowest opaque row, or with `share`, the lowest row at least that share as
 * wide as its widest row (spreading roots: the thin tips below it go into the ground).
 */
function footLine(buf, share = 0) {
  const widths = [...Array(buf.h)].map((_, y) => { let n = 0; for (let x = 0; x < buf.w; x++) if (buf.px[y * buf.w + x] >>> 24) n++; return n; });
  const need = Math.max(1, share * Math.max(...widths));
  for (let y = buf.h - 1; y >= 0; y--) if (widths[y] >= need) return y + 1;
  return 0;
}
/** A world sprite's `base` (its foot line in frame px, from the pixels) and `sink` (px it is planted below the ground) for the anchor test. */
const planted = (a, share = 0, sink = 0) => ({ base: footLine(a.frames[0].buf, share), sink });
const strip = (file, fw) => { const s = P.load(file); return [...Array(Math.floor(s.w / fw))].map((_, i) => P.crop(s, i * fw, 0, fw, s.h)); };
/** Hip x of a seated still: 10 px in from the back (left) edge on the seat row, as compose.cjs measured youngwoman-a. */
function hipX(buf, row) {
  for (let x = 0; x < buf.w; x++) if (buf.px[row * buf.w + x] >>> 24) return x + 10;
  throw new Error(`empty seat row ${row}`);
}

// ---------- copters ----------
// A copter is a set of views ("p-12".."p+12" pitch, "y22p5".."y180" turn yaw; "p0" doubles as yaw 0), each with layer anims
// named "<layer>:<view>" (body, wingB, crank, front, wingF, tail, tailBlur, rotor, blur; missing = not drawn) and a view entry:
// { riders: 'side'|'front'|'mirror'|'none', squeeze, cutY, seats: { pilot, rear } (cushion points), pilotHip?, order, wings }.
// Every point is relative to the anchor: the ground point under the mast. Riders sit with their sprite bottom on the
// cushion (front sprites: top where the seated top would be); a pilot with a pilotHip has their hip there (side views).
const YAWS = ['22p5', '45', '67p5', '90', '112p5', '135', '157p5', '180'];
const PITCHES = [-12, -9, -6, -3, 0, 3, 6, 9, 12], PT = p => (p ? `p${p > 0 ? '+' : ''}${p}` : 'p0');
const rel = (pt, A) => [Math.round(pt[0] - A[0]), Math.round(pt[1] - A[1])];
/** The same frames with the anchor moved: a layer drawn shifted by (dx, dy). */
const shifted = (a, [dx, dy]) => ({ ...a, frames: a.frames.map(f => ({ ...f, ax: f.ax - dx, ay: f.ay - dy })) });

/** Opaque pixels of a copter layer canvas, relative to the anchor A. */
const opaque = (buf, A) => { const pts = []; for (let y = 0; y < buf.h; y++) for (let x = 0; x < buf.w; x++) if ((buf.px[y * buf.w + x] >>> 24) > 128) pts.push([x - A[0], y - A[1]]); return pts; };
/**
 * How a pitch view's body sits against the level one, from their pixels: turned `deg` (its pitch, clockwise on screen)
 * about the anchor, then moved (tx, ty), the offset where the turned level body covers most of the view's body.
 */
function bodyTilt(level, body, deg, A) {
  const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  const pts = opaque(level, A).map(([x, y]) => [Math.round(x * c - y * s), Math.round(x * s + y * c)]);
  const hit = (dx, dy, step = 1) => { let n = 0; for (let i = 0; i < pts.length; i += step) { const u = pts[i][0] + dx + A[0], v = pts[i][1] + dy + A[1]; if (u >= 0 && v >= 0 && u < body.w && v < body.h && (body.px[v * body.w + u] >>> 24) > 128) n++; } return n; };
  let best = [0, 0, -1];
  for (let dy = -20; dy <= 20; dy += 2) for (let dx = -44; dx <= 44; dx += 2) { const n = hit(dx, dy, 3); if (n > best[2]) best = [dx, dy, n]; }
  const [cx, cy] = best; best = [0, 0, -1];
  for (let dy = cy - 2; dy <= cy + 2; dy++) for (let dx = cx - 2; dx <= cx + 2; dx++) { const n = hit(dx, dy); if (n > best[2]) best = [dx, dy, n]; }
  assert(best[2] / pts.length > 0.85, `body tilt ${deg}: the turned level body covers only ${best[2]} of ${pts.length} px`);
  return [deg, best[0], best[1]];
}
/** Rows a tilted rotor canvas has above and below the level one, for blade tips rising past the frame. */
const TILT_PAD = 30;
const padded = buf => { const out = new P.Buf(buf.w, buf.h + 2 * TILT_PAD); out.px.set(buf.px, TILT_PAD * buf.w); return out; };
/**
 * A level rotor layer turned with the body (`tilt` from bodyTilt) about the hub row `hubY` (from the anchor): each column
 * moves whole, so the pixels stay clean; on a canvas TILT_PAD rows taller each way.
 */
function tilted(buf, [deg, tx, ty], hubY, A) {
  const t = deg * Math.PI / 180, s = Math.sin(t), c = Math.cos(t), out = new P.Buf(buf.w, buf.h + 2 * TILT_PAD);
  const dx = Math.round(-hubY * s + tx);
  for (let x = 0; x < buf.w; x++) {
    const dy = Math.round((x - A[0]) * s + hubY * (c - 1) + ty) + TILT_PAD, u = x + dx;
    if (u < 0 || u >= buf.w) continue;
    for (let y = 0; y < buf.h; y++) { const v = y + dy, p = buf.px[y * buf.w + x]; if (p >>> 24 && v >= 0 && v < out.h) out.px[v * out.w + u] = p; }
  }
  return out;
}

/** v4 and v5 share one layout (layout.json, seats.json, pedals.json); v5 has no tail rotor (no tailhub in pedals.json). */
function copterBlender(ver, inUse = false) {
  const D = `${ART}/copter/blender`, V4 = `${D}/${ver}`, T4 = `${D}/turn-${ver}`, C4 = `${D}/crank-${ver}`;
  const lay = json(`${V4}/layout.json`), seats = json(`${T4}/seats.json`), peds = json(`${C4}/pedals.json`);
  const A = [lay.mast_col, lay.ground_row], L = f => P.load(f), one = (f, ms = 0) => anim([L(f)], A, ms, false);
  const anims = {}, views = {};
  const blades = [...Array(8)].map((_, k) => L(`${V4}/rotor_${k}.png`)), rotor = anim(blades, A, 17, true);
  const hubB = P.bounds(blades[0]), hubY = hubB.y + hubB.h / 2 - A[1], AP = [A[0], A[1] + TILT_PAD], body0 = L(`${V4}/p0_body.png`);
  const blur = anim(blurPhases([0, 1, 2].map(k => L(`${V4}/rotor-blur_${k}.png`)), blades), A, 33, true);
  const crank = anim([...Array(8)].map((_, k) => L(`${C4}/crank_${k}.png`)), A, 0, true);
  const hasTail = 'tailhub' in peds.pitch.p0;
  const tailBlades = hasTail && [...Array(4)].map((_, k) => L(`${V4}/tailrotor_${k}.png`));
  const tail = hasTail && anim(tailBlades, A, 17, true);
  const tailBlur = hasTail && anim(blurPhases([0, 1, 2].map(k => L(`${V4}/tailrotor-blur_${k}.png`)), tailBlades), A, 33, true);
  const seatPts = s => ({ pilot: rel([s.pilot.x, s.pilot.y], A), rear: rel([s.passenger.x, s.passenger.y], A) });
  const order = s => Object.entries(s).sort((x, y) => x[1].draw_order - y[1].draw_order).map(([k]) => (k === 'passenger' ? 'rear' : k));
  const p0 = peds.pitch.p0;
  for (const p of PITCHES) {
    const v = PT(p), angs = p ? [-40, -20, 20, 60] : [-40, -20, 0, 20, 40, 60], pd = peds.pitch[v];
    // the blades and their ghosts in the blur turn with the body (user, 2026-12-24: the rotor stayed level on a tilt)
    const tilt = p ? bodyTilt(body0, L(`${V4}/${v}_body.png`), p, A) : [0, 0, 0], tb = p && inUse && blades.map(b => tilted(b, tilt, hubY, A)); // only the copter flown: v4 is kept, not loaded
    const sh = k => [Math.round(pd[k][0] - p0[k][0]), Math.round(pd[k][1] - p0[k][1])];
    Object.assign(anims, {
      [`body:${v}`]: one(`${V4}/${v}_body.png`), [`front:${v}`]: one(`${V4}/${v}_front.png`),
      [`wingB:${v}`]: anim(angs.map(a => L(`${V4}/${v}_wingB_${a}.png`)), A, 50, true),
      [`wingF:${v}`]: anim(angs.map(a => L(`${V4}/${v}_wingF_${a}.png`)), A, 50, true),
      // no crank or tail renders off p0: the p0 ones shifted by the axle / tail hub (pedals.json)
      [`crank:${v}`]: shifted(crank, sh('axle')),
      ...(hasTail ? { [`tail:${v}`]: shifted(tail, sh('tailhub')), [`tailBlur:${v}`]: shifted(tailBlur, sh('tailhub')) } : {}),
      [`rotor:${v}`]: tb ? anim(tb, AP, 17, true) : rotor,
      [`blur:${v}`]: p ? (tb ? anim(blurPhases([0, 1, 2].map(k => padded(L(`${V4}/${v}_rotor-blur_${k}.png`))), tb), AP, 33, true) : anim(blurPhases([0, 1, 2].map(k => L(`${V4}/${v}_rotor-blur_${k}.png`)), blades), A, 33, true)) : blur,
    });
    views[v] = { tilt, riders: 'side', squeeze: 1, cutY: lay.deck_row - A[1], seats: seatPts(seats.pitch[v]), pilotHip: rel(pd.hip, A), pilotAxle: rel(pd.axle, A), order: order(seats.pitch[v]), wings: angs };
  }
  for (const t of YAWS) {
    const v = `y${t}`, ys = seats.yaws[t], angs = [60, -40], mode = { side: 'side', front: 'front', side_mirrored: 'mirror' }[ys.sprite];
    Object.assign(anims, {
      [`body:${v}`]: one(`${T4}/turn_${t}_body.png`), [`front:${v}`]: one(`${T4}/turn_${t}_front.png`),
      [`wingB:${v}`]: anim(angs.map(a => L(`${T4}/wingB_${t}_${a}.png`)), A, 50, true),
      [`wingF:${v}`]: anim(angs.map(a => L(`${T4}/wingF_${t}_${a}.png`)), A, 50, true),
      [`crank:${v}`]: anim([0, 2].map(k => L(`${T4}/crank_${t}_${k}.png`)), A, 0, true), // crank steps 0 and 2 only
      [`rotor:${v}`]: rotor, [`blur:${v}`]: blur,
    });
    views[v] = { riders: mode, squeeze: ys.squeeze, cutY: (mode === 'front' ? lay.rim_row + 1 : lay.deck_row) - A[1], seats: seatPts(ys.seats),
      ...(mode === 'side' ? { pilotHip: rel(peds.yaws[t].hip, A), pilotAxle: rel(peds.yaws[t].axle, A) } : {}), order: order(ys.seats), wings: angs };
  }
  return { anims, views };
}

/** v3b in the same view format: one side view (no pitch frames, no back wing, crank or tail) and turn frames without riders. */
function copterV3b() {
  const D = `${ART}/copter/blender`, R = `${D}/rotor-v3b`, meta = json(`${R}/rotor.json`);
  const [LX, LY] = meta.rotor_layer_in_turn_crop, [CX0, CY0] = meta.layer_crop_in_body_frame, DY = meta.v3_layer_dy, TOPZ = meta.frame_top_z;
  const MAST = 124 - meta.turn_crop_in_turn_frame[0] - LX; // mast column in the layer crop
  const body = P.load(`${R}/body-norotor.png`), skid = P.bounds(body).y + P.bounds(body).h; // row under the skids
  const A = [MAST, skid], AV3 = [MAST, skid - DY], ATURN = [MAST + LX, skid + LY]; // v3 tubfront/wing sit DY lower
  const col = wx => wx + 100 - CX0, row = z => TOPZ - z - CY0, cush = row(55); // cushion top z 55 (compose.cjs)
  const angs = [-40, -20, 0, 20, 40, 60];
  const blades = [...Array(8)].map((_, k) => P.load(`${R}/rotor_${k}.png`)), rotor = anim(blades, A, 17, true);
  const blur = anim(blurPhases([0, 1, 2].map(k => P.load(`${R}/rotor-blur_${k}.png`)), blades), A, 33, true);
  const anims = {
    'body:p0': anim([body], A, 0, false), 'front:p0': anim([P.load(`${D}/copter-v3-tubfront.png`)], AV3, 0, false),
    'wingF:p0': anim(angs.map(a => P.load(`${D}/wings-v3/wing_${a}.png`)), AV3, 50, true), 'rotor:p0': rotor, 'blur:p0': blur,
  };
  const seats = { pilot: [col(20) - MAST, cush - skid], rear: [col(-34) - MAST, cush - skid] };
  const views = { p0: { riders: 'side', squeeze: 1, cutY: row(36) - skid, seats, order: ['rear', 'pilot'], wings: angs } };
  for (const t of YAWS) {
    Object.assign(anims, { [`body:y${t}`]: anim([P.load(`${R}/turn-norotor_${t}.png`)], ATURN, 0, false), [`rotor:y${t}`]: rotor, [`blur:y${t}`]: blur });
    views[`y${t}`] = { ...views.p0, riders: 'none', wings: [] };
  }
  return { anims, views };
}

// ---------- cast and pilots ----------
const seatedJson = Object.fromEntries(json(`${ART}/pieces/seated/seated.json`).map(s => [s.id, s]));
const breathJson = Object.fromEntries(json(`${ART}/codixel/breathing/breathing.json`).map(s => [s.id, s]));
const walkJson = Object.fromEntries(json(`${ART}/pieces/walks/final/walks.json`).map(s => [s.id, s]));
// swimming and drowning: the drawn strips (swim-sc/), else the code rigs (swim/)
const SWIM_DIRS = ['swim-sc', 'swim'].map(d => ({ dir: `${ART}/pieces/${d}`, json: json(`${ART}/pieces/${d}/swim.json`).passengers }));
/** Drown waterlines raised to the chest (frame px) where the height rule left them waist-deep. */
const CHEST = { 'youngwoman-b': 40, 'youngwoman-d': 36 };
/** Short loops play back and forth, which reads smoother than jumping from the last frame to the first. */
const PING_PONG_UNDER = 5;
/**
 * In the water, at most this share of a passenger's standing height shows above the line, as most of the cast already
 * sit; a strip whose line leaves `WET_SLACK` px or more on top of that is lowered (grandpa sat a
 * quarter too high).
 */
const WET_ABOVE = 0.44, WET_SLACK = 3;
/** Lying in the water (the side-view stroke, and pigman-a's drown strip, which lies too): at most half the lying body's own height above the line, so the belly is under. */
const WET_LYING = 0.5, LYING_DROWN = ['pigman-a'];
/** Swimmers whose face the half-height rule puts under (px to raise, measured on the strips: the shell man's eyes and nose, the hat man's chin). */
const FACE_UP = { 'dinoman-b': 5, 'oldman-b': 3 };
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const notes = [];

function seated(id) {
  const buf = P.load(`${ART}/pieces/seated/${id}-seated.png`), row = seatedJson[id].seat_row;
  return { buf, hip: [hipX(buf, row), row] };
}
/**
 * Columns mended onto the right of a picture after its anchor was set (dinoman-b's fist and basket had been cut off):
 * the feet stay where they stood, so the centre is taken without them.
 */
const MENDED = { 'dinoman-b': { idle: 4, P1: 3, P6: 2 } };
const feetOf = (id, k) => r => feet({ ...r, w: r.w - (MENDED[id]?.[k] ?? 0) });
/** Front view, breathing: the waiting idle for the cast, the pilot-select pose for pilots. */
function breathing(id) {
  const br = breathJson[id];
  return anim(strip(`${ART}/codixel/breathing/${id}-breath-strip.png`, br.frameW), feetOf(id, 'idle'), br.holdsMs, true);
}
function person(id) {
  const idle = breathing(id), standH = idle.frames[0].buf.h;
  const wk = walkJson[id] && { ...walkJson[id], file: `${ART}/pieces/walks/final/${id}-walk.png` };
  if (!wk) notes.push(`${id}: no walk cycle, walking uses the breathing idle`);
  const s = seated(id);
  const src = SWIM_DIRS.find(d => d.json[id]), wet = src.json[id];
  // one anchor per anim (median body x, median or chest waterline): per-frame lines from the height rule made the body jump
  const wetAnim = k => {
    const m = wet[k], frames = strip(`${src.dir}/${id}-${k}-strip.png`, m.frame.w);
    let line = (k === 'drown' && CHEST[id]) || median(m.waterline);
    const over = line - median(frames.map(f => P.bounds(f).y)) - Math.round(WET_ABOVE * standH);
    if (over >= WET_SLACK) { line -= over; notes.push(`${id} ${k}: sits ${over} px deeper`); }
    if (k === 'swim' || LYING_DROWN.includes(id)) {
      const b = frames.map(P.bounds), most = Math.round(median(b.map(r => r.y)) + WET_LYING * median(b.map(r => r.h)));
      if (line > most) { notes.push(`${id} ${k}: lying, sits ${line - most} px deeper`); line = most; }
    }
    if (k === 'swim' && FACE_UP[id]) line += FACE_UP[id];
    const order = frames.length < PING_PONG_UNDER ? [...frames, ...frames.slice(1, -1).reverse()] : frames;
    return anim(order, [median(m.anchor.map(a => a[0])), line], m.ms, true);
  };
  return {
    anims: {
      ...moods(id),
      idle,
      walk: wk ? anim(strip(wk.file, wk.frameW), feet, wk.delayMs, true) : idle,
      swim: wetAnim('swim'), drown: wetAnim('drown'),
      seated: anim([s.buf], s.hip, 0, false),
      front: front(id),
    },
  };
}
/** Waiting moods and thanks (art/pieces/passengers/): P1 bored, P2 impatient (loops), P6 thanks (one-shot). youngwoman-a's P1/P6 are the b1 takes. */
function moods(id) {
  const D = `${ART}/pieces/passengers`, rows = json(`${D}/passengers.json`).animations, out = {};
  for (const k of ['P1', 'P2', 'P6']) {
    const r = rows.find(a => a.id === id && a.anim === k), ms = { P1: 125, P2: 110, P6: 140 }[k];
    const yw = id === 'youngwoman-a' && k !== 'P2' && `${ART}/pieces/b1/yw-${k}-strip-fixed.png`;
    const file = r ? `${D}/${r.file}` : yw;
    if (!file || !existsSync(file)) { notes.push(`${id}: no ${k}`); continue; }
    out[k] = anim(strip(file, r ? r.frameW : 92), feetOf(id, k), r ? r.delayMs : ms, r ? r.loop : k !== 'P6');
  }
  return out;
}
/** The standing front sprite (mouths/ wins), anchored at its top centre, for the copter's front-facing turn views. */
function front(id) {
  const m = `${ART}/codixel/mouths/${id}-78.png`, img = P.load(existsSync(m) ? m : `${ART}/codixel/${id}-78.png`);
  return anim([img], [img.w >> 1, 0], 0, false);
}
function pilot(id) {
  const s = seated(id), anims = { seated: anim([s.buf], s.hip, 0, false), idle: breathing(id), front: front(id) };
  // pedalling legs (art/pieces/pedal/): 8 crank steps, hip-anchored; used in side views while seated
  const pd = existsSync(PEDAL_JSON) && json(PEDAL_JSON).pilots[id], ps = `${ART}/pieces/pedal/${id}-pedal-strip.png`;
  // anchored on the crank axle (fitted to crank-v4), so the copter can put it on its drawn axle and the feet meet the pedals
  if (pd && existsSync(ps)) anims.pedal = anim(strip(ps, pd.frame.w), pd.crank.axle_in_frame ?? pd.hip, pd.frame_ms, true);
  // the same frames in layers, so the crank goes between the far leg (and body) and the near leg
  if (anims.pedal) for (const k of ['far', 'body', 'near']) {
    const f = `${ART}/pieces/pedal/${id}-pedal-${k}.png`;
    if (existsSync(f)) anims[`pedal-${k}`] = anim(strip(f, pd.frame.w), pd.crank.axle_in_frame ?? pd.hip, pd.frame_ms, true);
  }
  else notes.push(`${id}: no pedal strip, seated legs`);
  const offs = json(`${ART}/pieces/reactions/reactions.json`);
  for (const r of REACTIONS) {
    const o = offs.find(d => d.id === id && d.reaction === r), f = `${ART}/pieces/reactions/${id}-${r}.png`;
    if (!o || !existsSync(f)) { notes.push(`${id}: no ${r}, the game shows seated`); continue; }
    // the reaction still sits at offset (dx, dy) from the seated still's top-left, so the hip stays put
    anims[r] = anim([P.load(f)], [s.hip[0] - o.offset[0], s.hip[1] - o.offset[1]], 0, false);
  }
  return { anims };
}

// ---------- tree fruit: find the painted fruit, paint leaves over them ----------
/** The tree's painted fruit: round red-orange blobs (the reddish bark makes other, odd-sized blobs, which are skipped). */
function fruitSpots(buf) {
  const W = buf.w, H = buf.h, red = i => { const c = buf.px[i]; if (!(c >>> 24)) return false; const [r, g, b] = P.unpack(c); return r > 140 && r - g > 60 && r - b > 70; };
  const seen = new Uint8Array(W * H), out = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || !red(i)) continue;
    const st = [i]; seen[i] = 1; let n = 0, sx = 0, sy = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (st.length) {
      const j = st.pop(), x = j % W, y = (j / W) | 0; n++; sx += x; sy += y;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const k = (y + dy) * W + x + dx;
        if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H && !seen[k] && red(k)) { seen[k] = 1; st.push(k); }
      }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (n >= 100 && w <= 18 && h <= 18 && Math.abs(w - h) <= 3) out.push({ cx: Math.round(sx / n), cy: Math.round(sy / n), x0, y0, x1, y1 });
  }
  assert.ok(out.length >= 5, `tree: found only ${out.length} fruit`);
  return out;
}
/** A copy with each fruit (plus its outline and stem) covered by a leaf patch copied from beside it. */
function leafOver(buf, spots) {
  const o = P.crop(buf, 0, 0, buf.w, buf.h), inFruit = (x, y) => spots.some(s => x >= s.x0 - 3 && x <= s.x1 + 3 && y >= s.y0 - 4 && y <= s.y1 + 3);
  for (const s of spots) {
    const x0 = s.x0 - 2, x1 = s.x1 + 2, y0 = s.y0 - 3, y1 = s.y1 + 2, w = x1 - x0 + 1, h = y1 - y0 + 1;
    // the first neighbouring patch that is all opaque foliage and holds no fruit: left, right, above, below
    const ok = ([dx, dy]) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= buf.w || Y >= buf.h || !(buf.px[Y * buf.w + X] >>> 24) || inFruit(X, Y)) return false; } return true; };
    const off = [[-w - 1, 0], [w + 1, 0], [0, -h - 1], [0, h + 1], [-w - 1, -h - 1], [w + 1, -h - 1], [-w - 1, h + 1], [w + 1, h + 1]].find(ok);
    assert.ok(off, `tree: no leaf patch beside the fruit at ${s.cx},${s.cy}`);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (buf.px[y * buf.w + x] >>> 24) o.px[y * o.w + x] = buf.px[(y + off[1]) * buf.w + x + off[0]];
  }
  return o;
}

// ---------- world objects (art/pieces/world/final/world.json; all face right) ----------
function world() {
  const W = `${ART}/pieces/world/final`, o = json(`${W}/world.json`).objects, out = {};
  const centre = r => [Math.round(r.x + r.w / 2), Math.round(r.y + r.h / 2)];
  const frames = (id) => strip(`${W}/${o[id].strip}`, o[id].frameW);
  /** Two anims cut together, so they share one crop and anchor; the second's frames come from `file` if it is there. */
  const pair = (a, file, frameW, anchor, ms, ms2) => {
    const b = existsSync(file) ? strip(file, frameW) : [], both = anim([...a, ...b], anchor, [...a.map(() => ms), ...b.map(() => ms2)], true);
    return [{ ...both, frames: both.frames.slice(0, a.length) }, b.length ? { ...both, frames: both.frames.slice(a.length) } : null];
  };
  for (const id of ['ptero-b', 'ptero-c']) {
    // glide (work/glide.cjs): wings held as in one fly frame, the tips flexing; it starts on that frame
    const d = o[id], [fly, glide] = pair(frames(id), `${W}/${id}-glide-strip.png`, d.frameW, [d.frameW >> 1, d.frameH >> 1], d.ms, 120);
    out[id] = { anims: { fly, ...(glide && { glide }) } }; // centred on its body box
  }
  // idle: the play order in world.json, repeated frames share one packed image. The painted fruit become hang points
  // for the live fruit (fruit.png), and leaves are painted over them.
  const tree = P.load(`${W}/${o['tree-a'].still}`), apples = fruitSpots(tree), tf = frames('tree-a').map(f => leafOver(f, apples));
  // planted on its root line, sunk 3 px, so the spreading roots meet the ground rather than one thin tip
  const ROOTS = 0.25, SINK = 3, rootRow = footLine(tree, ROOTS) - SINK;
  const plant = r => [Math.round(r.x + r.w / 2), rootRow];
  // the snow biome's tree (user, 2026-12-24): bare, snow on the branches, from tree-a's frames by work/winter.cjs; cut
  // together with the summer frames, so both have one size and one foot point
  const seq = o['tree-a'].sequence, snowy = `${W}/tree-a-winter-strip.png`, wf = existsSync(snowy) ? strip(snowy, o['tree-a'].frameW) : [];
  const both = anim([...seq.map(i => tf[i]), ...(wf.length ? seq.map(i => wf[i]) : [])], plant, o['tree-a'].ms, true), [ax, ay] = plant(P.bounds(tree));
  const idle = { ...both, frames: both.frames.slice(0, seq.length) }, fruitAt = apples.map(a => [a.cx - ax, a.cy - ay]);
  out['tree-a'] = { anims: { idle }, fruit: fruitAt, ...planted(idle, ROOTS, SINK) };
  if (wf.length) { const snow = { ...both, frames: both.frames.slice(seq.length) }; out['tree-a-winter'] = { anims: { idle: snow }, fruit: fruitAt, ...planted(idle, ROOTS, SINK) }; } // the summer tree's foot line: bare, its widest row is no longer the crown
  // the caves' fruit tree (user, 2027-01-01): a mushroom with a face on tree-a's frame, its fruit, foot and sink; only
  // its eyes move (pieces/world/shroom/eyes.cjs), so the strip holds the distinct frames and repeats share one image
  const SHROOM = 'dome', S = `${ART}/pieces/world/shroom`, sj = json(`${S}/shroom.json`), take = sj.takes[SHROOM];
  const sf = anim(strip(`${S}/${take.strip}`, sj.frameW), sj.anchor, sj.ms, true);
  out.shroom = { anims: { idle: { loop: true, frames: take.sequence.map(i => ({ ...sf.frames[i] })) } }, fruit: fruitAt, base: sf.frames[0].ay + SINK, sink: SINK };
  out.fruit = { anims: { still: anim([P.load(`${W}/${o.fruit.still}`)], centre, 0, false) } };
  // the caves (user, 2027-01-01): a pale ring round the fruit, so red reads on the mushroom's orange cap; same centre
  out['fruit-cave'] = { anims: { still: anim([P.outline(P.load(`${W}/${o.fruit.still}`), [255, 236, 170])], centre, 0, false) } };
  const stone = anim([P.load(`${ART}/pieces/world/stone2/stone-e.png`)], feet, 0, false);
  out.stone = { anims: { still: stone }, ...planted(stone) }; // sits on its bottom
  // the dino's anchor is the ground under its snout tip (x 606, y 205 per world.json); `mouth` is that tip from the anchor
  const d = o['dino-a'], MOUTH = [606, 205];
  // neck: a repeatable piece of the neck (frame columns x..x+w, column x+w matches column x, one spine spike), drawn
  // in place of the shoulder left of x and repeated upwind so the body never visibly ends
  // idle (work/dino-idle.cjs): asleep between breaths, it peeks with one eye. Drawn on breath frame 0, so only the pixels
  // that differ from that frame are kept (the eye): the game draws breath frame 0 and this patch over it, same anchor
  const breath = anim(frames('dino-a'), [MOUTH[0], d.frameH], d.ms, true), naps = `${W}/dino-a-idle-strip.png`;
  assert.ok(breath.frames.every(f => f.ax === MOUTH[0]), 'dino: the frames must not be cropped on the left (neck columns)');
  const rest = frames('dino-a')[0], eye = existsSync(naps) ? strip(naps, d.frameW).map(f => { const p = new P.Buf(f.w, f.h); f.px.forEach((c, i) => { if (c !== rest.px[i]) p.px[i] = c; }); return p; }) : [];
  out['dino-a'] = { anims: { breath, ...(eye.length && { idle: anim(eye, [MOUTH[0], d.frameH], d.ms, false) }) }, mouth: [0, MOUTH[1] - d.frameH], neck: [105, 50], ...planted(breath) };
  // the small dino (decor runner): run, look, peck on one 112x64 canvas (pieces/decor/anim/compso.cjs), anchored at the
  // still's bottom centre (48, 64), the point the still (art/pieces/decor/compsognathus-pilot.png) is drawn from
  const C = `${ART}/pieces/decor/anim`, cs = n => strip(`${C}/compsognathus-${n}-strip.png`, 112);
  if (existsSync(`${C}/compsognathus-run-strip.png`)) out.compsognathus = { anims: {
    run: anim(cs('run'), [48, 64], 90, true),
    look: anim(cs('look'), [48, 64], [400, 140, 140, 500, 140, 140, 500, 140, 300], false),
    peck: anim(cs('peck'), [48, 64], [120, 100, 100, 110, 160, 90, 160, 220, 110, 100, 100, 200], false),
  } };
  // the caves' spider (art/pieces/world/spider/spider.json): anchored where its thread ends (the abdomen tip), the game draws
  // the thread down to it; `spider-eyes` is each frame's glowing eyes alone, cut with the same crop and anchor, drawn again
  // over the cave's dark (the same pixels: in the light they change nothing)
  const SP = `${ART}/pieces/world/spider`;
  if (existsSync(`${SP}/spider.json`)) {
    const sj = json(`${SP}/spider.json`), body = {}, eyes = {};
    for (const [k, c] of Object.entries(sj.clips)) {
      const both = anim([...c.files, ...c.eyes].map(f => P.load(`${SP}/${f}`)), sj.anchor, [...c.ms, ...c.ms], c.loop);
      body[k] = { ...both, frames: both.frames.slice(0, c.files.length) };
      eyes[k] = { ...both, frames: both.frames.slice(c.files.length) };
    }
    out.spider = { anims: body, thread: sj.thread };
    out['spider-eyes'] = { anims: eyes };
  }
  // the caves' small life (art/pieces/world/cavelife/cavelife.json): each creature and its `-glow` (only the glowing
  // pixels), cut together like the spider's eyes. Crawlers' anchor is under their feet, the axolotls' is their middle;
  // the centipede is three pieces the game chains every `pitch` px
  const CL = `${ART}/pieces/world/cavelife`;
  if (existsSync(`${CL}/cavelife.json`)) for (const [id, s] of Object.entries(json(`${CL}/cavelife.json`).sprites)) {
    const body = {}, glow = {};
    for (const [k, c] of Object.entries(s.clips)) {
      const both = anim([...c.files, ...c.glow].map(f => P.load(`${CL}/${f}`)), s.anchor, [...c.ms, ...c.ms], c.loop);
      body[k] = { ...both, frames: both.frames.slice(0, c.files.length) };
      glow[k] = { ...both, frames: both.frames.slice(c.files.length) };
    }
    out[id] = { anims: body, ...(s.pitch && { pitch: s.pitch }) };
    out[`${id}-glow`] = { anims: glow };
  }
  return out;
}

// ---------- packing: shelves, tallest first ----------
function pack(sprites, maxW = 2048) {
  const all = Object.values(sprites).flatMap(s => Object.values(s.anims).flatMap(a => a.frames));
  const bufs = [...new Set(all.map(f => f.buf))].sort((a, b) => b.h - a.h), at = new Map(); // a buf shared by frames packs once
  let x = 0, y = 0, shelf = 0, w = 0;
  for (const b of bufs) {
    if (x + b.w > maxW) { x = 0; y += shelf + 1; shelf = 0; }
    at.set(b, { x, y }); x += b.w + 1; shelf = Math.max(shelf, b.h); w = Math.max(w, x);
  }
  const sheet = new P.Buf(w, y + shelf);
  for (const b of bufs) sheet.sprite(b, at.get(b).x, at.get(b).y);
  for (const f of all) Object.assign(f, at.get(f.buf), { w: f.buf.w, h: f.buf.h });
  return sheet;
}

function main() {
  mkdirSync(OUT, { recursive: true });
  const groups = {
    world: world(),
    'copter-v5': { 'copter-v5': copterBlender('v5', true) },
    'copter-v4': { 'copter-v4': copterBlender('v4') },
    'copter-v3b': { 'copter-v3b': copterV3b() },
    cast: Object.fromEntries([...CAST.map(id => [id, person(id)]), ...PILOTS.map(id => [id, pilot(id)])]),
  };
  const manifest = { copter: 'copter-v5', sheets: [], sprites: {} };
  // An optional painted sky for the title menu: public/sprites/title-bg.png (960×540), drawn behind the level instead of the dusk bands.
  if (existsSync(`${OUT}/title-bg.png`)) manifest.backdrop = 'title-bg.png';
  for (const [name, sprites] of Object.entries(groups)) {
    const sheet = pack(sprites), i = manifest.sheets.push(`${name}.png`) - 1;
    P.save(sheet, `${OUT}/${name}.png`);
    for (const [id, s] of Object.entries(sprites)) {
      const anims = Object.fromEntries(Object.entries(s.anims).map(([k, a]) =>
        [k, { sheet: i, loop: a.loop, frames: a.frames.map(({ x, y, w, h, ax, ay, ms }) => ({ x, y, w, h, ax, ay, ms })) }]));
      manifest.sprites[id] = { ...s, anims };
      // self-check: every frame lies inside its sheet
      for (const a of Object.values(anims)) for (const f of a.frames) assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.w <= sheet.w && f.y + f.h <= sheet.h, `${id} frame outside ${name}`);
    }
  }
  writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest));
  console.log(`${Object.keys(manifest.sprites).length} sprites, sheets ${manifest.sheets.join(', ')}`);
  for (const n of notes) console.log(`note: ${n}`);
}
main();
