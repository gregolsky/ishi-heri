// Bakes the terrain of every level (levels/) and race course (races/) into public/terrain/ (npm run build:terrain):
//   <map>-back.png    levels only: back walls, cave heaps and doors, drawn before the water
//   <map>.png         the solid rock, drawn after the water (water is drawn live, at its current height); a race's few
//                     back pixels are painted in here, so a course ships no -back
//   <map>-fringe.png  the grass tuft tips drawn again over the sprites
//   index.json        { <map>: level key/painter key } so a test can tell a stale bake (src/app/terrain/key.ts)
// node tools/build-terrain.mjs [02-step-up ...]   (no names: every level not fresh, up to 3 at a time; TERRAIN_OUT=dir for previews)
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { freemem } from 'node:os';
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { levelFromTmj } from './terrain/surface.mjs';
import { bakeStamp, imageParts, painterKey, PAINTER_SOURCES } from '../src/app/terrain/key.ts';

const ROOT = new URL('..', import.meta.url).pathname, OUT = process.env.TERRAIN_OUT ?? `${ROOT}public/terrain`, require = createRequire(import.meta.url);
const P = require('/home/gregolsky/.claude/skills/codixel/core/pixel.js');
const { paintLevel } = require('./terrain/painter.cjs');
/** Where a map's file is: the levels, then the race courses (one name space: a race and a level never share a name). */
const DIRS = ['levels', 'races'], mapFile = name => DIRS.map(d => `${ROOT}${d}/${name}.tmj`).find(existsSync) ?? `${ROOT}levels/${name}.tmj`;
const readMap = name => levelFromTmj(JSON.parse(readFileSync(mapFile(name), 'utf8')));
const PAINTER = painterKey(PAINTER_SOURCES.map(f => readFileSync(ROOT + f, 'utf8')));

/** Saves a picture as one PNG, or as columns when it is wider than one texture (imageParts; the game draws them edge to edge). */
function save(buf, file) {
  for (const part of imageParts(file, buf.w)) {
    if (part.url === file) { P.save(buf, file); continue; }
    const col = new P.Buf(part.w, buf.h);
    for (let y = 0; y < buf.h; y++) col.px.set(buf.px.subarray(y * buf.w + part.x, y * buf.w + part.x + part.w), y * part.w);
    P.save(col, part.url);
  }
}

function bake(name) {
  const t = performance.now(), lv = readMap(name), key = bakeStamp(lv, PAINTER);
  const p = paintLevel(lv, lv.biome);
  // no water in them: the game draws water live, at its current height, between the back and the rock
  if (lv.gates) p.terrain.px.forEach((c, i) => { if (!(c >>> 24)) p.terrain.px[i] = p.back.px[i]; }); // a course: under 1% back, not worth a picture
  else save(p.back, `${OUT}/${name}-back.png`);
  save(p.terrain, `${OUT}/${name}.png`);
  save(p.fringe, `${OUT}/${name}-fringe.png`);
  console.log(`${name}: ${lv.biome} ${lv.width}x${lv.height} ${Math.round(performance.now() - t)} ms`);
  return key;
}

if (process.env.TERRAIN_CHILD) {
  process.on('message', name => process.send({ name, key: bake(name) }));
} else {
  mkdirSync(OUT, { recursive: true });
  const all = DIRS.filter(d => existsSync(`${ROOT}${d}`)).flatMap(d => readdirSync(`${ROOT}${d}`).filter(f => f.endsWith('.tmj')).map(f => f.slice(0, -4))).sort();
  const indexFile = `${OUT}/index.json`, index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
  for (const k of Object.keys(index)) if (!all.includes(k)) delete index[k];
  if (!process.env.TERRAIN_OUT) for (const f of readdirSync(OUT)) { // generated files of levels that no longer exist
    const base = f.replace(/(-fringe|-back)?(-\d+)?\.png$/, ''); // a wide level's columns end in -0, -1, ...
    if (base !== f && !all.includes(base)) rmSync(`${OUT}/${f}`);
  }
  // fresh: baked from the level's current rects by the current painter sources
  const fresh = n => { const lv = readMap(n);
    return index[n] === bakeStamp(lv, PAINTER) && ['.png', '-fringe.png', ...(lv.gates ? [] : ['-back.png'])].every(e => imageParts(`${OUT}/${n}${e}`, lv.width).every(q => existsSync(q.url))); };
  const names = process.argv.length > 2 ? process.argv.slice(2) : all.filter(n => !fresh(n));
  const queue = [...names];
  // up to 3 bakes at once, fewer when memory is short (a big level takes about 1.5 GB)
  const procs = Math.max(1, Math.min(3, queue.length, Math.floor(freemem() / 1.5e9)));
  console.log(`baking ${queue.length} level(s), ${procs} at a time`);
  await Promise.all(Array.from({ length: procs }, () => new Promise((done, fail) => {
    const child = fork(new URL(import.meta.url).pathname, [], { env: { ...process.env, TERRAIN_CHILD: '1' } });
    let finished = false;
    const next = () => (queue.length ? child.send(queue.shift()) : (finished = true, child.kill(), done()));
    child.on('message', m => { index[m.name] = m.key; next(); });
    // a child that dies before its queue is empty fails the bake, whether by an exit code or a signal (OOM killer)
    child.on('exit', (code, signal) => !finished && fail(new Error(`terrain bake child ${signal ? `killed by ${signal}` : `exited ${code}`}`)));
    next();
  })));
  writeFileSync(indexFile, JSON.stringify(Object.fromEntries(Object.entries(index).sort()), null, 1) + '\n');
}
