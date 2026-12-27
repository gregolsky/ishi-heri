import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import page from '../index.html?raw';
import manifest from '../public/manifest.webmanifest?raw';
import { overlaps } from '../src/core/geom';
import { newWorld } from '../src/core/world';
import { AfterLevel, DEAF } from '../src/app/afterLevel';
import { hostLeft } from '../src/app/cards';
import { hudBoxes } from '../src/app/debugRender';
import { Hints } from '../src/app/hints';
import { KeyboardInput } from '../src/app/keyboard';
import { failedText } from '../src/app/loading';
import { BACK, describe as say, goesBack, hitItem, itemLabels, itemRects, leads, keyAction, TITLE, TITLE_ITEMS, type Screen } from '../src/app/menu';
import { itemAt, menuItems, pauseHit, sureText } from '../src/app/pause';
import { route } from '../src/app/route';
import { seatsFor, takeSeat } from '../src/app/seats';
import { hintOf } from '../src/app/titleScene';
import { Fingers, hasStone, isOtherKey, KEEP, layout, under, type Button, type Space } from '../src/app/touch';
import { spoken, using } from '../src/app/using';
import { PurseStore } from '../src/app/purse';
import { COUNT_UP, RESULT_TILES } from '../src/app/results';
import { HostSession } from '../src/net/session';
import { BUTTONS, buttons, SHOP_WAIT, OPEN_SHOP, describeShop, shopHit, slotRect } from '../src/app/workshop';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { T } from './helpers';

beforeEach(() => { using.touch = true; });
afterEach(() => { using.touch = false; });

/** A page this large with the picture as large as it fits. */
const space = (w: number, h: number, side = 0, bottom = 0): Space => {
  const pw = Math.min(w, h * 16 / 9), ph = pw * 9 / 16;
  return { w, h, safe: { left: side, right: side, top: 0, bottom }, picture: { x: (w - pw) / 2, y: (h - ph) / 2, w: pw, h: ph } };
};
const SIZES: [string, Space][] = [['915x412', space(915, 412)], ['notch', space(915, 412, 38)], ['browser bars', space(915, 340)], ['iPhone', space(844, 390, 47, 21)], ['iPhone with bars', space(844, 330, 47, 21)], ['small', space(740, 360)], ['tablet', space(1024, 768)]];

describe('where the buttons are', () => {
  it.each(SIZES)('%s: large enough, on the page, inside the safe area, apart, and off the map and the stamina', (_, s) => {
    for (const gear of [true, false]) for (const stone of [true, false]) {
      const at = layout(s, gear, stone), all = Object.entries(at), z = s.picture.w / 960;
      expect(all).toHaveLength(5 + +gear + +stone); expect('Drop' in at).toBe(stone);
      for (const [name, r] of all) {
        expect(Math.min(r.w, r.h), name).toBeGreaterThanOrEqual(48);
        expect(r.x, name).toBeGreaterThanOrEqual(s.safe.left); expect(r.x + r.w, name).toBeLessThanOrEqual(s.w - s.safe.right);
        expect(r.y, name).toBeGreaterThanOrEqual(0); expect(r.y + r.h, name).toBeLessThanOrEqual(s.h - s.safe.bottom);
        for (const [other, o] of all) if (other !== name) expect(overlaps(r, o), `${name} and ${other}`).toBe(false);
        for (const k of KEEP) expect(overlaps(r, { x: s.picture.x + k.x * z, y: s.picture.y + k.y * z, w: k.w * z, h: k.h * z }), `${name} on the display`).toBe(false);
      }
      expect(at.Up!.w).toBeGreaterThan(1.5 * at.Down!.w);
      expect(at.Left!.x + at.Left!.w).toBeLessThan(at.Right!.x); expect(at.Right!.x).toBeLessThan(s.w / 2); expect(at.Up!.x).toBeGreaterThan(s.w / 2);
    }
  });
  it('what they keep clear of holds every level\'s display', () => {
    for (const lv of LEVELS) { const [name, stamina, map] = hudBoxes(newWorld(lv, ['hero-b'], T), 0); for (const [box, keep] of [[stamina!, KEEP[0]], [map!, KEEP[1]]] as const) { expect(box.x).toBeGreaterThanOrEqual(keep.x); expect(box.y + box.h).toBeLessThanOrEqual(keep.y + keep.h); } expect(name!.y + name!.h).toBeLessThan(KEEP[0].h); }
  });
  it('the stone has a button only where there is a stone, never in a race', () => {
    expect(LEVELS.map((l, i) => hasStone(l) ? 0 : i + 1).filter(Boolean)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(RACES.some(hasStone)).toBe(false);
    expect(hasStone({ ...RACES[0]!, stone: { x: 0, y: 0 } })).toBe(false);
  });
  it('with browser bars nothing but the lower button lies on the picture', () => {
    const s = space(915, 340), at = layout(s, true, true);
    expect(Object.entries(at).filter(([, r]) => overlaps(r, s.picture)).map(([k]) => k)).toEqual(['Down']);
  });
});

/** Fingers on the buttons of a phone, and what they press. */
const rig = (gear = true) => {
  const sent: string[] = [], f = new Fingers((type, code) => sent.push(`${type === 'keydown' ? '+' : '-'}${code}`));
  f.at = layout(space(915, 412), gear, true);
  const mid = (b: Button) => { const r = f.at[b]!; return [r.x + r.w / 2, r.y + r.h / 2] as const; };
  return { f, sent, mid };
};

describe('fingers', () => {
  it('press the button they are on, or just beside, and no other', () => {
    const { f, mid } = rig();
    for (const b of Object.keys(f.at) as Button[]) { expect(under(f.at, ...mid(b))).toBe(b); }
    const up = f.at.Up!;
    expect(under(f.at, up.x + 20, up.y + up.h + 5)).toBe('Up'); expect(under(f.at, 457, 200)).toBeNull();
    expect(f.press(1, 457, 200)).toBe(false); expect(under(rig(false).f.at, ...mid('Gear'))).toBeNull();
  });
  it('do several things at once', () => {
    const { f, sent, mid } = rig(), keys = new KeyboardInput();
    f.press(1, ...mid('Left')); f.press(2, ...mid('Up')); f.press(3, ...mid('Drop'));
    expect(sent).toEqual(['+TouchLeft', '+TouchUp', '+TouchDrop']);
    for (const s of sent) keys.down(s.slice(1));
    expect(keys.read()).toMatchObject({ left: true, up: true, drop: true, right: false });
    expect(keys.read()).toMatchObject({ left: true, up: true, drop: false }); // the stone once a press
    f.lift(1); expect(sent.at(-1)).toBe('-TouchLeft'); expect([...f.down]).toEqual(['Up', 'Drop']);
  });
  it('slide from left to right and back without lifting, and may drift off a little', () => {
    const { f, sent, mid } = rig();
    f.press(1, ...mid('Left')); f.move(1, ...mid('Right')); f.move(1, mid('Right')[0], f.at.Right!.y - 40); f.move(1, ...mid('Left'));
    expect(sent).toEqual(['+TouchLeft', '-TouchLeft', '+TouchRight', '-TouchRight', '+TouchLeft']);
    f.move(1, 457, 100); expect(f.down.size).toBe(0); f.move(1, ...mid('Right')); expect([...f.down]).toEqual(['Right']); // and find it again
  });
  it('never drop the stone or open the menu by sliding', () => {
    const { f, sent, mid } = rig();
    f.press(1, ...mid('Up')); f.move(1, ...mid('Drop')); f.move(1, ...mid('Gear'));
    expect(sent.some(s => /Drop|Gear/.test(s))).toBe(false);
    f.press(2, ...mid('Drop')); f.move(2, ...mid('Drop')); f.press(3, ...mid('Drop')); expect(sent.filter(s => s === '+TouchDrop')).toHaveLength(1);
    f.lift(2); expect(sent).not.toContain('-TouchDrop'); f.lift(3); expect(sent.at(-1)).toBe('-TouchDrop');
  });
  it('let go of everything when the browser takes them away', () => {
    const { f, sent, mid } = rig();
    f.press(1, ...mid('Left')); f.press(2, ...mid('Up')); f.clear();
    expect(sent.slice(2)).toEqual(['-TouchLeft', '-TouchUp']);
    f.move(2, ...mid('Up')); expect(f.down.size).toBe(0); expect(f.lift(2)).toBe(false); expect(sent).toHaveLength(4);
  });
});

describe('touch among the other ways to play', () => {
  it('a key or a gamepad ends it, its own keys and letters do not', () => {
    expect(['KeyW', 'ArrowLeft', 'Enter', 'Escape', 'ShiftRight', 'Pad0Up', 'Pad1Gear', 'Pad0Menu'].every(isOtherKey)).toBe(true);
    expect(['TouchUp', 'TouchMenu', 'KeyG', '', 'AudioVolumeUp'].some(isOtherKey)).toBe(false);
  });
  it('its menu button pauses, and it takes no seat of two pilots', () => {
    expect(keyAction('TouchMenu')).toBe('back');
    expect(route({ code: 'TouchMenu', repeat: false, ctrlKey: false, metaKey: false }, { pause: false, after: false, intro: false, stranded: false }).go).toBe('open pause');
    const seats = seatsFor([]); expect(takeSeat(seats, 'TouchUp')).toBe(seats);
  });
});

/** Every screen of the menu a finger can reach. */
const SCREENS: Screen[] = [TITLE, { s: 'controls', cursor: 0 }, { s: 'sound', cursor: 0 }, { s: 'course', cursor: 0 }, { s: 'race', course: 0, cursor: 0 }, { s: 'pilot', mode: 'solo', cursor: 0 }, { s: 'host', pilot: 'hero-b', code: 'ABC234', cursor: 0 }, { s: 'online', cursor: 0 }, { s: 'start', mode: 'solo', cursor: 0, reached: 0 }, { s: 'start', mode: 'host', cursor: 0, reached: 34 },
  { s: 'title', cursor: 0, resume: { level: 12, pilot: 'hero-c' } }, { s: 'start', mode: 'solo', cursor: 0, reached: 20, last: 3 }];
/** The smallest scale of the picture with the whole screen: 740x360. */
const Z = 360 / 540;

describe('menus by finger', () => {
  it('every item is a target of about 48 CSS px, apart from the others and on the screen', () => {
    for (const sc of SCREENS) {
      const at = itemRects(sc), shown = at.filter(r => r.w > 0);
      shown.forEach((r, i) => {
        expect(Math.min(r.w, r.h) * Z, `${sc.s} ${i}`).toBeGreaterThanOrEqual(48);
        expect(hitItem(sc, r.x + r.w / 2, r.y + r.h / 2)).toBe(at.indexOf(r));
        for (const o of shown) if (o !== r) expect(overlaps(o, r)).toBe(false);
        expect(r.x >= 0 && r.x + r.w <= 960 && r.y + r.h <= 490).toBe(true);
      });
    }
  });
  it('the usual choice is the widest', () => { for (const sc of SCREENS.filter(leads)) { const [first, ...rest] = itemRects(sc); for (const r of rest) expect(first!.w * first!.h, sc.s).toBeGreaterThanOrEqual(r.w * r.h); } });
  it('two at one computer is not offered', () => {
    const i = TITLE_ITEMS.findIndex(t => t.go === 'pair');
    expect(itemRects(TITLE)[i]!.w).toBe(0); for (let x = 0; x < 960; x += 10) for (let y = 0; y < 540; y += 10) expect(hitItem(TITLE, x, y)).not.toBe(i);
  });
  it('every screen but the title has a way back', () => {
    const more: Screen[] = [{ s: 'join', pilot: 'hero-b', error: null }, { s: 'code', mode: 'solo', error: null }];
    for (const sc of [...SCREENS, ...more]) expect(sc.s === 'title' || goesBack(sc) || itemLabels(sc).includes('Back'), sc.s).toBe(true);
    for (const sc of SCREENS.filter(goesBack)) for (const r of itemRects(sc)) expect(overlaps(r, BACK)).toBe(false);
    using.touch = false; expect([...SCREENS, ...more].some(goesBack)).toBe(false);
  });
  it('pause: every item can be tapped, none by accident', () => {
    for (const solo of [true, false]) menuItems(solo).forEach((_, i) => { let n = 0; for (let x = 0; x < 960; x += 8) for (let y = 0; y < 540; y += 8) if (pauseHit(x, y, solo) === i) n++; expect(n * 64 * Z * Z).toBeGreaterThan(48 * 48 * 2); });
    expect(itemAt(['Try again', 'Leave'], 300, 290)).toBe(0); expect(itemAt(['Try again', 'Leave'], 660, 290)).toBe(1); expect(itemAt(['Try again', 'Leave'], 480, 200)).toBeNull();
  });
  it('workshop: larger buttons, and a slot\'s own shelf counts', () => {
    for (const b of ['buy', 'sell', 'fly'] as const) { const r = buttons()[b]; expect(shopHit(r.x + 3, r.y + 3)).toEqual({ button: b }); expect(r.h).toBeGreaterThan(60); }
    const s = slotRect(1, 1); expect(shopHit(s.x + 40, s.y + s.h + 12)).toEqual(shopHit(s.x + 40, s.y + 10));
    using.touch = false; expect(buttons()).toBe(BUTTONS); expect(shopHit(s.x + 40, s.y + s.h + 12)).toBeNull();
  });
});

describe('after a level', () => {
  const setup = () => {
    let quit = 0;
    const box = new Map<string, string>(), session = new HostSession([LEVELS[0]!, LEVELS[1]!], 'hero-b', T), said: string[] = [];
    session.ready = () => {}; // the other pilot is not done yet
    const after = new AfterLevel(session, new PurseStore(() => ({ getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } })), 2, t => said.push(t), () => { quit++; });
    const tap = (r: { x: number; y: number; w: number; h: number }) => after.click(r.x + r.w / 2, r.y + r.h / 2);
    session.world.done = true; after.update(0.1); after.update(COUNT_UP);
    return { after, tap, said, quits: () => quit };
  };
  it('only the two tiles go on from the results, and leaving asks twice', () => {
    const a = setup(); a.after.click(480, 200); expect(a.said).toHaveLength(1);
    a.tap(RESULT_TILES.leave); expect(a.quits()).toBe(0); a.tap(RESULT_TILES.leave); expect(a.quits()).toBe(1);
    const b = setup(); b.tap(RESULT_TILES.on); expect(b.said.at(-1)).toContain('Workshop');
  });
  it('waiting for the other pilot, only the line that says so leaves', () => {
    const { after, tap, quits } = setup(); tap(RESULT_TILES.on); after.update(DEAF); tap(buttons().fly);
    after.click(300, 100); after.click(300, 100); expect(quits()).toBe(0);
    tap(SHOP_WAIT); expect(quits()).toBe(0); tap(SHOP_WAIT); expect(quits()).toBe(1);
  });
});

describe('words', () => {
  const KEYS = /\b(Enter|Esc|Escape|Space|Shift|Arrow|Up and Down|W|Left and Right|X)\b/;
  it('name no key while touch is in use, and the keys again after it', () => {
    const w = newWorld(LEVELS[0]!, ['hero-b'], T), all = () => [...SCREENS.map(s => hintOf(s)), hintOf({ s: 'pilot', mode: 'solo', cursor: 0 }, '', [true, null]), hintOf({ s: 'join', pilot: 'hero-b', error: null }), hintOf({ s: 'code', mode: 'solo', error: null }), ...hostLeft(), ...failedText(), sureText(), ...new Hints().update(w, 0, true)!];
    for (const t of all()) expect(t).not.toMatch(KEYS);
    using.touch = false; expect(all().filter(t => KEYS.test(t)).length).toBeGreaterThan(8);
  });
  it('a screen reader hears what is chosen, and no key', () => {
    for (const sc of SCREENS.filter(s => s.s !== 'controls')) expect(spoken(say(sc)), sc.s).not.toMatch(KEYS);
    expect(spoken(say(TITLE))).toBe('Play alone, 1 of 5.');
    expect(spoken(describeShop(OPEN_SHOP, { nuggets: 200, gear: {} }))).toMatch(/Price \d+\. .*200 nuggets\.$/);
    using.touch = false; expect(spoken(say(TITLE))).toBe(say(TITLE));
  });
});

describe('the page on a phone', () => {
  it('has a home-screen icon with paths that work under /ishi-heri/, and still loads only from itself', () => {
    const m = JSON.parse(manifest) as { start_url: string; scope: string; display: string; orientation: string; icons: { src: string; sizes: string; purpose?: string }[] };
    expect([m.start_url, m.scope, m.display, m.orientation]).toEqual(['./', './', 'fullscreen', 'landscape']);
    expect(m.icons.every(i => i.src.startsWith('./'))).toBe(true); expect(m.icons.map(i => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(page).toContain("default-src 'self';"); expect(page).toContain('href="./manifest.webmanifest"'); expect(page).toContain('viewport-fit=cover');
  });
});
