import type { Copter } from '../core/copter';
import { waterNow } from '../core/water';
import { sheltered, strikeNear, weatherAt, type WeatherKind, type WeatherNow } from '../core/weather';
import type { World } from '../core/world';
import type { View } from './camera';

/**
 * Weather drawn on the game canvas: `drawWeather` under the sprites (sky tint, rain, snow, sand, ash,
 * lightning), `drawWeatherFront` over them (ice on the rotor, drips, singe puffs, the HUD icon). Everything is a pure function
 * of the clock and the world, anchored to the world. Rain, snow and ash stop at the first rock or water in their column,
 * which is exactly the shelter rule, so the player sees what counts as shelter. Lines are batched into one path per layer.
 * No full-screen flashes: tints ramp in over the warning; lightning is a glow down one column and a bolt.
 */
type Fall = { n: number; vy: number; len: number; width: number; colour: string; alpha: number };
const RAIN: Record<'storm' | 'downpour', Fall[]> = {
  storm: [{ n: 50, vy: 700, len: 14, width: 1, colour: '#8c9ab8', alpha: 0.45 }, { n: 70, vy: 1100, len: 26, width: 2, colour: '#dce6f8', alpha: 0.8 }],
  downpour: [{ n: 90, vy: 800, len: 18, width: 1, colour: '#9ab4c4', alpha: 0.5 }, { n: 120, vy: 1250, len: 32, width: 2, colour: '#e0eef8', alpha: 0.8 }],
};
/** A tint from the top of the screen (the sky, far away) to the bottom, at full strength. */
const TINT: Record<WeatherKind, [string, number, number]> = {
  storm: ['16,20,44', 0.78, 0.34], downpour: ['24,40,48', 0.5, 0.28], sandstorm: ['200,160,96', 0.45, 0.3],
  blizzard: ['236,242,255', 0.55, 0.22], ash: ['58,20,8', 0.55, 0.32],
};
const SEE = 230; // px clear of sand around your copter, fading over the next few steps

const tints = new Map<WeatherKind, HTMLCanvasElement>();
/** The tint as a 1×64 strip, stretched over the screen: a blit is cheaper than a gradient fill in a software canvas. */
function tintImage(kind: WeatherKind): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  let c = tints.get(kind);
  if (!c) {
    c = document.createElement('canvas'); c.width = 1; c.height = 64;
    const x = c.getContext('2d')!, [rgb, top, bottom] = TINT[kind], gr = x.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, `rgba(${rgb},${top})`); gr.addColorStop(1, `rgba(${rgb},${bottom})`);
    x.fillStyle = gr; x.fillRect(0, 0, 1, 64); tints.set(kind, c);
  }
  return c;
}

let hazeCache: { w: number; h: number; c: HTMLCanvasElement } | null = null;
/** Sand haze twice the screen's size with the clear shape in its middle, fading back in four steps; made once. */
function hazeImage(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (hazeCache?.w === w && hazeCache.h === h) return hazeCache.c;
  // at half resolution, scaled up when drawn: a quarter of the pixels to blend (a85bb, Firefox timings)
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  x.fillStyle = 'rgb(200,160,96)';
  for (let s = 0; s < 4; s++) {
    const R = (SEE + s * 45) / 2;
    x.beginPath(); x.rect(0, 0, w, h); x.moveTo(w / 2 + R, h / 2); x.arc(w / 2, h / 2, R, 0, Math.PI * 2);
    x.globalAlpha = 0.17; x.fill('evenodd');
  }
  hazeCache = { w, h, c };
  return c;
}

const rnd = (i: number, k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const wrap = (v: number, m: number) => ((v % m) + m) % m;
const B = 8; // px per column bucket

/** Per column of the screen: the first rock top or water surface (world y, at the view's size z), where falling weather stops. Nothing falls beside the level. */
function stopsOf(w: World, view: View, z: number): Float32Array {
  const n = Math.ceil(view.w / B) + 1, out = new Float32Array(n).fill(w.level.height * z), water = waterNow(w.level, w.t);
  if (z !== 1) for (let i = 0; i < n; i++) if (view.x + i * B < 0 || view.x + i * B > w.level.width * z) out[i] = -Infinity;
  for (const list of [w.level.solids, water]) for (const r of list) {
    const a = Math.max(0, Math.floor((r.x * z - view.x) / B)), b = Math.min(n - 1, Math.floor(((r.x + r.w) * z - view.x) / B));
    for (let i = a; i <= b; i++) if (r.y * z < out[i]!) out[i] = r.y * z;
  }
  return out;
}

/** The sideways drift of falling weather so far (px, integrated so streaks never jump) and its speed now (px/s). */
function drift(now: WeatherNow, w: World): [number, number] {
  const W = w.T.weather, t = w.t, k = now.dir * now.strength;
  if (now.kind === 'storm') return [k * W.gust * 2.2 * (0.7 * t - 0.3 / 2.1 * Math.cos(2.1 * t)), k * W.gust * 2.2 * (0.7 + 0.3 * Math.sin(2.1 * t))];
  if (now.kind === 'blizzard') return [-k * 380 * t, -k * 380];
  if (now.kind === 'ash') return [k * 40 * t + 30 * Math.sin(t * 0.7), k * 40];
  return [k * 60 * t, k * 60];
}

const ROW = 4;
/**
 * Sand haze for two pilots in one picture: clear round each of them, coming back in four steps, in rows of ROW screen px.
 * Each part is filled once, in plain colour: a scaled picture of it took 15 ms a frame in Firefox at the smallest size.
 */
export function hazeForTwo(g: CanvasRenderingContext2D, cs: readonly Copter[], shown: View, z: number, amount: number) {
  const W = shown.w * z, H = shown.h * z, at = cs.map(c => ({ x: (c.x - shown.x) * z, y: (c.y - shown.y) * z }));
  const rings = [0, 1, 2, 3].map(s => (SEE + s * 45) * z), full = 1 - 0.83 ** 4; // as thick as hazeImage's
  g.fillStyle = 'rgb(200,160,96)';
  const fill = (x0: number, x1: number, y0: number, y1: number, step: number) => { if (step && x1 > x0) { g.globalAlpha = amount * full * step / 4; g.fillRect(x0, y0, x1 - x0, y1 - y0); } };
  let plain = 0; // rows from here down that only the full haze is on
  for (let y = 0; y < H; y += ROW) {
    const cuts = at.flatMap(c => rings.flatMap(r => { const dy = y + ROW / 2 - c.y, dx = Math.sqrt(r * r - dy * dy); return dx > 0 ? [c.x - dx, c.x + dx].map(x => Math.min(W, Math.max(0, Math.round(x / ROW) * ROW))) : []; }));
    if (!cuts.length) continue;
    fill(0, W, plain, y, 4); plain = y + ROW;
    const xs = [...new Set([0, ...cuts, W])].sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k++) {
      const x = (xs[k - 1]! + xs[k]!) / 2, steps = at.map(c => rings.filter(r => Math.hypot(x - c.x, y + ROW / 2 - c.y) > r).length);
      fill(xs[k - 1]!, xs[k]!, y, Math.min(H, y + ROW), Math.min(...steps));
    }
  }
  fill(0, W, plain, H, 4);
  g.globalAlpha = 1;
}
/** The tint on a big canvas: bands of plain colour are filled more than twice as fast as a stretched picture is drawn. */
function tintBands(g: CanvasRenderingContext2D, kind: WeatherKind, a: number, W: number, H: number, px: number) {
  const [rgb, top, bottom] = TINT[kind], n = 36, at = (i: number) => Math.round(i * H / n / px) * px; // whole pixels of the canvas, or the seams show
  g.globalAlpha = a;
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rgb},${(top + (bottom - top) * (i + 0.5) / n).toFixed(3)})`; g.fillRect(0, at(i), W, at(i + 1) - at(i)); }
  g.globalAlpha = 1;
}

/** `mate`: the second pilot of two on this computer. All of it is at screen size, however small the view: as many drops as at full size. */
export function drawWeather(g: CanvasRenderingContext2D, w: World, shown: View, me: Copter | undefined, mate?: Copter): void {
  const now = weatherAt(w.level, w.T, w.t), strike = strikeNear(w.level, w.T, w.t);
  if (!now || (now.amount <= 0 && !strike)) return;
  const z = shown.z ?? 1, view = z === 1 ? shown : { x: shown.x * z, y: shown.y * z, w: shown.w * z, h: shown.h * z };
  // a warning is a gathering: a thin tint and a few drops; the spell is the full thing
  const a = (now.phase === 'warn' ? 0.2 + 0.3 * now.amount : now.amount) * (now.strength < 1 ? 0.6 : 1), t = w.t;
  const W = view.w + 60, H = view.h + 60;
  g.save();
  if (z !== 1) g.scale(1 / z, 1 / z);
  const [rgb, top, bottom] = TINT[now.kind];
  const haze = now.kind === 'sandstorm' && me && !mate ? hazeImage(view.w, view.h) : null;
  if (now.kind === 'sandstorm' && me && mate) {
    hazeForTwo(g, [me, mate], shown, z, a);
  } else if (haze && me) {
    // one soft clear shape round your copter, baked once (four steps back to haze): a single blit a frame (a85bb, Firefox timings)
    g.globalAlpha = a; g.drawImage(haze, Math.round((view.w - (me.x - view.x)) / 2), Math.round((view.h - (me.y - view.y)) / 2), view.w / 2, view.h / 2, 0, 0, view.w, view.h);
    g.globalAlpha = 1;
  } else if (mate) tintBands(g, now.kind, a, view.w, view.h, z / (shown.s ?? 1));
  else {
    const tint = tintImage(now.kind);
    if (tint) { g.globalAlpha = a; g.drawImage(tint, 0, 0, 1, 64, 0, 0, view.w, view.h); g.globalAlpha = 1; }
    else {
      const sky = g.createLinearGradient(0, 0, 0, view.h);
      sky.addColorStop(0, `rgba(${rgb},${top * a})`); sky.addColorStop(1, `rgba(${rgb},${bottom * a})`);
      g.fillStyle = sky; g.fillRect(0, 0, view.w, view.h);
    }
  }

  const [dx, vx] = drift(now, w), stops = stopsOf(w, view, z);
  const falls = (n: number, vy: number, depth: number, draw: (x: number, y: number, i: number) => void) => {
    for (let i = 0; i < n; i++) {
      const x = wrap(rnd(i, 1 + depth) * W + dx * (0.6 + 0.4 * depth) - view.x, W) - 30;
      const y = wrap(rnd(i, 2 + depth) * H + t * vy * (0.85 + 0.3 * rnd(i, 3)) - view.y, H) - 30;
      const b = Math.min(stops.length - 1, Math.max(0, Math.floor(x / B)));
      if (y + view.y > stops[b]!) continue; // under a roof, in the ground or the water
      draw(x, y, i);
    }
  };
  if (now.kind === 'storm' || now.kind === 'downpour') {
    RAIN[now.kind].forEach((f, depth) => {
      const sx = vx / f.vy * f.len;
      g.strokeStyle = f.colour; g.lineWidth = f.width; g.globalAlpha = f.alpha * Math.min(1, a * 1.3);
      g.beginPath();
      falls(Math.round(f.n * a), f.vy, depth, (x, y) => { g.moveTo(x, y); g.lineTo(x + sx, y + f.len); });
      g.stroke();
    });
    // splashes where the rain lands: on rock tops and water, sheltered ground stays dry
    g.fillStyle = '#e8f0ff'; g.globalAlpha = 0.7 * a; g.beginPath();
    const tick = Math.floor(t * 12), p = (t * 12) % 1;
    for (let k = 0; k < Math.round(36 * a); k++) {
      const x = rnd(k, tick) * view.w, b = Math.floor(x / B), y = stops[b]! - view.y;
      if (y < 0 || y > view.h) continue;
      g.rect(x - 3 - 3 * p, y - 2 - 3 * p, 2, 2); g.rect(x + 2 + 3 * p, y - 2 - 3 * p, 2, 2);
    }
    g.fill();
  } else if (now.kind === 'blizzard') {
    g.strokeStyle = '#ffffff'; g.globalAlpha = 0.28 * a; g.lineWidth = 1; g.beginPath();
    falls(Math.round(40 * a), 300, 2, (x, y) => { g.moveTo(x, y); g.lineTo(x + vx * 0.25, y + 75); }); // wind streaks
    g.stroke();
    g.fillStyle = '#ffffff';
    for (const [n, size, depth, al] of [[200, 3, 0, 0.7], [110, 6, 1, 0.95]] as const) {
      g.globalAlpha = al * Math.min(1, a * 1.3);
      falls(Math.round(n * a), 300 + 160 * depth, depth, (x, y) => g.fillRect(x, y, size, size));
    }
  } else if (now.kind === 'ash') {
    g.fillStyle = '#a49e98'; g.globalAlpha = 0.85 * Math.min(1, a * 1.3);
    falls(Math.round(170 * a), 70, 0, (x, y, i) => g.fillRect(x + Math.sin(t * 1.5 + i) * 14, y, 5, 4));
    falls(Math.round(70 * a), 50, 1, (x, y, i) => { // embers: glow and flicker
      g.fillStyle = (i + Math.floor(t * 9)) % 3 ? '#ffb040' : '#ff6020';
      g.fillRect(x + Math.sin(t * 2 + i) * 20, y, 3, 3);
    });
  } else {
    // sand: drifting dust bands and fast streaks in the wind's direction
    g.fillStyle = '#e8c890';
    for (let k = 0; k < 4; k++) {
      g.globalAlpha = 0.14 * a;
      const y = wrap(rnd(k, 7) * view.h + Math.sin(t * 0.4 + k) * 30, view.h), x = wrap(t * vx * 6 + k * 300, view.w * 2) - view.w;
      g.fillRect(x, y, view.w * 1.2, 30 + 40 * rnd(k, 8));
    }
    g.strokeStyle = '#f4dcaa'; g.lineWidth = 2; g.globalAlpha = 0.7 * a; g.beginPath();
    for (let i = 0; i < Math.round(90 * a); i++) {
      const len = 40 + 70 * rnd(i, 5), x = wrap(rnd(i, 1) * W + t * 900 * now.dir * (0.7 + 0.6 * rnd(i, 4)) - view.x, W) - 30;
      const y = wrap(rnd(i, 2) * H + Math.sin(t + i) * 10 - view.y * 0.5, H) - 30;
      g.moveTo(x, y); g.lineTo(x - now.dir * len, y + 3);
    }
    g.stroke();
  }

  if (strike) {
    const x = strike.x * z - view.x, r = w.T.weather.strikeRadius * z, y0 = -view.y, y1 = strike.ground * z - view.y;
    // warning: a faint pulsing column; the strike: a bolt and a soft glow that fade in 0.4 s
    const glow = strike.left > 0 ? 0.1 + 0.16 * (1 - strike.left / w.T.weather.strikeWarn) * (0.6 + 0.4 * Math.sin(t * 18)) : 0.4 * (1 + strike.left / 0.4);
    const col = g.createLinearGradient(x - r, 0, x + r, 0);
    col.addColorStop(0, 'rgba(255,250,210,0)'); col.addColorStop(0.5, 'rgba(255,250,210,1)'); col.addColorStop(1, 'rgba(255,250,210,0)');
    g.globalAlpha = Math.max(0, glow); g.fillStyle = col;
    g.fillRect(x - r, y0, 2 * r, y1 - y0);
    if (strike.left <= 0) {
      const fade = Math.max(0, 1 + strike.left / 0.4);
      const bolt = () => { g.beginPath(); g.moveTo(x, y0); for (let y = y0, k = 0; y < y1; k++) { y = Math.min(y1, y + 50); g.lineTo(x + (rnd(k, strike.at) - 0.5) * 50, y); } g.stroke(); };
      g.strokeStyle = '#fff6c0'; g.globalAlpha = 0.35 * fade; g.lineWidth = 10; bolt();
      g.strokeStyle = '#ffffff'; g.globalAlpha = fade; g.lineWidth = 3; bolt();
      g.fillStyle = '#fff6c0'; g.globalAlpha = 0.5 * fade; g.beginPath(); g.ellipse(x, y1, 60, 14, 0, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
}

/** Icons for the HUD, 5×5 cells of 3 px: 1 main colour, 2 accent. */
const ICON: Record<WeatherKind, [string, string, string]> = {
  storm: ['0111011111002000200000200', '#c8d0e0', '#ffe060'],
  downpour: ['0111011111202020202020202', '#c8d0e0', '#80b8f0'],
  sandstorm: ['1111000000011110000011110', '#e0c088', '#e0c088'],
  blizzard: ['1010101110111110111010101', '#ffffff', '#ffffff'],
  ash: ['0111011111201020102020100', '#807870', '#ff8030'],
};

/** Over the sprites: what the weather does to each copter you can see, and the weather's icon (blinking in the warning). */
export function drawWeatherFront(g: CanvasRenderingContext2D, w: World, view: View): void {
  const now = weatherAt(w.level, w.T, w.t);
  if (!now) return;
  const T = w.T, t = w.t;
  g.save();
  for (const c of w.copters) {
    if (c.dead > 0) continue;
    const x = c.x - view.x, y = c.y - view.y, share = c.soak / T.weather.soakMax;
    if (x < -150 || x > view.w + 150 || y < -150 || y > view.h + 150) continue;
    if (now.kind === 'blizzard' && share > 0.02) {
      // ice along the rotor, growing with the weight it adds, with icicles hanging off it
      const span = 140 * Math.min(1, share), ry = y - 88;
      g.globalAlpha = 0.9; g.fillStyle = '#dff4ff'; g.fillRect(x - span / 2, ry - 3, span, 6);
      g.fillStyle = '#a8d8f0';
      for (let k = 0; k < Math.round(8 * share); k++) g.fillRect(x - span / 2 + (k + 0.5) * span / Math.round(8 * share) - 1, ry + 3, 3, 5 + (k % 3) * 3);
    }
    if (now.kind === 'downpour' && share > 0.05) {
      g.fillStyle = '#b8dcf8'; g.globalAlpha = 0.9;
      for (let k = 0; k < Math.round(7 * share); k++) g.fillRect(x - 50 + rnd(k, 9) * 100, y + 48 + ((t * 90 + k * 23) % 36), 2, 4);
    }
    // shortcut: pedalling is not a shared field, so a gliding copter puffs too; landed ones (which burn nothing) do not
    if (now.kind === 'ash' && now.phase === 'full' && !c.ground && !sheltered(w.level, c.x, c.y - T.copter.h / 2)) {
      // singe puffs: it is burning, which is why stamina drops
      for (let k = 0; k < 6; k++) {
        const p = (t * 0.9 + k / 6) % 1;
        g.globalAlpha = 0.85 * (1 - p); g.fillStyle = k % 3 ? '#8a827c' : '#ff9040';
        const s = 10 + 14 * p;
        g.fillRect(x - 40 + rnd(k, 3) * 80 - s / 2, y - 20 - 60 * p - s / 2, s, s);
      }
    }
  }
  g.restore();
  // the icon, top middle; it blinks while the weather gathers
  if (now.phase !== 'calm' && (now.phase === 'full' || Math.floor(t * 4) % 2 === 0)) {
    const [cells, main, accent] = ICON[now.kind], x0 = T.screen.w / 2 - 8, y0 = 8;
    g.save();
    if (view.z !== undefined) g.scale(1 / view.z, 1 / view.z);
    g.globalAlpha = 0.6; g.fillStyle = '#10121a'; g.fillRect(x0 - 4, y0 - 4, 23, 23);
    g.globalAlpha = 1;
    for (let i = 0; i < 25; i++) if (cells[i] !== '0') { g.fillStyle = cells[i] === '2' ? accent : main; g.fillRect(x0 + (i % 5) * 3, y0 + Math.floor(i / 5) * 3, 3, 3); }
    g.restore();
  }
}
