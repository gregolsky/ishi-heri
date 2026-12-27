// The falling baskets' art (core/baskets.ts): the basket's frames from art/baskets/out (or the folder given) and the
// carrier's (rider-*) from art/baskets/v3/out-set (or the second folder given), on one sheet in rows,
// public/sprites/baskets.webp (lossless: it packs the carrier's like frames far tighter than a PNG), with public/sprites/baskets.json: each anim's frames, anchors and times, the carrier's
// basket point per frame, and the prize pictures. Only a level with baskets loads them (app/basketArt.ts).
// The frame sizes, anchors and times come from the basket folder's frames.json and the carrier folder's rider.json: new art is data only.
//   node tools/build-baskets.mjs [folder] [carrier folder]
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const P = createRequire(import.meta.url)(`${homedir()}/.claude/skills/codixel/core/pixel.js`);
const ROOT = new URL('..', import.meta.url).pathname, SRC = process.argv[2] ?? `${ROOT}art/baskets`, RIDER = process.argv[3] ?? `${ROOT}art/baskets/v3`, OUT = `${ROOT}public/sprites`;
const riders = JSON.parse(readFileSync(`${RIDER}/rider.json`, 'utf8'));
const spec = { ...JSON.parse(readFileSync(`${SRC}/frames.json`, 'utf8')), ...riders };
/** One-shots: played once and held (the rest loop). */
const ONCE = new Set(['unfold', 'land', 'burst', 'swarm-off', 'rider-letgo', 'rider-unfold', 'rider-wave']);
/** What the game draws (app/basketArt.ts); the folder holds more (older carriers, mock-up pieces). */
const USED = ['rider-fly', 'rider-letgo', 'rider-wave', 'rider-empty', 'rider-fall', 'rider-unfold', 'drift', 'land', 'lying', 'float', 'blink', 'burst', 'swarm', 'swarm-off', 'dizzy', 'swap'];
/** Times the game wants other than the folder's: the wave about 3 arm changes a second (user, 2026-12-27). */
const MS = { 'rider-wave': 160 };
const anims = {}, bufs = [];
for (const name of USED) {
  const s = spec[name];
  const frames = [...Array(s.frames)].map((_, i) => {
    const dir = name in riders ? `${RIDER}/out-set` : `${SRC}/out`, file = `${dir}/${name}-${i}.png`, one = `${dir}/${name}.png`;
    const buf = P.load(existsSync(file) ? file : one), ms = MS[name] ?? (Array.isArray(s.ms) ? s.ms[i] : s.ms);
    bufs.push(buf);
    return { buf, ax: s.anchor[0], ay: s.anchor[1], ms };
  });
  anims[name] = { loop: !ONCE.has(name), frames, ...(s.basket ? { basket: s.basket } : {}) };
}
const icons = {};
for (const n of spec.icons.names) {
  const buf = P.load(`${SRC}/out/icon-${n}.png`);
  bufs.push(buf);
  icons[n] = { loop: false, frames: [{ buf, ax: buf.w >> 1, ay: buf.h, ms: 0 }] };
}
// shelves, tallest first
const order = [...bufs].sort((a, b) => b.h - a.h), at = new Map(), MAX = 2048;
let x = 0, y = 0, shelf = 0, w = 0;
for (const b of order) {
  if (x + b.w > MAX) { x = 0; y += shelf + 1; shelf = 0; }
  at.set(b, { x, y }); x += b.w + 1; shelf = Math.max(shelf, b.h); w = Math.max(w, x);
}
const sheet = new P.Buf(w, y + shelf);
for (const b of order) sheet.sprite(b, at.get(b).x, at.get(b).y);
const out = (a) => ({ sheet: 0, loop: a.loop, frames: a.frames.map(f => ({ ...at.get(f.buf), w: f.buf.w, h: f.buf.h, ax: f.ax, ay: f.ay, ms: f.ms })), ...(a.basket ? { basket: a.basket } : {}) });
const json = { anims: Object.fromEntries(Object.entries(anims).map(([k, a]) => [k, out(a)])), icons: Object.fromEntries(Object.entries(icons).map(([k, a]) => [k, out(a)])) };
for (const a of [...Object.values(json.anims), ...Object.values(json.icons)]) for (const f of a.frames) assert.ok(f.x + f.w <= sheet.w && f.y + f.h <= sheet.h, 'frame outside the sheet');
const png = '/var/tmp/baskets-sheet.png';
P.save(sheet, png);
execFileSync('magick', [png, '-define', 'webp:lossless=true', '-define', 'webp:method=6', '-quality', '100', `${OUT}/baskets.webp`]);
rmSync(png);
writeFileSync(`${OUT}/baskets.json`, JSON.stringify(json));
console.log(`baskets: ${Object.keys(json.anims).length} anims, ${Object.keys(json.icons).length} icons, sheet ${sheet.w}x${sheet.h}`);
