// No person is cut off at the side of their picture (user, 2026-12-27: "the guy with the turtle on the head sprite is
// cutoff on the right": dinoman-b's fist and basket ended in a straight edge 35 px long), and has no see-through holes.
// Checked on the built sheet.
import { describe, expect, it } from 'vitest';
import type { Manifest } from '../src/app/sprites';
import { decodePng } from './png';

const m = Object.values(import.meta.glob<Manifest>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
const sheets = import.meta.glob<string>('../public/sprites/*.png', { query: '?inline', import: 'default' });
/** People: everyone on the cast sheet (passengers and pilots). */
const CAST = m.sheets.indexOf('cast.png');
/** A drawn side ends in outline or a few pixels; a crop leaves a long column of colours against the frame's border. */
const MAX_RUN = 12;

describe('people are whole', () => {
  it(`no frame on the cast sheet has more than ${MAX_RUN} opaque pixels in a row down its left or right border`, async () => {
    const px = await decodePng(await sheets['../public/sprites/cast.png']!());
    const cut: string[] = [];
    for (const [id, s] of Object.entries(m.sprites)) for (const [k, a] of Object.entries(s.anims)) {
      if (a.sheet !== CAST) continue;
      a.frames.forEach((f, i) => {
        for (const x of [f.x, f.x + f.w - 1]) {
          let run = 0, most = 0;
          for (let y = f.y; y < f.y + f.h; y++) { run = px.alpha(x, y) > 40 ? run + 1 : 0; most = Math.max(most, run); }
          if (most > MAX_RUN) cut.push(`${id}.${k}[${i}] ${x === f.x ? 'left' : 'right'} ${most}`);
        }
      });
    }
    expect(cut).toEqual([]);
  });
  // A general rule cannot tell such a hole from a real gap (arm and body, legs, staff), which many walks have, so this
  // checks the frames that lost theirs (user, 2026-12-27: midman-b-v2's stone tablet had see-through holes).
  it('midman-b-v2 walks and cheers with a solid tablet: no enclosed see-through area of 20+ px in a frame', async () => {
    const px = await decodePng(await sheets['../public/sprites/cast.png']!());
    const holes: string[] = [];
    for (const k of ['walk', 'P2']) m.sprites['midman-b-v2']!.anims[k]!.frames.forEach((f, i) => {
      const clear = (x: number, y: number) => px.alpha(f.x + x, f.y + y) <= 40, seen = new Uint8Array(f.w * f.h);
      const fill = (start: number) => {
        let n = 0; const todo = [start]; seen[start] = 1;
        while (todo.length) {
          const j = todo.pop()!, x = j % f.w, y = (j - x) / f.w; n++;
          for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const xx = x + a, yy = y + b, k2 = yy * f.w + xx;
            if (xx >= 0 && yy >= 0 && xx < f.w && yy < f.h && !seen[k2] && clear(xx, yy)) { seen[k2] = 1; todo.push(k2); }
          }
        }
        return n;
      };
      for (let x = 0; x < f.w; x++) for (const y of [0, f.h - 1]) if (!seen[y * f.w + x] && clear(x, y)) fill(y * f.w + x);
      for (let y = 0; y < f.h; y++) for (const x of [0, f.w - 1]) if (!seen[y * f.w + x] && clear(x, y)) fill(y * f.w + x);
      for (let j = 0; j < f.w * f.h; j++) if (!seen[j] && clear(j % f.w, (j - (j % f.w)) / f.w)) { const n = fill(j); if (n >= 20) holes.push(`${k}[${i}] ${n} px`); }
    });
    expect(holes).toEqual([]);
  });
});
