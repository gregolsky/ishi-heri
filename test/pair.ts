import type { Level } from '../src/core/level';
import { GuestSession, HostSession } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { input, T } from './helpers';

/** A host and a guest joined in memory; `run` ticks both and delivers messages each tick. */
export function pair(lv: Level[]) {
  const [a, b] = memoryPair();
  const host = new HostSession(lv, 'hero-b', T, a), guest = new GuestSession(lv, 'heroine-c', T, b);
  host.skipIntro(); // the title card has its own tests
  const run = (n: number, hostIn = input(), guestIn = input()) => {
    for (let i = 0; i < n; i++) { host.tick(hostIn); guest.tick(guestIn); a.flush(); b.flush(); }
  };
  a.connect(); a.flush(); b.flush(); a.flush();
  return { a, b, host, guest, run };
}
