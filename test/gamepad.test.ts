import { describe, expect, it } from 'vitest';
import { KeyboardInput } from '../src/app/keyboard';
import { begin, learn, PAD_ACTIONS, PadStore, Pads, parsePads, type PadMap, type RawPad, type Setup } from '../src/app/gamepad';
import { keyAction, padLines, step, type Screen } from '../src/app/menu';
import { shopKey } from '../src/app/workshop';

const button = (on: boolean) => ({ pressed: on, value: on ? 1 : 0 });
/** An old pad: ten buttons, the d-pad on axes 0 and 1, a stick that rests off centre on axis 2. */
const pad = (down: number[] = [], axes: number[] = [0, 0, 0.2], over: Partial<RawPad> = {}): RawPad =>
  ({ index: 0, id: 'old usb', mapping: '', connected: true, axes, buttons: Array.from({ length: 10 }, (_, i) => button(down.includes(i))), ...over });
const standard = (down: number[] = [], axes = [0, 0, 0, 0], over: Partial<RawPad> = {}) => pad(down, axes, { id: 'new', mapping: 'standard', buttons: Array.from({ length: 17 }, (_, i) => button(down.includes(i))), ...over });
/** Pedal on button 2, d-pad on the axes, stone 1, gear 0, menu 9. */
const PRESSES: RawPad[] = [pad([2]), pad([], [-1, 0, 0.2]), pad([], [1, 0, 0.2]), pad([], [0, 1, 0.2]), pad([1]), pad([0]), pad([9])];
const feed = (s: Setup, ...ps: (RawPad | null)[]) => ps.reduce((a, p) => learn(a, [p]), s);
const learnt = () => PRESSES.reduce((s, p) => feed(s, p, pad()), feed(begin(), pad([4]), pad()));
const memory = (text: string | null = null) => { const m = { text }; return { m, storage: () => ({ getItem: () => m.text, setItem: (_: string, t: string) => { m.text = t; } }) }; };
const rig = (map?: PadMap) => {
  const sent: string[] = [], store = new PadStore(memory().storage);
  if (map) store.set('old usb', map);
  return { sent, pads: new Pads((type, code) => sent.push(`${type === 'keydown' ? '+' : '-'}${code}`), store) };
};
const MAP: PadMap = [{ b: 2 }, { a: 0, dir: -1, rest: 0 }, { a: 0, dir: 1, rest: 0 }, { a: 1, dir: 1, rest: 0 }, { b: 1 }, { b: 0 }, { b: 9 }];

describe('setting up a gamepad', () => {
  it('asks for each action once and learns buttons and axes', () => {
    expect(learnt().got).toEqual(MAP);
    expect(MAP).toHaveLength(PAD_ACTIONS.length);
  });
  it('finds the pad by its first button, and that press is not an answer', () => {
    const s = feed(begin(), pad(), pad([3]));
    expect(s).toMatchObject({ pad: 0, id: 'old usb', got: [], held: true });
    expect(feed(s, pad([3]), pad([3])).got).toEqual([]);
  });
  it('one held button answers one question', () => expect(feed(begin(), pad([4]), pad(), pad([2]), pad([2]), pad([2])).got).toHaveLength(1));
  it('refuses the same input twice and says so', () => {
    const s = feed(begin(), pad([4]), pad(), pad([2]), pad(), pad([2]));
    expect(s.got).toHaveLength(1); expect(padLines(feed(s, pad())).join(' ')).toBe('Press Lean left 2 of 7. That is already Pedal.');
  });
  it('takes a stick\'s resting place into account', () => {
    const s = feed(begin(), pad([4]), pad([], [0, 0, 0.45]), pad([], [0, 0, 0.6]));
    expect(s.got).toEqual([]);
    expect(feed(s, pad([], [0, 0, 1])).got).toEqual([{ a: 2, dir: 1, rest: 0.45 }]);
  });
  it('starts over when the pad is unplugged', () => expect(learn(feed(begin(), pad([4]), pad(), pad([2])), [null])).toMatchObject({ pad: null, got: [] }));
  it('gives the same object while nothing changes', () => { const s = feed(begin(), pad([4]), pad()); expect(learn(s, [pad()])).toBe(s); expect(learn(learnt(), [pad([1])]).got).toHaveLength(7); });
});

describe('saved gamepads', () => {
  it('come back, per pad', () => {
    const { storage } = memory(); new PadStore(storage).set('old usb', MAP);
    expect(new PadStore(storage).get('old usb')).toEqual(MAP); expect(new PadStore(storage).get('other')).toBeNull();
    expect(new PadStore(storage).get('toString')).toBeNull();
  });
  it('damaged storage is empty, a damaged pad is dropped', () => {
    for (const t of [null, '', 'x', 'null', '[]', '{"v":1}', '{"v":2,"pads":{}}', '{"v":1,"pads":[1]}', '{"v":1,"pads":null}']) expect(parsePads(t), String(t)).toEqual({});
    const bad = [[], MAP.slice(1), [...MAP.slice(1), { b: -1 }], [...MAP.slice(1), { a: 0, dir: 2, rest: 0 }], [...MAP.slice(1), { a: 0, dir: 1, rest: null }], [...MAP.slice(1), null]];
    for (const m of bad) expect(parsePads(JSON.stringify({ v: 1, pads: { m, good: MAP } }))).toEqual({ good: MAP });
  });
  it('last for the visit when the browser refuses storage', () => { const s = new PadStore(() => { throw new Error('no'); }); s.set('a', MAP); expect(s.get('a')).toEqual(MAP); });
});

describe('a gamepad in play', () => {
  it('presses and releases keys of its own, once per press', () => {
    const { pads, sent } = rig(MAP);
    pads.poll([pad()], true); pads.poll([pad([1, 2])], true); pads.poll([pad([1, 2])], true); pads.poll([pad([2], [-1, 0, 0.2])], true); pads.poll([pad()], true);
    expect(sent).toEqual(['+Pad0Up', '+Pad0Drop', '+Pad0Left', '-Pad0Drop', '-Pad0Up', '-Pad0Left']);
  });
  it('ignores the press that made the browser show it, and a drifting stick', () => {
    const { pads, sent } = rig();
    pads.poll([standard([0])], true); pads.poll([standard([0], [0.3, -0.3, 0, 0])], true); expect(sent).toEqual([]);
    pads.poll([standard()], true); pads.poll([standard([0])], true); expect(sent).toEqual(['+Pad0Drop']);
  });
  it('a value trembling at the edge is one press', () => {
    const { pads, sent } = rig(); pads.poll([standard()], true);
    for (const x of [0.52, 0.48, 0.52, 0.48, 0.2]) pads.poll([standard([], [x, 0, 0, 0])], true);
    expect(sent).toEqual(['+Pad0Right', '-Pad0Right']);
  });
  it('gives nothing without the window\'s focus, and a button held on the way back is no press', () => {
    const { pads, sent } = rig(MAP); pads.poll([pad()], true); pads.poll([pad([2])], true); pads.poll([pad([2])], false); expect(sent).toEqual(['+Pad0Up', '-Pad0Up']);
    pads.poll([pad([1])], false); pads.poll([pad([1])], true); expect(sent).toHaveLength(2);
  });
  it('unplugged: lets go of its keys and says so once', () => {
    const { pads, sent } = rig(MAP); pads.poll([pad()], true); pads.poll([pad([2])], true);
    expect(pads.poll([null], true).lost).toBe(true); expect(sent.at(-1)).toBe('-Pad0Up'); expect(pads.poll([null], true).lost).toBe(false);
  });
  it('two pads are two sets; each keeps its place', () => {
    const { pads, sent } = rig(MAP), two = (a: RawPad | null, b: RawPad) => pads.poll([a, { ...b, index: 1 }], true);
    two(pad(), standard()); two(pad([1]), standard([0])); expect(sent).toEqual(['+Pad0Drop', '+Pad1Drop']);
    two(null, standard([0])); two(null, standard()); two(null, standard([0])); expect(sent.at(-1)).toBe('+Pad1Drop');
  });
  it('an unknown layout is not guessed: it is reported when pressed, and works once set up', () => {
    const { pads, sent } = rig(); expect(pads.poll([pad()], true).strange).toBeNull();
    expect(pads.poll([pad([1])], true).strange).toBe('old usb'); expect(sent).toEqual([]);
    pads.save('old usb', MAP); pads.poll([pad([9])], true); pads.poll([pad()], true); pads.poll([pad([1])], true); expect(sent).toEqual(['+Pad0Drop']);
  });
  it('reads as a pilot\'s keys, alone together with the keyboard', () => {
    const k = new KeyboardInput(); k.down('Pad0Up'); k.down('Pad1Drop'); k.down('KeyA');
    expect(k.read(0, 1)).toMatchObject({ up: false, left: true }); expect(k.read(2)).toMatchObject({ up: true, left: false, drop: false }); expect(k.read()).toMatchObject({ up: true, left: true, drop: true });
  });
  it('works the menus: pedal and lean move, the stone chooses, the gear button sells', () => {
    expect(['Up', 'Down', 'Left', 'Right', 'Drop', 'Menu', 'Gear'].map(k => keyAction(`Pad1${k}`))).toEqual(['up', 'down', 'left', 'right', 'ok', 'back', null]);
    expect(shopKey('Pad0Gear')).toBe('sell');
  });
});

describe('the gamepad screen', () => {
  const PAD: Screen = { s: 'pad', setup: begin() };
  it('opens from Controls, and Esc goes back there', () => {
    expect(step({ s: 'controls', cursor: 1 }, 'ok').screen.s).toBe('pad'); expect(step(PAD, 'back').screen).toEqual({ s: 'controls', cursor: 1 });
    expect(step({ s: 'title', cursor: 0 }, 'pad').screen.s).toBe('pad');
  });
  it('saves the pad when every action is known, and then goes on to the title', () => {
    const s = learnt(), done = step(PAD, { learnt: s });
    expect(done).toEqual({ screen: { s: 'pad', setup: s }, effect: { t: 'pad', id: 'old usb', map: MAP } });
    expect(step(done.screen, 'ok').screen).toEqual({ s: 'title', cursor: 0 }); expect(step(PAD, 'ok').screen).toBe(PAD);
  });
});
