import { averageWait, GONE, lost, rank, rating, totals, type PilotStats, type Stats } from '../core/stats';
import type { Level } from '../core/level';
import type { Tuning } from '../core/tuning';
import { fmtTime } from './cards';
import { Layer } from './layer';
import { drawAmount, GOLD, NUGGET_W } from './nuggets';
import { drawPixels } from './pixelArt';
import { plate, using } from './using';
import { drawText, PLAIN, STONE, textWidth, type TextStyle } from './pixelFont';

/** The results screen after a cleared level: what each pilot did and earned, counted up. */

const W = 960, H = 540;
const DIM: TextStyle = { fill: '#b8a8c8', outline: '#241a1c' };
const LOSS: TextStyle = { fill: '#ff9a80', outline: '#241a1c' };

/** A pilot's numbers with what baskets held, which `nuggets` then includes. */
type Paid = PilotStats & { baskets?: number };
type Row = readonly [label: string, key: keyof Paid, sign?: -1];
/** How the nuggets add up; the last row is what the rows above come to. */
export const PAY_ROWS: readonly Row[] = [
  ['Full fares', 'fares'], ['Slow service', 'slow', -1], ['Rough handling', 'rough', -1], ['Rescued: half fare', 'rescue', -1],
  ['Perfect tips', 'tips'], ['Nuggets', 'nuggets'],
];
/** What each pilot found in baskets this level (baskets.ts), in the sum. */
type Found = Readonly<Record<number, number>> | undefined;
export const paid = (pilots: readonly PilotStats[], found: Found): Paid[] => pilots.map(p => { const baskets = found?.[p.id] ?? 0; return { ...p, baskets, nuggets: p.nuggets + baskets }; });
export const payRows = (found: Found): readonly Row[] => Object.values(found ?? {}).some(n => n > 0) ? [...PAY_ROWS.slice(0, -1), ['From baskets', 'baskets'], PAY_ROWS.at(-1)!] : PAY_ROWS;
export const FLIGHT_ROWS: readonly Row[] = [
  ['Delivered', 'delivered'], ['Perfect landings', 'perfectLandings'], ['Hard landings', 'hardLandings'], ['Crashes', 'crashes'],
  ['Stone drops', 'stoneDrops'], ['Stone hits', 'stoneHits'], ['Fruit eaten', 'fruit'], ['Ptero hits', 'pteroHits'],
];
/** The flying rows for a level: its spiders' touches count as the pterodactyl's (one event), named for what is there. */
export const flightRows = (level: Pick<Level, 'ptero' | 'spiders'>): readonly Row[] =>
  level.spiders?.length ? FLIGHT_ROWS.map(r => r[1] === 'pteroHits' ? [level.ptero ? 'Ptero+spider hits' : 'Spider hits', r[1]] as Row : r) : FLIGHT_ROWS;

/** Seconds the numbers take to count up. */
export const COUNT_UP = 1.5;
export const counted = (n: number, t: number) => Math.round(n * Math.min(1, t / COUNT_UP));

/** One block's table: a column per pilot, side by side. */
export const table = (rows: readonly Row[], pilots: readonly Paid[], t = COUNT_UP) =>
  rows.map(([label, key, sign = 1]) => ({ label, loss: sign < 0, values: pilots.map(p => { const n = counted(p[key] ?? 0, t); return n && sign < 0 ? `-${n}` : String(n); }) }));

/** How the passengers lost for good were lost: '1 fell', '2 drowned'. */
export const lostWords = (s: Pick<Stats, 'fell' | 'drowned'>): string[] => [s.fell && `${s.fell} fell`, s.drowned && `${s.drowned} drowned`].filter(x => x !== 0);

/** The level as a whole. Everyone who fell in the water was either rescued or drowned; 'fell' are those who hit the ground. */
export const levelLines = (s: Stats, fares: number): string[] => { const missing = fares - totals(s).delivered, flooded = missing - lost(s); return [
  `Fares ${totals(s).delivered}/${fares} · Time ${fmtTime(s.time)} · Average wait ${fmtTime(averageWait(s))} · Impatient ${Math.round(s.impatient)}s`,
  `Pushed off ${s.knocked} · Fell ${s.fell} · ${s.floated ? '' : `Fell in water ${s.rescued + s.drowned} · `}Rescued ${s.rescued} · Drowned ${s.drowned}${s.floated ? ` · Floated ${s.floated}` : ''}`,
  // 'Dunked' is only the last two added up, and gives way to 'Floated': all of them are too wide for the card
  // a cave under water sends nobody out: those passengers never came
  ...(missing > 0 ? [`${missing} passenger${missing > 1 ? 's' : ''} lost: ${[...lostWords(s), ...(flooded > 0 ? [`${flooded} flooded in`] : [])].join(', ')}`] : []),
]; };

const ROCK = ['..sss..', '.sssss.', 'sssssSs', 'ssssSSS', '.SSSSS.'];

export interface Results { levelNo: number; name: string; stats: Stats; found?: Found; ownId: number; /** The run's fares: the level's list once per copter. */ fares: number; T: Tuning; purse: number; nextCode: string | null; /** Esc was pressed once. */ sure: boolean; /** The level's flying rows (flightRows): the usual ones when missing. */ flying?: readonly Row[]; /** Two pilots on one computer. */ pair?: { names: readonly [string, string]; purses: readonly [number, number]; foot: string } }

/** The two ways on, for a finger: beside the level's word. */
export const RESULT_TILES = { leave: { x: 66, y: 422, w: 290, h: 80 }, on: { x: 604, y: 422, w: 290, h: 80 } } as const;

const card = new Layer();
/** `t`: seconds since the screen came up; the count moves ten times a second, and the card is repainted only then. */
export function drawResults(g: CanvasRenderingContext2D, r: Results, t: number) {
  const step = Math.min(COUNT_UP, Math.floor(t * 10) / 10), { T: _, ...shown } = r;
  card.draw(g, JSON.stringify([shown, step, using.touch]), own => paintResults(own, r, step));
}

function paintResults(g: CanvasRenderingContext2D, r: Results, t: number) {
  g.fillStyle = 'rgba(16, 10, 24, 0.6)'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#241a1c'; g.fillRect(50, 12, W - 100, H - 24);
  g.fillStyle = '#3a2c34'; g.fillRect(54, 16, W - 108, H - 32);
  g.fillStyle = '#4a3840'; g.fillRect(54, 16, W - 108, 4);
  drawText(g, `Level ${r.levelNo} cleared!`, W / 2, 30, 3, GOLD);
  drawText(g, r.name, W / 2, 58, 2, DIM);

  const stones = rating(r.stats, r.T), shown = t / COUNT_UP * 3;
  for (let i = 0; i < 3; i++) drawPixels(g, ROCK, W / 2 - 84 + i * 60, 86, 7, i < stones && shown >= i + 1 ? undefined : '#2c2028');
  const pro = rank(r.stats);
  if (pro && t >= COUNT_UP) drawText(g, pro, W / 2, 134, 2, GOLD);

  const pilots = paid(r.stats.pilots.filter(p => p.id !== GONE), r.found), pay = payRows(r.found);
  const block = (rows: readonly Row[], x: number, w: number, heading: string) => {
    const colX = (i: number) => x + w - (pilots.length - 1 - i) * 84;
    drawText(g, heading, x, 160, 2, STONE, 'left');
    if (pilots.length > 1) pilots.forEach((p, i) => right(r.pair ? r.pair.names[p.id]! : p.id === r.ownId ? 'You' : 'Friend', colX(i), 160, 2, DIM));
    table(rows, pilots, t).forEach(({ label, loss, values }, j) => {
      const total = rows === pay && j === rows.length - 1, y = 186 + j * 21 + (total ? 8 : 0);
      if (total) { g.fillStyle = '#6a5860'; g.fillRect(x, y - 7, w, 2); }
      drawText(g, label, x, y, 2, total ? GOLD : DIM, 'left');
      values.forEach((v, i) => right(v, colX(i), y, 2, total ? GOLD : loss && v !== '0' ? LOSS : PLAIN));
    });
  };
  const right = (v: string, x: number, y: number, px: number, st: TextStyle) => drawText(g, v, x - textWidth(v, px), y, px, st, 'left');
  block(pay, 84, 370, 'Pay');
  block(r.flying ?? FLIGHT_ROWS, 506, 370, 'Flying');
  drawText(g, 'Your nuggets', 84, 340, 2, DIM, 'left');
  const purses = r.pair?.purses ?? [r.purse];
  purses.forEach((n, i) => drawAmount(g, n, 454 - (purses.length - 1 - i) * 100 - textWidth(String(n), 2) - (NUGGET_W + 2) * 2, 340, 2));

  levelLines(r.stats, r.fares).forEach((l, i) => drawText(g, l, W / 2, 366 + i * 20, 2, i === 2 ? LOSS : PLAIN));
  if (r.nextCode) {
    drawText(g, r.nextCode, W / 2, 426, 5, STONE);
    drawText(g, 'Remember this code to come back.', W / 2, using.touch ? 507 : 472, 2, PLAIN);
  } else { drawText(g, 'The last one!', W / 2, 432, 3, GOLD); drawText(g, 'Time to fly home.', W / 2, 466, 2, PLAIN); }
  if (using.touch) {
    if (t < COUNT_UP) return drawText(g, 'Tap: skip', W / 2, 480, 2, DIM);
    const { leave, on } = RESULT_TILES;
    for (const [at, label] of [[leave, r.sure ? 'Really leave?' : 'Leave'], [on, r.nextCode ? 'Workshop' : 'Fly home']] as const) { plate(g, at); drawText(g, label, at.x + at.w / 2, at.y + 30, 3, PLAIN); }
    return;
  }
  drawText(g, t < COUNT_UP ? 'Any key: skip' : r.pair ? r.pair.foot : `Enter: ${r.nextCode ? 'to the workshop' : 'fly home'}   ${r.sure ? 'Leave? Esc again' : 'Esc: leave'}`, W / 2, 500, 2, DIM);
}
