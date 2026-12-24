import type { Copter } from './copter';
import type { Events } from './events';
import type { Level, Wind } from './level';
import type { Tuning } from './tuning';

/**
 * Weather (docs/WEATHER.md): spells of warning, weather and calm, a pure function of the level and the
 * game clock like rising water, so co-op needs no syncing beyond the copter's `soak`. Rock overhead is shelter from all of it.
 */
export const WEATHER_KINDS = ['storm', 'downpour', 'sandstorm', 'blizzard', 'ash'] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];
/** As a map gives it (Tiled properties weather, weatherStart, weatherSpell, weatherCalm, weatherStrength); missing ones come from tuning. */
export interface WeatherSpec { kind: WeatherKind; start?: number; spell?: number; calm?: number; strength?: number }
export type Phase = 'calm' | 'warn' | 'full';
export interface WeatherNow {
  kind: WeatherKind; phase: Phase;
  /** 0..1: rises through the warning, 1 in the spell, 0 in calm (for the looks). */
  amount: number;
  /** Which spell (from 0): the push alternates its direction by spell. */
  spell: number; dir: 1 | -1; strength: number;
  /** Seconds into this phase. */
  into: number;
}

export function weatherTimes(level: Level, T: Tuning) {
  const s = level.weather!, W = T.weather;
  return { warn: W.warn, spell: s.spell ?? W.spell, calm: s.calm ?? W.calm, start: s.start ?? W.start, strength: s.strength ?? 1 };
}

/** The weather at time t, or null for a level without any. */
export function weatherAt(level: Level, T: Tuning, t: number): WeatherNow | null {
  if (!level.weather) return null;
  const { warn, spell, calm, start, strength } = weatherTimes(level, T), cycle = warn + spell + calm, kind = level.weather.kind;
  if (t < start) return { kind, phase: 'calm', amount: 0, spell: -1, dir: 1, strength, into: t };
  const n = Math.floor((t - start) / cycle), k = t - start - n * cycle, dir: 1 | -1 = n % 2 ? -1 : 1;
  if (k < warn) return { kind, phase: 'warn', amount: k / warn, spell: n, dir, strength, into: k };
  if (k < warn + spell) return { kind, phase: 'full', amount: 1, spell: n, dir, strength, into: k - warn };
  return { kind, phase: 'calm', amount: 0, spell: n, dir, strength, into: k - warn - spell };
}

/** When spell n's full weather starts (for tests: the worst moment). */
export const spellStart = (level: Level, T: Tuning, n = 0) => {
  const { warn, spell, calm, start } = weatherTimes(level, T);
  return start + n * (warn + spell + calm) + warn;
};

/** The level's wind zones plus the weather's push now: storm gusts (pulsing) or a steady sandstorm, over the whole level. */
export function windNow(level: Level, T: Tuning, t: number): readonly Wind[] {
  const w = weatherAt(level, T, t);
  if (!w || w.phase !== 'full' || (w.kind !== 'storm' && w.kind !== 'sandstorm')) return level.wind;
  const W = T.weather, ax = w.dir * w.strength * (w.kind === 'storm' ? W.gust * (0.7 + 0.3 * Math.sin(t * 2.1)) : W.sand);
  return [...level.wind, { area: { x: 0, y: 0, w: level.width, h: level.height }, ax, ay: 0 }];
}

/** Rock overhead: some rock above the point in its column. */
export const sheltered = (level: Level, x: number, y: number) => level.solids.some(r => x >= r.x && x <= r.x + r.w && r.y + r.h <= y);

/** The first rock top in a column at or under `below` (the level bottom if none): where lightning ends. */
export const groundAt = (level: Level, x: number, below = -Infinity) =>
  Math.min(level.height, ...level.solids.filter(r => x >= r.x && x <= r.x + r.w && r.y >= below).map(r => r.y));

const hash = (n: number) => { const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };

export interface Strike { x: number; at: number; ground: number }
/**
 * Spell n's lightning: one strike every `strikeEvery` s, the first `strikeWarn` s into the spell so its glow is seen first.
 * Each strikes the highest of three columns picked by the clock (lightning finds high points).
 */
export function strikesOf(level: Level, T: Tuning, n: number): Strike[] {
  const W = T.weather, from = spellStart(level, T, n), { spell } = weatherTimes(level, T), out: Strike[] = [];
  for (let k = 0, at = from + W.strikeWarn; at < from + spell; k++, at += W.strikeEvery) {
    const xs = [0, 1, 2].map(j => W.strikeRadius + hash(n * 97 + k * 13 + j) * (level.width - 2 * W.strikeRadius));
    const x = xs.reduce((a, b) => (groundAt(level, b) < groundAt(level, a) ? b : a));
    out.push({ x: Math.round(x), at, ground: groundAt(level, x) });
  }
  return out;
}

/** The strike whose warning or flash is showing at t (for the looks), with its seconds to go (negative: just struck). */
export function strikeNear(level: Level, T: Tuning, t: number): (Strike & { left: number }) | null {
  const w = weatherAt(level, T, t);
  if (!w || w.kind !== 'storm' || w.spell < 0) return null;
  const s = strikesOf(level, T, w.spell).find(s => t >= s.at - T.weather.strikeWarn && t < s.at + 0.4);
  return s ? { ...s, left: s.at - t } : null;
}

/** Seconds after a strike in which it still counts, for a clock that jumped over it. */
const LATE = 0.3;

/**
 * The weather's touch on one copter for a tick, run wherever that copter is flown (host or guest), before its flight:
 * rain soaks it and ice builds on it (`soak`, extra weight), ash burns stamina while it pedals, lightning strikes. Shelter stops all four.
 */
export function stepWeather(c: Copter, level: Level, T: Tuning, t: number, ev: Events, pedalling = false): void {
  const w = weatherAt(level, T, t);
  if (!w) return;
  const W = T.weather, dt = T.dt, open = !sheltered(level, c.x, c.y - T.copter.h / 2), full = w.phase === 'full' && open;
  if (w.kind === 'downpour') c.soak = full ? Math.min(W.soakMax * w.strength, c.soak + W.soakRate * dt) : Math.max(0, c.soak - W.dry * dt);
  if (w.kind === 'blizzard') {
    if (full && !c.ground) c.soak = Math.min(W.soakMax * w.strength, c.soak + W.iceRate * dt);
    else if (c.ground) c.soak = Math.max(0, c.soak - W.shedLanded * dt);
    else if (!open) c.soak = Math.max(0, c.soak - W.shedShelter * dt);
  }
  if (w.kind === 'ash' && full && pedalling) c.stamina = Math.max(0, c.stamina - W.ashBurn * T.stamina.tire * w.strength * dt);
  if (w.kind === 'storm' && w.phase === 'full') for (const s of strikesOf(level, T, w.spell)) {
    // once per strike, on the first tick at or after it: a guest's clock is set back or ahead a little by every snapshot
    if (s.at <= c.struck || t < s.at || t >= s.at + LATE) continue;
    c.struck = s.at;
    if (Math.abs(c.x - s.x) < W.strikeRadius && c.y < s.ground && open) {
      c.stamina = Math.max(0, c.stamina - W.zap * w.strength);
      ev.push({ type: 'zapped', copter: c.id });
    }
  }
}
