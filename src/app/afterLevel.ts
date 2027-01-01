import { LEVEL_CODES } from '../level/codes';
import type { CareerStore } from './career';
import type { Ending } from './ending';
import { fitted, tuningOf, usedUp, type Purse } from '../core/upgrades';
import { isFailed } from '../core/goal';
import { fareCount } from '../core/passengers';
import { pilotStats } from '../core/stats';
import type { World } from '../core/world';
import type { Session } from '../net/session';
import { drawFailed, FAILED_ITEMS, failedLines } from './failed';
import { Layer } from './layer';
import { keyAction, type Key } from './menu';
import { itemAt } from './pause';
import type { PurseStore } from './purse';
import { shopSound } from './cues';
import type { Sound } from './soundData';
import { COUNT_UP, drawResults, flightRows, RESULT_TILES } from './results';
import { using, within } from './using';
import { asked, missing, MOUSE, stepShared, stoneKey, whoPressed, type Crew, type Shared } from './seats';
import type { SpriteRenderer } from './spriteRender';
import { describeShop, openFor, SHOP_WAIT, shopHit, shopKey, stepShop, type Shop, type ShopAction } from './workshop';
import { WorkshopScene } from './workshopScene';

/** Seconds a screen that comes up in mid-flight ignores keys: Enter also works the stone, and may still be on its way. */
export const DEAF = 0.5;
/** How to leave while waiting for the other pilot. */
export const leaveWords = (sure: boolean) => using.touch ? (sure ? 'Leave? Tap again' : 'Tap here: leave') : sure ? 'Leave? Esc again' : 'Esc: leave';
/** Where that is on the failed screen, for a finger. */
const FAILED_WAIT = { x: 184, y: 250, w: 592, h: 90 };
/** The most such a wait can grow to where a choice costs nothing yet, for somebody who presses all the time. */
export const DEAF_MOST = 2;
/** A screen's first moment, longer for a pilot still tapping their flying keys: each early press starts it again, up to `most`. */
export class Deaf {
  private since = 0;
  private quiet = 0;
  constructor(private most = DEAF_MOST) {}
  open(t: number) { this.since = this.quiet = t; }
  /** Does a press at `t` come too early? `again`: it starts the wait again. */
  early(t: number, again = true): boolean {
    if (t - this.quiet >= DEAF || t - this.since >= this.most) return false;
    if (again) this.quiet = t;
    return true;
  }
}

/** What the last level leads to: `careers`: the pilots' here, in the order of their purses; `open`: starts the ending (ending.ts); `cleared`: keeps how far they are. */
export interface Finale { careers: readonly CareerStore[]; open: () => Ending; cleared?: (level: number) => void }

/**
 * After a cleared level: the pay goes into the purse, then the results, the workshop, and on to the next level.
 * After a failed one: no pay, and try again or leave.
 */
export class AfterLevel {
  /** The cleared world these screens are about. */
  private cleared: World | null = null;
  /** Levels paid out this session: each pays once, whatever the host's browser sends. */
  private paid = new Set<number>();
  private t = 0;
  /** null while the results show. */
  private shop: Shop | null = null;
  private ready = false;
  /** Leaving was asked for once: asking again leaves. */
  private sure = false;
  /** Of the failed screen, and of the workshop: no end there, a stray Enter spends nuggets. */
  private deaf = new Deaf();
  private shopDeaf = new Deaf(Infinity);
  /** The failed screen's item. */
  private cursor = 0;
  /** Which of two pilots here has asked for the item under the cursor, and whose turn in the workshop it is. */
  private by: Shared['by'] = null;
  private get choice(): Shared { return { cursor: this.cursor, by: this.by }; }
  private turn: 0 | 1 = 0;
  private scene = new WorkshopScene();

  /** `say`: tells a screen reader; `quit`: back to the title; `crew`: two pilots here, with the second one's purse; `play`: makes a sound. */
  constructor(private session: Session, private purse: PurseStore, private levels: number, private say: (text: string) => void, private quit: () => void, private crew?: Crew & { purse: PurseStore }, private play: (sound: Sound) => void = () => {}, private finale?: Finale) {}

  /** Once the last level's results have been seen, it has the screen and the keys. */
  ending: Ending | null = null;

  /** The last picture of the game, kept behind the results. */
  private behind = new Layer();
  private kept: World | null = null;

  /** True once these screens draw everything themselves, so the game behind them need not be drawn. */
  get covers() { return !!this.ending || (this.on && this.kept === this.session.world); }

  /** True while this screen, not the flight, has the keys. */
  get on() { return !!this.ending || this.session.world.done; }

  update(dt: number) {
    const w = this.session.world;
    if (this.ending) return this.ending.update(dt);
    if (!w.done) return;
    if (this.cleared !== w) {
      this.cleared = w; this.t = 0; this.deaf.open(0); this.shop = null; this.ready = false; this.sure = false; this.cursor = 0; this.by = null; this.turn = 0;
      if (isFailed(w)) this.say(`Level failed. ${failedLines(w).join(' ')} ${this.item()}`); else this.pay();
    }
    if (!this.shop && !isFailed(w) && this.t < COUNT_UP && Math.floor((this.t + dt) * 10) > Math.floor(this.t * 10)) this.play('count-tick');
    this.t += dt;
  }

  private pay() {
    const again = this.paid.has(this.session.levelIndex);
    const pay = (purse: PurseStore, id: number, career = this.finale?.careers[0]) => {
      const p = purse.get(), earned = again ? 0 : this.earned(id);
      if (!again) { // paid already: what is in the purse now was bought since
        purse.set({ ...usedUp(p, this.session.world.gear[id]), nuggets: p.nuggets + earned });
        career?.add(this.session.world.stats, id, earned, this.session.levelIndex + 1, this.last);
      }
      return `earned ${earned} nuggets and have ${purse.get().nuggets}`;
    };
    this.paid.add(this.session.levelIndex);
    if (!again) this.finale?.cleared?.(this.session.levelIndex);
    const { crew } = this, own = pay(this.purse, this.session.ownId);
    this.say(crew ? `Level cleared. Pilot 1, you ${own}. Pilot 2, you ${pay(crew.purse, 1, this.finale?.careers[1])}. ${this.foot(crew)}` : `Level cleared. You ${own}. Enter to continue, Escape to leave.`);
  }

  /** This level's nuggets. In co-op the number comes from the host's browser: never more than the level could pay. */
  private earned(id: number) {
    const w = this.session.world, F = tuningOf(w, id).fare, most = 2 * w.level.fares.length * (F.start / F.nugget + F.tip);
    const n = pilotStats(w.stats, id).nuggets + (w.baskets?.found[id] ?? 0); // with what baskets held, at most two of them
    return Number.isInteger(n) ? Math.min(most + 2 * w.T.basket.nuggets[1], Math.max(0, n)) : 0;
  }

  private item() { return `${FAILED_ITEMS[this.cursor]}, ${this.cursor + 1} of ${FAILED_ITEMS.length}. Up and Down to move, Enter to choose.`; }

  /** Leaves at the second asking; a stray key must not lose the pilot's place. `again`: what to press. */
  private leave(again: string) {
    if (this.sure || this.session.stranded) return this.quit();
    this.sure = true;
    this.say(`Leave? ${again} again to leave.`);
  }

  /** Carries out the failed screen's item. */
  private choose() {
    if (this.session.stranded) return this.quit();
    if (this.deaf.early(this.t) || this.ready) return;
    if (FAILED_ITEMS[this.cursor] === 'Leave') return this.leave('Enter');
    this.ready = true; this.play('menu-confirm');
    this.say('Trying again once the other pilot is ready. Escape to leave.');
    this.session.ready(fitted(this.purse.get()));
  }

  /** The results' last line for two: item 0 is the workshop, item 1 leaving. */
  private foot(crew: Crew) {
    const seats = crew.seats(), keys = `${stoneKey(seats[0])} and ${stoneKey(seats[1])}`;
    if (this.by !== null) return `${this.cursor ? 'Leave? ' : ''}${missing(this.by, seats)}`;
    return this.cursor ? `Leave? ${keys}   Esc: stay` : `${keys}: ${this.last ? 'fly home' : 'to the workshop'}   Esc: leave`;
  }
  private get last() { return this.session.levelIndex >= this.levels - 1; }

  /** One of two pilots here chooses on the results or the failed screen: what happens takes both. */
  private share(crew: Crew, a: Key, who: number) {
    const failed = isFailed(this.session.world);
    if (failed ? this.deaf.early(this.t) : this.t < DEAF) return;
    if (!failed && this.t < COUNT_UP) { this.t = COUNT_UP; return; }
    const s = stepShared(this.choice, 2, a, who);
    if (s.cursor !== this.cursor || s.by !== this.by || s.pick !== undefined) this.play(s.cursor !== this.cursor ? 'menu-move' : 'menu-confirm');
    this.cursor = s.cursor; this.by = s.by;
    if (s.pick === undefined) return this.say(failed ? `${asked(FAILED_ITEMS, this.choice, crew.seats())[this.cursor]}.` : this.foot(crew));
    if (s.pick === 1) return this.quit();
    if (failed) this.fly(); else this.leaveResults();
  }

  /** On to the next level, or the failed one again, with what each has bought. */
  private fly() {
    this.ready = true;
    this.session.ready(fitted(this.purse.get()), this.crew && fitted(this.crew.purse.get()));
  }

  private pairKey(crew: Crew, code: string) {
    const who = whoPressed(crew.seats(), code), a = keyAction(code), failed = isFailed(this.session.world);
    if (this.shop) { const s = shopKey(code); if (s && (who < 0 || who === this.turn)) this.act(s); return; } // the other one waits their turn
    if (failed && a && this.deaf.early(this.t)) return;
    if (a === 'back') { if (!failed || this.cursor === 0) this.share(crew, 'down', -1); }
    else if (a === 'ok' || (failed && (a === 'up' || a === 'down')) || (!failed && this.t < COUNT_UP)) this.share(crew, a ?? 'left', who);
  }

  key(code: string) {
    if (this.ending) return this.ending.key(code);
    if (this.crew) return this.pairKey(this.crew, code);
    const a = keyAction(code), failed = isFailed(this.session.world);
    // Esc asks to leave; on the failed screen it goes to Leave, in the open workshop to Next level or out of the supplies, and a count-up is skipped first
    if (a === 'back' && (this.session.stranded || (this.shop || failed ? this.ready : this.t >= COUNT_UP))) return this.leave('Escape');
    if (failed) {
      if (a && !this.session.stranded && this.deaf.early(this.t)) return;
      if (a === 'ok') this.choose();
      else if (a === 'back') this.move(1);
      else if ((a === 'up' || a === 'down') && !this.ready) this.move(1 - this.cursor);
      return;
    }
    if (this.shop) { const s = shopKey(code); if (s) this.act(s); return; }
    if (this.t < COUNT_UP) this.t = COUNT_UP;
    else if (a === 'ok') this.leaveResults();
  }

  /** The failed screen's cursor to item `i`. */
  private move(i: number) {
    if (i === this.cursor) return;
    this.cursor = i; this.sure = false; this.play('menu-move');
    this.say(this.item());
  }

  click(x: number, y: number) {
    if (this.ending) return this.ending.click();
    // a finger has no Esc: it leaves by the words that say so
    if (using.touch && this.ready && !this.session.stranded) { if (within(this.shop ? SHOP_WAIT : FAILED_WAIT, x, y)) this.leave('Tap'); return; }
    if (this.crew && !this.shop) {
      const i = isFailed(this.session.world) ? itemAt(FAILED_ITEMS, x, y) : this.cursor;
      if (i !== null && i !== this.cursor) this.share(this.crew, 'down', MOUSE);
      if (i !== null) this.share(this.crew, 'ok', MOUSE);
      return;
    }
    if (isFailed(this.session.world)) {
      const i = this.session.stranded ? 0 : itemAt(FAILED_ITEMS, x, y);
      if (i !== null && !this.ready) this.move(i);
      if (i !== null) this.choose();
      return;
    }
    if (this.shop && this.session.stranded) this.quit(); // the only thing left to do
    else if (this.shop) { const a = shopHit(x, y, this.shop, this.customer.get().gear); if (a) this.act(a); }
    else if (this.t < COUNT_UP) this.t = COUNT_UP;
    else if (using.touch && within(RESULT_TILES.leave, x, y)) this.leave('Tap');
    else if (!using.touch || within(RESULT_TILES.on, x, y)) this.leaveResults();
  }

  private leaveResults() {
    if (this.last && !this.finale) return this.quit();
    this.play('menu-confirm');
    if (this.last) { this.ending = this.finale!.open(); return; }
    this.openShop(0);
  }

  /** The purse of whoever is in the workshop: of two pilots here, each in turn. */
  private get customer() { return this.crew && this.turn ? this.crew.purse : this.purse; }
  private openShop(turn: 0 | 1) {
    this.turn = turn; this.shop = openFor(this.customer.get()); this.shopDeaf.open(this.t); this.sure = false;
    this.say(`${this.crew ? `${this.crew.names[turn]}: ` : ''}Workshop. ${this.shelf(this.shop, this.customer.get())}`);
  }
  /** What a screen reader hears of the workshop, with the customer's own stone key. */
  private shelf(shop: Shop, purse: Purse) { const text = describeShop(shop, purse); return this.crew ? text.replaceAll('Enter', stoneKey(this.crew.seats()[this.turn])) : text; }

  private act(a: ShopAction) {
    if (this.session.stranded) { if (a === 'ok') this.quit(); return; }
    if (this.ready) return;
    if (this.shopDeaf.early(this.t, a === 'ok')) return; // the Enter that opened it, pressed again and again, must not buy or fly on
    const purse = this.customer, before = purse.get(), s = stepShop(this.shop!, a, before);
    this.shop = s.shop; this.play(shopSound(before, s));
    if (s.purse !== before) { purse.set(s.purse); if (!this.turn) this.session.gear = fitted(s.purse); }
    if (!s.leave) return this.say(this.shelf(s.shop, s.purse));
    if (this.crew) return this.turn ? this.fly() : this.openShop(1);
    this.ready = true;
    this.say('On to the next level once the other pilot is ready. Escape to leave.');
    this.session.ready(fitted(s.purse));
  }

  draw(g: CanvasRenderingContext2D, sprites: SpriteRenderer | null) {
    if (this.ending) return this.ending.draw(g, sprites);
    const s = this.session, w = s.world, purse = this.customer.get(), { crew } = this;
    if (this.shop) {
      const view = s.stranded ? { lines: ['The host has left', `${using.touch ? 'Tap' : 'Enter'}: title`], leave: null } : this.ready ? { lines: ['Waiting for', 'the other pilot'], leave: leaveWords(this.sure) } : null;
      this.scene.draw(g, { shop: this.shop, purse, wait: view, ...(crew ? { pair: { turn: this.turn, name: crew.names[this.turn], ok: stoneKey(crew.seats()[this.turn]), ...(this.turn ? {} : { next: crew.names[1] }) } } : {}) }, w, crew ? this.turn : s.ownId, sprites, this.t);
      return;
    }
    const wait = s.stranded ? `The host has left.\n${using.touch ? 'Tap' : 'Enter'}: title` : this.ready ? `Waiting for\nthe other pilot...\n${leaveWords(this.sure)}` : null;
    if (!this.covers) { this.kept = w; this.behind = new Layer(); }
    this.behind.keep(g);
    if (isFailed(w)) { drawFailed(g, w, LEVEL_CODES[s.levelIndex]!, this.cursor, this.sure, wait, crew && asked(FAILED_ITEMS, this.choice, crew.seats())); return; }
    drawResults(g, { levelNo: s.levelIndex + 1, name: w.level.name, stats: w.stats, found: w.baskets?.found, ownId: s.ownId, fares: fareCount(w), T: w.T, purse: purse.nuggets, nextCode: LEVEL_CODES[s.levelIndex + 1] ?? null, sure: this.sure, flying: flightRows(w.level), ...(crew ? { pair: { names: crew.names, purses: [purse.nuggets, crew.purse.get().nuggets] as const, foot: this.foot(crew) } } : {}) }, this.t);
  }
}
