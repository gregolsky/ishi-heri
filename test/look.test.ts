import { doorX, waitX } from '../src/core/passengers';
import { describe, expect, it } from 'vitest';
import { GLYPHS } from '../src/app/glyphs';
import {
  CAST, castOf, copterLayers, MOOD, MOOD_ANIM, moodOf, THANKS_ANIM, drawnTilt, eventReaction, facingOf, FLAP, flapPattern, LOOK, nearest, newLook, pitchView, riderAnim, TURN_VIEWS, passengerPose, hopPath, HOP_ARC, CODE_BOW, codeBow, BOW, pilotBeat, PILOT_SPRITES, pilotSprite, poseOf, stepLook, WALK_FROM,
  type CopterLook,
} from '../src/app/look';
import { animOver, frameAt, frameNo, type Anim, type Manifest } from '../src/app/sprites';
import { IDLE, newCopter, stepCopter, type Copter } from '../src/core/copter';
import type { GameEvent } from '../src/core/events';
import { payment } from '../src/core/fare';
import { caveByNumber, testLevel } from '../src/core/level';
import { newWorld, stepWorld, type Passenger, type World } from '../src/core/world';
import { hostSystems } from '../src/core/game';
import { LEVELS } from '../src/level/levels';
import { seconds, T } from './helpers';
import manifest from '../public/sprites/manifest.json';

const MT = T.maxTilt;
const copter = (set: Partial<Copter> = {}): Copter => Object.assign(newCopter(0, 'hero-b', { x: 0, y: 0 }, T), { ground: false }, set);
/** Steps a look for `s` seconds at 60 Hz with the same copter, events only on the first step. */
function run(c: Copter, s: number, events: GameEvent[] = [], l: CopterLook = newLook()) {
  for (let i = 0; i < Math.round(s * 60); i++) l = stepLook(l, c, i ? [] : events, 1 / 60, T);
  return l;
}

describe('copter facing and turn', () => {
  it('faces where the pilot leans, else where it travels, else keeps facing', () => {
    expect(facingOf(copter({ ang: -20, vx: 200 }), 1)).toBe(-1);
    expect(facingOf(copter({ ang: 0, vx: -100 }), 1)).toBe(-1);
    expect(facingOf(copter({ ang: 5, vx: -30 }), -1)).toBe(1);
    expect(facingOf(copter({ ang: 0, vx: -100, ground: true }), 1)).toBe(1);
  });
  it('holding a lean completes one turn even if a wall bounces travel the other way', () => {
    const c = copter({ ang: -T.maxTilt, vx: 200 });
    let l = newLook(), changes = 0;
    for (let i = 0; i < 120; i++) {
      c.vx = i % 12 < 6 ? 200 : -200;
      const next = stepLook(l, c, [], 1 / 60, T);
      if (next.facing !== l.facing) changes++;
      l = next;
    }
    expect(changes).toBe(1);
    expect(poseOf(l, c, MT).turning).toBe(false);
  });
  it('a change of facing plays the turn views from yaw 0 to 180, unflipped, then flips', () => {
    const c = copter({ ang: -30 });
    const start = poseOf(run(c, 1 / 60), c, MT), mid = poseOf(run(c, 0.3), c, MT), end = poseOf(run(c, 1), c, MT);
    expect(start.view).toBe('p0');
    expect(start.turning).toBe(true);
    expect(TURN_VIEWS.indexOf(mid.view)).toBeGreaterThan(0);
    expect(mid.flip).toBe(false);
    expect(end.turning).toBe(false);
    expect(end.flip).toBe(true);
  });
  it('turning back to the right runs the yaws 180 down to 0', () => {
    const left = run(copter({ ang: -30 }), 1), c = copter({ ang: 30 });
    expect(poseOf(run(c, 1 / 60, [], left), c, MT).view).toBe('y180');
  });
});

describe('drawn tilt', () => {
  it('scales the physics lean down to at most ±drawnTiltMax, linearly, snapped to tiltStep', () => {
    expect(drawnTilt(T.maxTilt, T.maxTilt)).toBe(12); // 13 snapped to the 3° grid
    expect(drawnTilt(-T.maxTilt, T.maxTilt)).toBe(-12);
    expect(drawnTilt(T.maxTilt / 2, T.maxTilt)).toBe(6); // 6.5 -> 6
    expect(drawnTilt(2, T.maxTilt)).toBe(0); // small leans draw level: no crawling jaggies
    expect(drawnTilt(90, T.maxTilt)).toBe(12);
    for (let a = -35; a <= 35; a++) expect(Math.abs(drawnTilt(a, T.maxTilt)) % LOOK.tiltStep).toBe(0);
  });
});

describe('pitch views', () => {
  it('the lean picks the nearest 3° pitch frame, ±12 at full lean, nose down when leaning the way it faces', () => {
    expect(pitchView(T.maxTilt, 1, MT)).toBe('p+12');
    expect(pitchView(-T.maxTilt, -1, MT)).toBe('p+12'); // mirrored: still nose down
    expect(pitchView(-T.maxTilt, 1, MT)).toBe('p-12'); // leaning back
    expect(pitchView(T.maxTilt / 2, 1, MT)).toBe('p+6');
    expect(pitchView(1, -1, MT)).toBe('p0');
  });
  it('a flying copter, not turning, shows its pitch view', () => {
    const c = copter({ ang: 20 });
    expect(poseOf(run(c, 1), c, MT).view).toBe('p+6');
  });
});

describe('turning', () => {
  it('holding a lean turns the copter round once, then it stays facing that way', () => {
    for (const [hold, face] of [['left', -1], ['right', 1]] as const) {
      const c = copter({ x: 1000, y: 400, vx: -face * 300 }), lv = testLevel(), views: string[] = [];
      let l = newLook(), turns = 0;
      for (let i = 0; i < 180; i++) {
        stepCopter(c, { ...IDLE, up: i % 2 === 0, [hold]: true }, lv, T, []);
        const was = l.facing; l = stepLook(l, c, [], 1 / 60, T); if (l.facing !== was) turns++;
        views.push(poseOf(l, c, MT).view);
      }
      expect(turns, hold).toBeLessThanOrEqual(1);
      expect(l.facing, hold).toBe(face);
      expect(new Set(views.slice(-60)).size, `${hold}: still turning at the end`).toBe(1);
    }
  });
});

describe('rotor and wings', () => {
  it('at full speed the rotor never freezes: it cycles 4 distinct blur phases, a new one at least every 2 ticks', () => {
    const c = copter();
    let l = run(c, 0.5);
    const seen: number[] = [];
    for (let i = 0; i < 16; i++) { l = stepLook(l, c, [], 1 / 60, T); const p = poseOf(l, c, MT); expect(p.blur).toBe(true); seen.push(p.rotor % 4); }
    expect(new Set(seen).size).toBe(4);
    for (let i = 2; i < seen.length; i++) expect(seen[i] === seen[i - 1] && seen[i] === seen[i - 2], `ticks ${i - 2}..${i}`).toBe(false);
    // a new phase every tick, in a scrambled order: stepping them in order read as the blade turning slowly (wagon wheel)
    for (let i = 1; i < seen.length; i++) expect(seen[i], `tick ${i}`).not.toBe(seen[i - 1]);
    const steps = new Set(seen.slice(1).map((v, i) => (v - seen[i]! + 4) % 4));
    expect(steps.size, 'no steady direction').toBeGreaterThan(1);
    for (const v of ['p0', 'p+12', 'y90']) expect((manifest as unknown as Manifest).sprites['copter-v5']!.anims[`blur:${v}`]!.frames, v).toHaveLength(4);
  });
  it('unwinding drops to plain blade frames that still turn', () => {
    const c = copter({ unwind: 1 }), frames = new Set<number>(); let l = run(c, 0.5);
    for (let i = 0; i < 16; i++) { l = stepLook(l, c, [], 1 / 60, T); const p = poseOf(l, c, MT); expect(p.blur).toBe(false); frames.add(p.rotor); }
    expect(frames.size).toBeGreaterThanOrEqual(4);
  });
  it('after landing it spins down to slow blades', () => {
    const air = run(copter(), 0.5), c = copter({ ground: true });
    expect(run(c, 0.1, [], air).spin).toBeLessThan(air.spin);
    const settled = run(c, 3, [], air);
    expect(poseOf(settled, c, MT).blur).toBe(false);
    expect(settled.spin).toBe(LOOK.idleSpin);
  });
  it('a wing beat is 2 frames climbing, 3 hovering, 4 descending', () => {
    expect(flapPattern(copter({ vy: -300 }))).toBe(FLAP.climb);
    expect(flapPattern(copter({ vy: 0 }))).toBe(FLAP.hover);
    expect(flapPattern(copter({ vy: 300 }))).toBe(FLAP.descend);
    expect([FLAP.climb.length, FLAP.hover.length, FLAP.descend.length]).toEqual([2, 3, 4]);
  });
  it('wings rest (angle 0) when landed and beat in 0.1 s climbing, 0.15 hovering, 0.2 descending', () => {
    expect(poseOf(run(copter({ ground: true }), 1), copter({ ground: true }), MT).wing).toBe(0);
    const beats = (c: Copter) => { let l = newLook(), n = 0; for (let i = 0; i < 60; i++) { const f = l.flap; l = stepLook(l, c, [], 1 / 60, T); if (l.flap < f) n++; } return n; };
    const within = (n: number, lo: number, hi: number) => { expect(n).toBeGreaterThanOrEqual(lo); expect(n).toBeLessThanOrEqual(hi); };
    within(beats(copter({ vy: -300 })), 9, 10); // 1 s / 0.1 s (float rounding may lose the last wrap)
    within(beats(copter({ vy: 0 })), 6, 7);
    within(beats(copter({ vy: 300 })), 4, 5);
  });
  it('the crank turns once per wing beat', () => {
    const c = copter({ vy: 0 }), steps = new Set<number>();
    let l = newLook();
    for (let i = 0; i < 9; i++) { l = stepLook(l, c, [], 1 / 60, T); steps.add(poseOf(l, c, MT).crank); } // 0.15 s = one hover beat
    expect(steps.size).toBeGreaterThanOrEqual(7);
  });
  it('a view takes the nearest wing angle it has', () => {
    expect(nearest([-40, -20, 20, 60], 0)).toBe(-20);
    expect(nearest([60, -40], 20)).toBe(60);
  });
});

describe('water animations', () => {
  it('in the water no one shows more than 44% of their standing height above the line (grandpa sat a quarter too high)', () => {
    const sprites = manifest.sprites as unknown as Record<string, { anims: Record<string, Anim> }>;
    for (const id of Object.values(CAST).flat()) {
      const stand = sprites[id]!.anims.idle!.frames[0]!.h;
      // a frame's top is its anim's topmost opaque row, so ay is the most that shows above the line; +5 px for raised arms
      for (const k of ['swim', 'drown']) expect(sprites[id]!.anims[k]!.frames[0]!.ay, `${id} ${k}`).toBeLessThanOrEqual(Math.round(0.44 * stand) + 5);
    }
    expect(sprites['oldman-b']!.anims.swim!.frames[0]!.ay).toBe(38); // was 46 before; 35 put his chin on the line
  });
  const FACE_UP: Record<string, number> = { 'dinoman-b': 5, 'oldman-b': 3 };
  it('lying in the water (the side-view stroke, pigman-a\'s flail), the lower half of the body is under: head and leading arm above', () => {
    const sprites = manifest.sprites as unknown as Record<string, { anims: Record<string, Anim> }>;
    for (const id of Object.values(CAST).flat()) for (const k of id === 'pigman-a' ? ['swim', 'drown'] : ['swim']) {
      const f = sprites[id]!.anims[k]!.frames[0]!;
      // the two whose face the half rule put under sit up to 5 px higher
      expect(f.ay / f.h, `${id} ${k}: share of the lying body above the line`).toBeLessThanOrEqual(0.53 + (FACE_UP[id] ?? 0) / f.h);
      expect(f.ay / f.h, `${id} ${k}: the head stays out`).toBeGreaterThanOrEqual(0.35);
    }
  });
  it('every passenger has a swimming stroke and a drowning flail packed into the game', () => {
    for (const id of Object.values(CAST).flat()) {
      const { swim, drown } = (manifest.sprites as unknown as Record<string, { anims: Record<string, Anim> }>)[id]!.anims;
      for (const [k, a] of [['swimming', swim!], ['drowning', drown!]] as const) {
        expect(a.frames.length, `${id} ${k}`).toBeGreaterThanOrEqual(4); // SpriteCook strips run 4 to 8 frames (short ones ping-pong)
        expect(a.frames.every(f => f.ay >= 0 && f.ay < f.h), `${id} ${k}: waterline inside the frame`).toBe(true);
        // one waterline for the whole anim, so the body never jumps between frames
        expect(new Set(a.frames.map(f => `${f.ax},${f.ay}`)).size, `${id} ${k}: steady anchor`).toBe(1);
      }
    }
  });
});

describe('pilot reactions', () => {
  it('bonk on a crash, hard landing or ptero hit of this copter only; cheer on delivery or level clear', () => {
    expect(eventReaction([{ type: 'hardLanding', copter: 0 }], 0)).toBe('bonk');
    expect(eventReaction([{ type: 'pteroHit', copter: 0, dir: 1 }], 0)).toBe('bonk');
    expect(eventReaction([{ type: 'crash', copter: 1 }], 0)).toBeNull();
    expect(eventReaction([{ type: 'delivered', copter: 0, passenger: 1, pay: payment({ value: 50 }, T) }], 0)).toBe('cheer');
    expect(eventReaction([{ type: 'levelClear' }], 0)).toBe('cheer');
    expect(eventReaction([{ type: 'levelClear' }, { type: 'crash', copter: 0 }], 0)).toBe('bonk');
  });
  it('a wall bounce (travel reverses in one step) bonks', () => {
    const l = stepLook({ ...newLook(), vx: 200 }, copter({ vx: -70 }), [], 1 / 60, T);
    expect(l.reaction).toBe('bonk');
  });
  it('an event reaction holds about 0.8 s, flipping with seated, then clears', () => {
    const c = copter(), ev: GameEvent[] = [{ type: 'hardLanding', copter: 0 }];
    expect(poseOf(run(c, 1 / 60, ev), c, MT).pilot).toBe('bonk');
    const flipped = poseOf(run(c, LOOK.blink + 2 / 60, ev), c, MT);
    expect(flipped.pilot).toBe('seated');
    expect(flipped.glyph).toBe('bonk');
    expect(run(c, 0.7, ev).reaction).toBe('bonk');
    expect(run(c, 1, ev).reaction).toBeNull();
  });
  it('scared above the speed threshold, panting when out of breath', () => {
    expect(run(copter({ vx: T.wallCrashSpeed }), 0.1).reaction).toBe('scared');
    expect(run(copter({ stamina: 10 }), 0.1).reaction).toBe('panting');
    expect(run(copter(), 0.1).reaction).toBeNull();
  });
});

describe('copter layer order', () => {
  it('a pedalling pilot in layers: far leg and body behind the crank, near leg in front, tub front over both', () => {
    const o = copterLayers(true), at = (l: string) => o.indexOf(l);
    expect(at('pedal-far')).toBeLessThan(at('crank'));
    expect(at('pedal-body')).toBeLessThan(at('crank'));
    expect(at('pedal-near')).toBeGreaterThan(at('crank'));
    expect(at('front')).toBeGreaterThan(at('pedal-near'));
    expect(at('rotor')).toBe(o.length - 1);
  });
  it('without pedal layers the riders draw over the crank, under the tub front', () => {
    const o = copterLayers(false);
    expect(o.indexOf('riders')).toBeGreaterThan(o.indexOf('crank'));
    expect(o.indexOf('front')).toBeGreaterThan(o.indexOf('riders'));
  });
});

describe('turn riders', () => {
  it('side views: pilot reacts, else pedals (if drawn), else sits; the passenger sits', () => {
    expect(riderAnim('side', 'pilot', 'bonk', true)).toEqual({ anim: 'bonk', flip: false });
    expect(riderAnim('side', 'pilot', 'seated', true)).toEqual({ anim: 'pedal', flip: false });
    expect(riderAnim('side', 'pilot', 'seated', false)).toEqual({ anim: 'seated', flip: false });
    expect(riderAnim('side', 'rear', 'cheer', true)).toEqual({ anim: 'seated', flip: false });
  });
  it('yaw 45-135 shows the front sprite; 157.5-180 the mirrored profile; v3b turn frames none', () => {
    expect(riderAnim('front', 'pilot', 'bonk', true)).toEqual({ anim: 'front', flip: false });
    expect(riderAnim('mirror', 'rear', 'seated', false)).toEqual({ anim: 'seated', flip: true });
    expect(riderAnim('none', 'pilot', 'seated', true)).toBeNull();
  });
  it('the v4/v5 manifest maps the yaws to those modes, squeezing the front sprite to 82% at 45 and 135', () => {
    for (const id of ['copter-v4', 'copter-v5']) {
      const v = (manifest as unknown as Manifest).sprites[id]!.views!;
      expect(TURN_VIEWS.map(k => v[k]!.riders)).toEqual(['side', 'side', 'front', 'front', 'front', 'front', 'front', 'mirror', 'mirror']);
      expect([v.y45!.squeeze, v.y90!.squeeze, v.y135!.squeeze]).toEqual([0.82, 1, 0.82]);
    }
  });
});

describe('passenger moods', () => {
  const fare = T.fare, after = (s: number) => ({ value: fare.start - fare.decayPerSecond * s });
  it('calm, then bored, then impatient as the wait (read from the fare) grows', () => {
    expect(moodOf(after(0), fare)).toBe('calm');
    expect(moodOf(after(MOOD.boredAfter), fare)).toBe('bored');
    expect(moodOf(after(MOOD.impatientAfter + 5), fare)).toBe('impatient');
    expect(moodOf(after(T.impatientAfter - 0.1), fare), 'the stats count impatience from the same moment').not.toBe('impatient');
    expect(moodOf(after(T.impatientAfter), fare)).toBe('impatient');
  });
  it('calm breathes, bored is P1, impatient is P2, thanks is P6', () => {
    expect(MOOD_ANIM).toEqual({ calm: 'idle', bored: 'P1', impatient: 'P2' });
    expect(THANKS_ANIM).toBe('P6');
  });
  it('every cast member has the three moods and thanks', () => {
    const m = manifest as unknown as Manifest;
    for (const id of Object.values(CAST).flat()) for (const k of ['idle', 'P1', 'P2', 'P6']) expect(m.sprites[id]!.anims[k], `${id} ${k}`).toBeDefined();
    expect(m.sprites['oldman-a']!.anims.P6!.loop).toBe(false);
  });
});

describe('characters', () => {
  it('lobby pilots map to their 3-head sprites; unknown flies as the first', () => {
    expect(pilotSprite('heroine-c')).toBe('heroine-c-3h');
    expect(pilotSprite('nobody')).toBe(PILOT_SPRITES[0]);
  });
  it('every one of the 12 cast plays fares of one weight, picked by passenger id', () => {
    expect(new Set(Object.values(CAST).flat()).size).toBe(12);
    expect(castOf({ id: 0, weight: 'heavy' })).toBe(CAST.heavy[0]);
    expect(castOf({ id: 5, weight: 'light' })).toBe(CAST.light[1]);
  });
  const w = newWorld(testLevel(), ['hero-b'], T), cave = caveByNumber(w.level, 1);
  const p = (set: Partial<Passenger>): Passenger => ({ id: 0, from: 1, to: 2, weight: 'normal', state: 'waiting', copter: null, x: waitX(w, 1), y: cave.floor, vx: 0, vy: 0, air: 0, value: 100, back: 0, ...set });
  it('waiting: breathing idle standing on the cave floor', () => {
    expect(passengerPose(p({}), w)).toMatchObject({ anim: 'idle', /* calm: fresh fare */ y: cave.floor, flip: false, copter: null });
  });
  it('walking: walks right back to the waiting spot (the pad\'s right end) as the respawn delay runs out', () => {
    const spot = passengerPose(p({}), w).x;
    // the world walks them in (core walkHome); the drawing shows where they are, facing the spot
    expect(passengerPose(p({ state: 'walking', x: spot - WALK_FROM }), w)).toMatchObject({ anim: 'walk', flip: false, x: spot - WALK_FROM });
  });
  // review, 2026-12-26: stepping aside for a full copter they slid in the standing pose, or walked facing away
  describe('stepping aside for a full copter parked over the spot', () => {
    const full = () => {
      const f = newWorld(testLevel(), ['hero-b'], T);
      Object.assign(f.copters[0]!, { x: waitX(f, 1) - 60, y: cave.floor - T.copter.h / 2, ground: true });
      f.passengers.push(p({ id: 99, from: 2, to: 2, state: 'riding', copter: 0 }));
      return f;
    };
    const aside = waitX(w, 1) - 60 - T.copter.drawn / 2 - T.overboard.body.w / 2 - 2;
    it('waiting under it, they walk to the side, facing it; once there they stand', () => {
      const f = full();
      expect(passengerPose(p({ x: waitX(f, 1) }), f)).toMatchObject({ anim: 'walk', flip: true });
      expect(passengerPose(p({ x: aside }), f).anim).not.toBe('walk');
    });
    it('out of the door or back from a knock, they face where they stop, not their spot behind the copter', () => {
      const f = full();
      expect(passengerPose(p({ state: 'walkingBack', x: aside + 50 }), f)).toMatchObject({ anim: 'walk', flip: true });
      expect(passengerPose(p({ state: 'emerging', x: aside - 50 }), f)).toMatchObject({ anim: 'walk', flip: false });
    });
    it('once it is gone they walk on to their spot', () => {
      const f = full(); f.copters[0]!.y = 200; f.copters[0]!.ground = false;
      expect(passengerPose(p({ x: aside }), f)).toMatchObject({ anim: 'walk', flip: false });
    });
    // review, 2026-12-26: drawn from the time left alone, the walk-in jumped 154 px when a copter set down, and could start over air
    const walkIn = (f: World, q: Passenger, each: (x: number, i: number) => void) => {
      Object.assign(q, { state: 'landed' as Passenger['state'], x: 900, y: 500, back: T.dt }); // landed somewhere else: they come home on foot
      f.passengers.push(q);
      for (let i = 0; i < seconds(T.fare.respawnDelay + 2) && q.state !== 'waiting'; i++) { stepWorld(f, {}, hostSystems(f.copters.map(c => c.id))); if (['walking', 'waiting'].includes(q.state)) each(passengerPose(q, f).x, i); }
    };
    it('coming home on foot, a copter setting down over the spot and leaving again moves them smoothly, and they stop clear of it', () => {
      const f = newWorld(testLevel(), ['hero-b'], T), c = f.copters[0]!; f.passengers.length = 0;
      f.passengers.push(p({ id: 99, from: 2, to: 2, state: 'riding', copter: 0 }));
      Object.assign(c, { x: 1200, y: 300, ground: false });
      const q = p({ id: 5 }); let last = NaN, step = 0;
      walkIn(f, q, (x, i) => {
        if (i === 60) Object.assign(c, { x: waitX(f, 1) - 60, y: cave.floor - T.copter.h / 2, ground: true, vx: 0, vy: 0 }); // sets down
        if (i === 120) Object.assign(c, { x: 1200, y: 300, ground: false }); // and leaves
        if (i === 140) Object.assign(c, { x: waitX(f, 1) - 60, y: cave.floor - T.copter.h / 2, ground: true, vx: 0, vy: 0 }); // and back for good
        if (!Number.isNaN(last)) step = Math.max(step, Math.abs(x - last)); last = x;
      });
      expect(step).toBeLessThanOrEqual(3 * T.walk.speed * T.dt + 1e-9);
      expect(q.state).toBe('waiting');
      expect(q.x).toBe(last); // the world and the drawing agree
      expect(Math.abs(q.x - c.x)).toBeGreaterThanOrEqual(T.copter.drawn / 2 + T.overboard.body.w / 2);
    });
    it('the walk-in is always over their own pad, wherever a full copter is parked on it', () => {
      for (const lv of LEVELS) for (const k of lv.caves) for (let at = k.x; at <= k.x + k.w; at += 40) {
        const f = newWorld({ ...lv, ptero: null }, ['hero-b'], T), c = f.copters[0]!; f.passengers.length = 0;
        f.passengers.push(p({ id: 99, from: k.n === 1 ? 2 : 1, to: k.n === 1 ? 2 : 1, state: 'riding', copter: 0 }));
        Object.assign(c, { x: at, y: k.floor - T.copter.h / 2, ground: true, vx: 0, vy: 0 });
        const q = Object.assign(p({ id: 5, from: k.n }), { state: 'landed' as Passenger['state'], back: T.dt, x: k.x + k.w / 2, y: k.floor }); f.passengers.push(q);
        for (let i = 0; i < seconds(T.fare.respawnDelay) + 30 && q.state !== 'waiting'; i++) {
          stepWorld(f, {}, hostSystems([0]));
          if (q.state === 'walking') { const x = passengerPose(q, f).x; expect(x >= k.x && x <= k.x + k.w, `${lv.name} cave ${k.n}, copter at ${at}: ${x}`).toBe(true); }
        }
      }
    }, 60000);
  });
  it('waiting and bored: P1 with the … bubble over their head; calm and impatient have none', () => {
    const bored = T.fare.start - (MOOD.boredAfter + 1) * T.fare.decayPerSecond, impatient = T.fare.start - (MOOD.impatientAfter + 1) * T.fare.decayPerSecond;
    expect(passengerPose(p({ value: bored }), w)).toMatchObject({ anim: 'P1', glyph: 'bored' });
    expect(passengerPose(p({}), w).glyph).toBeUndefined();
    expect(passengerPose(p({ value: impatient }), w).glyph).toBeUndefined();
    expect(GLYPHS.bored.rows.slice(0, 12).every(r => r.length === 18)).toBe(true); // 18×12 bubble, readable at 1×
  });
  it('riding: seated in the copter', () => {
    expect(passengerPose(p({ state: 'riding', copter: 0 }), w)).toMatchObject({ anim: 'seated', copter: 0 });
  });
  it('boarding: walks at their x, facing the copter', () => {
    w.copters[0]!.x = cave.x + 20;
    expect(passengerPose(p({ state: 'boarding', copter: 0 }), w)).toMatchObject({ anim: 'walk', x: waitX(w, 1), flip: true, alpha: 1 });
  });
  it('the code bow: youngwoman-d, pigman-a and youngwoman-a bow their still with a ♪ instead of their P6', () => {
    expect(CODE_BOW).toEqual(['youngwoman-d', 'pigman-a', 'youngwoman-a']);
    const all = (['light', 'normal', 'heavy'] as const).flatMap(weight => [0, 1, 2, 3, 4, 5].map(id => p({ id, weight, state: 'thanking', back: T.walk.thanks })));
    const bowers = all.filter(q => CODE_BOW.includes(castOf(q)));
    expect(new Set(bowers.map(castOf))).toEqual(new Set(CODE_BOW)); // all three are in the cast
    for (const q of bowers) expect(passengerPose(q, w)).toMatchObject({ anim: 'idle', bow: 0, glyph: 'cheer' });
    const other = all.find(q => !CODE_BOW.includes(castOf(q)))!;
    expect(passengerPose(other, w)).toMatchObject({ anim: THANKS_ANIM });
    expect(passengerPose(other, w).bow).toBeUndefined();
  });
  it('the code bow dips to its depth mid-way over 8 frames and is back up after', () => {
    const at = (k: number) => codeBow((k + 0.5) * BOW.ms / 1000);
    expect(at(0)).toBe(0);
    expect(Math.max(...[1, 2, 3, 4, 5, 6].map(at))).toBe(BOW.depth);
    expect(at(BOW.frames - 1)).toBe(0);
    expect(at(BOW.frames + 3)).toBe(0);
  });
  it('a reaction alternates with seated; cheer uses its two takes in turn', () => {
    const b = LOOK.blink;
    expect([0, 1, 2, 3, 4].map(k => pilotBeat('cheer', (k + 0.5) * b))).toEqual(['cheer', 'seated', 'cheer2', 'seated', 'cheer']);
    expect([0, 2].map(k => pilotBeat('bonk', (k + 0.5) * b))).toEqual(['bonk', 'bonk']);
    expect(pilotBeat(null, 0)).toBe('seated');
  });
  it('a one-shot anim is over once played through; a loop never is', () => {
    const f = (ms: number) => ({ x: 0, y: 0, w: 1, h: 1, ax: 0, ay: 0, ms });
    expect(animOver({ sheet: 0, loop: false, frames: [f(100), f(100)] }, 0.19)).toBe(false);
    expect(animOver({ sheet: 0, loop: false, frames: [f(100), f(100)] }, 0.2)).toBe(true);
    expect(animOver({ sheet: 0, loop: true, frames: [f(100)] }, 5)).toBe(false);
  });
  it('a hop arcs from the ground to the seat cushion, HOP_ARC over the line at its middle', () => {
    expect(hopPath([0, 100], [40, 60], 0)).toEqual([0, 100]);
    expect(hopPath([0, 100], [40, 60], 1)).toEqual([40, 60]);
    expect(hopPath([0, 100], [40, 60], 0.5)).toEqual([20, 80 - HOP_ARC]);
  });
  it('hopIn goes from the ground (u 0) to the seat (u 1); hopOut the other way; both on their still walk frame', () => {
    expect(passengerPose(p({ state: 'hopIn', copter: 0, back: T.walk.hop }), w)).toMatchObject({ anim: 'walk', t: 0, copter: null, hop: { copter: 0, u: 0 } });
    expect(passengerPose(p({ state: 'hopIn', copter: 0, back: 0 }), w).hop!.u).toBe(1);
    expect(passengerPose(p({ state: 'hopOut', copter: 0, back: T.walk.hop }), w).hop!.u).toBe(1);
    expect(passengerPose(p({ state: 'hopOut', copter: 0, back: T.walk.hop / 2 }), w)).toMatchObject({ y: caveByNumber(w.level, 2).floor, hop: { u: 0.5 } });
  });
  it('leaving, thanking and entering are drawn at the destination cave: walk to the door, P6, fade into the door', () => {
    const c2 = caveByNumber(w.level, 2), left = c2.x + 10;
    expect(passengerPose(p({ state: 'leaving', x: left }), w)).toMatchObject({ anim: 'walk', x: left, y: c2.floor, flip: false });
    expect(passengerPose(p({ state: 'thanking', x: doorX(c2), back: T.walk.thanks }), w)).toMatchObject({ anim: THANKS_ANIM, t: 0 });
    expect(passengerPose(p({ state: 'entering', back: T.walk.enter / 2 }), w).alpha).toBeCloseTo(0.5);
  });
});

describe('sprite frames', () => {
  const f = (ms: number) => ({ x: 0, y: 0, w: 1, h: 1, ax: 0, ay: 0, ms });
  const a: Anim = { sheet: 0, loop: true, frames: [f(100), f(200)] };
  it('a loop wraps; a one-shot holds its last frame', () => {
    expect(frameAt(a, 0.05)).toBe(a.frames[0]);
    expect(frameAt(a, 0.15)).toBe(a.frames[1]);
    expect(frameAt(a, 0.35)).toBe(a.frames[0]);
    expect(frameAt({ ...a, loop: false }, 5)).toBe(a.frames[1]);
  });
  it('game-timed frame numbers wrap both ways', () => {
    expect(frameNo(a, 3)).toBe(a.frames[1]);
    expect(frameNo(a, -1)).toBe(a.frames[1]);
  });
  it('glyphs are rectangles of ink, outline and blank', () => {
    for (const g of Object.values(GLYPHS)) for (const r of g.rows) { expect(r.length).toBe(g.rows[0]!.length); expect(r).toMatch(/^[#o.]+$/); }
  });
});

describe('sprite manifest (npm run build:sprites)', () => {
  const m = manifest as unknown as Manifest;
  it('every pilot has both cheer takes; the tree idles on 14 frames; thank-you bows play once', () => {
    for (const id of PILOT_SPRITES) expect(Object.keys(m.sprites[id]!.anims)).toEqual(expect.arrayContaining(['cheer', 'cheer2', 'panting']));
    expect(m.sprites['tree-a']!.anims.idle!.frames).toHaveLength(14);
    for (const s of Object.values(m.sprites)) if (s.anims.P6) expect(s.anims.P6.loop).toBe(false);
  });
  it('has every cast member walking, waiting and seated, and every pilot seated', () => {
    for (const id of Object.values(CAST).flat()) expect(Object.keys(m.sprites[id]!.anims)).toEqual(expect.arrayContaining(['idle', 'walk', 'seated']));
    for (const id of PILOT_SPRITES) expect(m.sprites[id]!.anims.seated).toBeDefined();
  });
  it('v5 is the default copter; v4 and v3b stay available; v5 has no tail rotor', () => {
    expect(m.copter).toBe('copter-v5');
    expect(m.sprites['copter-v4']!.views!.p0).toBeDefined();
    expect(m.sprites['copter-v3b']!.views!.p0).toBeDefined();
    expect(Object.keys(m.sprites['copter-v5']!.anims).some(k => k.startsWith('tail'))).toBe(false);
    expect(m.sprites['copter-v4']!.anims['tail:p0']).toBeDefined();
  });
  it.each(['copter-v4', 'copter-v5'])('every %s pitch and yaw view has its layers, wing frames per angle, and the pilot ahead of the passenger', id => {
    const c = m.sprites[id]!;
    for (const name of [...TURN_VIEWS, 'p-12', 'p-9', 'p-6', 'p-3', 'p+3', 'p+6', 'p+9', 'p+12']) {
      const v = c.views![name]!;
      for (const l of ['body', 'front', 'wingB', 'wingF', 'crank', 'rotor', 'blur']) expect(c.anims[`${l}:${name}`], `${l}:${name}`).toBeDefined();
      expect(c.anims[`wingF:${name}`]!.frames.length).toBe(v.wings.length);
      if (name.startsWith('p')) { if (id === 'copter-v4') expect(c.anims[`tailBlur:${name}`]).toBeDefined(); expect(v.seats.pilot[0]).toBeGreaterThan(v.seats.rear[0]); }
    }
  });
  it('pedal legs sit on the crank: anchored on the axle, and every side view says where its drawn axle is', () => {
    const c = m.sprites[m.copter]!;
    for (const [name, v] of Object.entries(c.views!)) if (v.riders === 'side') expect(v.pilotAxle, name).toBeDefined();
    // the p0 axle is the crank render's; the pilot's pedal frame anchor is its own axle, so the two meet
    expect(c.views!.p0!.pilotAxle).toEqual([184 - 131, 122 - 167]);
    for (const id of PILOT_SPRITES) for (const k of ['pedal', 'pedal-far', 'pedal-body', 'pedal-near']) expect(m.sprites[id]!.anims[k]!.frames, `${id} ${k}`).toHaveLength(8);
  });
  it('every rider has a front sprite for the turn', () => {
    for (const id of [...Object.values(CAST).flat(), ...PILOT_SPRITES]) expect(m.sprites[id]!.anims.front).toBeDefined();
  });
});

describe('sprite sheets', () => {
  it('loads only the sheets the game draws from: not the copter versions out of use', async () => {
    const { usedSheets } = await import('../src/app/sprites');
    const m = Object.values(import.meta.glob<Manifest>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
    const used = usedSheets(m), names = [...used].map(i => m.sheets[i]!);
    expect(names).toContain(`${m.copter}.png`);
    expect(names.filter(n => n.startsWith('copter'))).toEqual([`${m.copter}.png`]);
    for (const [id, sp] of Object.entries(m.sprites)) if (!id.startsWith('copter')) for (const a of Object.values(sp.anims)) expect(used.has(a.sheet)).toBe(true);
  });
});
