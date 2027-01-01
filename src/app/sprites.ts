import type { Files } from './files';

/** The sprite manifest written by tools/build-sprites.mjs, and drawing one frame of it. */

/** A frame's rect in its sheet, and its anchor (foot point, seat hip, or the copter's ground point) inside that rect. */
export interface Frame { x: number; y: number; w: number; h: number; ax: number; ay: number; ms: number }
export interface Anim { sheet: number; loop: boolean; frames: Frame[] }
export type Pt = [number, number];
/**
 * One copter view (a pitch or a turn yaw). Points are relative to the copter's anchor (the ground under the mast):
 * `seats` are cushion points, `pilotHip` where a side-view pilot's hip goes, riders are clipped below `cutY`.
 */
export interface CopterView {
  riders: 'side' | 'front' | 'mirror' | 'none';
  squeeze: number;
  cutY: number;
  seats: Record<'pilot' | 'rear', Pt>;
  pilotHip?: Pt;
  /** The drawn crank axle: where a pedalling pilot (anchored on the axle) goes, so the feet meet the pedals. */
  pilotAxle?: Pt;
  order: ('pilot' | 'rear')[];
  /** The wing angle of each wingB/wingF frame. */
  wings: number[];
  /** Pitch views: the body turned `deg` clockwise about the anchor, then moved (tx, ty), against the level one (fitted to the pixels at build). */
  tilt?: [deg: number, tx: number, ty: number];
}
/** Copter layer anims are named '<layer>:<view>'. */
export interface Sprite { anims: Record<string, Anim>; views?: Record<string, CopterView>; /** dino-a: its snout tip from the anchor. */ mouth?: Pt; /** tree-a: fruit hang points from the anchor. */ fruit?: Pt[]; /** dino-a: repeatable neck columns [x, w] in the frame. */ neck?: Pt; /** spider: its thread, drawn from the rock down to the anchor. */ thread?: { color: string; alpha: number; width: number } }
/** `backdrop`: an optional painted sky behind the title menu's level (public/sprites/title-bg.png), listed only when that file exists. */
export interface Manifest { copter: string; sheets: string[]; sprites: Record<string, Sprite>; backdrop?: string }

/** The frame shown `t` seconds into an anim: loops wrap, one-shots hold their last frame. */
export function frameAt(a: Anim, t: number): Frame {
  const total = a.frames.reduce((s, f) => s + f.ms, 0) / 1000;
  if (total <= 0) return a.frames[0]!;
  let u = a.loop ? ((t % total) + total) % total : Math.min(t, total);
  for (const f of a.frames) if ((u -= f.ms / 1000) < 0) return f;
  return a.frames[a.frames.length - 1]!;
}

/**
 * `a` looped `n` times, then `b` once, over and over (the pterodactyl's flaps then a glide, the dino's breaths then a
 * peek): a pure function of t, so every machine agrees. Without `b`, just `a`.
 */
export function playBetween(a: Anim, n: number, b: Anim | undefined, t: number): { anim: Anim; frame: Frame } {
  if (!b) return { anim: a, frame: frameAt(a, t) };
  const len = (x: Anim) => x.frames.reduce((s, f) => s + f.ms, 0) / 1000, la = len(a) * n, all = la + len(b), u = ((t % all) + all) % all;
  return u < la ? { anim: a, frame: frameAt(a, u) } : { anim: b, frame: frameAt({ ...b, loop: false }, u - la) };
}

/** An anim's length, s. */
export const animLength = (a: Anim) => a.frames.reduce((s, f) => s + f.ms, 0) / 1000;
/** Has a one-shot anim played through by time t? (A thank-you bow then gives way to the standing still.) */
export const animOver = (a: Anim, t: number) => !a.loop && t >= animLength(a);

/** The k-th frame, wrapping: for anims the game times itself (rotor, wings, turn). */
export const frameNo = (a: Anim, k: number): Frame => a.frames[((Math.floor(k) % a.frames.length) + a.frames.length) % a.frames.length]!;

export interface SpriteSet { m: Manifest; sheets: ImageBitmap[]; backdrop?: ImageBitmap }

/** The sheets the game draws from: every sprite's but the copter versions not in use (their files stay for comparison). */
export function usedSheets(m: Manifest): Set<number> {
  const used = new Set<number>();
  for (const [id, sp] of Object.entries(m.sprites)) if (!id.startsWith('copter') || id === m.copter) for (const a of Object.values(sp.anims)) used.add(a.sheet);
  return used;
}

const BASE = './sprites/', MANIFEST = `${BASE}manifest.json`;
/** The files the sprites come in: the manifest, and once that is here every sheet in use. `all`: is the list complete? */
export function spriteFiles(files: Pick<Files, 'json'>): { urls: string[]; all: boolean } {
  const m = files.json<Manifest>(MANIFEST);
  return m ? { urls: [MANIFEST, ...[...usedSheets(m)].map(i => BASE + m.sheets[i]!), ...(m.backdrop ? [BASE + m.backdrop] : [])], all: true } : { urls: [MANIFEST], all: false };
}
/** The sprites, once all of spriteFiles is here. Sheets not in use stay null: never fetched, never drawn. */
export function spriteSet(files: Files): SpriteSet {
  const m = files.json<Manifest>(MANIFEST)!;
  return { m, sheets: m.sheets.map(f => files.picture(BASE + f)!), ...(m.backdrop ? { backdrop: files.picture(BASE + m.backdrop)! } : {}) };
}

/** Draws a frame with its anchor at (x, y); `flip` mirrors it about the anchor. */
export function drawFrame(g: CanvasRenderingContext2D, s: SpriteSet, a: Anim, f: Frame, x: number, y: number, flip = false) {
  const img = s.sheets[a.sheet]!;
  if (!flip) { g.drawImage(img, f.x, f.y, f.w, f.h, Math.round(x) - f.ax, Math.round(y) - f.ay, f.w, f.h); return; }
  g.save(); g.translate(Math.round(x), Math.round(y)); g.scale(-1, 1);
  g.drawImage(img, f.x, f.y, f.w, f.h, -f.ax, -f.ay, f.w, f.h);
  g.restore();
}

/**
 * The fruit tree planted, roots in the ground (user, 2026-12-24): below `split` px over its foot the frame is drawn `sink`
 * px lower (the trunk band just above repeats to fill the gap). Over rock the roots stop raggedly a few px under its top,
 * where the terrain fringe (grass, sand, snow or ash tips) is drawn over them; past a ledge's end they hang over the edge,
 * never below the ledge. The crown, face and fruit stay where they were, so the stone and fruit match what is seen.
 */
export const ROOTS = { split: 48, sink: 10, cut: 3 };
/** How much higher than `cut` each 2 px column of roots stops, so they go into the ground raggedly, not cut flat. */
const RAG = [0, 2, 1, 3, 0, 1, 3, 2, 0, 2, 3, 1];

/** Each 2 px column under the tree (foot at x, y): where its roots stop. */
export function rootColumns(solids: readonly { x: number; y: number; w: number; h: number }[], x: number, y: number): { x: number; bottom: number }[] {
  const at = (cx: number) => solids.find(r => cx >= r.x && cx <= r.x + r.w && y >= r.y && y < r.y + r.h);
  const trunk = at(x), under = trunk ? trunk.y + trunk.h : y; // the ledge's underside
  return Array.from({ length: 100 }, (_, i) => {
    const cx = Math.round(x) - 100 + 2 * i, rock = at(cx + 1);
    return { x: cx, bottom: rock ? Math.min(y + ROOTS.cut - RAG[i % RAG.length]!, rock.y + rock.h) : under };
  });
}

/** Draws the tree planted: `draw(dy)` draws the whole tree dy px lower; it is drawn twice, each clipped to its part. */
export function drawPlanted(g: CanvasRenderingContext2D, x: number, y: number, solids: readonly { x: number; y: number; w: number; h: number }[], draw: (dy: number) => void, lip?: readonly (readonly number[])[]) {
  const split = Math.round(y) - ROOTS.split, cols = rootColumns(solids, x, y);
  g.save(); g.beginPath(); g.rect(-1e6, -1e6, 2e6, 1e6 + split); g.clip(); draw(0); g.restore();
  g.save(); g.beginPath();
  for (const c of cols) g.rect(c.x, split, 2, c.bottom - split);
  g.clip(); draw(ROOTS.sink); g.restore();
  if (lip) drawLip(g, x, y, cols, lip);
}

/** How far each side of the foot the roots spread at the ground (tree-a), where the lip lies. */
const LIP_HALF = 76;
/**
 * Loose ground (sand, snow, ash) drifted over the root ends (user, 2026-12-24: not a saw edge): a low lip, 1 to 6 px over
 * the ground, uneven along its length and the same for a tree every frame, in the ground's top `ramp` (dark to light),
 * lit on its top row. Only over rock: a root hanging off a ledge gets none.
 */
export function drawLip(g: CanvasRenderingContext2D, x: number, y: number, cols: readonly { x: number; bottom: number }[], ramp: readonly (readonly number[])[]) {
  const css = (c: readonly number[]) => `rgb(${c[0]},${c[1]},${c[2]})`, lit = css(ramp[ramp.length - 1]!), body = css(ramp[ramp.length - 3]!);
  const top = Math.round(y), k = Math.round(x) * 0.37;
  for (const c of cols) for (const cx of [c.x, c.x + 1]) {
    const d = Math.abs(cx - x);
    if (d > LIP_HALF || c.bottom > top + ROOTS.cut) continue;
    const h = Math.round((1 - (d / LIP_HALF) ** 4) * (1 + 1.6 * (1 + Math.sin(cx * 0.19 + k)) + 0.9 * (1 + Math.sin(cx * 0.53 + 2 * k)))); // 1 to 6 px, in lumps
    if (h <= 0) continue;
    g.fillStyle = body; g.fillRect(cx, top - h, 1, h + ROOTS.cut + 1);
    g.fillStyle = lit; g.fillRect(cx, top - h, 1, 1);
  }
}
