import { describe, expect, it, vi } from 'vitest';
import { LEVELS } from '../src/level/levels';
import { RACES } from '../src/level/races';
import { BIOMES } from '../src/core/level';
import { Music, TITLE_TRACK, trackOf } from '../src/app/music';
import { TRACKS } from '../src/app/musicData';

describe('which track plays where', () => {
  it('the biome sets the number, on every level and race', () => {
    for (const l of [...LEVELS, ...RACES]) expect(trackOf(l)[0], l.name).toBe(String(BIOMES.indexOf(l.biome) + 1));
    for (const l of [...LEVELS, ...RACES]) expect(TRACKS, l.name).toHaveProperty(trackOf(l));
  });
  it('both tracks of a biome are heard, B by its fifth level at the latest, and in every storm of the biome\'s last levels', () => {
    for (const b of BIOMES) {
      const own = LEVELS.filter(l => l.biome === b).map(l => trackOf(l)[1]);
      expect(own[0]).toBe('a'); expect(own.indexOf('b')).toBeGreaterThan(0); expect(own.indexOf('b')).toBeLessThan(5);
    }
    expect(LEVELS.filter(l => trackOf(l) === '6b').map(l => l.name)).toEqual(['Spider Hall', 'Rising Dark', 'Mountain Heart']);
    for (const name of ['Thunderhead', 'Monsoon', 'Haboob', 'Whiteout', 'Ashfall']) expect(trackOf(LEVELS.find(l => l.name === name)!)[1], name).toBe('b');
  });
  it('every track has its file, and no other is shipped', () => {
    expect(Object.keys(import.meta.glob('../public/music/*')).map(f => f.split('/').pop()!.replace('.mp3', '')).sort()).toEqual(Object.keys(TRACKS).sort());
    for (const t of Object.values(TRACKS)) expect(t.end - t.start).toBeGreaterThan(20);
  });
});

const flush = () => new Promise(r => setTimeout(r));
function player(fetcher: (url: string) => Promise<Response> = async () => new Response(new ArrayBuffer(8))) {
  const param = () => ({ value: 0, setTargetAtTime(v: number) { this.value = v; } });
  const sources: { loop: boolean; loopStart: number; loopEnd: number; started: number; stopped: number | null; onended: (() => void) | null; gain?: { value: number } }[] = [], filters: { frequency: { value: number } }[] = [];
  const node = (extra: object) => ({ connect(to: unknown) { return to; }, disconnect() { /* gone */ }, ...extra });
  const gains: { gain: { value: number } }[] = [];
  const ctx = {
    currentTime: 0, state: 'running', sampleRate: 48000,
    createGain: () => { const g = node({ gain: param() }); gains.push(g as never); return g; }, createBiquadFilter: () => { const f = node({ type: '', frequency: param() }); filters.push(f as never); return f; },
    createBufferSource: () => { const s = node({ buffer: null, loop: false, loopStart: 0, loopEnd: 0, started: 0, stopped: null, onended: null, start() { (s as never as { started: number }).started++; }, stop(t: number) { (s as never as { stopped: number }).stopped = t; } }); sources.push(s as never); return s; },
    decodeAudioData: async () => ({ duration: 60 }),
  };
  const fetched = vi.fn(fetcher), music = new Music(fetched as typeof fetch);
  return { music, ctx, sources, filters, gains, fetched, on: () => music.begin(ctx as unknown as AudioContext, {} as AudioNode, 1) };
}

describe('the music player', () => {
  it('fetches nothing before there is sound, then only the track that is wanted', async () => {
    const p = player(); p.music.want(TITLE_TRACK); expect(p.fetched).not.toHaveBeenCalled();
    p.on(); p.music.want(TITLE_TRACK); p.music.want(TITLE_TRACK); await flush();
    expect(p.fetched.mock.calls.map(c => c[0])).toEqual([expect.stringMatching(/music\/1a\.mp3$/)]);
    expect(p.sources).toHaveLength(1); expect(p.sources[0]).toMatchObject({ loop: true, loopStart: TRACKS['1a'].start, loopEnd: TRACKS['1a'].end, started: 1, stopped: null });
  });
  it('the same track goes on through results and Try again; softer there, duller in a pause', async () => {
    const p = player(); p.on(); p.music.want('2a'); await flush(); const [, mood] = p.gains, open = p.filters[0]!.frequency.value, full = mood!.gain.value;
    p.music.want('2a', 'soft'); expect(mood!.gain.value).toBeLessThan(full); expect(p.filters[0]!.frequency.value).toBe(open);
    p.music.want('2a', 'paused'); expect(p.filters[0]!.frequency.value).toBeLessThan(open / 5);
    p.music.want('2a'); expect(mood!.gain.value).toBe(full); await flush();
    expect(p.sources).toHaveLength(1); expect(p.fetched).toHaveBeenCalledTimes(1);
  });
  it('another level\'s track: the old one plays until the new one is ready, then they cross', async () => {
    const p = player(); p.on(); p.music.want('1a'); await flush(); p.music.want('1b'); expect(p.sources[0]!.stopped).toBeNull(); await flush();
    expect(p.sources).toHaveLength(2); expect(p.sources[0]!.stopped).toBeGreaterThan(0); expect(p.sources[1]!.stopped).toBeNull();
  });
  it('into the caves and out again: each land\'s song crosses over to the next', async () => {
    const p = player(); p.on(); let n = 0;
    for (const name of ['Whiteout', 'Glow Cave', 'Spider Hall', 'Rush Hour']) {
      const t = trackOf(LEVELS.find(l => l.name === name)!); p.music.want(t, 'soft'); p.music.want(t); await flush(); n++;
      expect(p.sources, name).toHaveLength(n); expect(p.sources[n - 1], name).toMatchObject({ loopStart: TRACKS[t].start, loopEnd: TRACKS[t].end, stopped: null }); if (n > 1) expect(p.sources[n - 2]!.stopped).toBeGreaterThan(0);
    }
  });
  it('two changes in a hurry: only the last one plays', async () => {
    const p = player(); p.on(); p.music.want('1a'); p.music.want('2a'); p.music.want('3a'); await flush(); expect(p.sources).toHaveLength(1);
    p.music.want('4a'); p.music.want('3a'); await flush(); expect(p.sources).toHaveLength(1); expect(p.sources[0]!.stopped).toBeNull();
  });
  it('a missing file is asked for once, and is no silence: what played goes on', async () => {
    const p = player(async url => url.includes('2b') ? new Response(null, { status: 404 }) : new Response(new ArrayBuffer(8))); p.on(); p.music.want('1a'); await flush();
    for (let i = 0; i < 5; i++) { p.music.want('2b'); await flush(); }
    expect(p.fetched).toHaveBeenCalledTimes(2); expect(p.sources[0]!.stopped).toBeNull();
    p.music.want('1a'); await flush(); expect(p.sources).toHaveLength(1);
    p.music.want('3a'); await flush(); expect([p.sources.length, p.sources[0]!.stopped !== null]).toEqual([2, true]);
  });
  it('a missing file with nothing playing yet: the title\'s track plays; that one missing too is silence, no endless asking', async () => {
    const p = player(async url => url.includes('2b') ? new Response(null, { status: 404 }) : new Response(new ArrayBuffer(8))); p.on(); p.music.want('2b'); await flush(); await flush();
    expect(p.sources).toHaveLength(1); expect(p.sources[0]).toMatchObject({ loopEnd: TRACKS[TITLE_TRACK].end, started: 1 });
    const none = player(async () => { throw new Error('offline'); }); none.on(); for (let i = 0; i < 5; i++) { none.music.want('2b'); await flush(); }
    expect(none.sources).toHaveLength(0); expect(none.fetched).toHaveBeenCalledTimes(2);
  });
});
