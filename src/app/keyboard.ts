import type { PilotInput } from '../core/copter';

type KeySet = Record<keyof PilotInput, string>;
/**
 * One set per pilot on a shared keyboard: WASD's side and the arrows' side; alone, both work. Cheap keyboards lose the
 * third of some letter and arrow keys held together, but report Shift apart from them. Ctrl and Alt are left out: with
 * the other pilot's W, Ctrl closes the tab, and Alt opens the browser's menu.
 */
export const KEY_SETS: readonly [KeySet, KeySet] = [
  { up: 'KeyW', left: 'KeyA', right: 'KeyD', down: 'KeyS', drop: 'Space', useGear: 'ShiftLeft' },
  { up: 'ArrowUp', left: 'ArrowLeft', right: 'ArrowRight', down: 'ArrowDown', drop: 'Enter', useGear: 'ShiftRight' },
];

/** The keys the first and second gamepad press (gamepad.ts). */
const padSet = (n: 0 | 1): KeySet => ({ up: `Pad${n}Up`, left: `Pad${n}Left`, right: `Pad${n}Right`, down: `Pad${n}Down`, drop: `Pad${n}Drop`, useGear: `Pad${n}Gear` });
/** The keys the buttons on a touch screen press (touch.ts). */
export const TOUCH_SET: KeySet = { up: 'TouchUp', left: 'TouchLeft', right: 'TouchRight', down: 'TouchDown', drop: 'TouchDrop', useGear: 'TouchGear' };
/** Every way to fly: the two sides of the keyboard, then two gamepads, then touch. */
export const ALL_SETS: readonly KeySet[] = [...KEY_SETS, padSet(0), padSet(1), TOUCH_SET];

/** What the page needs to know of a key press. */
export type Press = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey'>;
/** Next to right Shift and Enter, and Firefox's quick find: its box would take the keys in mid-flight. */
const NEIGHBOURS = ['Slash', 'Quote'];
/** Must the browser be kept from acting on this key in a game? Never with Ctrl or Meta: those are its own shortcuts. */
export const blocks = (e: Pick<Press, 'code' | 'ctrlKey' | 'metaKey'>) =>
  !e.ctrlKey && !e.metaKey && (NEIGHBOURS.includes(e.code) || KEY_SETS.some(k => Object.values(k).includes(e.code)));

/** Collects key presses; `read` gives this tick's input, with `drop` and `useGear` true only once per press. */
export class KeyboardInput {
  private held = new Set<string>();
  /** Went down since they were last read. */
  private pressed = new Set<string>();
  /** `repeat`: the system repeating a held key. Not worked out from `held`: with both Shifts down, some never report one's release. */
  down(code: string, repeat = false) {
    if (!repeat) this.pressed.add(code);
    this.held.add(code);
  }
  up(code: string) { this.held.delete(code); }
  /** Keys stuck down when the window loses focus would keep pedalling forever. */
  clear() { this.held.clear(); this.pressed.clear(); }
  /** `which`: one pilot's sets (numbers into ALL_SETS), or none given for a pilot alone: all of them together. */
  read(...which: number[]): PilotInput {
    const sets = which.length ? which.map(i => ALL_SETS[i]!) : ALL_SETS;
    const any = (k: keyof PilotInput) => sets.some(s => this.held.has(s[k])), hit = (k: keyof PilotInput) => sets.filter(s => this.pressed.delete(s[k])).length > 0;
    return { up: any('up'), left: any('left'), right: any('right'), down: any('down'), drop: hit('drop'), useGear: hit('useGear') };
  }
  /** Meta (Cmd) chords are left out: a Mac never reports the release of a key held with it. */
  attach(target: Window) {
    target.addEventListener('keydown', e => { if (blocks(e)) e.preventDefault(); if (!e.metaKey) this.down(e.code, e.repeat); });
    target.addEventListener('keyup', e => this.up(e.code));
    target.addEventListener('blur', () => this.clear());
  }
}
