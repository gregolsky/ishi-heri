import { aim, follow, followPair, shake, type View } from './app/camera';
import { AfterLevel, DEAF } from './app/afterLevel';
import { menuSound } from './app/cues';
import { TITLE_TRACK, trackOf } from './app/music';
import { musicLabel, Sound, soundLabel, WANT_KEY } from './app/sound';
import { AfterRace } from './app/afterRace';
import { drawGates, drawPairRace, drawRaceHud, raceTime } from './app/raceHud';
import { inviteLink, roomInvited, shareLink } from './app/invite';
import { Progress, resumeFor } from './app/progress';
import { dropSpots } from './level/drops';
import type { Level } from './core/level';
import { TimesStore } from './app/raceTimes';
import { drawHint, drawHostLeft, drawNotice, drawTitleCard, hostLeft, noticeOf, OTHER_VERSION } from './app/cards';
import { calmly, copterBoxes, drawDebugActors, drawHud, drawPairHud, gearRefused, hudBoxes, hudSolid, lookedFor, pairBoxes, REFUSED } from './app/debugRender';
import { Hints, RestHint } from './app/hints';
import { HintSpot } from './app/hintPlace';
import { drawKept, textWidth } from './app/pixelFont';
import { blocks, KeyboardInput } from './app/keyboard';
import { isDone, learn, Pads, rawPads } from './app/gamepad';
import { FixedStep } from './app/loop';
import { NuggetFx } from './app/nuggetFx';
import { PairCanvas } from './app/pairCanvas';
import { PARTY_FILE } from './app/party';
import { PurseStore, PURSE_2 } from './app/purse';
import { CareerStore, CAREER_2 } from './app/career';
import { Ending } from './app/ending';
import { BACK, describe, goesBack, hitItem, keyAction, menuKey, pilotName, step, SWAP, swaps, titleFor, type Action, type Effect, type Flight, type Key, type Resume, type Screen } from './app/menu';
import { describePause, drawPause, menuItems, pauseHit, soundKey, stepPause, type Volumes, withSound } from './app/pause';
import { levelFromQuery } from './app/query';
import { route } from './app/route';
import { SpriteRenderer } from './app/spriteRender';
import { TerrainLayer } from './app/terrain/terrainLayer';
import { drawWeather, drawWeatherFront } from './app/weatherLook';
import { Files, files, type State } from './app/files';
import { BasketLayer, basketNews } from './app/basketArt';
import { mixedLeft } from './core/baskets';
import { JOURNEY, JourneyMap, STOPS } from './app/journey';
import { Ahead, levelFiles } from './app/levelFiles';
import { LoadingScreen } from './app/loading';
import { spriteSet } from './app/sprites';
import { hasStone, Touch } from './app/touch';
import { Splash, uprightScreen } from './app/splash';
import { spoken, using, within } from './app/using';
import { linkY, PAD_READY, scenicLevel, TitleScene } from './app/titleScene';
import { IDLE } from './core/copter';
import type { GameEvent } from './core/events';
import { rulesOf } from './core/game';
import { fitted, tuningOf } from './core/upgrades';
import { copterById } from './core/world';
import { waterNow } from './core/water';
import { TUNING as T } from './core/tuning';
import { LEVEL_CODES } from './level/codes';
import { LEVEL_FILES, LEVELS } from './level/levels';
import { RACE_FILES, RACES } from './level/races';
import { asked, MOUSE, seatsFor, stepShared, takeSeat, whoPressed, withoutPads, type Crew, type Seats } from './app/seats';
import { GuestSession, HostSession, NET, PairSession, type Session } from './net/session';
import { trysteroTransport } from './net/trystero';
import type { Transport } from './net/transport';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
/** ?level=N: the level the menu offers to continue at, whatever was reached (0: none). */
const startLevel = levelFromQuery(location.search, LEVELS.length);
const debug = new URLSearchParams(location.search).has('debug');
const canvas = $<HTMLCanvasElement>('game'), g = canvas.getContext('2d')!;
canvas.width = T.screen.w; canvas.height = T.screen.h;
const scenic = scenicLevel(LEVELS, T.screen.h), TITLE_MAP = LEVELS.indexOf(scenic), title = new TitleScene(scenic, T, LEVEL_FILES[TITLE_MAP]);
/** The levels, then the race courses: a map's number means the same on both sides of a room. */
const MAPS = [...LEVELS, ...RACES], MAP_FILES = [...LEVEL_FILES, ...RACE_FILES];
const purse = new PurseStore(), purse2 = new PurseStore(undefined, PURSE_2), times = new TimesStore();
const careers = [new CareerStore(), new CareerStore(undefined, CAREER_2)] as const, copters = () => careers.map(c => c.golden);
const progress = new Progress(), reached = () => startLevel || progress.reached;
/** The level the title offers to continue at, with the pilot who flew alone last; none before anything was played. */
const resume = (): Resume | undefined => resumeFor(progress, using.touch, startLevel);
const courseName = (file: string) => file.split('/').pop()!.replace('.tmj', '');
let sprites: SpriteRenderer | null = null, journey: JourneyMap | null = null;

/** Its keys come first: M is not "any key". */
const sound = new Sound(), volumes = (): Volumes => [soundLabel(sound.settings), musicLabel(sound.settings)];
sound.attach(window);

const filesOf = new Map<number, string[]>(), picturesOf = (map: number) => { let f = filesOf.get(map); if (!f) filesOf.set(map, f = levelFiles(MAPS[map]!, MAP_FILES[map]!)); return f; };
const ahead = new Ahead(files, picturesOf, [JOURNEY]);
/** The ending's last picture, asked for as the ending begins; apart, so that `ahead` does not let go of it from one land to the next. */
const feast = new Files();
const loading = new LoadingScreen($, text => { $('menu-say').textContent = text || (menuOn ? aloud() : ''); });
/** The map whose pictures are still on their way, or null: until they are here nothing is drawn, simulated or answered. */
let missing: { map: number; state: State } | null = null, sounds = false;
/** Once a frame: may map `now` be drawn? `next`: the one to have ready after it. */
function ready(now: number, next: number | null, at: number): boolean {
  const state = ahead.wait(now, next);
  missing = state && { map: now, state };
  loading.update(state, at);
  if (state) return false;
  if (!sprites) { const s = spriteSet(files); sprites = new SpriteRenderer(s); journey = new JourneyMap(s); title.useSprites(s); splash.useSprites(s); }
  if (!sounds && ahead.idle(next)) { sounds = true; void sound.load(); }
  return true;
}
window.addEventListener('keydown', e => {
  if (!missing) return;
  e.stopImmediatePropagation();
  if (missing.state.failed && e.code === 'Enter' && !e.repeat) ahead.retry(missing.map);
});
window.addEventListener('click', () => { if (using.touch && missing?.state.failed) ahead.retry(missing.map); });

/** Tells the player something in a running game. */
let notify: (text: string) => void = () => {};
/** What a game does when its page is hidden, turned to portrait or no longer the whole screen. */
let interrupted = () => {};
const touch = new Touch($('touch'), $('stage'), $('turn'), () => interrupted());
const splash = new Splash($('turn'), $('poster'), $('turn-wide'), $('turn-say'), scenic, title, T);
/** Once a frame: the upright screen, if the phone is held so; true if it is. */
function upright(solo: boolean, now: number): boolean {
  const kind = uprightScreen(touch.upright, menuOn, solo, 'invited' in screen && !!screen.invited);
  if (kind) splash.draw(kind, now);
  return !!kind;
}

/** Each pad's presses go out as key events of its own. */
const pads = new Pads((type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true })));

/** Which key sets (keyboard.ts) fly each pilot when two share this computer. */
let seats: Seats = seatsFor([]);

function play(session: Session) {
  menuOn = false;
  // the last level played, so Continue finds it even if the browser closes half-way; a race is no level of the game
  // alone (or one pilot online) by this pilot; two at one computer by both, in their places
  const pilots = session.crew.map(id => copterById(session.world, id)?.pilot ?? '');
  if (!session.world.level.race) progress.played(session.levelIndex, pilots.length === 1 ? pilots[0] : [pilots[0]!, pilots[1]!]);
  /** Two pilots here: the world on a canvas of its own under this one, which may be shown smaller. */
  const two = session.crew.length > 1 ? new PairCanvas(canvas, T.screen) : null, wg = two ? two.g : g;
  /** The menu Esc opened (its cursor, and whether Leave was chosen once), or null while it is closed. */
  let pause: { cursor: number; sure?: boolean; by?: number | null } | null = null;
  /** When it opened: for two, a stone key pressed at that moment must not choose in it. */
  let paused = 0;
  const openPause = (why = '') => { keys.clear(); pause = { cursor: 0 }; paused = performance.now(); say(why + describePause(0, session.solo)); sound.play({ sound: 'menu-move' }); };
  /** The notice last said aloud. */
  let told: string | null = null;
  /** A line about a gamepad, and the seconds it stays. */
  let padNote = '', padLeft = 0;
  /** The hint last said aloud. */
  let helped: readonly string[] | null = null;
  const say = (text: string) => { text = spoken(text); if ($('menu-say').textContent !== text) $('menu-say').textContent = text; };
  /** On the Sound and Music items, a key of either pilot changes the volume: true if this one did. */
  const louder = (key: Key) => {
    const by = soundKey(menuItems(session.solo)[pause!.cursor], key);
    if (by !== null) say(sound.change(by));
    return by !== null;
  };
  /** A line about the sound after M, and until when it stays. */
  let soundNote = '', soundUntil = 0;
  sound.onMute = label => { soundNote = label; soundUntil = performance.now() + 1500; say(label); };
  notify = text => { soundNote = text; soundUntil = performance.now() + 5000; say(text); };
  const did = (pick?: string) => { if (pick) sound.play({ sound: 'menu-confirm' }); if (pick === 'Restart level') session.restart(); if (pick === 'Leave') location.reload(); };
  const choose = (key: Key) => {
    if (louder(key)) return;
    const s = stepPause(pause!.cursor, key, session.solo, pause!.sure);
    if (s.cursor !== pause!.cursor || s.sure) sound.play({ sound: 'menu-move' });
    pause = s.pick ? null : s;
    say(pause === null ? '' : describePause(pause.cursor, session.solo, pause.sure, volumes()));
    did(s.pick);
  };
  /** What two pilots here see in the pause menu. */
  const shared = ({ cursor, by = null }: { cursor: number; by?: number | null }) => asked(menuItems(true), { cursor, by }, seats);
  /** Two pilots here: either moves and carries on, the rest takes both. */
  const chooseBoth = (key: Key, who: number) => {
    if (performance.now() - paused < DEAF * 1000) return;
    if (key === 'back') { pause = null; return say(''); }
    if (louder(key)) return;
    const s = stepShared({ cursor: pause!.cursor, by: pause!.by ?? null }, menuItems(true).length, key, who, 0);
    if (s.cursor !== pause!.cursor || s.by !== (pause!.by ?? null)) sound.play({ sound: 'menu-move' });
    pause = s.pick === undefined ? s : null;
    say(pause === null ? '' : `${withSound(shared(pause), volumes())[pause.cursor]}.`);
    did(s.pick === undefined ? undefined : menuItems(true)[s.pick]);
  };
  interrupted = () => { if (session.solo && pause === null && !after.on) openPause(); };
  $('join-box').hidden = linkBox.hidden = true;
  const baskets = new BasketLayer(), basketClouds = (w: typeof session.world) => baskets.clouds(w);
  let mixed: boolean[] = [];
  const quit = () => location.reload(), nuggets = new NuggetFx(), hints = session.crew.map(() => new Hints()), rests = session.crew.map(() => new RestHint());
  /** The help shown now; seconds left of each pilot's sign for a refused gear press. */
  let hint: readonly string[] | null = null, worn: readonly (readonly string[] | null)[] = [], refused = session.crew.map(() => 0);
  /** The golden copters as this game began: a new one shows only as it lands at home. The other player of an online game sees a wooden one: that nothing tells them needs no change of protocol. */
  const owned = copters(), golden = new Set(session.crew.filter((_, i) => owned[i])), chime = (s: Parameters<typeof sound.play>[0]['sound']) => sound.play({ sound: s });
  const crew: Crew | undefined = two ? { seats: () => seats, names: session.world.copters.map(c => pilotName(c.pilot)) as [string, string] } : undefined;
  const after = session.world.level.race ? new AfterRace(session, times, courseName(MAP_FILES[session.levelIndex]!), say, quit, crew) : new AfterLevel(session, purse, LEVELS.length, say, quit, crew && { ...crew, purse: purse2 }, chime, { careers, open: () => new Ending({
    flown: session.world, levels: LEVELS, files: LEVEL_FILES, say, play: chime, quit, still: matchMedia('(prefers-reduced-motion: reduce)').matches, here: map => files.state(picturesOf(map)), party: () => { feast.load([PARTY_FILE]); return feast.picture(PARTY_FILE); },
    flyers: session.crew.map((id, i) => ({ id, name: pilotName(copterById(session.world, id)?.pilot ?? ''), career: careers[i]!, won: owned[i] === null })),
  }), cleared: level => progress.cleared(level) });
  // Any key ends the title card; after a cleared level the keys belong to the results and the workshop.
  window.addEventListener('keydown', e => {
    const r = route(e, { pause: pause !== null, after: after.on, intro: session.intro > 0, stranded: session.stranded });
    if (r.block) e.preventDefault();
    if (pause !== null && !after.on) e.stopImmediatePropagation(); // its keys are not the copter's: Enter and Space also work the stone
    switch (r.go) {
      case 'pause menu':
        if (!two) return choose(keyAction(e.code)!);
        { const was = seats; seats = takeSeat(seats, e.code); if (seats !== was) return; } // plugged in again: its first press only takes its seat
        return chooseBoth(keyAction(e.code)!, whoPressed(seats, e.code));
      case 'skip card': if (two && session.intro > (session.mapped ? NET.mapCard : NET.titleCard) - DEAF) return;
        return session.skipIntro();
      case 'after': return after.key(e.code);
      case 'title': return quit();
      case 'open pause': openPause();
    }
  });
  canvas.addEventListener('click', e => {
    if (pause !== null && !after.on) { const hit = pauseHit(...canvasPoint(e), session.solo); if (hit) { if (hit.item !== pause.cursor) pause = { cursor: hit.item }; if (two) chooseBoth(hit.key, MOUSE); else choose(hit.key); } }
    else if (after.on) after.click(...canvasPoint(e)); else if (session.stranded) location.reload(); else if (using.touch && session.intro > 0) session.skipIntro();
  });
  // with the map up there are no buttons beside the picture: a tap there skips it too
  window.addEventListener('click', e => { if (e.target !== canvas && using.touch && !touch.upright && map() && !after.on && pause === null) session.skipIntro(); });
  const keys = new KeyboardInput(), loop = new FixedStep(T.dt), terrain = new TerrainLayer($('back'));
  terrain.cave.hook = (w, c) => sprites?.lampHook(w, c);
  // Read-only hook for tools/coop-e2e.mjs.
  if (new URLSearchParams(location.search).has('e2e')) Object.assign(window, { __ugh: { world: () => session.world, ownId: () => session.ownId, intro: () => session.intro, view: () => view, light: () => terrain.cave } });
  keys.attach(window);
  /** The journey map's picture, if the card up now is the map and it is here. */
  const map = () => session.intro > 0 && session.mapped && STOPS[session.levelIndex] ? files.picture(JOURNEY) : null, still = matchMedia('(prefers-reduced-motion: reduce)');
  /** The world whose card was last said aloud. */
  let announced: typeof session.world | null = null;
  /** How solid each part of the display is now (debugRender.ts hudSolid). */
  let solid = [1, 1, 1];
  /** The hint for all, and each of two pilots' own. */
  const spots = [new HintSpot(), new HintSpot(), new HintSpot()];
  let view: View = { x: 0, y: 0, w: T.screen.w, h: T.screen.h, ...(two ? { z: 1 } : {}) }, lead = 0, last = performance.now();
  const frame = (now: number) => {
    const { lost, strange } = pads.poll(rawPads(), document.hasFocus());
    if (lost || strange !== null) { padNote = lost ? 'Gamepad unplugged' : 'Set this gamepad up first: title menu, Settings'; padLeft = 5; }
    if (lost && two) seats = withoutPads(seats, i => pads.has(i));
    if (lost && session.solo && pause === null && !after.on) { told = padNote; openPause(`${padNote}. `); }
    padLeft -= (now - last) / 1000;
    const i = session.levelIndex, coming = rulesOf(session.world.level).next(i), follows = MAPS[coming] && !MAPS[coming].race === !session.world.level.race ? coming : null;
    const ending = after instanceof AfterLevel ? after.ending : null;
    session.loaded = ready(...(ending?.maps ?? [i, follows] as const), now);
    if (STOPS[i] && files.picture(JOURNEY)) session.showMap();
    const events: GameEvent[] = [], elapsed = loop.advance((now - last) / 1000), ticks = pause !== null && session.solo ? 0 : elapsed;
    for (let n = ticks; n > 0; n--) {
      const idle = after.on || pause !== null, inp = two ? keys.read(...seats[0]) : keys.read(), mate = two ? keys.read(...seats[1]) : undefined;
      session.tick(idle ? IDLE : inp, idle ? undefined : mate); events.push(...session.world.events);
      if (!after.on && pause === null && session.intro <= 0) {
        hint = session.crew.map((id, i) => hints[i]!.update(session.world, id, session.levelIndex === 0)).find(Boolean) ?? null;
        worn = session.crew.map((id, i) => rests[i]!.update(session.world, id, (i ? mate! : inp).up));
        session.crew.forEach((id, i) => { if (gearRefused(session.world, id, i ? mate! : inp)) refused[i] = REFUSED; });
      }
      const c = copterById(session.world, session.ownId);
      if (two) view = followPair(view, session.world);
      else if (c) { lead = aim(lead, session.world, c); view = follow(view, { x: c.x + lead, y: c.y }, session.world.level); } // per tick: the same easing at any refresh rate
    }
    last = now;
    refused = refused.map(s => Math.max(0, s - ticks * T.dt));
    after.update(session.loaded && !touch.upright ? ticks * T.dt : 0); // nothing to miss behind the upright screen
    touch.show(session.loaded && !two && !map() && pause === null && !after.on && !session.stranded, tuningOf(session.world, session.ownId).active?.id ?? null, hasStone(session.world.level), baskets.signOf(session.world, session.ownId));
    upright(session.solo, now);
    if (!session.loaded) { requestAnimationFrame(frame); return; }
    if (session.intro > 0 && session.world !== announced) {
      announced = session.world;
      if (!announced.level.race) say(`Level ${session.levelIndex + 1} of ${LEVELS.length}. ${announced.level.name}.`);
    }
    sound.frame(session.world, events, view, ticks * T.dt, !after.on && session.intro <= 0 && !session.stranded && !(pause !== null && session.solo), sprites?.takeWoken());
    sound.music.want(ending?.track ?? trackOf(session.world.level), ending ? 'play' : pause !== null && session.solo ? 'paused' : after.on || session.stranded ? 'soft' : 'play');
    if (after.on || session.stranded) pause = null;
    const notice = (ending ? null : noticeOf(session)) ?? (padLeft > 0 && padNote ? padNote : now < soundUntil ? soundNote : sound.blocked ? WANT_KEY : null);
    if (sprites && !ending) { sprites.marked = !!two; sprites.gold = golden; }
    if (after.covers) { after.draw(g, sprites); if (notice) drawNotice(g, notice, two ? 136 : undefined); requestAnimationFrame(frame); return; }
    const w = session.world, me = copterById(w, session.ownId);
    // layers: biome backdrop (its own canvas), the baked terrain, the sprites, the water, the grass fringe
    const mapFile = MAP_FILES[session.levelIndex]!, race = !!w.level.race;
    const shaken = shake(view, w), shown = two ? two.fit(shaken) : shaken; // rumbles before water rises
    if (two) g.clearRect(0, 0, T.screen.w, T.screen.h);
    baskets.load(files); baskets.update(w, events);
    if (sprites) sprites.more = basketClouds; // the sprites may come after the flight starts
    const news = basketNews(w, events, session.crew, mixed);
    mixed = session.crew.map(id => mixedLeft(w, id) > 0);
    if (news.length) say(news.join(' '));
    terrain.drawBelow(wg, w, mapFile, shown, ticks * T.dt, events, waterNow(w.level, w.t).map(r => r.y), g => baskets.drawBehind(g, w, shown));
    if (race) drawGates(wg, w, session.crew, shown);
    drawWeather(wg, w, shown, me, two ? copterById(w, session.crew[1]!) : undefined); // under the sprites: passengers and bubbles stay readable
    sprites?.update(w, events, ticks * T.dt);
    const low = two ? pairBoxes(w).at(-1)! : null, under = low ? low.y + low.h : 0; // two's own notes come below the line under their map
    const banner = $('code-banner').textContent!, label = { x: Math.max(8, ...touch.over.filter(r => r.x < T.screen.w / 2 && r.y + r.h > 514).map(r => r.x + r.w + 6)), y: 514, w: textWidth(banner, 2) + 8, h: 22 };
    const display = [...(two ? pairBoxes(w) : hudBoxes(w, session.ownId)), ...(banner ? [label] : []), ...(notice ? [{ x: 280, y: two ? under + 10 : 72, w: 400, h: 30 }] : []), ...touch.over];
    const helping = pause === null && !after.on && !session.stranded && session.intro <= 0, things = [...copterBoxes(w, view), ...lookedFor(w, view), ...(sprites?.clouds ?? [])];
    // the clouds then keep clear of them
    const helps = helping ? (two ? [hint, ...worn] : [worn[0] ?? hint]).map((lines, i) => {
      const at = spots[i]!.update(lines, things, display, i ? i - 1 : null, two ? under + 14 : 108, ticks * T.dt);
      if (at) display.push(at.box);
      return at;
    }) : [];
    const dark = w.level.biome === 'caves'; // the caves' dark covers the world but not the clouds
    sprites?.draw(wg, w, shown, display, g, dark);
    baskets.drawFront(wg, w, shown);
    terrain.drawAbove(wg, mapFile, shown);
    drawWeatherFront(wg, w, shown);
    if (dark) { terrain.cave.drawDark(wg, w, shown); sprites?.drawSpiderEyes(wg, w, shown); sprites?.drawThoughts(w, shown, display, g); }
    nuggets.update(w, events, ticks * T.dt);
    nuggets.draw(wg, shown);
    if (debug || !sprites) drawDebugActors(wg, w, session.ownId, shown);
    solid = hudSolid(w, view, sprites?.clouds ?? [], two ? session.crew : [session.ownId]).map((to, i) => calmly(solid[i]!, to, ticks * T.dt));
    if (after.on) solid = [1, 1, 1]; // nothing here: the screens after a flight cover only some of it, and it would stick out around them
    else if (two) { if (race) drawPairRace(g, w, session.crew, view, solid); else drawPairHud(g, w, session.crew, view, refused, solid); }
    else if (race) drawRaceHud(g, w, session.ownId, view, solid); else drawHud(g, w, session.ownId, view, refused[0], solid);
    if (two) sprites?.drawFlags(g);
    if (banner) { g.save(); g.globalAlpha = 0.7; drawKept(g, banner, label.x + 4, label.y + 4, 2, undefined, 'left'); g.restore(); }
    const n = session.levelIndex, island = map();
    if (island && sprites && journey) journey.draw(g, island, w, sprites, { level: n, left: session.intro, whole: NET.mapCard, still: still.matches });
    else if (session.intro > 0) drawTitleCard(g, race ? 'Race' : `Level ${n + 1}`, w.level.name, session.intro);
    else if (after.on) { two?.under(g, shown); after.draw(g, sprites); }
    else if (session.stranded) {
      drawHostLeft(g);
      say(hostLeft().join('. '));
    }
    if (notice && !session.stranded) drawNotice(g, notice, island ? 510 : two ? under + 18 : undefined);
    if (helping) {
      helps.forEach((at, i) => { if (at) drawHint(g, at.lines, at.box, at.solid, i); });
      const help = helps.find(Boolean)?.lines ?? null;
      if (help && help !== helped) say(help.join('. ')); // each time it comes
      helped = help;
    }
    if (notice !== told) { told = notice; if (!after.on && !session.stranded) say(notice ?? ''); } // once each way, or a screen reader hears only the first
    if (pause !== null) drawPause(g, pause.cursor, session.solo, !!pause.sure, race ? null : LEVEL_CODES[session.levelIndex]!, volumes(), two ? shared(pause) : undefined);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------- the title menu: menu.ts decides, TitleScene draws, this carries out the effects ----------

/** Where on the canvas (in its own pixels) a click landed. */
function canvasPoint(e: MouseEvent): [number, number] {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) * T.screen.w / r.width, (e.clientY - r.top) * T.screen.h / r.height];
}

let screen: Screen = titleFor(resume()), menuOn = true;
const aloud = () => spoken(describe(screen, copters()));
/** The room opened on the host screen, waiting for player 2. */
let hosted: { session: HostSession; net: Transport; fresh?: true } | null = null;
/** The room being joined, until its host's welcome. */
let joining: { session: GuestSession; net: Transport; code: string; since: number } | null = null;
const codeInput = $<HTMLInputElement>('code'), linkBox = $<HTMLInputElement>('link');
/** Why the co-op room cannot be reached, for the player; the game goes on trying. */
let trouble = '';
const setTrouble = (why: string) => { if (!menuOn || trouble === why) return; trouble = why; if (why) $('menu-say').textContent = spoken(`${why} Escape to go back.`); };
/** Seconds of knocking before we say so. */
const KNOCKING = 30;

/** Opens the room; what goes wrong with a room we have left since is nobody's business. */
function room(code: string) {
  trouble = '';
  const net: Transport = trysteroTransport(code, why => { if ((hosted ?? joining)?.net === net) setTrouble(why); });
  return net;
}

/** Where baskets may land on a level (none on a race course). */
const drops = (level: Level) => dropSpots(level, T);
/** Where a game starts in MAPS, and with which upgrades (none in a race or a new game). */
const from = ({ course, level = 0, fresh }: Flight) => course === undefined ? [level, fresh ? {} : fitted(purse.get())] as const : [LEVELS.length + course, {}] as const;

/** ?pair=<pilot>: Play alone starts for two on this computer, with that pilot as the second. For the timing scripts. */
const friend = new URLSearchParams(location.search).get('pair');
function playPair(pilots: [string, string], flight: Flight) {
  if (flight.fresh) { purse.empty(); purse2.empty(); }
  const [start, gear] = from(flight);
  play(new PairSession(MAPS, pilots, T, start, [gear, flight.course === undefined ? fitted(purse2.get()) : {}], drops));
}

function run(effect: Effect) {
  switch (effect.t) {
    case 'pair': seats = effect.seats; return playPair(effect.pilots, effect);
    case 'solo': if (friend) return playPair([effect.pilot, friend], effect);
      if (effect.fresh) purse.empty();
      return play(new HostSession(MAPS, effect.pilot, T, undefined, ...from(effect), undefined, drops));
    case 'host': {
      const net = room(effect.code);
      hosted = { session: new HostSession(MAPS, effect.pilot, T, net, ...from(effect), undefined, drops), net, ...(effect.fresh ? { fresh: true } : {}) };
      $('code-banner').textContent = `Room ${effect.code}`;
      return;
    }
    case 'start':
      if (hosted?.fresh) purse.empty(); // only now: a room left before the game costs nothing
      return hosted && play(hosted.session);
    case 'leave': hosted?.net.leave(); hosted = null; joining?.net.leave(); joining = null; trouble = ''; $('code-banner').textContent = ''; return;
    case 'share': linkBox.value = inviteLink(effect.code, location); void shareLink(linkBox.value, navigator, using.touch).then(shared => act({ shared })); return;
    case 'copter':
      if (careers[effect.who].golden === null) return;
      careers[effect.who].swap(); sound.play({ sound: 'menu-confirm' }); $('menu-say').textContent = aloud(); return;
    case 'sound': $('menu-say').textContent = sound.change(effect.step); return;
    case 'pad': return pads.save(effect.id, effect.map);
    case 'join': { // the game starts once the host welcomes us (menuFrame); Esc leaves
      const net = room(effect.code);
      joining = { session: new GuestSession(MAPS, effect.pilot, T, net, fitted(purse.get())), net, code: effect.code, since: performance.now() };
      $('code-banner').textContent = `Connecting to ${effect.code}...`;
    }
  }
}

/** The keys down now, for two to try theirs, and when their screen last changed: a key pressed at that moment is still the last screen's. */
const held = new Set<string>();
let changed = 0;
window.addEventListener('keydown', e => { if (menuOn && !e.metaKey) held.add(e.code); });
window.addEventListener('keyup', e => held.delete(e.code));
window.addEventListener('blur', () => held.clear());

function act(a: Action) {
  if (!menuOn) return;
  const was = screen.s, tried = screen.s === 'pair' && screen.trying, next = step(screen, a, undefined, window.isSecureContext, reached(), resume());
  const heard = menuSound(screen, next, a);
  if (heard) sound.play({ sound: heard });
  screen = next.screen;
  if (screen.s === 'pair' && (was !== 'pair' || screen.trying !== tried)) changed = performance.now();
  $('menu-say').textContent = aloud();
  const boxed = (screen.s === 'join' && !screen.invited) || screen.s === 'code', refused = screen.s === 'host' && screen.shared === 'refused';
  linkBox.hidden = !refused; linkBox.style.top = `${linkY() / 9.6}cqw`;
  if (refused && typeof a === 'object' && 'shared' in a) { linkBox.focus(); linkBox.select(); }
  $('join-box').hidden = !boxed;
  $('join').textContent = screen.s === 'code' ? 'Go' : 'Join';
  codeInput.setAttribute('aria-label', screen.s === 'code' ? 'Level code' : 'Room code');
  if (boxed && was !== screen.s) { codeInput.value = ''; codeInput.focus(); }
  if (next.effect) run(next.effect);
}

window.addEventListener('keydown', e => {
  if (!menuOn || e.ctrlKey || e.metaKey) return; // the browser's own shortcuts
  if (screen.s === 'pair') {
    if (blocks(e) || e.code === 'Escape') e.preventDefault();
    if (!e.repeat && performance.now() - changed >= DEAF * 1000) act({ by: e.code });
    return;
  }
  const a = menuKey(e.code, e.target instanceof Element && !!e.target.closest('#join-box'), e.repeat);
  if (a) { e.preventDefault(); act(a); }
});
codeInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.repeat) act({ submit: codeInput.value }); // Escape: the window handler
});
$('join').onclick = () => act({ submit: codeInput.value });
/** A friend's link was opened: its code leaves the address at once, so that a reload does not knock at an old room. */
function followInvite() {
  const invite = roomInvited(location.hash);
  if (location.hash.startsWith('#join=')) history.replaceState(null, '', location.pathname + location.search);
  if (!invite) return;
  if (menuOn) act({ invite }); else notify('Leave this game to open the link');
}
window.addEventListener('hashchange', followInvite);
// back from a chat app: a complaint from before may be out of date, and time asleep was no knocking
document.addEventListener('visibilitychange', () => { if (document.hidden || !menuOn) return; trouble = ''; if (joining) joining.since = performance.now(); });
canvas.addEventListener('click', e => {
  if (!menuOn) return;
  if (goesBack(screen) && within(BACK, ...canvasPoint(e))) return act('back');
  if (swaps(screen, copters()) && within(SWAP, ...canvasPoint(e))) return act('up');
  const i = hitItem(screen, ...canvasPoint(e));
  if (i !== null) act({ click: i });
});

/** Pads whose set-up has opened by itself: once each, or leaving it would be impossible. */
const offered = new Set<string>();
let menuLast = performance.now();
const menuFrame = (now: number) => {
  if (!menuOn) return;
  const course = screen.s === 'course' ? screen.cursor : screen.s === 'race' ? screen.course : null;
  if (!ready(TITLE_MAP, course === null ? ('level' in screen ? screen.level : undefined) ?? resume()?.level ?? reached() : LEVELS.length + course, now)) { upright(true, now); menuLast = now; requestAnimationFrame(menuFrame); return; }
  const raw = rawPads(), learning = screen.s === 'pad' && !isDone(screen.setup);
  const { strange } = pads.poll(raw, document.hasFocus() && !learning);
  if (!menuOn) return; // that press started a game
  if (screen.s === 'pad') { const setup = document.hasFocus() ? learn(screen.setup, raw) : screen.setup; if (setup !== screen.setup) act({ learnt: setup }); }
  else if (strange !== null && screen.s === 'title' && !offered.has(strange)) { offered.add(strange); act('pad'); }
  const best = course === null ? null : times.best(courseName(RACE_FILES[course]!));
  const note = screen.s === 'sound' ? volumes().join('   ') : course !== null ? (best === null ? 'No time here yet' : `Your best: ${raceTime(best)}`) : sound.blocked ? WANT_KEY : pads.ready === 'standard' ? PAD_READY : '';
  const s = hosted?.session ?? joining?.session;
  if (s?.otherVersion) setTrouble(`${OTHER_VERSION}.`);
  else if (joining && !trouble && now - joining.since > KNOCKING * 1000) setTrouble(screen.s === 'join' && screen.invited ? 'Nobody answers in that room. Ask your friend for a new link.' : 'Cannot reach that room. Check the code, or try another network.');
  const typed = { text: codeInput.value, from: codeInput.selectionStart ?? 0, to: codeInput.selectionEnd ?? 0, on: document.activeElement === codeInput };
  title.copters = copters();
  if (!upright(true, now)) title.draw(g, screen, now / 1000, Math.min(0.1, (now - menuLast) / 1000), note, trouble, held, typed);
  menuLast = now;
  sound.music.want(TITLE_TRACK);
  // Player 2 has said hello: start the hosted game for both.
  if (hosted && hosted.session.world.copters.length > 1) run({ t: 'start' });
  if (joining?.session.welcomed) { $('code-banner').textContent = `Joined ${joining.code}`; const s = joining.session; joining = null; play(s); }
  requestAnimationFrame(menuFrame);
};
sound.onMute = label => { $('menu-say').textContent = label; };
$('menu-say').textContent = aloud();
followInvite();
requestAnimationFrame(menuFrame);
