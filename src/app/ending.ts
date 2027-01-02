import type { Level } from '../core/level';
import type { World } from '../core/world';
import { Deaf } from './afterLevel';
import { fmtTime } from './cards';
import { CAREER_KEYS, sinceWords, titleOf, type Career, type CareerStore } from './career';
import { Credits, creditWords } from './credits';
import { EndingScene } from './endingScene';
import type { State } from './files';
import { LANDS, shotsOf, THE_END, type Shot } from './flightHome';
import { Layer } from './layer';
import { keyAction } from './menu';
import { TITLE_TRACK } from './music';
import { drawEnd, drawParty, PARTY_WORDS } from './party';
import { drawKept, drawText, PLAIN, STONE, textWidth } from './pixelFont';
import type { Sound } from './soundData';
import type { SpriteRenderer } from './spriteRender';
import { DIM, GOLD } from './titleScene';
import { using } from './using';

/** After the last level's results: the flight home, the party, each pilot's totals, the credits, and back to the title. */

const W = 960, H = 540;
/** Seconds a shot waits for the next one's pictures before it is left out. */
export const WAIT = 6;
export const PRIZE = 'The golden copter is yours!';
/** The totals as they are read. */
const LABELS: Record<typeof CAREER_KEYS[number], string> = {
  delivered: 'Passengers delivered', rescued: 'Rescued from the water', drowned: 'Drowned', fell: 'Fell', perfectLandings: 'Perfect landings', crashes: 'Crashes', fruit: 'Fruit eaten', nuggets: 'Nuggets earned', time: 'Time in the air',
};
const long = (s: number) => s < 3600 ? fmtTime(s) : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`;
export const totalRows = (cs: readonly Career[]) => CAREER_KEYS.map(k => ({ label: LABELS[k], values: cs.map(c => k === 'time' ? long(c[k]) : String(Math.round(c[k]))) }));

export interface Flyer { id: number; name: string; career: CareerStore; /** They had no golden copter before this level. */ won: boolean }
export interface EndingParts {
  /** The last level's world. */
  flown: World; levels: readonly Level[]; files: readonly string[];
  /** The pilots on this computer. */
  flyers: readonly Flyer[];
  /** How far a map's pictures are. */
  here: (map: number) => State;
  /** The party's picture, once it is here. */
  party: () => CanvasImageSource | null;
  /** No motion, please. */
  still: boolean;
  say: (text: string) => void; play: (sound: Sound) => void; quit: () => void;
}

export class Ending {
  part: 'home' | 'party' | 'totals' | 'credits' = 'home';
  private t = 0;
  private deaf = new Deaf();
  /** Since the ending began, for `deaf`. */
  private clock = 0;
  private shots: Shot[];
  private down = false;
  private ended = false;
  /** What was on screen when the totals came, at which time of it: that picture stays behind the rest. */
  private left: { part: 'home' | 'party'; t: number } | null = null;
  private scene: EndingScene;
  private behind = new Layer();
  private table = new Layer();
  private credits = new Credits();

  constructor(private p: EndingParts) {
    this.shots = shotsOf(p.levels);
    this.scene = new EndingScene(p.flown, p.levels, p.files, p.still);
    this.deaf.open(0);
    p.say(`Flying home at sunset. The passengers cheer from their ledges. ${this.on}`);
    if (!this.shots.length) this.go('totals');
  }

  readonly track = TITLE_TRACK;
  /** The map on screen and the one to have ready after it: their pictures are loaded, and no others. Null where none is shown. */
  get maps(): readonly [number, number | null] | null { return this.shots[0] ? [this.shots[0].map, this.shots[1]?.map ?? null] : null; }
  private get on() { return `Enter to go on.`; }
  private hint(what: string) { return `${using.touch ? 'Tap' : 'Enter'}: ${what}`; }
  private get prize() { return this.p.flyers.some(f => f.won) ? PRIZE : ''; }

  update(dt: number) {
    this.t += dt; this.clock += dt;
    if (this.part !== 'home') return;
    const [now, next] = this.shots;
    if (!now!.home) {
      if (this.t < now!.time) return;
      if (!next) return this.go(this.p.party() ? 'party' : 'totals'); // home's own pictures did not come
      const { ready, failed } = this.p.here(next.map);
      if (ready) { this.shots.shift(); this.t = 0; } else if (failed || this.t > now!.time + WAIT) { this.shots.splice(1, 1); this.t = now!.time; }
      return;
    }
    if (!this.down && (this.p.still || this.t >= LANDS)) { this.down = true; this.p.play('level-clear'); }
    const party = this.p.party();
    if (!this.ended && party) { if (this.t >= THE_END) this.go('party'); }
    else if (!this.ended && (this.p.still || this.t >= THE_END)) {
      this.ended = true; this.p.say(`Home again, and everybody cheers. The end. ${this.prize} ${this.on}`);
    }
  }

  private go(part: 'party' | 'totals' | 'credits') {
    if (this.part === 'home' || this.part === 'party') this.left = { part: this.part, t: this.t };
    this.part = part; this.t = 0; this.deaf.open(this.clock);
    this.p.say(part === 'party' ? `${this.down ? 'Home again, and everybody cheers. ' : ''}${PARTY_WORDS} The end. ${this.prize} ${this.on}` : part === 'credits' ? `${creditWords()} Enter to go to the title.`
      : this.p.flyers.map(({ name, career }) => { const c = career.get(); return `${name}, ${titleOf(c)} ${totalRows([c]).map(r => `${r.label}: ${r.values[0]}`).join('. ')}. ${sinceWords(c)}.`; }).join(' ') + ` ${this.on}`);
  }
  /** Any choosing key, or a tap: on to the next part. */
  private next() {
    if (this.deaf.early(this.clock)) return;
    this.p.play('menu-confirm');
    if (this.part === 'credits') this.p.quit(); else this.go(this.part === 'totals' ? 'credits' : this.part === 'home' && !this.ended && this.p.party() ? 'party' : 'totals');
  }
  key(code: string) { const a = keyAction(code); if (a === 'ok' || a === 'back') this.next(); }
  click() { this.next(); }

  draw(g: CanvasRenderingContext2D, sprites: SpriteRenderer | null) {
    const { flyers, still } = this.p, party = this.p.party();
    if (sprites && this.down) sprites.gold = new Set(flyers.filter(f => f.career.golden).map(f => f.id)); // it turns golden as it lands
    if (this.part === 'home') {
      const [shot, next] = this.shots, last = shot!.home || (next && !this.p.here(next.map).ready);
      return this.scene.draw(g, sprites, { shot: shot!, t: this.t, leaving: shot!.home && party && !this.ended ? THE_END - this.t : last ? Infinity : shot!.time - this.t, end: this.ended, prize: this.prize, hint: this.hint(this.ended ? 'go on' : 'skip') });
    }
    if (this.part === 'party') return drawEnd(g, party!, this.t, still, this.prize, this.hint('go on'));
    if (this.left?.part === 'party') drawParty(g, party!, still ? null : this.left.t);
    else if (this.left && this.shots[0]) this.scene.draw(g, sprites, { shot: this.shots[0], t: this.left.t, leaving: Infinity, end: false, prize: '', hint: '' });
    this.left = null;
    this.behind.keep(g);
    g.fillStyle = 'rgba(17, 13, 24, 0.8)'; g.fillRect(0, 0, W, H);
    if (this.part === 'credits') {
      this.credits.draw(g, sprites?.set ?? null, this.t, still);
      const hint = this.hint('title');
      return drawKept(g, hint, W - 16 - textWidth(hint, 2), H - 20, 2, DIM, 'left');
    }
    this.table.draw(g, String(using.touch), own => this.totals(own));
  }

  private totals(g: CanvasRenderingContext2D) {
    const { flyers } = this.p, cs = flyers.map(f => f.career.get()), two = cs.length > 1, x = 80, right = 880, col = (i: number) => right - (cs.length - 1 - i) * 260;
    g.fillStyle = '#241a1c'; g.fillRect(50, 12, W - 100, H - 24);
    g.fillStyle = '#3a2c34'; g.fillRect(54, 16, W - 108, H - 32);
    g.fillStyle = '#4a3840'; g.fillRect(54, 16, W - 108, 4);
    const ends = (text: string, at: number, y: number, px: number, st = PLAIN) => drawText(g, text, at - textWidth(text, px), y, px, st, 'left');
    if (two) {
      drawText(g, 'Your flying days', x, 40, 3, STONE, 'left');
      flyers.forEach((f, i) => { ends(f.name, col(i), 34, 3); ends(titleOf(cs[i]!), col(i), 66, 2, GOLD); });
    } else { drawText(g, `${flyers[0]!.name}'s flying days`, W / 2, 34, 3, STONE); drawText(g, titleOf(cs[0]!), W / 2, 66, 4, GOLD); }
    totalRows(cs).forEach(({ label, values }, j) => {
      const y = 116 + j * 35;
      if (j % 2 === 0) { g.fillStyle = '#44343c'; g.fillRect(x - 12, y - 7, right - x + 24, 35); }
      drawText(g, label, x, y, 3, DIM, 'left');
      values.forEach((v, i) => ends(v, col(i), y, 3, label === LABELS.nuggets ? GOLD : PLAIN));
    });
    [...new Set(cs.map((c, i) => `${two ? `${flyers[i]!.name}: ` : ''}${sinceWords(c)}`))].forEach((l, i) => drawText(g, l, W / 2, 440 + i * 20, 2, PLAIN));
    drawText(g, this.hint('go on'), W / 2, 496, 2, DIM);
  }
}
