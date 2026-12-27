import { describe, expect, it, vi } from 'vitest';
import page from '../index.html?raw';
import type { Message } from '../src/net/protocol';

type Config = { trickleIce?: boolean; relayConfig?: { urls: string[] } };
type Ctx = { peerId: string; userId?: string; byteLength?: number };
const seen: { config?: Config; name?: string; receive?: (ctx: Ctx) => boolean; message?: (data: unknown, ctx: Ctx) => void; error?: (e: { code: string; message: string }) => void; fail?: boolean; log: unknown[] } = { log: [] };
vi.mock('trystero', () => ({
  setRelayConnectivity: () => {},
  joinRoom: (config: Config, name: string) => {
    if (seen.fail) throw new Error('no WebRTC');
    seen.name = name; seen.config = config;
    return {
      makeAction: () => ({ onMessage: (f: typeof seen.message) => { seen.message = f; }, onReceive: (f: typeof seen.receive) => { seen.receive = f; }, send: async (m: unknown, o: unknown) => { seen.log.push([m, o]); } }),
      onPeerJoin: (f: (c: Ctx) => void) => f({ peerId: 'early' }), onPeerLeave: (f: (c: Ctx) => void) => f({ peerId: 'gone' }), leave: async () => { seen.log.push('left'); }, onError: (f: typeof seen.error) => { seen.error = f; },
    };
  },
}));

const { trysteroTransport, MAX_MESSAGE_BYTES, APP_ID, RELAYS, ASLEEP, onReturn } = await import('../src/net/trystero');
const { roomName } = await import('../src/net/roomCode');

describe('the WebRTC transport', () => {
  it('what is asked before the room is joined happens once it is, in order', async () => {
    const t = trysteroTransport('ABC234'), got: unknown[] = [], msg: Message = { t: 'drop', level: 0, dir: 1 };
    t.onMessage((m, from, user) => got.push([m, from, user])); t.onPeerJoin(p => got.push(p)); t.onPeerLeave(p => got.push(p));
    t.send(msg); t.send(msg, 'x'); t.leave();
    expect(seen.name).toBeUndefined();
    await vi.waitFor(() => expect(seen.log).toEqual([[msg, undefined], [msg, { target: 'x' }], 'left']), 5000);
    seen.message!(msg, { peerId: 'p', userId: 'u' }); seen.message!({ t: 'nope' }, { peerId: 'p' });
    expect(got).toEqual(['early', 'gone', [msg, 'p', 'u']]);
  });
  it('bug: addresses sent after the offer were thrown away while the other side still decrypted it; now they travel inside it', () => expect(seen.config!.trickleIce).toBe(false));
  it('meets at our own list of introduction servers, and the page may reach those and no others', () => {
    expect(seen.config!.relayConfig!.urls).toEqual(RELAYS);
    expect(new Set(RELAYS.map(u => new URL(u).hostname.split('.').slice(-2).join('.'))).size).toBe(RELAYS.length); // no two by one operator
    const allowed = /connect-src ([^;]+);/.exec(page)![1]!.split(' ');
    expect(allowed).toEqual(["'self'", ...RELAYS]);
  });
  it('says why the room cannot be reached, and leaves the rest to the console', async () => {
    const said: string[] = [], warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    seen.error = undefined; trysteroTransport('ABC234', w => said.push(w));
    await vi.waitFor(() => expect(seen.error).toBeDefined(), 5000);
    for (const code of ['room-full', 'relay-failed', 'peer-connect-failed', 'decrypt-failed']) seen.error!({ code, message: 'm' });
    expect(said).toHaveLength(3); expect(said[0]).toContain('two players'); expect(warn).toHaveBeenCalledTimes(4);
    seen.fail = true; const t = trysteroTransport('ABC234', w => said.push(w)); t.send({ t: 'drop', level: 0, dir: 0 }); t.leave();
    await vi.waitFor(() => expect(said).toHaveLength(4), 5000); // and no unhandled rejection, which would fail the run
    seen.fail = false; warn.mockRestore();
  }, 15000);
  it('calls the relays again when the page comes back after a while, not after a glance away, and never once the room is left', () => {
    let t = 0, n = 0; const heard = new Set<() => void>(), doc = { hidden: false, addEventListener: (_: string, f: () => void) => heard.add(f), removeEventListener: (_: string, f: () => void) => heard.delete(f) };
    const stop = onReturn(() => { n++; }, doc as unknown as Document, () => t), look = (hidden: boolean, after: number) => { t += after * 1000; doc.hidden = hidden; heard.forEach(f => f()); };
    look(true, 60); look(false, 1); expect(n).toBe(0); look(true, 60); look(false, ASLEEP); expect(n).toBe(1); look(false, 60); expect(n).toBe(1);
    stop(); look(true, 1); look(false, 60); expect(n).toBe(1);
  });
  it('refuses a message too big to be a game message before downloading it', () => {
    expect(seen.receive!({ peerId: 'p', byteLength: MAX_MESSAGE_BYTES })).toBe(true);
    expect(seen.receive!({ peerId: 'p', byteLength: MAX_MESSAGE_BYTES + 1 })).toBe(false);
  });
  it('bug: the room\'s public name was the code itself, one quick hash from being guessed; now it is slow work', async () => {
    expect(seen.name).toMatch(/^[0-9a-f]{64}$/);
    expect(seen.name).toBe(await roomName('ABC234', APP_ID)); // both players find the same room
    expect(await roomName('ABC235', APP_ID)).not.toBe(seen.name);
    const derive = vi.spyOn(crypto.subtle, 'deriveBits'); await roomName('ABC234', APP_ID);
    expect((derive.mock.calls[0]![0] as Pbkdf2Params).iterations).toBeGreaterThanOrEqual(300_000);
  });
});
