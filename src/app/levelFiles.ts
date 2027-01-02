import type { Level } from '../core/level';
import { backdropFile } from './backdrop';
import { basketFiles } from './basketArt';
import { decorFiles } from './decorLayer';
import type { Files, State } from './files';
import { spriteFiles } from './sprites';
import { imageParts, terrainFiles } from './terrain/key';

/** Every picture a level or course draws besides the sprites. */
export function levelFiles(level: Level, mapFile: string): string[] {
  const { back, png, fringe } = terrainFiles(mapFile);
  return [backdropFile(level.biome), ...[back, png, fringe].flatMap(f => f ? imageParts(f, level.width).map(p => p.url) : []), ...decorFiles(level), ...basketFiles(level)];
}

/** Has the pictures of the level on screen and of the one that comes next, and no others: decoded, all levels and courses would take about 1.4 GB. */
export class Ahead {
  private has = '';
  /** `early`: wanted soon whatever the map, and never waited for: asked for right after the first map's own, and kept. */
  constructor(private files: Files, private of: (map: number) => readonly string[], private early: readonly string[] = []) {}
  /** Everything for map `now` is asked for; once that is here, map `next` is too. Null when `now` can be drawn, else how far it is. */
  wait(now: number, next: number | null): State | null {
    const sprites = spriteFiles(this.files), need = [...sprites.urls, ...this.of(now)], more = [...this.early, ...(next === null ? [] : this.of(next))];
    const has = `${now} ${next} ${sprites.all}`;
    if (has !== this.has) { this.has = has; this.files.keep([...need, ...more]); this.files.retry(need); }
    this.files.load(need);
    const { ready, failed, progress } = this.files.state(need);
    if (!ready || !sprites.all) return { ready: false, failed, progress: sprites.all ? progress : 0 }; // before the manifest is here, nobody knows how much there is
    this.files.load(more);
    return null;
  }
  /** Is all of map `next` here too, or not to be had? Then the line is free for the sounds. */
  idle(next: number | null) { const s = this.files.state(next === null ? [] : this.of(next)); return s.ready || s.failed; }
  /** The player asks again for what failed. */
  retry(now: number) { this.files.retry([...spriteFiles(this.files).urls, ...this.of(now)]); }
}
