import type { Level } from '../core/level';
import { TUNING as T } from '../core/tuning';
import { newWorld, type World } from '../core/world';
import { flownAt, folk, greeting, LANDS, viewAt, type Shot } from './flightHome';
import { castOf, CODE_BOW } from './look';
import { drawKept, PLAIN, STONE, textWidth } from './pixelFont';
import type { SpriteRenderer } from './spriteRender';
import { GOLD, TitleScene } from './titleScene';

const W = T.screen.w, H = T.screen.h;
/** Seconds a shot takes to come out of the dark, and to go into it. */
const FADE = 0.5;
/** The part of a shot that shows without motion; home shows them landed. */
const STILL_AT = 0.45;
/** The middle of the open sky at home, left of the steps. */
const SKY_X = 366;

/** How it stands: seconds into the shot, seconds until the next one whose pictures are here, does "The end" show, a line under it, and how to go on. */
export interface Showing { shot: Shot; t: number; leaving: number; end: boolean; prize: string; hint: string }

/** Draws the flight home (flightHome.ts) with the levels' own pictures. */
export class EndingScene {
  private shot: Shot | null = null;
  private world!: World;
  /** The row each of the people stands on. */
  private rows: number[] = [];
  private land!: TitleScene;
  private t = 0;

  /** `flown`: the last level's world, for its copters and what they wear; `still`: no motion. */
  constructor(private flown: World, private levels: readonly Level[], private files: readonly string[], private still: boolean) {}

  private open(shot: Shot) {
    const { copters, gear } = this.flown, level = { ...this.levels[shot.map]!, ptero: null }, w = newWorld(level, copters.map(c => c.pilot), T);
    w.copters.forEach((c, i) => Object.assign(c, { id: copters[i]!.id, plates: copters[i]!.plates }));
    this.world = { ...w, gear, passengers: folk(shot, level, copters.length) };
    this.rows = this.world.passengers.map(p => p.y);
    this.shot = shot; this.land = new TitleScene(level, T, this.files[shot.map]); this.t = 0;
  }

  draw(g: CanvasRenderingContext2D, sprites: SpriteRenderer | null, { shot, t: now, leaving, end, prize, hint }: Showing) {
    const fresh = this.shot !== shot, t = !this.still ? now : shot.home ? LANDS + 2 : shot.time * STILL_AT;
    if (fresh) this.open(shot);
    if (fresh && this.still) for (let i = 0; i < 10; i++) sprites?.update(this.place(shot, t), [], 0.1); // until the copter has turned
    const w = this.place(shot, t), view = viewAt(shot, t), dt = this.still ? 0 : Math.max(0, t - this.t), down = w.copters.some(c => c.ground);
    const cheer = down && (this.still ? fresh : Math.floor(t * 1.2) > Math.floor(this.t * 1.2)); // the pilots', again and again
    this.t = t;
    g.imageSmoothingEnabled = false;
    if (sprites) sprites.panels = false;
    this.land.layers(g, w.level, view, t, dt, () => {
      sprites?.update(w, cheer ? [{ type: 'levelClear' }] : [], dt);
      // the cheering half of the crowd thinks a note, by turns; the clouds are placed clear of faces and of each other (only those in sight, or their clouds would line the edges)
      if (sprites) sprites.thinks = p => p.x > view.x && p.x < view.x + view.w && p.y > view.y + 40 && p.y < view.y + view.h + 40 && greeting(p.id, t, down).bow === null && !CODE_BOW.includes(castOf(p)) && (p.id + Math.floor(t)) % 2 === 1;
      sprites?.draw(g, w, view);
      if (sprites) sprites.thinks = null;
    });
    const light = g.createLinearGradient(0, 0, 0, H); // the last of the day
    light.addColorStop(0, 'rgba(70, 30, 90, 0.30)'); light.addColorStop(0.55, 'rgba(255, 130, 60, 0.14)'); light.addColorStop(1, 'rgba(90, 30, 60, 0.22)');
    g.fillStyle = light; g.fillRect(0, 0, W, H);
    if (sprites?.marked) sprites.drawFlags(g);
    if (end) {
      drawKept(g, 'The end', SKY_X, 60, 9, STONE);
      if (prize) drawKept(g, prize, SKY_X, 146, 3, GOLD);
    }
    const dark = this.still ? 0 : 1 - Math.min(1, t / FADE, leaving / FADE);
    if (dark > 0) { g.fillStyle = `rgba(17, 13, 24, ${dark})`; g.fillRect(0, 0, W, H); }
    drawKept(g, hint, W - 16 - textWidth(hint, 2), H - 26, 2, PLAIN, 'left');
  }

  /** The world as it is after `t` s of the shot. */
  private place(shot: Shot, t: number): World {
    const w = this.world, n = w.copters.length;
    w.t = t;
    w.copters.forEach((c, i) => Object.assign(c, flownAt(shot, i, n, t)));
    const down = w.copters.some(c => c.ground);
    w.passengers.forEach((p, i) => { const { bow, up } = greeting(p.id, t, down); p.y = this.rows[i]! - up; p.back = T.walk.thanks - (bow ?? 99); });
    return w;
  }
}
