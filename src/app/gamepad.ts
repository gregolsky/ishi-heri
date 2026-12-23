/**
 * Gamepads. Each works like a key set of its own: a press goes out as a key event with the pad's own code (Pad0Up), so
 * flying, pause and menus take pads as they take keys. Browsers lay out known pads as "standard"; any other comes as raw
 * numbers in no fixed order, the d-pad as buttons or as axes. Those are not guessed: the player presses each action once.
 */

export type RawPad = Pick<Gamepad, 'index' | 'id' | 'mapping' | 'connected'> & { axes: readonly number[]; buttons: readonly Pick<GamepadButton, 'pressed' | 'value'>[] };
type RawPads = readonly (RawPad | null)[];
/** A button, or an axis pushed from where it rests towards `dir`. shortcut: a whole d-pad on one axis (Windows does that, Linux does not) cannot be set up; do it when such a pad turns up. */
export type Binding = { b: number } | { a: number; dir: 1 | -1; rest: number };
/** One binding per action, in PAD_ACTIONS order. */
export type PadMap = readonly Binding[];

/** The key each action presses (Pad0..., Pad1...), and what the set-up asks for. */
export const PAD_ACTIONS = [
  { key: 'Up', ask: 'Pedal' }, { key: 'Left', ask: 'Lean left' }, { key: 'Right', ask: 'Lean right' }, { key: 'Down', ask: 'Unwind: drop faster' },
  { key: 'Drop', ask: 'Stone' }, { key: 'Gear', ask: 'Workshop gear' }, { key: 'Menu', ask: 'Menu' },
] as const;
const stick = (a: number, dir: 1 | -1): Binding => ({ a, dir, rest: 0 });
/** The standard layout: d-pad or left stick, A, B or X, Start (https://www.w3.org/TR/gamepad/#remapping). */
const STANDARD: readonly (readonly Binding[])[] = [[{ b: 12 }, stick(1, -1)], [{ b: 14 }, stick(0, -1)], [{ b: 15 }, stick(0, 1)], [{ b: 13 }, stick(1, 1)], [{ b: 0 }], [{ b: 1 }, { b: 2 }], [{ b: 9 }]];

/** How far an axis must be from its rest to count as pressed, and to go on counting: worn sticks drift and tremble. */
const PRESS = 0.5, HOLD = 0.35;
const isOn = (p: RawPad, x: Binding, was: boolean) => 'b' in x ? !!p.buttons[x.b]?.pressed : ((p.axes[x.a] ?? x.rest) - x.rest) * x.dir > (was ? HOLD : PRESS);

/** The pads the browser shows: none before a pad's first button press. */
export function rawPads(): RawPads { try { return navigator.getGamepads(); } catch { return []; } } // missing, or forbidden by the page's policy

// ---------- setting a pad up ----------

export interface Setup {
  /** The pad being set up; null until one presses a button. */
  pad: number | null;
  id: string;
  rest: readonly number[];
  got: PadMap;
  /** The last press is still down: nothing counts until everything is let go. */
  held: boolean;
  note: string;
}
export const begin = (): Setup => ({ pad: null, id: '', rest: [], got: [], held: false, note: '' });
export const isDone = (s: Setup) => s.got.length === PAD_ACTIONS.length;

/** The next state of a set-up, from the pads as they are now; the same object if nothing changed. */
export function learn(s: Setup, raw: RawPads): Setup {
  if (isDone(s)) return s;
  if (s.pad === null) {
    const p = raw.find(q => q?.connected && q.buttons.some(b => b.pressed));
    return p ? { ...begin(), pad: p.index, id: p.id, held: true } : s;
  }
  const p = raw[s.pad];
  if (!p?.connected || p.id !== s.id) return { ...begin(), note: 'The gamepad was unplugged.' };
  const b = p.buttons.findIndex(q => q.pressed);
  if (s.held && !s.rest.length && b < 0) return { ...s, rest: [...p.axes], held: false }; // its first button is up: the axes are at rest
  const a = p.axes.findIndex((v, i) => Math.abs(v - (s.rest[i] ?? v)) > PRESS);
  if (s.held) return b < 0 && a < 0 ? { ...s, held: false } : s;
  if (b < 0 && a < 0) return s;
  const x: Binding = b >= 0 ? { b } : { a, dir: p.axes[a]! > s.rest[a]! ? 1 : -1, rest: s.rest[a]! };
  const same = s.got.findIndex(y => JSON.stringify(y) === JSON.stringify(x));
  return same < 0 ? { ...s, got: [...s.got, x], held: true, note: '' } : { ...s, held: true, note: `That is already ${PAD_ACTIONS[same]!.ask}.` };
}

// ---------- the pads set up before, kept in this browser ----------

const KEY = 'ugh2.pads', VERSION = 1;
const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
const isBinding = (x: unknown) => { const v = x as { b?: unknown; a?: unknown; dir?: unknown; rest?: unknown } | null; return whole(v?.b) || (whole(v?.a) && Math.abs(v!.dir as number) === 1 && Number.isFinite(v!.rest)); };

/** What was saved, without the pads that make no sense. Never a crash. */
export function parsePads(text: string | null): Record<string, PadMap> {
  try {
    const v = JSON.parse(text ?? '') as { v?: unknown; pads?: unknown } | null;
    if (v?.v === VERSION && v.pads) return Object.fromEntries(Object.entries(v.pads).filter(([, m]) => Array.isArray(m) && m.length === PAD_ACTIONS.length && m.every(isBinding)));
  } catch { /* not JSON: a fresh start */ }
  return {};
}

export class PadStore {
  private pads: Record<string, PadMap>;
  constructor(private storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    let text: string | null = null;
    try { text = storage().getItem(KEY); } catch { /* no storage: set-ups last until the page closes */ }
    this.pads = parsePads(text);
  }
  get(id: string): PadMap | null { return Object.hasOwn(this.pads, id) ? this.pads[id]! : null; }
  set(id: string, map: PadMap) {
    this.pads = { ...this.pads, [id]: map };
    try { this.storage().setItem(KEY, JSON.stringify({ v: VERSION, pads: this.pads })); } catch { /* as above */ }
  }
}

// ---------- pads in use ----------

interface Slot { index: number; id: string; map: readonly (readonly Binding[])[]; on: boolean[]; sent: boolean[] }

export class Pads {
  /** Up to two pads, as key sets 2 and 3 (keyboard.ts); each keeps its place until it is unplugged. */
  private slots: (Slot | null)[] = [null, null];
  /** `send`: a key goes down or up. */
  constructor(private send: (type: 'keydown' | 'keyup', code: string) => void, private store = new PadStore()) {}

  /** Is a pad ready to play, and by the standard layout or its own set-up? */
  get ready(): 'standard' | 'own' | null { const s = this.slots.find(Boolean); return !s ? null : s.map === STANDARD ? 'standard' : 'own'; }

  /** Is there a pad in place `i`? */
  has(i: number) { return !!this.slots[i]; }

  save(id: string, map: PadMap) {
    this.store.set(id, map);
    this.slots.forEach((s, i) => { if (s?.id === id) this.free(i); }); // taken up again with the new map
  }

  /** Once a frame. `focused`: does the game have the keys now? `lost`: a pad in use was unplugged; `strange`: a pad that needs setting up is being pressed. */
  poll(raw: RawPads, focused: boolean): { lost: boolean; strange: string | null } {
    let lost = false, strange: string | null = null;
    this.slots.forEach((s, i) => { if (s && !(raw[s.index]?.connected && raw[s.index]!.id === s.id)) { this.free(i); lost = true; } });
    for (const p of raw) {
      if (!p?.connected) continue;
      let i = this.slots.findIndex(s => s?.index === p.index);
      if (i < 0) {
        const own = this.store.get(p.id), map = own ? own.map(x => [x]) : p.mapping === 'standard' ? STANDARD : null;
        if (!map) { if (p.buttons.some(b => b.pressed)) strange = p.id; continue; }
        i = this.slots.indexOf(null);
        if (i < 0) continue; // a third pad
        // what is down already is no press: it only made the browser show the pad
        this.slots[i] = { index: p.index, id: p.id, map, on: map.map(xs => xs.some(x => isOn(p, x, false))), sent: map.map(() => false) };
      }
      const s = this.slots[i]!;
      s.map.forEach((xs, k) => {
        const was = s.on[k]!, on = xs.some(x => isOn(p, x, was));
        s.on[k] = on;
        if (s.sent[k] ? !on || !focused : on && !was && focused) this.key(i, s, k);
      });
    }
    return { lost, strange };
  }

  private key(i: number, s: Slot, k: number) { s.sent[k] = !s.sent[k]; this.send(s.sent[k] ? 'keydown' : 'keyup', `Pad${i}${PAD_ACTIONS[k]!.key}`); }
  private free(i: number) { const s = this.slots[i]!; s.sent.forEach((on, k) => { if (on) this.key(i, s, k); }); this.slots[i] = null; }
}
