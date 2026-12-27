import { roomCodeFrom } from '../net/roomCode';
import type { Shared } from './menu';

/** The link that brings a friend into a room. The code stands after #, which a browser never sends to the web server. */
export const inviteLink = (code: string, at: Pick<Location, 'origin' | 'pathname'>) => `${at.origin}${at.pathname}#join=${code}`;

/** The room a link's fragment names, or null. Anybody can write a link: only a code newRoomCode could have made comes out of it. */
export function roomInvited(hash: string): string | null {
  const m = /^#join=([a-z0-9]+)(?![a-z0-9])/i.exec(hash.slice(0, 200));
  return m && roomCodeFrom(m[1]!);
}

type Sharer = { share?: (data: { title: string; text: string; url: string }) => Promise<void>; clipboard?: { writeText(text: string): Promise<void> } };
/** Hands the link to the phone's share sheet, or copies it. Call it straight from a tap or key press: browsers refuse anything later. */
export async function shareLink(url: string, nav: Sharer, touch: boolean): Promise<Shared> {
  if (touch && nav.share) {
    try { await nav.share({ title: 'Ishi-heri Flying Taxi!', text: 'Fly with me!', url }); return 'sent'; }
    catch (e) { if (['AbortError', 'InvalidStateError'].includes((e as Error)?.name)) return 'cancelled'; } // closed, or open already
  }
  try { await nav.clipboard!.writeText(url); return 'copied'; } catch { return 'refused'; }
}
