import { describe, expect, it, vi } from 'vitest';
import { newWorld } from '../src/core/world';
import { testLevel } from '../src/core/level';
import { spidersNow } from '../src/core/spider';
import { LEVELS } from '../src/level/levels';
import main from '../src/main.ts?raw';
import { T } from './helpers';

Object.assign(globalThis, { Image: class { src = ''; } });
const MANIFEST = Object.values(import.meta.glob<{ sheets: string[] }>('../public/sprites/manifest.json', { eager: true, import: 'default' }))[0]!;
const bubble = vi.hoisted(() => vi.fn());
vi.mock('../src/app/bubble', async load => ({ ...await load<object>(), drawBubble: bubble }));
const { SpriteRenderer } = await import('../src/app/spriteRender');

describe('copter drawing', () => {
  // Recording context: every canvas call is a no-op spy, so the test sees what the renderer asked for.
  const ctx = () => new Proxy({} as Record<string, unknown>, { get: (o, k) => (o[k as string] ??= vi.fn()), set: (o, k, v) => ((o[k as string] = v), true) });
  const mirrored = (vx: number) => {
    const m = structuredClone(MANIFEST);
    const r = new SpriteRenderer({ m, sheets: m.sheets.map(() => ({})) } as never);
    Object.assign(r, { compose: () => ({}) }); // the offscreen composite needs a real canvas
    const w = newWorld(testLevel(), ['hero-b'], T), c = w.copters[0]!;
    c.vx = vx; c.ground = false;
    for (let i = 0; i < 120; i++) r.update(w, [], 1 / 60);
    const g = ctx();
    r.drawCopter(g as unknown as CanvasRenderingContext2D, w, c);
    return (g.scale as ReturnType<typeof vi.fn>).mock.calls.some(a => a[0] === -1 && a[1] === 1);
  };
  it('mirrors the copter when it flies left, not when it flies right', () => {
    expect(mirrored(-200)).toBe(true);
    expect(mirrored(200)).toBe(false);
  });
});

describe('bubbles and the HUD', () => {
  it('the clouds are placed clear of the boxes the HUD fills, in the world\'s coordinates', () => {
    const r = new SpriteRenderer({ m: MANIFEST, sheets: MANIFEST.sheets.map(() => ({})) } as never), w = newWorld(testLevel(), ['hero-b'], T), seen: { x: number; y: number }[] = [];
    w.passengers = [{ id: 1, from: 1, to: 2, weight: 'normal', state: 'waiting', copter: null, x: 100, y: 100, vx: 0, vy: 0, air: 0, value: 100, back: 0 }];
    bubble.mockImplementation((...a: unknown[]) => { seen.push(a[3] as { x: number; y: number }); });
    const draw = (hud: object[]) => { (r as unknown as { drawBubbles(...a: unknown[]): void }).drawBubbles({}, w, { x: 700, y: 400, w: 960, h: 540 }, hud); return seen.pop()!; };
    expect(draw([])).toMatchObject({ x: 704, y: 404 }); // pinned to the corner nearest to them
    expect(draw([{ x: 0, y: 0, w: 300, h: 30 }]).y).toBeGreaterThanOrEqual(430);
  });
});

describe('the caves', () => {
  it('a spider touched before the level started again is calm in the new one', () => {
    const r = new SpriteRenderer({ m: MANIFEST, sheets: MANIFEST.sheets.map(() => ({})) } as never), level = LEVELS.find(l => l.spiders?.length)!, startled = (r as unknown as { startled: Map<number, number> }).startled;
    const w = newWorld(level, ['hero-b'], T), p = spidersNow(w)[0]!; Object.assign(w.copters[0]!, { x: p.x, y: p.y });
    r.update(w, [{ type: 'pteroHit', copter: 0, dir: 1 } as never], 1 / 60); expect(startled.size).toBe(1);
    r.update(newWorld(level, ['hero-b'], T), [], 1 / 60); expect(startled.size).toBe(0);
  });
  // main.ts needs a whole page to run, so this reads its text: the frame's order
  it('the dark comes over the world, the water and the weather, then the glowing eyes, then the clouds', () => {
    expect(main).toMatch(/\n +terrain\.drawAbove\(wg, mapFile, shown\);\n +drawWeatherFront\(wg, w, shown\);\n +if \(dark\) \{ terrain\.cave\.drawDark\(wg, w, shown\); sprites\?\.drawSpiderEyes\(wg, w, shown\); sprites\?\.drawThoughts\(w, shown, display, g\); \}\n/);
  });
});
