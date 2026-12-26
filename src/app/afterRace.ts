import { placeOf, standings } from '../core/race';
import type { World } from '../core/world';
import type { Session } from '../net/session';
import { Deaf, leaveWords } from './afterLevel';
import { Layer } from './layer';
import { keyAction, type Key } from './menu';
import { GOLD } from './nuggets';
import { drawItems, itemAt, sureText } from './pause';
import { using, within } from './using';
import { drawText, PLAIN, STONE, textWidth, type TextStyle } from './pixelFont';
import { lateNote, ordinal, raceTime } from './raceHud';
import type { TimesStore } from './raceTimes';
import { asked, MOUSE, stepShared, whoPressed, type Crew, type Shared } from './seats';

/** After a race: who came in when, the best time here, and a rematch or the title. */

const ITEMS = ['Race again', 'Leave'] as const;
/** Where the waiting line is, for a finger. */
const WAIT = { x: 184, y: 240, w: 592, h: 90 };
const W = 960, H = 540, DIM: TextStyle = { fill: '#b8a8c8', outline: '#241a1c' };

/** `names`: of two racers on one computer. */
export const raceRows = (w: World, me: number, names?: Crew['names']) => standings(w).map(c => ({
  place: ordinal(placeOf(w, c)), who: names ? `${c.id + 1} ${names[c.id]}` : c.id === me ? 'You' : 'Friend', time: c.finish > 0 ? raceTime(c.finish) + (lateNote(w, c.id) && ` (${lateNote(w, c.id)})`) : 'not finished', crashes: c.crashes, own: c.id === me,
}));

/** What the race came to, for the pilot looking, or for two here. */
export const raceTitle = (rows: ReturnType<typeof raceRows>, names?: Crew['names']) =>
  rows.length < 2 ? 'Finished!' : rows[0]!.place === rows[1]!.place ? 'Draw' : names ? `${rows[0]!.who.slice(2)} wins!` : rows[0]!.own ? 'You win!' : 'Race over';

export class AfterRace {
  private shown: World | null = null;
  private timed: World | null = null;
  private record = false;
  private t = 0;
  private deaf = new Deaf();
  private cursor = 0;
  /** Which of two pilots here has asked for the item under the cursor. */
  private by: Shared['by'] = null;
  private get choice(): Shared { return { cursor: this.cursor, by: this.by }; }
  private ready = false;
  /** Leaving was asked for once: asking again leaves. */
  private sure = false;
  private behind = new Layer();
  private panel = new Layer();
  private kept: World | null = null;

  /** `course`: its name in the times; `say`: tells a screen reader; `quit`: back to the title; `crew`: two pilots here, who race again or leave only together. */
  constructor(private session: Session, private times: TimesStore, private course: string, private say: (text: string) => void, private quit: () => void, private crew?: Crew) {}

  get on() { return this.session.world.done; }
  get covers() { return this.on && this.kept === this.session.world; }

  update(dt: number) {
    const w = this.session.world, time = this.session.ownTime;
    if (time > 0 && this.timed !== w) { this.timed = w; this.record = this.times.offer(this.course, time); }
    if (!w.done) return;
    if (this.shown !== w) {
      this.shown = w; this.t = 0; this.deaf.open(0); this.cursor = 0; this.ready = false; this.sure = false; this.by = null;
      if (this.timed !== w) this.record = false;
      const rows = raceRows(w, this.session.ownId, this.crew?.names);
      this.say(`${raceTitle(rows, this.crew?.names).replace('!', '')}. ${rows.map(r => `${r.place} ${r.who}, ${r.time}`).join('. ')}. ${this.best()} ${this.item()}`);
    }
    this.t += dt;
  }

  private best() { const t = this.times.best(this.course); return t === null ? 'No time here yet.' : `${this.record ? 'New best' : 'Best here'}: ${raceTime(t)}.`; }
  private item() { return `${ITEMS[this.cursor]}, ${this.cursor + 1} of ${ITEMS.length}. Up and Down to move, Enter to choose.`; }

  /** Leaves at the second asking, as after a level. `again`: what to press. */
  private leave(again: string) {
    if (this.sure || this.session.stranded) return this.quit();
    this.sure = true;
    this.say(`Leave? ${again} again to leave.`);
  }

  private choose() {
    if (this.session.stranded) return this.quit();
    if (this.deaf.early(this.t) || this.ready) return;
    if (ITEMS[this.cursor] === 'Leave') return this.leave('Enter');
    this.ready = true;
    this.say('Racing again once the other pilot is ready. Escape to leave.');
    this.session.ready({});
  }

  /** One of two pilots here chooses: what happens takes both. */
  private share(a: Key, who: number) {
    if (this.deaf.early(this.t)) return;
    const s = stepShared(this.choice, ITEMS.length, a, who);
    this.cursor = s.cursor; this.by = s.by;
    if (s.pick === undefined) return this.say(`${this.labels()[this.cursor]}.`);
    if (ITEMS[s.pick] === 'Leave') this.quit(); else this.session.ready({}, {});
  }
  private labels() { return this.crew ? asked(ITEMS, this.choice, this.crew.seats()) : [ITEMS[0], this.sure ? sureText() : ITEMS[1]]; }

  key(code: string) {
    const a = keyAction(code);
    if (this.crew) { if (a === 'back') { if (this.cursor !== 1) this.share('down', -1); } else if (a) this.share(a, whoPressed(this.crew.seats(), code)); return; }
    if (a && !this.session.stranded && this.deaf.early(this.t)) return;
    if (a === 'ok') this.choose();
    else if (a === 'back' && (this.ready || this.session.stranded)) this.leave('Escape');
    else if (a === 'back') this.move(1);
    else if ((a === 'up' || a === 'down') && !this.ready) this.move(1 - this.cursor);
  }

  private move(i: number) {
    if (i === this.cursor) return;
    this.cursor = i; this.sure = false;
    this.say(this.item());
  }

  click(x: number, y: number) {
    if (using.touch && this.ready && !this.session.stranded) { if (within(WAIT, x, y)) this.leave('Tap'); return; }
    const i = this.session.stranded ? 0 : itemAt(ITEMS, x, y);
    if (i === null) return;
    if (this.crew) { if (i !== this.cursor) this.share('down', MOUSE); return this.share('ok', MOUSE); }
    if (!this.ready) this.move(i);
    this.choose();
  }

  draw(g: CanvasRenderingContext2D) {
    const s = this.session, w = s.world, rows = raceRows(w, s.ownId, this.crew?.names), best = this.best().slice(0, -1);
    if (!this.covers) { this.kept = w; this.behind = new Layer(); }
    this.behind.keep(g);
    const wait = s.stranded ? `The host has left. ${using.touch ? 'Tap' : 'Enter'}: title` : this.ready ? `Waiting for the other pilot... ${leaveWords(this.sure)}` : null;
    this.panel.draw(g, JSON.stringify([w.level.name, rows, best, wait, this.cursor, this.labels(), using.touch]), own => this.paint(own, w.level.name, rows, best, wait));
  }

  private paint(g: CanvasRenderingContext2D, course: string, rows: ReturnType<typeof raceRows>, best: string, wait: string | null) {
    g.fillStyle = 'rgba(16, 10, 24, 0.6)'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#241a1c'; g.fillRect(180, 60, W - 360, 300);
    g.fillStyle = '#3a2c34'; g.fillRect(184, 64, W - 368, 292);
    g.fillStyle = '#4a3840'; g.fillRect(184, 64, W - 368, 4);
    drawText(g, raceTitle(rows, this.crew?.names), W / 2, 80, 5, rows[0]!.own || this.crew ? GOLD : STONE);
    drawText(g, course, W / 2, 126, 2, DIM);
    rows.forEach((r, i) => {
      const y = 152 + i * 26, st = (this.crew ? i === 0 : r.own) ? GOLD : PLAIN, crashes = `${r.crashes} crash${r.crashes === 1 ? '' : 'es'}`;
      if (rows.length > 1) drawText(g, r.place, 210, y, 2, st, 'left');
      drawText(g, r.who, 280, y, 2, st, 'left');
      drawText(g, r.time, 420, y, 2, st, 'left');
      drawText(g, crashes, 750 - textWidth(crashes, 2), y, 2, DIM, 'left');
    });
    const helped = this.session.world.late ? 'A time with added seconds is no best time' : '';
    drawText(g, best, W / 2, helped ? 204 : 212, 2, this.record ? GOLD : PLAIN);
    drawText(g, helped, W / 2, 224, 2, DIM);
    if (wait) drawText(g, wait, W / 2, 270, 2, STONE); else drawItems(g, this.labels(), this.cursor);
  }
}
