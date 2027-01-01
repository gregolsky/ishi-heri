import { clamp } from '../core/geom';
import { TUNING } from '../core/tuning';
import { Layer } from './layer';
import { CAST, pilotSprite } from './look';
import { CREDIT_LINES, PILOT_NAMES, PILOTS } from './menu';
import { drawText, PLAIN, STONE, textWidth } from './pixelFont';
import { drawFrame, type SpriteSet } from './sprites';
import { DIM, GOLD, WOOD } from './titleScene';

/** The credits: pages one under the other, rolling by once. */

/** The passengers' names (art/NAMES.md), by sprite; the font has no long o. */
export const PASSENGER_NAMES: Record<string, string> = {
  'oldman-a': 'Uto-jii', 'oldman-b': 'Hyoro', 'midman-a-v2': 'Zabu', 'midman-b-v2': 'Soro', 'mother-a': 'Ume', 'mother-b': 'Wakaba',
  'youngwoman-a': 'Mochi', 'youngwoman-b': 'Hane', 'youngwoman-d': 'Hinoko', 'dinoman-a': 'Chiri', 'dinoman-b': 'Kora', 'pigman-a': 'Shimeji',
};
const CROWD = Object.values(CAST).flat(), W = TUNING.screen.w, H = TUNING.screen.h;
export const BY = 'A game by gregolsky', THANKS = 'Thank you for playing!';

type Page = (g: CanvasRenderingContext2D, s: SpriteSet | null) => void;
/** A row of characters, twice their size, with their names. */
function row(g: CanvasRenderingContext2D, s: SpriteSet | null, who: readonly { sprite: string; name: string }[], feet: number, apart: number) {
  who.forEach(({ sprite, name }, i) => {
    const x = W / 2 + (i - (who.length - 1) / 2) * apart, a = s?.m.sprites[sprite]?.anims.idle;
    if (s && a) { g.save(); g.translate(x, feet); g.scale(2, 2); drawFrame(g, s, a, a.frames[0]!, 0, 0); g.restore(); }
    drawText(g, name, x, feet + 10, 2, PLAIN);
  });
}
/**
 * Everyone whose sounds are in the game, as art/sfx/LICENSES.md "In the game" names them (a deleted account's note left out), A to Z.
 * A test keeps it in step with that file; the CC BY ones are credited in full on the page before.
 */
export const SOUND_MAKERS = ['Adam_N', 'akennedybrewer', 'alanmckinney', 'AntumDeluge', 'balloonhead', 'Ben Burnes (Abstraction)', 'bertiehs', 'bsmacbride', 'ciaranm758', 'dauser', 'Deathstardude', 'ecfike', 'EpicWizard',
  'IPaddeh', 'JarredGibb', 'jppi_Stu', 'kayceemixer', 'Kenney', 'MrLindstrom', 'pengo_au', 'PhilllChabbb', 'Reitanna', 'rubberduck', 'SieuAmThanh', 'The Motion Monkey', 'TheWoodlandNomad', 'tinga'];
export const SOUND_THANKS = 'With thanks to';
/** The makers in rows as wide as the screen allows at 3x, a dot between them. */
export const makerRows = (max = 880) => SOUND_MAKERS.reduce<string[]>((rows, n) => {
  const last = rows.at(-1), joined = last === undefined ? n : `${last} · ${n}`;
  if (last !== undefined && textWidth(joined, 3) <= max) rows[rows.length - 1] = joined; else rows.push(n);
  return rows;
}, []);
const crowd = (from: number, to: number) => CROWD.slice(from, to).map(sprite => ({ sprite, name: PASSENGER_NAMES[sprite]! }));
export const PAGES: readonly Page[] = [
  g => { drawText(g, 'Ishi-heri', W / 2, 150, 9, STONE); drawText(g, 'Flying Taxi!', W / 2, 236, 6, WOOD); drawText(g, BY, W / 2, 340, 4, PLAIN); },
  (g, s) => { drawText(g, 'The pilots', W / 2, 90, 4, GOLD); row(g, s, PILOTS.map((p, i) => ({ sprite: pilotSprite(p), name: PILOT_NAMES[i]! })), 380, 200); },
  (g, s) => { drawText(g, 'The passengers', W / 2, 16, 4, GOLD); row(g, s, crowd(0, 6), 256, 154); row(g, s, crowd(6, 12), 488, 154); },
  g => { drawText(g, 'Sounds', W / 2, 150, 4, GOLD); CREDIT_LINES.forEach((l, i) => drawText(g, l, W / 2, 220 + i * 40, 2, i < CREDIT_LINES.length - 1 ? PLAIN : DIM)); },
  g => { drawText(g, SOUND_THANKS, W / 2, 100, 4, GOLD); makerRows().forEach((l, i) => drawText(g, l, W / 2, 160 + i * 36, 3, PLAIN)); },
  g => { drawText(g, THANKS, W / 2, 230, 5, STONE); },
];

/** Seconds the first page stands, and each next one takes to roll in; without motion they change, one at a time. */
const HOLD = 2.5, ROLL = 5, EACH = 6;
/** How many pages have gone by after `t` s; the last one stays. */
export const rolled = (t: number, still: boolean) => clamp(still ? Math.floor(t / EACH) : (t - HOLD) / ROLL, 0, PAGES.length - 1);

export const creditWords = () => `Ishi-heri, Flying Taxi! ${BY}. The pilots: ${PILOT_NAMES.join(', ')}. The passengers: ${CROWD.map(s => PASSENGER_NAMES[s]).join(', ')}. Sounds: ${CREDIT_LINES.join('. ')}. ${SOUND_THANKS}: ${SOUND_MAKERS.join(', ')}. ${THANKS}`;

export class Credits {
  private pages = PAGES.map(() => new Layer());
  draw(g: CanvasRenderingContext2D, s: SpriteSet | null, t: number, still: boolean) {
    const at = rolled(t, still);
    PAGES.forEach((paint, i) => { if (Math.abs(i - at) < 1) this.pages[i]!.draw(g, String(!!s), own => { own.imageSmoothingEnabled = false; paint(own, s); }, Math.round((i - at) * H)); });
  }
}
