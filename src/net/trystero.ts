import { joinRoom, setRelayConnectivity } from 'trystero';
import type { Message } from './protocol';
import { roomName } from './roomCode';
import { Listeners, receive, type Transport } from './transport';

/** Unique to this game, so our rooms never meet another app's. */
export const APP_ID = 'ugh2-pedal-copter-remake';

/**
 * The public introduction servers (Nostr relays) both browsers knock at: free, no sign-up, by different operators, each
 * tried from a browser with Trystero's own messages. One that both can reach is enough.
 * The page's Content-Security-Policy (index.html) allows exactly these. The first three are from Trystero's own choice for
 * this game, so a copy from before this list still finds us through them.
 */
export const RELAYS = [
  'wss://bucket.coracle.social',
  'wss://relay.nostrhub.fr',
  'wss://yabu.me',
  'wss://relay.primal.net',
  'wss://nostrelay.circum.space',
  'wss://relay.snort.social',
];

/** What the player is told, by Trystero's error code; the rest only goes to the console. */
const WHY: Record<string, string | undefined> = {
  'room-full': 'That room already has two players.',
  'relay-failed': 'No signaling server answers. Is the internet up?',
  'peer-connect-failed': 'The other player is there, but the networks do not let you connect.',
};

export const MAX_MESSAGE_BYTES = 64 * 1024;

/** Seconds out of sight after which the lines to the relays are not trusted. */
export const ASLEEP = 5;
/**
 * A phone suspends a page behind another app, and a line that died meanwhile can still look open. Trystero only calls again
 * where the browser has noticed, so on the return we hang up and call all of them; it then says anew that the room is here.
 * A friend already connected does not notice: the game itself does not go through the relays.
 */
const redial = () => { setRelayConnectivity('offline'); setRelayConnectivity('auto'); };
/** Calls `f` whenever the page comes back after a while out of sight; returns how to stop that. */
export function onReturn(f: () => void, doc: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> | undefined = globalThis.document, now = () => Date.now()): () => void {
  let since = doc?.hidden ? now() : Infinity;
  const turn = () => { const slept = now() - since; since = doc!.hidden ? now() : Infinity; if (!doc!.hidden && slept >= ASLEEP * 1000) f(); };
  doc?.addEventListener('visibilitychange', turn);
  return () => doc?.removeEventListener('visibilitychange', turn);
}

/**
 * WebRTC between the two browsers, found through Trystero's public signaling. No server of our own. The signaling servers
 * see that a room exists, but only a slow hash of its code (roomName); the code is also the password that encrypts the
 * handshake. Every version of the game meets in the same room: `hello` and `welcome` carry the protocol's number.
 * `trouble` hears why the room cannot be reached, in words for the player.
 */
export function trysteroTransport(roomCode: string, trouble: (why: string) => void = () => {}): Transport {
  const msgs = new Listeners<[Message, string, string]>();
  // The name takes a moment to work out; everything asked of the room before then waits for it, in order.
  const awake = onReturn(redial);
  const joined = roomName(roomCode, APP_ID).then(name => {
    // trickleIce off: Trystero drops addresses that arrive while the other side still decrypts the offer, so they travel inside it
    const room = joinRoom({ appId: APP_ID, password: roomCode, maxUsers: 2, trickleIce: false, relayConfig: { urls: RELAYS } }, name), action = room.makeAction<Message>('m');
    // A snapshot is a few kilobytes; anything far bigger is refused before it is downloaded.
    action.onReceive(ctx => ctx.byteLength <= MAX_MESSAGE_BYTES);
    action.onMessage((data, ctx) => receive(data, ctx.peerId, ctx.userId, msgs));
    room.onError(e => { console.warn('co-op:', e.code, e.message); if (WHY[e.code]) trouble(WHY[e.code]!); });
    return { room, action };
  });
  joined.catch(e => { console.warn('co-op: no room', e); trouble('Co-op cannot start in this browser.'); });
  /** Runs once the room is joined. A send that fails means the line is down, which onPeerLeave reports; no room at all is reported above. */
  const inRoom = (f: (r: Awaited<typeof joined>) => unknown) => { joined.then(f).catch(() => {}); };
  return {
    send: (msg, to) => inRoom(({ action }) => action.send(msg, to ? { target: to } : undefined)),
    onMessage: cb => msgs.add(cb),
    onPeerJoin: cb => inRoom(({ room }) => room.onPeerJoin(ctx => cb(ctx.peerId))),
    onPeerLeave: cb => inRoom(({ room }) => room.onPeerLeave(ctx => cb(ctx.peerId))),
    leave: () => { awake(); inRoom(({ room }) => room.leave()); },
  };
}
