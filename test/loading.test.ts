import { describe, expect, it, vi } from 'vitest';
import html from '../index.html?raw';
import { noticeOf } from '../src/app/cards';
import { Files, TRY, type Loaded, type State } from '../src/app/files';
import { Ahead, levelFiles } from '../src/app/levelFiles';
import { BRIEF, failedText, letters, LoadingScreen } from '../src/app/loading';
import { testLevel } from '../src/core/level';
import { LEVEL_FILES, LEVELS } from '../src/level/levels';
import { RACE_FILES, RACES } from '../src/level/races';
import { GuestSession, HostSession, NET } from '../src/net/session';
import { memoryPair } from '../src/net/transport';
import { input, seconds, T } from './helpers';

const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const MANIFEST = { sheets: ['a.png'], sprites: { x: { anims: { i: { sheet: 0, frames: [] } } } } };
/** A store whose downloads we answer ourselves. */
function store() {
  const asked: { url: string; stop: AbortSignal; came: (got: number, size: number) => void; ok: () => Promise<void>; fail: () => Promise<void> }[] = [], closed: string[] = [], rests: number[] = [];
  const files = new Files(
    (url, stop, came) => new Promise((ok, no) => { asked.push({ url, stop, came, ok: () => { ok(new Blob()); return settle(); }, fail: () => { no(new Error('gone')); return settle(); } }); }),
    async url => (url.endsWith('.json') ? MANIFEST : { url, width: 1, height: 1, close: () => closed.push(url) }) as Loaded,
    async ms => { rests.push(ms); });
  const last = (url: string) => asked.filter(a => a.url === url).at(-1)!;
  return { files, asked, closed, rests, last, urls: () => asked.map(a => a.url) };
}

describe('files', () => {
  it('are asked for once, and are ready when every one is here', async () => {
    const { files, last, urls } = store();
    files.load(['a.png', 'b.png']); files.load(['a.png']);
    expect(urls()).toEqual(['a.png', 'b.png']);
    await last('a.png').ok();
    expect([files.state(['a.png']).ready, files.state(['a.png', 'b.png']).ready, files.picture('b.png')]).toEqual([true, false, null]);
    await last('b.png').ok(); expect(files.state(['a.png', 'b.png'])).toMatchObject({ ready: true, failed: false, progress: 1 });
  });
  it('tell how many of the bytes are here', () => {
    const { files, last } = store();
    files.load(['a.png', 'b.png']);
    last('a.png').came(0, 300); last('b.png').came(50, 100);
    expect(files.state(['a.png', 'b.png']).progress).toBeCloseTo(50 / 400);
  });
  it('one that fails is tried again after a pause, a few times; only then it counts as failed, and the player can ask again', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { files, last, rests, urls } = store();
    files.load(['a.png', 'b.png']); await last('b.png').ok();
    for (let i = 0; i <= TRY.waits.length; i++) { expect(files.state(['a.png', 'b.png']).failed).toBe(false); await last('a.png').fail(); }
    expect(rests).toEqual(TRY.waits); expect(files.state(['a.png', 'b.png'])).toMatchObject({ ready: false, failed: true });
    files.load(['a.png']); expect(urls()).toHaveLength(4); // not by itself
    files.retry(['a.png', 'b.png']); expect(urls()).toHaveLength(5); expect(files.state(['a.png', 'b.png']).failed).toBe(false);
    await last('a.png').ok(); expect(files.state(['a.png', 'b.png']).ready).toBe(true);
    quiet.mockRestore();
  });
  it('a download that stands still is given up, one that trickles in is not', async () => {
    vi.useFakeTimers(); const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const signals: AbortSignal[] = []; let feed!: ReadableStreamDefaultController<Uint8Array>;
    vi.stubGlobal('fetch', (_: string, { signal }: { signal: AbortSignal }) => { signals.push(signal); return Promise.resolve(new Response(new ReadableStream({ start: c => { feed = c; signal.addEventListener('abort', () => c.error(new Error('stopped'))); } }))); });
    new Files().load(['a.png']);
    for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(TRY.stall - 1000); feed.enqueue(new Uint8Array(1)); await vi.advanceTimersByTimeAsync(1); }
    expect(signals[0]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(TRY.stall); expect(signals[0]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(TRY.waits[0]!); expect(signals).toHaveLength(2);
    vi.unstubAllGlobals(); vi.useRealTimers(); quiet.mockRestore();
  });
});

describe('the pictures of this map and the next', () => {
  const of = (map: number) => [`${map}.png`], sprites = ['./sprites/manifest.json', './sprites/a.png'];
  const setup = async () => {
    const s = store(), ahead = new Ahead(s.files, of);
    ahead.wait(0, 1); await s.last(sprites[0]!).ok(); ahead.wait(0, 1);
    return { ...s, ahead };
  };
  it('the next ones wait until this map has all of its own', async () => {
    const { ahead, last, urls } = await setup();
    expect(urls()).toEqual([sprites[0], '0.png', sprites[1]]);
    await last('0.png').ok(); expect(ahead.wait(0, 1)).toMatchObject({ ready: false });
    await last(sprites[1]!).ok(); expect(ahead.wait(0, 1)).toBeNull();
    expect(urls()).toContain('1.png'); expect(ahead.idle(1)).toBe(false);
    await last('1.png').ok(); expect(ahead.idle(1)).toBe(true);
    expect(ahead.wait(1, 2)).toBeNull(); // no wait at all, so no loading screen
  });
  it('only those two are held; the sprites stay', async () => {
    const { ahead, last, files, closed } = await setup();
    await last(sprites[1]!).ok();
    for (let map = 0; map < 6; map++) { ahead.wait(map, map + 1); if (!files.picture(`${map}.png`)) await last(`${map}.png`).ok(); expect(ahead.wait(map, map + 1)).toBeNull(); await last(`${map + 1}.png`).ok(); }
    expect(closed).toEqual(['0.png', '1.png', '2.png', '3.png', '4.png']);
    expect([0, 4, 5, 6].map(i => !!files.picture(`${i}.png`))).toEqual([false, false, true, true]);
    expect(files.picture(sprites[1]!)).not.toBeNull();
  });
  it('one not wanted any more is stopped, and not kept if it comes all the same', async () => {
    const { ahead, last, files, closed } = await setup();
    await last('0.png').ok(); await last(sprites[1]!).ok(); ahead.wait(0, 1); const one = last('1.png');
    ahead.wait(0, 2); expect(one.stop.aborted).toBe(true);
    await one.ok(); expect(files.picture('1.png')).toBeNull(); expect(closed).toEqual(['1.png']);
  });
  it('a next one that failed is asked for again when its turn comes', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ahead, last, urls } = await setup();
    await last('0.png').ok(); await last(sprites[1]!).ok(); ahead.wait(0, 1);
    for (let i = 0; i <= TRY.waits.length; i++) await last('1.png').fail();
    expect(ahead.idle(1)).toBe(true); const n = urls().length;
    expect(ahead.wait(1, 2)).toMatchObject({ failed: false }); expect(urls()).toHaveLength(n + 1);
    quiet.mockRestore();
  });
  it('every file a map names is there', () => {
    const there = Object.keys(import.meta.glob('../public/{terrain,backgrounds,sprites}/*.{png,webp,json}')).map(f => f.replace('../public', '.'));
    [...LEVELS, ...RACES].forEach((l, i) => { for (const f of levelFiles(l, [...LEVEL_FILES, ...RACE_FILES][i]!)) expect(there, l.name).toContain(f); });
  });
});

describe('the loading screen', () => {
  const screen = () => {
    const parts: Record<string, { hidden: boolean; at: Record<string, string>; setAttribute(n: string, v: string): void }> = {}, said: string[] = [];
    const part = (id: string) => parts[id] ??= { hidden: id === 'loading', at: {}, setAttribute(n, v) { this.at[n] = v; } };
    return { s: new LoadingScreen(part, t => said.push(t)), said, part, width: () => Number(part('load-bar').at.width) };
  };
  const at = (progress: number, failed = false): State => ({ ready: false, failed, progress });
  it('is up in the page itself, with the title and an empty bar, needing no file', () => {
    expect(html).toContain('<div id="loading">');
    for (const d of [letters('Ishi-heri', 480, 176, 6), letters('Flying Taxi!', 480, 234, 4)]) expect(html).toContain(`d="${d}"`);
    expect(html).toMatch(/id="load-bar"[^>]*width="0"/);
  });
  it('the first time it is on at once; the bar grows and never goes back', () => {
    const { s, part, width } = screen(), seen: number[] = [];
    for (const [i, p] of [0, 0.5, 0.2, 0.7, 0.69, 1].entries()) { s.update(at(p), i); seen.push(width()); }
    expect(part('loading').hidden).toBe(false);
    expect(seen).toEqual([...seen].sort((a, b) => a - b)); expect([seen[0], seen.at(-1)]).toEqual([0, 388]);
    s.update(null, 10); expect(part('loading').hidden).toBe(true);
  });
  it('does not flash for a short wait, and starts from nothing the next time', () => {
    const { s, part, width } = screen();
    s.update(at(1), 0); s.update(null, 1);
    s.update(at(0.1), 1000); s.update(at(0.4), 1000 + BRIEF - 1); expect(part('loading').hidden).toBe(true);
    s.update(null, 1000 + BRIEF); expect(part('loading').hidden).toBe(true);
    s.update(at(0.1), 5000); s.update(at(0.25), 5000 + BRIEF); expect([part('loading').hidden, width()]).toEqual([false, 96]);
  });
  it('says what is wrong and how to go on, on the screen and aloud, until it is asked again', () => {
    const { s, part, said } = screen();
    s.update(at(0.5, true), 0); s.update(at(0.5, true), 16);
    expect(part('load-say').at.d).not.toBe(''); expect(said).toEqual([`${failedText().join('. ')}.`]);
    s.update(at(0), 32); expect(part('load-say').at.d).toBe(''); expect(said).toHaveLength(2);
  });
});

describe('a level waits for the pictures', () => {
  const levels = [testLevel(), testLevel({ name: 'second' })];
  it('alone: no title card, clock or passengers before they are here, whatever is pressed', () => {
    const s = new HostSession(levels, 'hero-b', T), was = JSON.stringify(s.world); s.loaded = false;
    for (let i = 0; i < seconds(60); i++) { s.tick(input({ up: true })); s.skipIntro(); }
    expect([s.intro, JSON.stringify(s.world), s.waiting]).toEqual([NET.titleCard, was, false]);
    s.loaded = true; for (let i = 0; i < seconds(2); i++) s.tick(input());
    expect(s.intro).toBe(0); expect(s.world.t).toBeGreaterThan(0);
  });
  /** Joined, the guest without its pictures. */
  const joined = () => {
    const [a, b] = memoryPair(), host = new HostSession(levels, 'hero-b', T, a), guest = new GuestSession(levels, 'heroine-c', T, b);
    guest.loaded = false;
    const run = (s: number) => { for (let i = 0; i < seconds(s); i++) { host.tick(input()); guest.tick(input()); a.flush(); b.flush(); } };
    a.connect(); a.flush(); b.flush(); a.flush();
    return { a, b, host, guest, run };
  };
  it('the host holds its title card for the guest, says so after 2 s, and both start together', () => {
    const { host, guest, run } = joined();
    run(1.5); expect(noticeOf(host)).toBeNull();
    run(1); expect(noticeOf(host)).toBe('Waiting for your friend...'); expect(noticeOf(guest)).toBeNull();
    host.skipIntro(); expect([host.intro, host.world.t, guest.world.t]).toEqual([NET.titleCard, 0, 0]);
    guest.loaded = true; run(0.1); expect(noticeOf(host)).toBeNull(); expect(host.intro).toBeLessThan(NET.titleCard);
    run(2.5); expect(host.world.t).toBeGreaterThan(0); expect(guest.world.t).toBeCloseTo(host.world.t, 0);
  });
  it('the guest waits for the host the same way', () => {
    const { host, guest, run } = joined(); guest.loaded = true; host.loaded = false;
    run(1); expect(noticeOf(guest)).toBeNull(); run(1.5); expect(noticeOf(guest)).toBe('Waiting for your friend...');
    expect([host.world.t, guest.world.t]).toEqual([0, 0]);
    host.loaded = true; run(2.5); expect(guest.world.t).toBeGreaterThan(0);
  });
  it('each level anew: the workshop\'s next one is held too', () => {
    const { host, guest, run } = joined(); guest.loaded = true; run(3);
    host.world.done = true; run(0.2); host.ready({}); guest.ready({});
    guest.loaded = false; run(3); expect([host.levelIndex, guest.levelIndex, host.intro, host.world.t]).toEqual([1, 1, NET.titleCard, 0]);
    guest.loaded = true; run(3); expect(host.world.t).toBeGreaterThan(0);
  });
  it('30 s at most; the guest keeps its seat, simulates nothing, and joins in when it is ready', () => {
    const { host, guest, run } = joined();
    run(NET.hold - 1); expect(host.world.t).toBe(0);
    run(4); expect(host.world.t).toBeGreaterThan(0);
    const c = JSON.stringify(guest.world.copters[0]); // still behind its own loading screen
    run(NET.giveUp + 10); expect([host.world.copters.length, host.away]).toEqual([2, false]);
    expect(JSON.stringify(guest.world.copters[0])).toBe(c);
    guest.loaded = true; run(1); expect(guest.intro).toBe(0); expect(guest.world.t).toBeCloseTo(host.world.t, 0);
  });
  it('a guest who leaves ends the wait at once', () => {
    const { a, b, host, run } = joined(); run(3); expect(host.waiting).toBe(true);
    b.leave(); a.flush(); expect(host.waiting).toBe(false);
    const left = host.intro; host.tick(input()); expect(host.intro).toBeLessThan(left); host.skipIntro(); expect(host.intro).toBe(0);
  });
  it('a guest who reloads takes no more than the rest of the 30 s', () => {
    const { a, b, host, guest, run } = joined(); run(20);
    b.leave(); a.flush(); host.tick(input()); expect(host.intro).toBeLessThan(NET.titleCard);
    a.connect(); a.flush(); b.flush(); a.flush(); guest.loaded = false;
    run(5); expect(host.world.t).toBe(0); run(8); expect(host.world.t).toBeGreaterThan(0);
  });
});
