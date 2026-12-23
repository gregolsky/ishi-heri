// A contact sheet of every map in a folder: rock, water (blue), pads (orange, numbered), wind, fare routes, pterodactyl.
// node tools/levels-sheet.mjs [levels dir] [out.png]
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const P = createRequire(import.meta.url)(`${homedir()}/.claude/skills/codixel/core/pixel.js`);
const [dir = 'levels', outFile = 'docs/levels-v2.png'] = process.argv.slice(2);
const K = 4, COLS = 6, CW = 560, CH = 860, files = readdirSync(dir).filter(f => f.endsWith('.tmj')).sort();
const sheet = new P.Buf(COLS * CW, Math.ceil(files.length / COLS) * CH);
sheet.clear([21, 23, 28]);
const mix = (buf, x0, y0, x1, y1, rgb, a) => {
  for (let y = Math.max(0, y0 | 0); y < Math.min(buf.h, y1); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(buf.w, x1); x++) {
    const i = y * buf.w + x, p = buf.px[i], r = p & 255, g = (p >> 8) & 255, b = (p >> 16) & 255;
    buf.px[i] = (255 << 24 | Math.round(b + (rgb[2] - b) * a) << 16 | Math.round(g + (rgb[1] - g) * a) << 8 | Math.round(r + (rgb[0] - r) * a)) >>> 0;
  }
};
files.forEach((f, i) => {
  const m = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')), L = n => m.layers.find(l => l.name === n)?.objects ?? [];
  const prop = n => m.properties.find(p => p.name === n)?.value;
  const W = m.width * m.tilewidth, H = m.height * m.tileheight, ox = (i % COLS) * CW + 10, oy = Math.floor(i / COLS) * CH + 36;
  const R = (x, y, w, h, c) => sheet.rect(ox + x / K, oy + y / K, ox + (x + w) / K, oy + (y + h) / K, c);
  R(0, 0, W, H, [93, 117, 144]);
  for (const o of L('wind')) {
    const ax = o.properties?.find(p => p.name === 'ax')?.value ?? 0, ay = o.properties?.find(p => p.name === 'ay')?.value ?? 0;
    mix(sheet, ox + o.x / K, oy + o.y / K, ox + (o.x + o.width) / K, oy + (o.y + o.height) / K, Math.abs(ax) > Math.abs(ay) ? [240, 220, 90] : ay < 0 ? [120, 230, 120] : [230, 120, 200], 0.3);
  }
  for (const o of L('water')) R(o.x, o.y, o.width, o.height, [47, 111, 216]);
  for (const o of L('water')) R(o.x, o.y, o.width, 16, [156, 200, 255]);
  for (const o of L('solid')) R(o.x, o.y, o.width, o.height, [139, 123, 104]);
  const caves = Object.fromEntries(L('caves').map(c => [c.name, c]));
  const centre = n => { const c = caves[n]; return c && [ox + (c.x + c.width / 2) / K, oy + (c.y + 60) / K]; };
  for (const fare of String(prop('fares') ?? '').split(',')) {
    const [a, b] = fare.split(':')[0].split('-'), p = centre(a), q = centre(b);
    if (p && q) sheet.line(p[0], p[1], q[0], q[1], [200, 205, 215]);
  }
  for (const c of L('caves')) {
    R(c.x, c.y + c.height - 24, c.width, 24, [255, 154, 46]);
    P.text(sheet, ox + (c.x + c.width / 2) / K - 2, oy + (c.y + c.height) / K - 9, c.name, [255, 240, 200]);
  }
  const pt = L('ptero')[0];
  if (pt) pt.polyline.slice(1).forEach((p, k) => sheet.line(ox + (pt.x + pt.polyline[k].x) / K, oy + (pt.y + pt.polyline[k].y) / K, ox + (pt.x + p.x) / K, oy + (pt.y + p.y) / K, [230, 60, 60]));
  for (const t of L('things')) sheet.rect(ox + t.x / K - 2, oy + t.y / K - 3, ox + t.x / K + 2, oy + t.y / K + 1, { start: [255, 255, 255], stone: [187, 187, 187], tree: [60, 207, 78] }[t.name] ?? [255, 0, 255]);
  P.text(sheet, ox, oy - 32, `${f.slice(0, 2)} ${prop('name')}  ${prop('biome')} ${W}x${H}`, [235, 235, 235], 2);
  P.text(sheet, ox, oy - 12, String(prop('water') ?? '').slice(0, 130), [140, 190, 255]);
});
P.save(sheet, outFile);
console.log(`${outFile}: ${files.length} maps`);
