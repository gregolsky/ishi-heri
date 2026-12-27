import { files, type Files } from './files';
import type { SpriteSet } from './sprites';

/**
 * The workshop's demos: short loops drawn by hand that show what an item does. public/demos/demos.json lists each demo's
 * drawings as cels to put on the window, from the game's own sprites (with the player's own pilot) and from pieces.png.
 */

export type Cel = readonly [x: number, y: number, w: number, h: number, ax: number, ay: number];
/** `how`: 1 mirrored about its own middle column, 2 at double size; `clip`: its rows from this one of the window down are left out. */
export type Put = readonly [name: number, x: number, y: number, how?: number, clip?: number];
export type Shot = readonly [ms: number, ...puts: Put[]];
export interface Demo { still: number; shots: readonly Shot[] }
/** `names`: a cel of pieces.png, or a frame of the game's as sprite/anim/index; '@' is the player's pilot. */
export interface DemoTable { cels: Record<string, Cel>; names: readonly string[]; demos: Record<string, Demo> }

const TABLE = './demos/demos.json', PIECES = './demos/pieces.png';

/** The drawing `ms` into a loop; `calm` (prefers-reduced-motion): always the one that says it best. */
export function shotAt(d: Demo, ms: number, calm: boolean): Shot {
  let t = ms % d.shots.reduce((n, s) => n + s[0], 0);
  return (!calm && d.shots.find(s => (t -= s[0]) < 0)) || d.shots[d.still]!;
}

/** A name's picture and cel. */
export function celOf<P>(name: string, pilot: string, own: { cels: DemoTable['cels']; pieces: P }, set: { m: SpriteSet['m']; sheets: readonly P[] }): readonly [P, Cel] {
  const cel = own.cels[name];
  if (cel) return [own.pieces, cel];
  const [who, anim, i] = name.replace('@', pilot).split('/'), a = set.m.sprites[who!]!.anims[anim!]!, f = a.frames[Number(i) % a.frames.length]!;
  return [set.sheets[a.sheet]!, [f.x, f.y, f.w, f.h, f.ax, f.ay]];
}

export class Demos {
  constructor(private store: Pick<Files, 'load' | 'json' | 'picture'> = files, private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {}

  /** Plays item `id`'s demo with its window's top left at (x, y). False while there is nothing to play: on its way, not to be had, or an item without one. */
  draw(g: CanvasRenderingContext2D, id: string, ms: number, set: SpriteSet, pilot: string, x: number, y: number, w: number, h: number): boolean {
    this.store.load([TABLE, PIECES]); // asked for by the first item looked at, and no sooner
    const table = this.store.json<DemoTable>(TABLE), pieces = this.store.picture(PIECES), demo = table?.demos[id];
    if (!table || !pieces || !demo) return false;
    const [, ...puts] = shotAt(demo, ms, this.calm);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y);
    for (const [n, px, py, how = 0, clip = Infinity] of puts) {
      const [img, [sx, sy, cw, ch, ax, ay]] = celOf(table.names[n]!, pilot, { cels: table.cels, pieces }, set), k = how === 2 ? 2 : 1, rows = Math.min(ch, clip - py + ay);
      if (rows <= 0) continue;
      if (how === 1) { g.save(); g.translate(px + 1, 0); g.scale(-1, 1); g.drawImage(img, sx, sy, cw, rows, -ax, py - ay, cw, rows); g.restore(); }
      else g.drawImage(img, sx, sy, cw, rows, px - ax * k, py - ay * k, cw * k, rows * k);
    }
    g.restore();
    return true;
  }
}
