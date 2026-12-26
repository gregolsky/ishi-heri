import type { Copter } from '../core/copter';
import type { Course } from '../core/level';
import { clamp } from '../core/geom';
import { gateAt, lapGate, lapOf, placeOf, raceClock } from '../core/race';
import { copterById, type World } from '../core/world';
import type { View } from './camera';
import { drawMap, drawStamina, enterView, hudBoxes, inCorner, underMap, written } from './debugRender';
import { GOLD } from './nuggets';
import { drawPixels } from './pixelArt';
import { drawText, PLAIN, STONE, type TextStyle } from './pixelFont';
import { MARKS } from './pilotMarks';

/** What a race shows over the flight: the gates in the world, then place, lap, time, stamina, map and the way to the next gate. */

export const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
/** m:ss.hh, cut off rather than rounded. */
export function raceTime(s: number) {
  const h = Math.floor(s * 100 + 1e-6), two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(h / 6000)}:${two(Math.floor(h / 100) % 60)}.${two(h % 100)}`;
}

/** Where to point (screen px) at a next gate out of view: the edge it lies beyond, at its height. */
export function nextMark(w: World, c: Copter, view: View): { x: number; y: number; dir: 1 | -1 } | null {
  const g = gateAt(w.level.race!, c.passed);
  if (!g) return null;
  const z = view.z ?? 1, W = view.w * z, H = view.h * z, x = (g.x + g.w / 2 - view.x) * z, y = clamp((g.y + g.h / 2 - view.y) * z, 100, H - 100);
  return x < 0 ? { x: 30, y, dir: -1 } : x > W ? { x: W - 30, y, dir: 1 } : null;
}

const LATE: TextStyle = { fill: '#ff9a80', outline: '#241a1c' };
const POST = { w: 16, h: 64 };
/** One post `h` long with its flag at the free end; `down`: hanging from the top of the gap. */
function post(g: CanvasRenderingContext2D, x: number, y: number, down: boolean, on: boolean) {
  const { w, h } = POST, top = down ? y : y - h, end = down ? y + h : y - h;
  g.fillStyle = '#241a1c'; g.fillRect(x - w / 2 - 2, top - 2, w + 4, h + 4);
  g.fillStyle = '#8c8a98'; g.fillRect(x - w / 2, top, w, h);
  g.fillStyle = '#5c5868'; g.fillRect(x + 2, top, w / 2 - 2, h);
  g.fillStyle = '#c8c4d0'; for (let k = 8; k < h; k += 18) g.fillRect(x - w / 2, top + k, 6, 2);
  g.fillStyle = '#241a1c'; g.fillRect(x - w / 2 - 6, end - 6, w + 12, 12);
  g.fillStyle = on ? '#ffd040' : '#c8483a'; g.fillRect(x - w / 2 - 4, end - 4, w + 8, 8);
}
/** The gates under the sprites: grey posts with red bands; the next one of each pilot here gold, with a line of lights across the gap. */
export function drawGates(g: CanvasRenderingContext2D, w: World, crew: readonly number[], view: View) {
  const race = w.level.race!, next = crew.map(id => copterById(w, id)).map(c => c && gateAt(race, c.passed));
  enterView(g, view);
  for (const r of race.gates) {
    const x = Math.round(r.x + r.w / 2), on = next.includes(r);
    if (x < view.x - 40 || x > view.x + view.w + 40) continue;
    post(g, x, Math.round(r.y + r.h), false, on); post(g, x, Math.round(r.y), true, on);
    if (on) for (let y = r.y + POST.h + 14, k = 0; y < r.y + r.h - POST.h - 10; y += 16, k++) {
      g.fillStyle = (Math.floor(w.t * 6) + k) % 3 ? '#ffd040' : '#fff6e0'; g.fillRect(x - 2, Math.round(y), 4, 6);
    }
  }
  g.restore();
}

const ARROW = ['y.....', 'yyy...', 'yyyyy.', 'yyyyyy', 'yyyyy.', 'yyy...', 'y.....'], BACK = ARROW.map(r => [...r].reverse().join(''));

/** `solid`: how solid the map (for two with the clock under it) and the text are (debugRender.ts hudSolid). */
export function drawRaceHud(g: CanvasRenderingContext2D, w: World, me: number, view: View, solid: readonly number[] = [1, 1]) {
  const c = copterById(w, me), clock = raceClock(w);
  drawMap(g, w, me, view, solid[0]);
  if (!c) return;
  const home = c.finish > 0, mid = w.T.screen.w / 2;
  written(g, hudBoxes(w, me).slice(0, -1), solid[1]!, () => {
    drawRacer(g, w, c);
    drawText(g, raceTime(home ? c.finish : Math.max(0, clock)), mid, 16, 4, home ? GOLD : STONE);
  });
  const mark = nextMark(w, c, view);
  if (mark) arrow(g, w, mark);
  if (clock < 1) drawCount(g, w, clock);
  else if (home && !w.done) { drawText(g, 'Finished!', mid, 180, 5, GOLD); drawText(g, 'Waiting for the other pilot', mid, 236, 2, PLAIN); }
}

/** Seconds a racer was given for being brought up to the leader; their finish time has them already. */
export const lateNote = (w: World, id: number) => { const s = w.late?.[id] ?? 0; return s > 0 ? `+${Math.round(s * 10) / 10} s` : ''; };

/** Two racers on one computer: their panels in the corners, the map and the clock between them. */
export function drawPairRace(g: CanvasRenderingContext2D, w: World, crew: readonly number[], view: View, solid: readonly number[] = [1, 1, 1]) {
  const clock = raceClock(w);
  crew.forEach((id, i) => {
    const c = copterById(w, id)!;
    inCorner(g, w, i, solid[i + 1]!, () => {
      if (c.finish > 0) drawText(g, raceTime(c.finish), 200, 13, 2, GOLD, 'left');
      g.translate(0, 26); drawRacer(g, w, c);
      drawText(g, lateNote(w, id), 230, 52, 2, LATE, 'left');
    });
    const mark = nextMark(w, c, view);
    if (!mark) return;
    mark.y += i * 36 - 18; // one under the other, each in its racer's colour
    g.fillStyle = MARKS[i]!.cloth; g.fillRect(mark.x - 18, mark.y - 18, 36, 34);
    arrow(g, w, mark);
  });
  underMap(g, w, crew, view, solid[0]!, y => drawText(g, raceTime(Math.max(0, clock)), w.T.screen.w / 2, y + 8, 3, STONE));
  if (clock < 1) drawCount(g, w, clock);
}

/** Lap and gate, counted within the lap: what the pilot is flying to now, not all that is behind them. */
export function raceLine(race: Course, c: Pick<Copter, 'passed'>): string {
  const gate = lapGate(race, c.passed);
  return `Lap ${lapOf(race, c.passed)}/${race.laps}  ${gate ? `Gate ${gate.n}/${gate.of}` : 'Start gate'}`;
}
/** One racer's place, lap, gate and stamina. */
function drawRacer(g: CanvasRenderingContext2D, w: World, c: Copter) {
  const race = w.level.race!, place = placeOf(w, c);
  if (w.copters.length > 1) drawText(g, ordinal(place), 18, 14, 4, place === 1 ? GOLD : PLAIN, 'left');
  drawText(g, raceLine(race, c), w.copters.length > 1 ? 110 : 18, 20, 2, PLAIN, 'left');
  drawStamina(g, c, 52, w.T);
}
function arrow(g: CanvasRenderingContext2D, w: World, mark: { x: number; y: number; dir: 1 | -1 }) {
  const bob = Math.round(Math.sin(w.t * 6) * 2) * 2 * mark.dir;
  drawPixels(g, mark.dir > 0 ? ARROW : BACK, mark.x - 12 + bob, mark.y - 14, 4);
}
const drawCount = (g: CanvasRenderingContext2D, w: World, clock: number) => drawText(g, clock < 0 ? String(Math.ceil(-clock)) : 'Go!', w.T.screen.w / 2, 190, 12, clock < 0 ? STONE : GOLD);
