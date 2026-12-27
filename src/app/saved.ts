/** Something kept in this browser between visits, as one text under a key of its own. */
export type Box = Pick<Storage, 'getItem' | 'setItem'>;
/** The version every save carries. */
export const VERSION = 1;

/** The saved object, or null when there is none, or none of ours. Never a crash; what is in it must still be checked. */
export function savedObject(text: string | null): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text ?? '') as Record<string, unknown> | null;
    return v?.v === VERSION ? v : null;
  } catch { return null; } // not JSON: a fresh start
}

/** `parse` makes a valid value of any text, or of none. */
export class Saved<T extends object> {
  private value: T;
  /** The saved text `value` was read from or written as. */
  private text: string | null = null;
  /** `storage` is a function because a browser may refuse even the mention of localStorage. */
  constructor(private key: string, private parse: (text: string | null) => T, private storage: () => Box = () => localStorage) { this.value = parse(null); }
  /** Looks at the save each time: another tab (the other pilot, say) may have changed it. */
  get(): T {
    try {
      const text = this.storage().getItem(this.key);
      if (text !== this.text) { this.text = text; this.value = this.parse(text); }
    } catch { /* no storage: it lasts until the page closes */ }
    return this.value;
  }
  set(value: T) {
    this.value = value;
    const text = JSON.stringify({ v: VERSION, ...value });
    try { this.storage().setItem(this.key, text); this.text = text; } catch { /* as above */ }
  }
}
