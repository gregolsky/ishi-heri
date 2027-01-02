import { eat, IDLE, newCopter, type Copter, type PilotInput } from '../core/copter';
import type { GameEvent } from '../core/events';
import { rulesOf } from '../core/game';
import { isFailed, tally } from '../core/goal';
import type { Level } from '../core/level';
import { apart, pairSystems } from '../core/pair';
import { shove } from '../core/ptero';
import { believed, COUNTDOWN, raceClock } from '../core/race';
import { setAside } from '../core/stats';
import type { Tuning } from '../core/tuning';
import { lasting, suppliesOf, teamTuning, tuningOf, withSupplies, type Gear } from '../core/upgrades';
import { copterById, newWorld, startOf, stepWorld, type System, type World } from '../core/world';
import { planBaskets, type DropSpot } from '../core/baskets';
import { flightOf, fromWire, gearOf, isGuestEvent, MAX_EVENTS, PROTOCOL, sharedOf, snapshotOf, wireGear, type GuestEvent, type Snapshot } from './protocol';
import type { Transport } from './transport';

/** What the game loop drives: one tick with the local pilot's input. Solo, host and guest all look the same to it. */
export interface Session {
  readonly world: World;
  readonly ownId: number;
  /** The copters flown on this computer: more than one when two pilots share it. */
  readonly crew: readonly number[];
  readonly levelIndex: number;
  /** Seconds left of the level's title card; the world waits while it shows. */
  readonly intro: number;
  /** Is this card the journey map? Then it lasts NET.mapCard. The guest knows by the host's `intro`, longer than a title card's. */
  readonly mapped: boolean;
  /** The map's picture is here: a level's first card becomes the map, unless it is running already (a retry and a race keep the title card; the host decides for both). */
  showMap(): void;
  /** `mate`: the second pilot's input, when two share this computer. */
  tick(input: PilotInput, mate?: PilotInput): void;
  /** Are this side's pictures of the level here? main.ts keeps it up to date; without them nothing here moves. */
  loaded: boolean;
  /** The title card has been held a while for the other pilot's pictures. */
  readonly waiting: boolean;
  /** Any key ends the title card (the host's: in co-op the host's card drives both). */
  skipIntro(): void;
  /** This pilot's upgrades; the workshop keeps them up to date, so a guest who reconnects still has what they bought. */
  gear: Gear;
  /** Done in the workshop after a cleared level, or ready to try a failed one again: fly on with these upgrades, once the other pilot (if any) is ready too. */
  ready(gear: Gear, mateGear?: Gear): void;
  /** The second pilot's upgrades, when two share this computer. */
  readonly mateGear?: Gear;
  /** The other side has gone for good, so nothing will start the next level (a guest whose host left). */
  readonly stranded: boolean;
  /** The other side is connected but has gone quiet: a tab in the background, or a line about to drop. */
  readonly away: boolean;
  /** Someone with another version of the game is in the room; they cannot play together. */
  readonly otherVersion: boolean;
  /** Played without a room: the game may pause and the level restart. */
  readonly solo: boolean;
  /** This pilot's race time by the gates counted here, 0 until the finish: the only one worth keeping as a best. */
  readonly ownTime: number;
  /** Starts the level again (solo only). */
  restart(): void;
}

export const NET = {
  /** Host sends a snapshot every this many ticks (20 a second). */
  snapEvery: 3,
  /** Guest sends its flight every this many ticks (30 a second). */
  flightEvery: 2,
  /** Seconds the level's title card shows before play starts. */
  titleCard: 1.8,
  /** The same for the journey map, which a level's first try shows instead. */
  mapCard: 3.5,
  /** Seconds of silence before a guest says hello again, before the other side counts as away, and before a host flies on alone. */
  knock: 1, away: 3, giveUp: 30,
  /** Seconds the title card is held at most for a guest whose pictures are still on their way, and before the host is told so. */
  hold: 30, tellHold: 2,
  /** Seconds a racing guest's clock may be behind the host's before it catches up (its tab slept). Less is only the line. */
  clockSlack: 0.5,
  /** Seconds a guest's clock may be ahead of a host still counting down; more, and the host's tab slept. */
  headStart: 1,
};

/** The upgrades that count on this map: none in a race. */
const allowed = (level: Level, gear: Gear): Gear => level.race ? {} : gear;

export const HOST_ID = 0;
export const GUEST_ID = 1;

/** Events that arrived over the network between ticks; `system` adds them to the next tick, before the rules read them. */
class EventQueue {
  private queue: GameEvent[] = [];
  /** Keeps the newest: a flood between two ticks must not grow without end. */
  push(...events: GameEvent[]) { this.queue = [...this.queue, ...events].slice(-MAX_EVENTS); }
  clear() { this.queue = []; }
  readonly system: System = w => { w.events.push(...this.queue); this.queue = []; };
}

/** How long the other side has said nothing, in seconds of our own play (a tab that sleeps does not count). */
class Silence {
  quiet = 0;
  away = false;
  private steady = 0;
  hear() { this.quiet = 0; }
  reset() { this.quiet = this.steady = 0; this.away = false; }
  tick(dt: number) {
    this.quiet += dt;
    if (this.quiet >= NET.away) this.away = true;
    this.steady = this.quiet < 0.5 ? this.steady + dt : 0;
    if (this.steady >= 1) this.away = false; // not at the first word: a stuttering line must not blink the notice
  }
}

/** Runs the world. Alone it is a solo game; with a transport, a guest can join and fly copter 1. */
export class HostSession implements Session {
  world: World;
  levelIndex: number;
  readonly ownId = HOST_ID;
  readonly crew: readonly number[] = [HOST_ID];
  intro = NET.titleCard;
  mapped = false;
  private retry = false;
  private ticks = 0;
  private guest: string | null = null;
  private guestPilot: string | null = null;
  private guestGear: Gear = {};
  /** The guest's build knows the falling baskets (its hello said so): without them, an older one would refuse their events. */
  private guestBaskets = true;
  /** Who has finished in the workshop. */
  private done = { host: false, guest: false };
  readonly stranded = false;
  otherVersion = false;
  loaded = true;
  /** The guest has this level's pictures; seconds this level has waited for that, whoever the guest was. */
  private guestLoaded = false;
  private held = 0;
  private silence = new Silence();
  /** The last guest's player id: who may come back to the nuggets earned on this level. */
  private guestUser: string | null = null;
  /** The player who has been shown the end of this level, and so has been paid. */
  private paidUser: string | null = null;
  /** The guest's stone key this tick, with its lean (a lean throws), or null. */
  private guestDrop: -1 | 0 | 1 | null = null;
  private fromGuest = new EventQueue();
  private outbox: GameEvent[] = [];

  /** `drops`: where baskets may land on a level (level/drops.ts, given by the app); without it there are none (tests). */
  constructor(private levels: Level[], private pilot: string, private T: Tuning, private net?: Transport, start = 0, public gear: Gear = {}, private mate?: { pilot: string; gear: Gear },
    private drops?: (level: Level) => readonly DropSpot[]) {
    this.levelIndex = start;
    if (mate) { this.crew = [HOST_ID, GUEST_ID]; this.guestPilot = mate.pilot; this.guestGear = mate.gear; }
    this.world = this.freshWorld();
    net?.onMessage((msg, from, user) => {
      if (msg.t === 'otherVersion') { this.otherVersion = true; this.welcome(from); return; } // our number, so they are told too
      if (from === this.guest) this.silence.hear();
      if (msg.t === 'hello' && from !== this.guest && !(msg.back && this.guest !== null)) {
        if (this.guest !== null) this.part(); // the guest reloaded, and the old connection has not timed out yet
        this.join(from, user, msg.pilot, fromWire(msg), msg.baskets === true);
      }
      if (from !== this.guest || !('level' in msg) || msg.level !== this.levelIndex) return;
      const c = copterById(this.world, GUEST_ID);
      if (msg.t === 'flight' && c && this.intro <= 0) { // nobody flies during the card: what comes then is left over from the run before
        // The host's protection after a hit outlasts any older flight report from the guest.
        Object.assign(c, flightOf(msg.c), { hurt: Math.max(c.hurt, msg.c.hurt), ...believed(this.world, c, msg.c) });
        // The guest speaks only for its own copter, whatever number it wrote.
        this.fromGuest.push(...(msg.ev ?? []).map(e => ({ type: e.type, copter: GUEST_ID })));
      }
      if (msg.t === 'drop') this.guestDrop = msg.dir;
      if (msg.t === 'loaded') this.guestLoaded = true;
      if (msg.t === 'ready' && this.world.done) { this.guestGear = fromWire(msg); this.done.guest = true; this.flyOn(); }
    });
    net?.onPeerLeave(peer => { this.otherVersion = false; if (peer === this.guest) this.part(); });
  }

  private freshWorld(): World {
    const pilots = this.guestPilot ? [this.pilot, this.guestPilot] : [this.pilot];
    const w = newWorld(this.levels[this.levelIndex]!, pilots, this.T, [this.gear, this.guestGear]);
    if (this.drops && (this.guest === null || this.guestBaskets)) w.baskets = planBaskets(w, this.drops(w.level));
    return w;
  }

  get away() { return this.silence.away; }
  /** Does the title card stand still: for our own pictures, or the guest's? */
  private get holding() { return !this.loaded || this.forGuest; }
  private get forGuest() { return this.intro > 0 && this.guest !== null && !this.guestLoaded && this.held < NET.hold; }
  get waiting() { return this.loaded && this.forGuest && this.held >= NET.tellHold; }
  get solo() { return !this.net; }
  /** With two here the better one, but never a time helped along by being brought back. */
  get ownTime() {
    const { copters, late } = this.world, times = copters.filter(c => this.crew.includes(c.id) && c.finish > 0 && !late?.[c.id]).map(c => c.finish);
    return times.length ? Math.min(...times) : 0;
  }
  get mateGear() { return this.guestGear; }

  private welcome(peer: string) { this.net!.send({ t: 'welcome', v: PROTOCOL, id: GUEST_ID, level: this.levelIndex }, peer); }

  private join(peer: string, user: string, pilot: string, gear: Gear, baskets: boolean) {
    this.guest = peer; this.guestPilot = pilot; this.guestGear = gear; this.guestLoaded = false; this.guestBaskets = baskets;
    const bw = this.world.baskets;
    if (bw && !baskets) Object.assign(bw, { plan: [], basket: null, pranks: {} }); // an older build knows none: no more on this level, but what was found is still paid
    this.world.gear[GUEST_ID] = allowed(this.world.level, gear);
    this.otherVersion = false; this.silence.reset();
    // the same player coming back keeps what they earned here, unless it was paid out already; anyone else starts from nothing
    if (user !== this.guestUser || (this.world.done && user === this.paidUser)) { setAside(this.world.stats, GUEST_ID); if (bw) { delete bw.found[GUEST_ID]; delete bw.pranks[GUEST_ID]; } }
    const c = newCopter(GUEST_ID, pilot, startOf(this.world.level, GUEST_ID), tuningOf(this.world, GUEST_ID)), left = copterById(this.world, GUEST_ID);
    if (left && user === this.guestUser) Object.assign(c, { passed: left.passed, finish: left.finish, crashes: left.crashes });
    this.guestUser = user;
    this.world.copters = [...this.world.copters.filter(o => o !== left), c];
    if (this.mapped && this.intro > 0) this.intro = NET.mapCard; // from the start for both, or the guest could not tell which card it is
    this.welcome(peer);
  }

  /** The guest left: their copter goes, and their rider walks home. A race result stands, so a copter that has one stays. */
  private part() {
    this.guest = null; this.guestPilot = null; this.silence.reset();
    const { total, need } = tally(this.world), { gear } = this.world;
    // a leaving pilot's feather stays with the host for this level, so it counts once however often they come back
    if (suppliesOf(gear[GUEST_ID] ?? {}).includes('feather')) gear[HOST_ID] = withSupplies(gear[HOST_ID] ?? {}, ['feather']);
    this.world.copters = this.world.copters.filter(c => c.id !== GUEST_ID || (this.world.level.race && (this.world.done || c.finish > 0)));
    // leaving must not fail the level; the feather is counted on top of this (goal.ts)
    this.world.mayLose = Math.max(0, total - need - teamTuning(this.world).spareLoss);
    this.done.guest = false;
    this.flyOn();
  }

  skipIntro() { if (!this.holding) this.intro = 0; }

  showMap() { if (!this.retry && !this.world.level.race && this.intro === NET.titleCard) { this.mapped = true; this.intro = NET.mapCard; } }

  ready(gear: Gear, mateGear?: Gear) { this.gear = gear; if (this.mate && mateGear) this.guestGear = mateGear; this.done.host = true; this.flyOn(); }

  /** The next level, or the failed one again, starts once everyone still here is ready. */
  private flyOn() {
    if (!this.done.host || (this.guest !== null && !this.done.guest)) return;
    if (isFailed(this.world)) this.begin(true); else this.next();
  }

  /** Continue from the workshop: the next level, if the level is cleared and there is one; after a race, the same course again. */
  next(): boolean {
    const { level } = this.world, i = rulesOf(level).next(this.levelIndex), to = this.levels[i];
    if (!this.world.done || isFailed(this.world) || !to || !to.race !== !level.race) return false;
    this.levelIndex = i;
    this.begin(false);
    return true;
  }

  restart() { if (this.solo) this.begin(true); }

  private begin(retry: boolean) {
    this.retry = retry; this.mapped = false;
    this.paidUser = null;
    this.done = { host: false, guest: false }; this.guestLoaded = false; this.held = 0;
    this.fromGuest.clear(); this.outbox = []; this.guestDrop = null; // they belong to the level just left
    this.world = this.freshWorld();
    this.intro = NET.titleCard;
  }

  tick(input: PilotInput, mate: PilotInput = IDLE) {
    if (this.holding) { if (this.forGuest) this.held += this.T.dt; this.share(); return; }
    if (this.intro > 0) { this.intro = Math.max(0, this.intro - this.T.dt); this.share(); return; }
    if (this.mate) return stepWorld(this.world, { [HOST_ID]: input, [GUEST_ID]: mate }, pairSystems(this.world.level));
    if (this.guest !== null) { this.silence.tick(this.T.dt); if (this.silence.quiet >= NET.giveUp) this.part(); } // it may come back: GuestSession knocks
    const g = this.guestDrop;
    const inputs = { [HOST_ID]: input, [GUEST_ID]: { ...IDLE, drop: g !== null, left: g === -1, right: g === 1 } };
    this.guestDrop = null;
    const guest = copterById(this.world, GUEST_ID);
    if (guest) guest.hurt = Math.max(0, guest.hurt - this.T.dt); // the guest's copter is flown elsewhere, so its timer runs here
    stepWorld(this.world, inputs, [this.fromGuest.system, ...rulesOf(this.world.level).host([this.ownId])]);
    this.outbox = [...this.outbox, ...this.world.events].slice(-MAX_EVENTS);
    this.share();
  }

  private share() {
    if (this.net && this.guest && ++this.ticks % NET.snapEvery === 0) {
      const events = this.guestBaskets ? this.outbox : this.outbox.filter(e => e.type !== 'basketCaught');
      const { baskets, ...world } = this.world;
      this.net.send({ t: 'snap', s: snapshotOf(this.guestBaskets && baskets ? this.world : world, this.levelIndex, this.intro, events) }, this.guest);
      this.outbox = [];
      if (this.world.done) this.paidUser = this.guestUser;
    }
  }
}

/** Two pilots on one computer: a solo game with a second copter flown here too. */
export class PairSession extends HostSession {
  constructor(levels: Level[], pilots: readonly [string, string], T: Tuning, start = 0, gears: readonly [Gear, Gear] = [{}, {}], drops?: (level: Level) => readonly DropSpot[]) {
    super(levels.map(l => apart(l, T)), pilots[0], T, undefined, start, gears[0], { pilot: pilots[1], gear: gears[1] }, drops);
  }
}

/** Flies its own copter and mirrors the rest of the world from the host's snapshots. */
export class GuestSession implements Session {
  world: World;
  ownId = GUEST_ID;
  get crew() { return [this.ownId]; }
  levelIndex = 0;
  welcomed = false;
  stranded = false;
  otherVersion = false;
  readonly solo = false;
  loaded = true;
  /** We have told the host that this level's pictures are here. */
  private told = false;
  /** Seconds this level's title card has been up here. */
  private held = 0;
  private silence = new Silence();
  /** Seconds until we may knock again. */
  private knock = 0;
  private host: string | null = null;
  intro = 0;
  mapped = false;
  private ticks = 0;
  private fromHost = new EventQueue();
  ownTime = 0;
  /** The host gave us gates we did not count ourselves in this race. */
  private lent = false;
  /** The newest snapshot since our last tick. */
  private heard: Snapshot | null = null;

  constructor(private levels: Level[], private pilot: string, private T: Tuning, private net: Transport, public gear: Gear = {}) {
    this.world = newWorld(levels[0]!, [pilot], T, [gear]);
    net.onPeerJoin(() => this.hello());
    net.onPeerLeave(peer => { this.otherVersion = false; if (peer === this.host) this.stranded = true; });
    // The host is another person's browser: a level we do not have is ignored, not trusted. So is a level sent to a racer, or a course to one who is not: the screens are for one kind.
    const known = (level: number) => Number.isInteger(level) && level >= 0 && level < levels.length && (!this.welcomed || !levels[level]!.race === !this.world.level.race);
    const cavesKnown = (s: Snapshot) => s.passengers.every(p => [p.from, p.to].every(n => levels[s.level]!.caves.some(c => c.n === n)));
    net.onMessage((msg, from) => {
      if (this.host !== null && !this.stranded && from !== this.host) return; // one host at a time
      if (msg.t === 'otherVersion') { this.otherVersion = true; return; }
      if (from === this.host && msg.t === 'snap') this.silence.hear();
      if (msg.t === 'welcome' && known(msg.level)) { this.host = from; this.stranded = false; this.otherVersion = false; this.silence.reset(); this.ownId = msg.id; this.welcomed = true; this.load(msg.level); }
      if (msg.t === 'snap' && this.welcomed && known(msg.s.level) && cavesKnown(msg.s)) this.apply(msg.s);
    });
  }

  get away() { return this.silence.away; }
  get waiting() { return this.loaded && this.intro > 0 && this.held >= NET.tellHold; }

  private hello(back?: true) { this.net.send({ t: 'hello', v: PROTOCOL, pilot: this.pilot, ...wireGear(this.gear), baskets: true, ...(back ? { back } : {}) }); }

  private load(level: number) {
    this.levelIndex = level; this.mapped = false;
    this.fromHost.clear(); this.heard = null; this.ownTime = 0; this.held = 0; this.lent = this.told = false; // they belong to the level just left
    this.world = newWorld(this.levels[level]!, [this.pilot], this.T, [this.gear]);
    Object.assign(this.world.copters[0]!, { id: this.ownId, ...startOf(this.world.level, this.ownId) });
    this.world.gear = { [this.ownId]: allowed(this.world.level, this.gear) };
  }

  private own(): Copter { return copterById(this.world, this.ownId)!; }

  /** What the host saw happen to our copter, which only we fly. */
  private readonly hits: System = w => {
    for (const e of w.events) {
      if (e.type === 'pteroHit' && e.copter === this.ownId && this.own().hurt <= 0) shove(this.own(), e.dir, this.T);
      if (e.type === 'fruitEaten' && e.copter === this.ownId) eat(this.own(), this.T);
      if (e.type === 'fruitKept' && e.copter === this.ownId) this.own().pouch++;
    }
  };

  /** The host's clock; but once a race is on, our own, so neither a host whose tab sleeps nor an uneven line changes our time. Only if ours stood still do we catch up. */
  private clock(host: number) {
    const w = this.world;
    return w.level.race && raceClock(w) >= 0 && host < w.t + NET.clockSlack ? w.t : host;
  }

  /** Copies the host's world, keeping our own copter's flight. */
  private apply(s: Snapshot) {
    if (s.level !== this.levelIndex || (this.world.done && !s.done)) this.load(s.level); // the next level, or the same one again
    this.heard = s;
    this.intro = s.intro; this.mapped ||= s.intro > NET.titleCard;
    const mine = this.own(), fromHost = s.copters.find(c => c.id === this.ownId);
    if (fromHost) mine.load = fromHost.load;
    // our own count, unless the host knows of more (we lost it in a silence) or the race is over: then both must show the same
    if (fromHost && this.world.level.race && (s.done || fromHost.passed > mine.passed)) {
      this.lent ||= fromHost.passed > mine.passed;
      Object.assign(mine, { passed: fromHost.passed, finish: fromHost.finish, crashes: fromHost.crashes });
    }
    // our one-time items are the ones the host has for us: an older host ignores them (and then so do we); one caught in a basket counts too
    const acknowledged = withSupplies(lasting(this.gear), s.kit?.[this.ownId] ?? []);
    Object.assign(this.world, sharedOf(s), { t: this.clock(s.t) }, { gear: { ...gearOf(s), [this.ownId]: allowed(this.world.level, acknowledged) } });
    if (s.baskets) this.world.baskets = s.baskets; else delete this.world.baskets;
    if (s.spiders && s.spiders.length === this.world.level.spiders?.length) this.world.spiders = s.spiders; // one each, else what it has stays
    if (s.lit && this.world.level.torches) this.world.lit = s.lit; // the picture adds them to its own
    this.world.copters = [mine, ...s.copters.filter(c => c.id !== this.ownId)];
    this.fromHost.push(...s.events.filter(e => !(isGuestEvent(e) && e.copter === this.ownId))); // our own crashes and landings, which we told the host about
  }

  /** The host's tab slept while we raced on alone, and it has yet to say "go": back to the start with it. By the newest snapshot, as late ones come in a row. */
  private waitForGo() {
    const s = this.heard; this.heard = null;
    if (s && this.world.level.race && s.t < COUNTDOWN && this.world.t > s.t + NET.headStart) { this.load(s.level); this.apply(s); }
  }

  ready(gear: Gear) { this.gear = gear; this.net.send({ t: 'ready', level: this.levelIndex, ...wireGear(gear) }); }

  /** The host's card drives co-op: the guest's copter waits until the host's card is gone. */
  skipIntro() {}
  showMap() {}
  restart() {}

  tick(input: PilotInput) {
    if (this.welcomed && !this.stranded) {
      this.silence.tick(this.T.dt);
      this.knock -= this.T.dt;
      // the host gave our seat up while this tab slept: ask for it back
      if (this.silence.quiet >= NET.knock && this.knock <= 0) { this.knock = NET.knock; this.hello(true); }
    }
    this.waitForGo();
    if (!this.loaded) { if (this.welcomed && this.intro <= 0) this.report([]); return; } // the host has flown on: it must not take us for gone
    if (this.welcomed && !this.told) { this.told = true; this.net.send({ t: 'loaded', level: this.levelIndex }); }
    if (this.intro > 0) { this.held += this.T.dt; this.intro = Math.max(0, this.intro - this.T.dt); return; }
    stepWorld(this.world, { [this.ownId]: input }, [this.fromHost.system, this.hits, ...rulesOf(this.world.level).guest(this.ownId)]);
    if (!this.welcomed) return;
    if (!this.lent && !this.world.done) this.ownTime = this.own().finish;
    if (input.drop) this.net.send({ t: 'drop', level: this.levelIndex, dir: input.right ? (input.left ? 0 : 1) : input.left ? -1 : 0 });
    this.report(this.world.events.filter(isGuestEvent).filter(e => e.copter === this.ownId));
  }

  private report(ev: GuestEvent[]) {
    if (++this.ticks % NET.flightEvery === 0 || ev.length) this.net.send({ t: 'flight', level: this.levelIndex, c: flightOf(this.own()), ...(ev.length ? { ev } : {}) });
  }
}
