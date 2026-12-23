import { blocks, type Press } from './keyboard';
import { keyAction } from './menu';
import { shopKey } from './workshop';

/** Which screen has the keys during a game. */
export interface Now { pause: boolean; after: boolean; intro: boolean; stranded: boolean }
/** `go`: what the press is for, or null; `block`: keep the browser from acting on it. Only keys a screen uses are blocked, so F5, Ctrl+R and the like always work. */
export interface Route { go: 'pause menu' | 'skip card' | 'after' | 'title' | 'open pause' | null; block: boolean }

/** Where a key press goes in a game (main.ts carries it out). A held key counts once: Enter held on Leave must not go on into the next screen. */
export function route(e: Press, now: Now): Route {
  if (e.ctrlKey || e.metaKey) return { go: null, block: false };
  const key = keyAction(e.code), once = !e.repeat, moves = key !== null && key !== 'ok' && key !== 'back';
  if (now.pause && !now.after) return { go: key && (once || moves) ? 'pause menu' : null, block: key !== null || blocks(e) };
  if (now.intro) return { go: once ? 'skip card' : null, block: false };
  if (now.after) return { go: once ? 'after' : null, block: shopKey(e.code) !== null };
  if (now.stranded) return { go: once && key === 'ok' && e.code !== 'Space' ? 'title' : null, block: false };
  return { go: once && key === 'back' ? 'open pause' : null, block: key === 'back' };
}
