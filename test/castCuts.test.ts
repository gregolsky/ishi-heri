// No person is cut off at the side of their picture (user, 2026-12-27: "the guy with the turtle on the head sprite is
// cutoff on the right": dinoman-b's fist and basket ended in a straight edge 35 px long). Checked on the built sheet.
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
});
