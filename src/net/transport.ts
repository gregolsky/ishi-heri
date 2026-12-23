import { decode, type Message } from './protocol';

/** A connection to the other players. Messages arrive already checked by `decode`. */
export interface Transport {
  /** Sends to one peer, or to everyone when `to` is left out. */
  send(msg: Message, to?: string): void;
  /** `from`: the connection; `user`: the player behind it, the same when they come back. */
  onMessage(cb: (msg: Message, from: string, user: string) => void): void;
  onPeerJoin(cb: (peer: string) => void): void;
  onPeerLeave(cb: (peer: string) => void): void;
  leave(): void;
}

/** Fans one event out to many listeners. */
export class Listeners<A extends unknown[]> {
  private list: ((...a: A) => void)[] = [];
  add(cb: (...a: A) => void) { this.list.push(cb); }
  emit(...a: A) { for (const cb of this.list) cb(...a); }
}

/** Turns raw data from the wire into a message, dropping anything malformed. */
export function receive(raw: unknown, from: string, user: string, out: Listeners<[Message, string, string]>) {
  const msg = decode(raw);
  if (msg) out.emit(msg, from, user);
}

/** Two transports joined in memory, for tests. Messages go through JSON like on the wire and arrive when `flush` is called. */
export function memoryPair(): [MemoryTransport, MemoryTransport] {
  const a = new MemoryTransport('a'), b = new MemoryTransport('b');
  a.other = b; b.other = a;
  return [a, b];
}

export class MemoryTransport implements Transport {
  other!: MemoryTransport;
  private inbox: string[] = [];
  private msgs = new Listeners<[Message, string, string]>();
  private joins = new Listeners<[string]>();
  private leaves = new Listeners<[string]>();
  /** The player here. */
  user: string;
  constructor(readonly id: string) { this.user = id; }
  send(msg: Message) { this.other.inbox.push(JSON.stringify(msg)); }
  /** Delivers raw text as if it came off the wire (for testing bad input). */
  sendRaw(text: string) { this.other.inbox.push(text); }
  onMessage(cb: (msg: Message, from: string, user: string) => void) { this.msgs.add(cb); }
  onPeerJoin(cb: (peer: string) => void) { this.joins.add(cb); }
  onPeerLeave(cb: (peer: string) => void) { this.leaves.add(cb); }
  leave() { this.other.leaves.emit(this.id); }
  connect() { this.joins.emit(this.other.id); this.other.joins.emit(this.id); }
  flush() {
    const box = this.inbox; this.inbox = [];
    for (const text of box) { let raw: unknown; try { raw = JSON.parse(text); } catch { continue; } receive(raw, this.other.id, this.other.user, this.msgs); }
  }
}
