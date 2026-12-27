import { describe, expect, it } from 'vitest';
import { celOf, Demos, shotAt, type DemoTable } from '../src/app/demos';
import { PILOT_SPRITES } from '../src/app/look';
import type { Manifest } from '../src/app/sprites';
import { ITEMS } from '../src/core/upgrades';
import { VIEW } from '../src/app/workshop';
import demos from '../public/demos/demos.json';
import manifest from '../public/sprites/manifest.json';

const table = demos as unknown as DemoTable, m = manifest as unknown as Manifest;
const set = { m, sheets: m.sheets };

describe('the workshop\'s demos', () => {
  it('one for every item but the lucky feather, 3 to 5.5 s, with a still that exists', () => {
    expect(Object.keys(table.demos).sort()).toEqual(ITEMS.map(u => u.id).filter(id => id !== 'feather').sort());
    for (const [id, d] of Object.entries(table.demos)) { const s = d.shots.reduce((n, x) => n + x[0], 0) / 1000; expect(s >= 3 && s <= 5.5, id).toBe(true); expect(d.shots[d.still], id).toBeDefined(); }
  });
  it('every cel they name is there, for each of the pilots', () => {
    for (const pilot of PILOT_SPRITES) for (const n of table.names) { const [p, cel] = celOf(n, pilot, { cels: table.cels, pieces: 'pieces' }, set); expect(p, n).toBeTruthy(); expect(cel.every(Number.isFinite), n).toBe(true); }
    for (const d of Object.values(table.demos)) for (const [, ...puts] of d.shots) for (const [n] of puts) expect(table.names[n]).toBeDefined();
  });
  it('a loop starts over; with reduced motion it is always the still', () => {
    const d = { still: 1, shots: [[100], [200], [50]] } as const;
    expect([0, 99, 100, 299, 300, 349, 350, 450].map(t => d.shots.indexOf(shotAt(d, t, false) as never))).toEqual([0, 0, 1, 1, 2, 2, 0, 1]);
    expect(shotAt(d, 320, true)).toBe(d.shots[1]);
  });
  it('asked for only once an item is looked at; until it is here, or when it cannot be had, nothing is drawn and nothing breaks', () => {
    const asked: string[] = [], here = { on: false };
    let drawn = 0;
    const g = new Proxy({}, { get: (_, k) => (k === 'drawImage' ? () => { drawn++; } : () => {}), set: () => true }) as never;
    const player = new Demos({ load: u => { asked.push(...u); }, json: (() => (here.on ? table : null)) as never, picture: () => (here.on ? {} as ImageBitmap : null) }, false);
    const draw = (id: string) => player.draw(g, id, 0, set as never, 'hero-b-3h', VIEW.x, VIEW.y, VIEW.w, VIEW.h);
    expect(asked).toEqual([]);
    expect([draw('hook'), drawn]).toEqual([false, 0]); expect(new Set(asked).size).toBe(2);
    here.on = true; expect(draw('hook')).toBe(true); expect(drawn).toBeGreaterThan(3);
    expect(draw('feather')).toBe(false);
  });
});
