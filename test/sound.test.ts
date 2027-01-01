import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../src/core/events';
import { hostSystems } from '../src/core/game';
import type { Level } from '../src/core/level';
import { TUNING as T } from '../src/core/tuning';
import { sendUp } from '../src/core/spider';
import { newWorld, stepWorld, type Passenger, type World } from '../src/core/world';
import { strikesOf, weatherAt } from '../src/core/weather';
import { EMPTY_PURSE, UPGRADES } from '../src/core/upgrades';
import { Bats } from '../src/app/bats';
import { BACKGROUND, filesOf, takesOf } from '../src/app/background';
import { Ears, hear, type Cue, menuSound, OF_EVENT, shopSound } from '../src/app/cues';
import { Limiter, MIX, musicOf, parseSound, Sound, SoundStore, volumeOf } from '../src/app/sound';
import { CREDITS, LEAD, LOOPS, SOUNDS } from '../src/app/soundData';
import { CAST, castOf, PILOT_SPRITES } from '../src/app/look';
import { NATURAL, SAYINGS, speak, VOICES } from '../src/app/voices';
import { OPEN_SHOP, stepShop } from '../src/app/workshop';
import { CREDIT_LINES, hitItem, itemRects, SOUND_ITEMS, step, TITLE, type Screen } from '../src/app/menu';
import { menuItems, pauseHit, soundKey } from '../src/app/pause';
import { FONT, textWidth } from '../src/app/pixelFont';
import { using } from '../src/app/using';
import { input, restY } from './helpers';
import { pair } from './pair';
import { testLevel } from '../src/core/level';

const VIEW = { x: 0, y: 460, w: 960, h: 540 };
const world = (over: Partial<Level> = {}, pilots = ['hero-b']) => { const w = newWorld(testLevel({ fares: [], ...over }), pilots, T); for (const c of w.copters) Object.assign(c, { x: 400 + 200 * c.id, y: 700 }); return w; };
const who = (over: Partial<Passenger> = {}): Passenger => ({ id: 7, from: 1, to: 2, weight: 'normal', state: 'waiting', copter: null, x: 400, y: 900, vx: 0, vy: 0, air: 0, value: 100, back: 0, ...over });
/** Ears that have already heard this world for a second, and the sounds of the next frame once `change` has happened. */
const after = (w: World, change: () => void, events: GameEvent[] = [], dt = T.dt) => {
  const ears = new Ears(); w.t += 1; ears.listen(w, [], 1);
  change(); w.t += dt; return ears.listen(w, events, dt).map(c => c.sound);
};

describe('what the game sounds like', () => {
  it('every sound of the table has a file, and nothing else is shipped', () => {
    const files = Object.keys(import.meta.glob('../public/sounds/*')).map(f => f.split('/').pop()!.replace('.mp3', ''));
    expect(files.sort()).toEqual([...SOUNDS].sort());
    for (const s of Object.values(OF_EVENT)) if (s) expect(SOUNDS).toContain(s);
    expect(CREDITS.map(c => c.sound)).toEqual(['call-help-f', 'call-help-m', 'blizzard']); // CC BY: the game must name them
  });
  it('an event plays its sound once, where it happened', () => {
    const w = world({}), ears = new Ears(); ears.listen(w, [], 1);
    const cues = ears.listen(w, [{ type: 'crash', copter: 0 }], T.dt);
    expect(cues.map(c => c.sound)).toEqual(['crash']);
    expect(cues[0]!.at).toEqual({ x: 400, y: 700 });
    expect(ears.listen(w, [], T.dt)).toEqual([]);
  });
  it('a frame without a tick says nothing: the state may be ahead of its events', () => {
    const w = world(), ears = new Ears(); ears.listen(w, [], 1);
    w.copters[0]!.ground = true;
    expect(ears.listen(w, [], 0)).toEqual([]);
  });
  it('take-off, but not a crash or a respawn', () => {
    const w = world(), c = w.copters[0]!; c.ground = true;
    expect(after(w, () => { c.ground = false; c.vy = -20; })).toEqual(['take-off']);
    c.ground = true;
    expect(after(w, () => { c.ground = false; c.dead = 1; })).toEqual([]);
  });
  it('the first touch of the ground at the start of a level is not a landing', () => {
    const w = newWorld(testLevel({ start: { x: 1000, y: restY } }), ['hero-b'], T), ears = new Ears(), heard: string[] = [];
    for (let i = 0; i < 30; i++) { stepWorld(w, {}, hostSystems([0])); heard.push(...ears.listen(w, w.events, T.dt).map(c => c.sound)); }
    expect(heard).toEqual(['call-taxi-m']);
  });
  it('bumping rock: a turned-round speed; a hard one is one sound, not two', () => {
    const w = world(), c = w.copters[0]!; c.vx = 200;
    expect(after(w, () => { c.vx = -70; })).toEqual(['bump-rock']);
    c.vx = 400;
    expect(after(w, () => { c.vx = -140; }, [{ type: 'hardLanding', copter: 0 }])).toEqual(['bump-rock']);
    c.vx = 0; c.vy = 300;
    expect(after(w, () => { c.vy = -100; }, [{ type: 'hardLanding', copter: 0 }])).toEqual(['land-hard']);
    c.vx = 200;
    expect(after(w, () => { c.vx = -100; }, [{ type: 'pteroHit', copter: 0, dir: -1 }])).toEqual(['ptero-hit']);
  });
  it('a flight into a wall in the real game bumps once', () => {
    const w = world({ solids: [{ x: 0, y: 900, w: 2000, h: 100 }, { x: 700, y: 0, w: 100, h: 900 }] }), ears = new Ears(), heard: string[] = [];
    w.copters[0]!.vx = 300;
    for (let i = 0; i < 90; i++) { stepWorld(w, { 0: input({ up: true }) }, hostSystems([0])); heard.push(...ears.listen(w, w.events, T.dt).map(c => c.sound)); }
    expect(heard.filter(s => s === 'bump-rock')).toHaveLength(1);
  });
  it('a splash into water', () => {
    const w = world({ water: [{ x: 0, y: 800, w: 2000, h: 100 }] }), c = w.copters[0]!; c.vy = 200;
    expect(after(w, () => { c.y = 780; })).toEqual(['splash']);
  });
  it('passengers: call when they come out, sigh once when impatient, call for help in the water', () => {
    const w = world(); const p = who({ state: 'emerging' }); w.passengers = [p];
    expect(after(w, () => { p.state = 'waiting'; })).toEqual(['call-taxi-f']);
    p.value = 81;
    expect(after(w, () => { p.value = 79.9; })).toEqual(['impatient-f']);
    p.state = 'knocked';
    expect(after(w, () => { p.state = 'swimming'; })).toEqual(['splash', 'call-help-f']);
    p.state = 'leaving';
    expect(after(w, () => { p.state = 'thanking'; })).toEqual(['happy-f']);
  });
  it('every character has a sex and a voice of their own for everything they may say', () => {
    const riders = Object.values(CAST).flat(), cast = [...riders, ...PILOT_SPRITES]; expect(Object.keys(VOICES).sort()).toEqual([...cast].sort());
    for (const id of cast) {
      const { sex, rate } = VOICES[id]!, [low, high] = NATURAL[sex]; expect(sex, id).toBe(/woman|mother|heroine/.test(id) ? 'f' : 'm');
      expect(rate, id).toBeGreaterThanOrEqual(low); expect(rate, id).toBeLessThanOrEqual(high);
      for (const s of SAYINGS) { expect(speak(id, s)).toEqual({ sound: `${s}-${sex}`, rate }); expect(SOUNDS).toContain(`${s}-${sex}`); }
    }
    for (const sex of ['f', 'm']) { const rates = riders.map(id => VOICES[id]!).filter(v => v.sex === sex).map(v => v.rate).sort((a, b) => a - b); for (let i = 1; i < rates.length; i++) expect(rates[i]! - rates[i - 1]!).toBeGreaterThan(0.035); }
  });
  it('a passenger speaks with their own voice after a hard landing and a knock', () => {
    for (const [id, weight] of [[0, 'light'], [1, 'heavy']] as const) {
      const w = world(), p = who({ id, weight, state: 'riding', copter: 0 }), sex = VOICES[castOf(p)]!.sex; w.passengers = [p];
      expect(after(w, () => undefined, [{ type: 'hardLanding', copter: 0 }])).toEqual(['land-hard', `angry-${sex}`]);
      expect(after(w, () => undefined, [{ type: 'passengerKnocked', passenger: id } as GameEvent])).toEqual([`knocked-${sex}`]);
    }
  });
  it('someone who joins late does not hear old calls', () => {
    const w = world(), ears = new Ears(); w.t = 60; w.passengers = [who({ value: 60 })];
    expect(ears.listen(w, [], T.dt)).toEqual([]);
  });
  it('a stone is thrown with a swish, dropped without, and thuds on rock but not on coming home', () => {
    const w = world({ stone: { x: 500, y: 900 } }), s = w.stone!; Object.assign(s, { resting: false, heldBy: 0 });
    expect(after(w, () => { s.heldBy = null; s.vx = 180; }, [{ type: 'stoneDropped', copter: 0 }])).toEqual(['stone-throw']);
    expect(after(w, () => { s.vx = 0; }, [{ type: 'stoneDropped', copter: 0 }])).toEqual([]);
    expect(after(w, () => { s.resting = true; })).toEqual(['stone-hit']);
    Object.assign(s, { resting: false, gone: 1 });
    expect(after(w, () => { Object.assign(s, { resting: true, gone: 0 }); })).toEqual([]);
  });
  it('thunder once per strike, even when a guest\'s clock is set back over it', () => {
    const w = world({ weather: { kind: 'storm' } }), ears = new Ears(), at = strikesOf(w.level, T, 0)[0]!.at;
    let n = 0;
    for (const t of [at - .02, at + .01, at - .01, at + .02, at + .1]) { w.t = t; n += ears.listen(w, [], T.dt).filter(c => c.sound === 'thunder').length; }
    expect(n).toBe(1);
  });
  it('the end of a race plays the fanfare', () => {
    const w = world({ race: { laps: 1, gates: [], starts: [] } });
    expect(after(w, () => { w.done = true; })).toEqual(['level-clear']);
  });
});

describe('two computers', () => {
  it('host and guest each hear a crash and a take-off once, whoever flew it', () => {
    const { host, guest, run } = pair([testLevel()]), ears = [new Ears(), new Ears()], heard: string[][] = [[], []];
    const play = (n: number, h = input(), g = input()) => { for (let i = 0; i < n; i++) { run(1, h, g); [host, guest].forEach((s, k) => heard[k]!.push(...ears[k]!.listen(s.world, s.world.events, T.dt).map(c => c.sound))); } };
    const count = (name: string) => heard.map(l => l.filter(s => s === name).length);
    play(40); heard.forEach(l => l.splice(0));
    play(20, input(), input({ up: true })); expect(count('take-off')).toEqual([1, 1]);
    host.world.copters.find(c => c.id === 0)!.vx = 0; Object.assign(host.world.copters.find(c => c.id === 0)!, { x: 700, y: 300, vy: 700 }); // too fast: it crashes
    play(80); expect(count('crash')).toEqual([1, 1]);
    Object.assign(guest.world.copters.find(c => c.id === 1)!, { x: 1300, y: 300, vy: 700, hurt: 0 });
    play(80); expect(count('crash')).toEqual([2, 2]);
  });
});

describe('loops', () => {
  const pedal = (w: World, ears: Ears, ids: number[]) => { for (let i = 0; i < 10; i++) { w.t += T.dt; for (const id of ids) w.copters[id]!.stamina -= T.stamina.tire * T.dt; ears.listen(w, [], T.dt); } return ears.loops(w, VIEW)['rotor-loop']!; };
  it('the rotor works harder when the pilot pedals', () => {
    const w = world(), ears = new Ears(); ears.listen(w, [], T.dt);
    const idle = ears.loops(w, VIEW)['rotor-loop']!, hard = pedal(w, ears, [0]);
    expect(hard.level).toBeGreaterThan(idle.level); expect(hard.rate).toBeGreaterThan(idle.rate);
  });
  it('in falling ash, pedalling (which burns more) still sounds like pedalling, and a parked copter does not', () => {
    const w = world({ weather: { kind: 'ash', start: 0 } }), ears = new Ears();
    w.t = T.weather.warn + 1; ears.listen(w, [], T.dt);
    const idle = ears.loops(w, VIEW)['rotor-loop']!;
    for (let i = 0; i < 10; i++) { w.t += T.dt; w.copters[0]!.stamina -= (1 + T.weather.ashBurn) * T.stamina.tire * T.dt; ears.listen(w, [], T.dt); }
    expect(ears.loops(w, VIEW)['rotor-loop']!.level).toBeGreaterThan(idle.level);
  });
  it('two rotors side by side are no louder than one', () => {
    const one = world(), two = world({}, ['hero-b', 'hero-c']), a = new Ears(), b = new Ears();
    two.copters[1]!.x = one.copters[0]!.x; a.listen(one, [], T.dt); b.listen(two, [], T.dt);
    expect(pedal(two, b, [0, 1]).level).toBeCloseTo(pedal(one, a, [0]).level, 5);
  });
  // the picture's middle is (480, 730); each rests at its top for 1.2 s, then slides down 200 px in 2 s
  const hearAll = (w: World, secs: number, others: Cue[] = [], rnd = Math.random) => { const ears = new Ears(rnd), out: { t: number; c: Cue }[] = []; for (let i = 0; i < secs * 10; i++) for (const c of ears.background(w, VIEW, others, 0.1)) out.push({ t: i / 10, c }); return out; };
  const POOLS = [{ x: 0, y: 950, w: 900, h: 50 }, { x: 9000, y: 950, w: 900, h: 50 }];
  it.each(Object.entries(BACKGROUND))('the background of the %s: each sound in all its versions, never the same one twice running, at its own times', (biome, list) => {
    const all = hearAll(world({ biome: biome as Level['biome'], water: POOLS }), 3000);
    expect(new Set(all.map(a => a.c.sound))).toEqual(new Set(filesOf(biome as Level['biome'])));
    all.forEach((a, i) => { if (i) expect(a.t - all[i - 1]!.t).toBeGreaterThan(1.9); });
    for (const b of list) {
      const own = all.filter(a => takesOf(b.sound).includes(a.c.sound)); expect(takesOf(b.sound).length).toBeGreaterThan(1);
      own.forEach((a, i) => { expect(a.c.gain).toBe(b.level); if (b.place === 'pool') { expect(a.c.at!.y).toBe(950); expect(a.c.at!.x).toBeLessThanOrEqual(900); } else expect(hear(a.c.at, VIEW).gain).toBeGreaterThanOrEqual(0.7); if (i) { expect(a.c.sound).not.toBe(own[i - 1]!.c.sound); expect(a.t - own[i - 1]!.t).toBeGreaterThan(b.every[0] - 0.2); } });
      expect(b.level).toBeLessThan(MIX['ptero-flap']!); // the quietest thing that warns
    }
  });
  it('the background keeps quiet in weather, near other sounds, while someone swims, without a pool and in real wind', () => {
    const wet = { water: POOLS }, heard = (w: World, others: Cue[] = []) => new Set(hearAll(w, 600, others).map(a => a.c.sound.replace(/-\d$/, '')));
    const storm = world({ biome: 'plains', weather: { kind: 'storm', start: 0 } }); storm.t = 30; while (!weatherAt(storm.level, T, storm.t)!.amount) storm.t++;
    expect(heard(storm).size).toBe(0); expect(heard(world({ biome: 'plains' }), [{ sound: 'call-taxi-f' }]).size).toBe(0); expect(heard(world({ biome: 'plains' }), [{ sound: 'pedal' }]).size).toBe(3);
    const swim = world({ biome: 'jungle', ...wet }); swim.passengers = [who({ state: 'swimming' })]; expect(heard(swim).size).toBe(0);
    expect(heard(world({ biome: 'caves' })).size).toBe(0); expect(heard(world({ biome: 'jungle' }))).not.toContain('jungle-frog');
    expect(heard(world({ biome: 'winter', wind: [{ area: { x: 300, y: 500, w: 300, h: 300 }, ax: 100, ay: 0 }] as unknown as Level['wind'] }))).toEqual(new Set(['winter-ice', 'winter-snow']));
  });
  it('bats screech once where their roost woke, and softer while a spider is heard', () => {
    const roost = { kind: 'roost', x: 500, y: 500, left: 500, right: 500, v: 3, mount: 'ceiling' } as const, bats = new Bats(), w = world({ biome: 'caves' }), ears = new Ears();
    const fly = (x: number) => { w.copters[0]!.x = x; w.copters[0]!.y = 560; bats.update(w.level, [roost], w.copters, T.dt); return ears.bats(w, VIEW, bats.takeWoken()).map(c => [c.sound, c.at, c.gain]); };
    expect(fly(5000)).toEqual([]); expect(fly(520)).toEqual([['bat-screech', { x: 500, y: 500 }, 1]]); expect(fly(520)).toEqual([]);
    const s = world({ biome: 'caves', spiders: [{ x: 480, top: 500, high: 600, low: 800, speed: 100, phase: 0 }] }); s.t = 2.2;
    expect(new Ears().bats(s, VIEW, [{ x: 500, y: 500 }])[0]!.gain).toBeLessThan(0.5);
  });
  const crawl = (xs: number[], change: (w: World) => void = () => undefined, t = 2.2, y = 600) => {
    const w = world({ spiders: xs.map(x => ({ x, top: y - 100, high: y, low: y + 200, speed: 100, phase: 0 })) }); w.t = t; change(w);
    return new Ears().loops(w, VIEW)['spider-crawl'];
  };
  it('a spider is heard only while it moves', () => {
    expect(crawl([480], undefined, 0.6)).toBeUndefined(); expect(crawl([480], undefined, 3.8)).toBeUndefined(); // at the top, at the bottom
    expect(crawl([480], undefined, 1.3)).toBeDefined(); expect(crawl([480], undefined, 5)).toBeDefined(); // setting off down, going up
    expect(crawl([])).toBeUndefined();
  });
  it('a spider is quieter further off, heard from outside the picture but not from afar, and on its side', () => {
    const at = (x: number) => crawl([x])!; expect(at(480)).toEqual({ level: 1, rate: 1, pan: 0 });
    expect(at(860).level).toBeLessThan(at(700).level); expect(at(1060).level).toBeGreaterThan(0.2); expect(crawl([1400])).toBeUndefined(); expect(crawl([480], undefined, 2.2, 1300)).toBeUndefined();
    expect(at(700).pan).toBeGreaterThan(0); expect(at(260).pan).toBeCloseTo(-at(700).pan);
  });
  it('of many spiders only the nearest two count, and they are no louder than one', () => {
    const two = crawl([600, 200])!; expect(two.level).toBe(crawl([600])!.level); expect(two.pan).toBeLessThan(crawl([600])!.pan); expect(two.pan).toBeGreaterThan(crawl([200])!.pan);
    expect(crawl([900, 200, 600, 930, 1000, 1100, 1200, 940])).toEqual(two);
  });
  it('a spider sent up patters faster, and is silent once it hides', () => {
    expect(crawl([480], w => { sendUp(w, 0, 6); w.t += 0.3; })!.rate).toBeGreaterThan(1.3);
    expect(crawl([480], w => { sendUp(w, 0, 6); w.t += 5; })).toBeUndefined();
  });
  it('a crashed copter has no rotor', () => { const w = world(); w.copters[0]!.dead = 1; expect(new Ears().loops(w, VIEW)['rotor-loop']).toBeUndefined(); });
  it('weather, wind and rising water, only while they last', () => {
    const w = world({ weather: { kind: 'downpour', start: 5 }, water: [{ x: 0, y: 800, w: 2000, h: 100, rise: { to: 600, speed: 20, delay: 50 } }] }), ears = new Ears();
    expect(ears.loops(w, VIEW).rain).toBeUndefined();
    w.t = 10; expect(ears.loops(w, VIEW).rain!.level).toBeGreaterThan(0);
    w.t = 48; expect(ears.loops(w, VIEW)['water-rise']).toBeDefined();
    w.t = 61; expect(ears.loops(w, VIEW)['water-rise']).toBeUndefined();
  });
});

describe('distance', () => {
  it('further is quieter, off the picture quieter still, then silent; left is left', () => {
    const at = (x: number) => hear({ x, y: 730 }, VIEW);
    expect(at(480).gain).toBeGreaterThan(at(900).gain); expect(at(900).gain).toBeGreaterThan(at(1300).gain); expect(at(9000).gain).toBe(0);
    expect(at(100).pan).toBeLessThan(0); expect(at(900).pan).toBeGreaterThan(0);
    expect(hear(undefined, VIEW)).toEqual({ gain: 1, pan: 0 });
  });
});

describe('limits', () => {
  it('no pile-up of the same sound, nor of all together', () => {
    const l = new Limiter();
    expect([l.may('crash', 0, 1), l.may('crash', .01, 1), l.may('land-soft', .01, 1)]).toEqual([true, false, true]);
    const m = new Limiter(); let n = 0;
    for (let i = 0; i < 40; i++) if (m.may('stone-hit', i * .1, 60)) n++;
    expect(n).toBe(3);
    const all = new Limiter(); n = 0;
    for (const s of SOUNDS) if (all.may(s, 0, 60)) n++;
    expect(n).toBe(16);
  });
  it('rotor and pedal stay under the calls', () => {
    for (const s of ['rotor-loop', 'pedal'] as const) expect(MIX[s]!).toBeLessThan((MIX['call-help-f'] ?? 1) / 2);
  });
});

describe('menus', () => {
  it('moving, choosing, going back and what cannot be done', () => {
    const say = (sc: typeof TITLE, a: Parameters<typeof step>[1], secure = true) => menuSound(sc, step(sc, a, () => 'ABCDEF', secure), a);
    expect(say(TITLE, 'down')).toBe('menu-move'); expect(say(TITLE, 'ok')).toBe('menu-confirm'); expect(say(TITLE, 'left')).toBeNull();
    expect(say({ s: 'online', cursor: 0 }, 'ok', false)).toBe('shop-denied'); expect(say({ s: 'code', mode: 'solo', error: null }, 'back')).toBe('menu-move');
  });
  it('two pilots choosing: moving, being ready, starting', () => {
    const pair = step({ s: 'start', mode: 'pair', cursor: 0, reached: 0 }, 'ok').screen, by = (sc: Screen, code: string) => menuSound(sc, step(sc, { by: code }), { by: code });
    expect(by(pair, 'KeyD')).toBe('menu-move'); expect(by(pair, 'Space')).toBe('menu-confirm'); expect(by(pair, 'KeyM')).toBeNull(); expect(by(pair, 'Escape')).toBe('menu-move');
  });
  it('the sound screen: reached from Controls, louder, softer, off, and back; its lines fit and can be drawn', () => {
    const at = (cursor: number): Screen => ({ s: 'sound', cursor });
    expect(step({ s: 'controls', cursor: 2 }, 'ok').screen).toEqual(at(0)); expect(step(at(5), 'back').screen).toEqual({ s: 'controls', cursor: 2 }); expect(step(at(0), 'ok').screen).toEqual({ s: 'controls', cursor: 2 });
    const by = (cursor: number, a: 'ok' | 'left' | 'right') => { const e = step(at(cursor), a).effect; return e?.t === 'sound' ? `${e.step.what} ${e.step.by}` : null; };
    expect([by(1, 'ok'), by(2, 'ok'), by(3, 'ok'), by(4, 'ok'), by(5, 'ok'), by(0, 'left'), by(4, 'right')]).toEqual(['volume 1', 'volume -1', 'music 1', 'music -1', 'volume 0', 'volume -1', 'music 1']);
    expect(menuSound(at(1), step(at(1), 'ok'), 'ok')).toBeNull(); // it is heard by itself
    for (const sc of [at(0), { s: 'controls', cursor: 0 } as Screen]) itemRects(sc).forEach((r, i) => { expect(hitItem(sc, r.x + r.w / 2, r.y + r.h / 2)).toBe(i); expect(r.y + r.h - 8).toBeLessThan(sc.s === 'sound' ? 400 : 490); });
    for (const l of [...CREDIT_LINES, ...SOUND_ITEMS]) { expect(textWidth(l, 2), l).toBeLessThan(940); for (const ch of l.toUpperCase()) expect(FONT[ch], ch).toBeDefined(); }
  });
  it('the pause menu: Left, Right and Enter on Sound', () => {
    expect(menuItems(true)).toEqual(expect.arrayContaining(['Sound', 'Music']));
    expect([soundKey('Sound', 'left'), soundKey('Music', 'right'), soundKey('Sound', 'ok'), soundKey('Sound', 'up'), soundKey('Leave', 'ok')]).toEqual([{ what: 'volume', by: -1 }, { what: 'music', by: 1 }, { what: 'volume', by: 0 }, null, null]);
  });
  it.each([[true, 58], [false, 37]])('the pause menu: minus, value and plus are three places to click, no neighbour among them (touch %s)', (touch, least) => {
    using.touch = touch;
    for (const solo of [true, false]) {
      const items = menuItems(solo), places: Record<string, { x: number[]; y: number[] }> = {};
      const click = (x: number, y: number) => {
        const h = pauseHit(x, y, solo); if (!h) return;
        const p = places[`${items[h.item]} ${h.key}`] ??= { x: [x, x], y: [y, y] };
        p.x = [Math.min(p.x[0]!, x), Math.max(p.x[1]!, x)]; p.y = [Math.min(p.y[0]!, y), Math.max(p.y[1]!, y)];
      };
      // every place is far wider and taller than 8 px, so each edge is still found to the pixel
      for (let y = 0; y < 540; y += 8) for (let x = 0; x < 960; x++) click(x, y);
      for (let x = 0; x < 960; x += 8) for (let y = 0; y < 540; y++) click(x, y);
      expect(Object.keys(places).sort()).toEqual([...items.map(i => `${i} ok`), 'Sound left', 'Sound right', 'Music left', 'Music right'].sort());
      for (const i of ['Sound', 'Music']) {
        const [less, value, more] = ['left', 'ok', 'right'].map(k => places[`${i} ${k}`]!);
        expect(less!.x[1]).toBe(value!.x[0]! - 1); expect(more!.x[0]).toBe(value!.x[1]! + 1); expect(less!.y).toEqual(more!.y);
        for (const p of [less!, value!, more!]) expect(Math.min(p.x[1]! - p.x[0]!, p.y[1]! - p.y[0]!) + 1).toBeGreaterThanOrEqual(least);
        for (const l of touch ? [i, 'off', '10'] : [`${i}: off`, `${i}: 10`]) expect(textWidth(l, 3)).toBeLessThan(value!.x[1]! - value!.x[0]!);
      }
    }
    using.touch = false;
  });
  it('the workshop: buy, sell, too poor', () => {
    const rich = { ...EMPTY_PURSE, nuggets: 9999 }, b = stepShop(OPEN_SHOP, 'ok', rich), s = stepShop({ ...OPEN_SHOP, selling: true }, 'sell', b.purse), poor = stepShop(OPEN_SHOP, 'ok', EMPTY_PURSE);
    expect(UPGRADES.length).toBeGreaterThan(0);
    expect([shopSound(rich, b), shopSound(b.purse, s), shopSound(EMPTY_PURSE, poor), shopSound(rich, stepShop(OPEN_SHOP, 'right', rich))]).toEqual(['shop-buy', 'shop-sell', 'shop-denied', 'menu-move']);
  });
});

describe('settings', () => {
  const box = (text: string | null = null) => { let v = text; return { getItem: () => v, setItem: (_: string, t: string) => { v = t; } }; };
  it('are kept, and rubbish in the save is a fresh start', () => {
    const b = box(), s = new SoundStore(() => b); s.set({ volume: 3, muted: true });
    expect(new SoundStore(() => b).get()).toEqual({ volume: 3, music: 7, muted: true });
    expect(parseSound('{"v":2,"volume":99,"music":-1,"muted":"x"}')).toEqual({ volume: 7, music: 7, muted: false });
    expect(parseSound('{"v":1,"volume":3,"music":4,"muted":false}')).toEqual({ volume: 3, music: 7, muted: false }); // nobody had chosen that music volume
    expect(parseSound('nonsense')).toEqual({ volume: 7, music: 7, muted: false });
    expect(() => new SoundStore(() => { throw new Error('refused'); }).set({ volume: 1 })).not.toThrow();
  });
  it('muted or at 0 is silent', () => { expect(volumeOf({ volume: 0, music: 7, muted: false })).toBe(0); expect(volumeOf({ volume: 9, music: 7, muted: true })).toBe(0); expect(volumeOf({ volume: 10, music: 7, muted: false })).toBe(1); });
});

// ---------- the player, on a pretend browser ----------

const param = () => ({ value: 1, setTargetAtTime(v: number) { this.value = v; }, setValueAtTime(v: number) { this.value = v; }, cancelScheduledValues() { /* nothing planned here */ } });
function fakeBrowser(fetcher: (url: string) => Promise<Response> = async () => new Response(new ArrayBuffer(8))) {
  const sources: { started: boolean; stopped: boolean; loop: boolean; loopStart: number; loopEnd: number; playbackRate: ReturnType<typeof param>; buffer: unknown }[] = [], gains: { gain: ReturnType<typeof param> }[] = [];
  const node = { connect: (to: unknown) => to, disconnect: () => undefined };
  const ctx = {
    state: 'suspended', currentTime: 0, destination: {},
    resume: vi.fn(async () => { ctx.state = 'running'; }), suspend: vi.fn(async () => { ctx.state = 'suspended'; }),
    createGain: () => { const g = { ...node, gain: param() }; gains.push(g); return g; }, createBiquadFilter: () => ({ ...node, type: '', frequency: param() }), createStereoPanner: () => ({ ...node, pan: param() }),
    createDynamicsCompressor: () => ({ ...node, threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBufferSource: () => { const s = { ...node, started: false, stopped: false, loop: false, loopStart: 0, loopEnd: 0, buffer: null as unknown, playbackRate: param(), onended: null, start() { s.started = true; }, stop() { s.stopped = true; } }; sources.push(s); return s; },
    decodeAudioData: async () => ({ duration: 1 }),
  };
  const made = vi.fn(() => ctx as unknown as AudioContext), page = Object.assign(new EventTarget(), { hidden: false }), win = new EventTarget();
  const store = new SoundStore(() => ({ getItem: () => null, setItem: () => undefined }));
  const sound = new Sound({ context: made, fetch: fetcher as typeof fetch, store, page: page as unknown as Document });
  const key = (code: string, extra = {}) => win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false, ...extra }));
  return { sound, ctx, made, sources, gains, page, win, key, on: async () => { sound.attach(win as unknown as Window); await sound.load(); key('KeyW'); await vi.waitFor(() => expect(ctx.state).toBe('running')); await new Promise(r => setTimeout(r)); } };
}

describe('the player', () => {
  it('makes no sound engine before the first key or click, and playing then is no error', async () => {
    const b = fakeBrowser(); b.sound.attach(b.win as unknown as Window); await b.sound.load();
    b.sound.play({ sound: 'crash' }); expect(b.made).not.toHaveBeenCalled(); expect(b.sources).toHaveLength(0);
    b.key('KeyW'); await vi.waitFor(() => expect(b.ctx.state).toBe('running')); await new Promise(r => setTimeout(r));
    b.sound.play({ sound: 'crash' }); expect(b.sources.filter(s => s.started)).toHaveLength(1);
    b.key('KeyA'); expect(b.made).toHaveBeenCalledTimes(1);
  });
  it('a missing or broken file is silence', async () => {
    const b = fakeBrowser(async url => { if (url.includes('crash')) throw new Error('offline'); return new Response(null, { status: 404 }); }); await b.on();
    expect(() => { b.sound.play({ sound: 'crash' }); b.sound.play({ sound: 'splash' }); }).not.toThrow(); expect(b.sources).toHaveLength(0);
  });
  it('a browser without Web Audio is silence', () => {
    const s = new Sound({ context: () => { throw new Error('none'); }, fetch, store: new SoundStore(() => { throw new Error('x'); }), page: new EventTarget() as unknown as Document }), win = new EventTarget();
    s.attach(win as unknown as Window); expect(() => win.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }))).not.toThrow(); expect(() => s.play({ sound: 'crash' })).not.toThrow();
  });
  it('a biome\'s background is fetched when it starts, once, and not on other screens', async () => {
    const urls: string[] = [], b = fakeBrowser(async url => { urls.push(url); return new Response(new ArrayBuffer(8)); }); await b.on();
    const got = (biome: Level['biome']) => filesOf(biome).map(f => urls.filter(u => u.endsWith(`/${f}.mp3`)).length), run = (biome: Level['biome'], live: boolean) => b.sound.frame(world({ biome }), [], VIEW, T.dt, live);
    for (const biome of ['plains', 'caves'] as const) expect(new Set(got(biome))).toEqual(new Set([0]));
    run('plains', false); expect(new Set(got('plains'))).toEqual(new Set([0])); run('plains', true); run('plains', true); expect(new Set(got('plains'))).toEqual(new Set([1])); expect(new Set(got('caves'))).toEqual(new Set([0]));
  });
  it('a loop runs seamlessly between its marks, once, and ends when the level does', async () => {
    const b = fakeBrowser(); await b.on(); const w = world();
    for (let i = 0; i < 5; i++) { b.ctx.currentTime += T.dt; b.sound.frame(w, [], VIEW, T.dt, true); }
    const loops = b.sources.filter(s => s.loop); expect(loops).toHaveLength(1);
    expect([loops[0]!.loopStart, loops[0]!.loopEnd]).toEqual([LEAD, LEAD + LOOPS['rotor-loop']]);
    b.sound.frame(w, [], VIEW, 0, false); expect(loops[0]!.stopped).toBe(false); // it fades first
    b.ctx.currentTime += 2; b.sound.frame(w, [], VIEW, 0, false); expect(loops[0]!.stopped).toBe(true);
    b.sound.frame(w, [], VIEW, T.dt, true); expect(b.sources.filter(s => s.loop)).toHaveLength(2);
  });
  it('on from 0 comes back to a volume that can be heard', () => {
    const { sound } = fakeBrowser(); const by = (n: -1 | 0 | 1, what: 'volume' | 'music' = 'volume') => sound.change({ what, by: n }); for (let i = 0; i < 12; i++) by(-1);
    expect(sound.settings.volume).toBe(0); expect(by(0)).toBe('Sound: 7'); expect(by(0)).toBe('Sound: off'); expect(by(1)).toBe('Sound: 8');
    expect(by(0, 'music')).toBe('Music: off'); expect(by(0, 'music')).toBe('Music: 7'); expect(by(1, 'music')).toBe('Music: 8');
  });
  it('M mutes the music too, also when the effects are at 0', async () => {
    const b = fakeBrowser(); await b.on(); b.sound.set({ volume: 0 }); b.key('KeyM'); expect(musicOf(b.sound.settings)).toBe(0);
    b.key('KeyM'); expect(musicOf(b.sound.settings)).toBeGreaterThan(0); expect(b.sound.settings.volume).toBe(0);
  });
  it('asks for a key only while a gamepad press has not been enough', () => {
    const b = fakeBrowser(), now = vi.spyOn(performance, 'now').mockReturnValue(0); b.ctx.resume = vi.fn(async () => undefined); b.sound.attach(b.win as unknown as Window);
    expect(b.sound.blocked).toBe(false); b.key('Pad0Up'); expect(b.sound.blocked).toBe(false); now.mockReturnValue(1500); expect(b.sound.blocked).toBe(true);
    b.key('Pad0Up'); expect(b.sound.blocked).toBe(true); b.ctx.state = 'running'; expect(b.sound.blocked).toBe(false); now.mockRestore();
  });
  it('the music starts under the effects, at the same setting', () => { const s = parseSound(null); expect(20 * Math.log10(musicOf(s) / volumeOf(s))).toBeLessThan(-5); });
  it('is silent while the tab is hidden', async () => {
    const b = fakeBrowser(); await b.on(); b.page.hidden = true; b.page.dispatchEvent(new Event('visibilitychange')); expect(b.ctx.suspend).toHaveBeenCalled();
    b.page.hidden = false; b.page.dispatchEvent(new Event('visibilitychange')); expect(b.ctx.resume).toHaveBeenCalledTimes(2);
  });
  it('M mutes, but not held, with Ctrl, or while typing a code', async () => {
    const b = fakeBrowser(); await b.on(); const muted = () => b.sound.settings.muted;
    b.key('KeyM'); expect(muted()).toBe(true); b.key('KeyM', { repeat: true }); b.key('KeyM', { ctrlKey: true }); expect(muted()).toBe(true);
    b.sound.typing = () => true; b.key('KeyM'); expect(muted()).toBe(true); b.sound.typing = () => false; b.key('KeyM'); expect(muted()).toBe(false);
  });
});
