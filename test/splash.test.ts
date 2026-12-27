import { describe, expect, it } from 'vitest';
import { overlaps, type Rect } from '../src/core/geom';
import { lineRect, place, turned, uprightSay, uprightScreen, type Page } from '../src/app/splash';

const page = (w: number, h: number, top = 0, bottom = 0): Page => ({ w, h, safe: { top, bottom } });
const PAGES: [string, Page][] = [['S26', page(412, 915, 40, 20)], ['browser bars', page(412, 780)], ['iPhone', page(390, 844, 47, 34)], ['iPhone with bars', page(390, 664)], ['small', page(360, 640)], ['long', page(360, 880)], ['tablet', page(768, 1024, 24, 20)], ['large tablet', page(1024, 1366)], ['unfolded', page(690, 730)]];

describe('the upright screen', () => {
  it('is the poster before a game, and says in a game whether it waits', () => {
    expect(uprightScreen(true, true, true)).toBe('poster');
    expect(uprightScreen(true, false, true)).toBe('paused');
    expect(uprightScreen(true, false, false)).toBe('going');
    expect(uprightScreen(true, true, true, true)).toBe('invite'); expect(uprightScreen(true, false, false, true)).toBe('going');
    for (const menu of [true, false]) for (const solo of [true, false]) expect(uprightScreen(false, menu, solo)).toBeNull();
  });
  it.each(PAGES)('%s: everything on the page, inside the safe area, apart and large enough', (_, p) => {
    for (const kind of ['poster', 'invite', 'paused', 'going'] as const) for (const full of [true, false]) {
      const at = place(kind, p, full), z = p.w / at.w;
      const all: [string, Rect][] = [...Object.entries(at.lines).map(([k, l]) => [k, lineRect(l, at.w)] as [string, Rect]), ['phone', at.phone]];
      if (at.tile) all.push(['tile', at.tile]);
      if (at.scene) { all.push(['waiting', at.scene.waiting], ['copter', at.scene.copter]); if (at.scene.ptero) all.push(['ptero', at.scene.ptero]); }
      expect(!!at.tile).toBe(full); expect(!!at.scene).toBe(kind === 'poster' || kind === 'invite');
      for (const [name, r] of all) {
        expect(r.x, name).toBeGreaterThanOrEqual(8); expect(r.x + r.w, name).toBeLessThanOrEqual(at.w - 8);
        expect(r.y * z, name).toBeGreaterThanOrEqual(p.safe.top); expect((r.y + r.h) * z, name).toBeLessThanOrEqual(p.h - p.safe.bottom);
        for (const [other, o] of all) if (other !== name) expect(overlaps(r, o), `${kind}: ${name} and ${other}`).toBe(false);
      }
      for (const [name, l] of Object.entries(at.lines)) expect(7 * l.px * z, name).toBeGreaterThanOrEqual(name === 'free' ? 10 : 12); // a capital's height in CSS px
      if (at.tile) expect(at.tile.h * z).toBeGreaterThanOrEqual(44);
    }
  });
  it('has the pterodactyl only where there is room over the copter', () => {
    expect(place('poster', page(412, 915), true).scene!.ptero).not.toBeNull();
    expect(place('poster', page(360, 640), true).scene!.ptero).toBeNull();
  });
  it('says a tablet is a tablet, and the same aloud as in the picture', () => {
    const say = (kind: 'poster' | 'invite' | 'paused' | 'going', p: Page) => uprightSay(kind, place(kind, p, true));
    expect(say('poster', page(412, 915))).toBe('Ishi-heri, Flying Taxi! Fly a stone-age taxi: pick people up, land softly, earn gold. Alone or with a friend. Free. Turn your phone to play.');
    expect(say('invite', page(412, 915))).toMatch(/^Ishi-heri, Flying Taxi! A friend invites you! .*Turn your phone to play\.$/);
    expect(say('paused', page(768, 1024))).toBe('Paused. Turn your tablet to carry on.');
    expect(say('going', page(412, 915))).toBe('The game goes on. Turn your phone to carry on.');
  });
  it('the phone turns on its side and back, without a jump', () => {
    expect(turned(0)).toBe(0); expect(turned(2.5)).toBe(1); expect(turned(3.999)).toBeCloseTo(0, 2);
    for (let t = 0; t < 8; t += 1 / 60) expect(Math.abs(turned(t + 1 / 60) - turned(t))).toBeLessThan(0.04);
  });
});
