/** No I, O, 0 or 1: nothing that reads as another letter. */
export const ROOM_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

const cryptoRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

/** A short code that is easy to read out to a friend. It is also the room password, so it comes from a secure random source. */
export function newRoomCode(random: () => number = cryptoRandom): string {
  return Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_LETTERS[Math.floor(random() * ROOM_LETTERS.length)]).join('');
}

/** A typed or pasted code, tidied (case, spaces, dashes), or null if it cannot be one newRoomCode made. */
export function roomCodeFrom(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  return code.length === ROOM_CODE_LENGTH && [...code].every(c => ROOM_LETTERS.includes(c)) ? code : null;
}

/** Rounds of hashing between the code and the room's name: about half a second on a slow laptop, once per join. */
const ROUNDS = 300_000;

/**
 * The name the public signaling servers know the room by (Trystero hashes it once more). A six-letter code hashed once is
 * guessed back from such a name in moments; hashed this slowly, trying every code takes hours on a strong graphics card.
 */
// shortcut: the salt is the same for every room, so that search, done once and kept, opens them all; a longer code is the fix.
export async function roomName(code: string, salt: string): Promise<string> {
  const text = new TextEncoder(), key = await crypto.subtle.importKey('raw', text.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: ROUNDS }, key, 256);
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('');
}
