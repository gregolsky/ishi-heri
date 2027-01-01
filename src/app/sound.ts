import type { GameEvent } from '../core/events';
import { clamp, type Point } from '../core/geom';
import type { Level } from '../core/level';
import type { World } from '../core/world';
import { BACKGROUND, filesOf, takesOf } from './background';
import type { View } from './camera';
import { Ears, hear, type Cue, type LoopName } from './cues';
import { Music } from './music';
import { LEAD, LOOPS, SOUNDS, type Sound as SoundName } from './soundData';
import { SAYINGS } from './voices';

/** Plays what cues.ts hears, with the browser's Web Audio. Nothing here may ever break the game: no file, no sound engine or no permission means silence. */

/** `volume` (of the effects) and `music`: 0 to MOST. */
export interface SoundSettings { volume: number; music: number; muted: boolean }
export const MOST = 10;
const KEY = 'ugh2.sound', VERSION = 2, FRESH: SoundSettings = { volume: 7, music: 7, muted: false };

/** What was saved, as far as it makes sense. Never a crash. */
export function parseSound(text: string | null): SoundSettings {
  try {
    const v = JSON.parse(text ?? '') as { v?: unknown; volume?: unknown; music?: unknown; muted?: unknown } | null, ok = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MOST;
    // version 1 kept a music volume that nobody had chosen: there was no music yet
    if (v?.v === VERSION || v?.v === 1) return { volume: ok(v.volume) ? v.volume as number : FRESH.volume, music: v.v === VERSION && ok(v.music) ? v.music as number : FRESH.music, muted: v.muted === true };
  } catch { /* not JSON: a fresh start */ }
  return FRESH;
}

/** Kept in this browser between visits. */
export class SoundStore {
  private now: SoundSettings;
  constructor(private storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    let text: string | null = null;
    try { text = storage().getItem(KEY); } catch { /* no storage: the settings last until the page closes */ }
    this.now = parseSound(text);
  }
  get() { return this.now; }
  set(over: Partial<SoundSettings>) {
    this.now = { ...this.now, ...over };
    try { this.storage().setItem(KEY, JSON.stringify({ v: VERSION, ...this.now })); } catch { /* as above */ }
  }
}

/** The gain of these settings; squared, as ears judge loudness by ratio. */
export const volumeOf = (s: SoundSettings) => s.muted ? 0 : (s.volume / MOST) ** 2;
/** The same for the music, whose files are much denser than the effects: at the same setting 5 dB under them. */
export const musicOf = (s: SoundSettings) => s.muted ? 0 : 0.56 * (s.music / MOST) ** 2;
/** The settings as a menu item. */
export const isOff = (s: SoundSettings) => s.muted || s.volume === 0;
export const soundLabel = (s: SoundSettings) => `Sound: ${isOff(s) ? 'off' : s.volume}`;
const isMusicOff = (s: SoundSettings) => s.muted || s.music === 0;
export const musicLabel = (s: SoundSettings) => `Music: ${isMusicOff(s) ? 'off' : s.music}`;
/** A step louder or softer, or 0 for on and off. */
export interface VolumeStep { what: 'volume' | 'music'; by: -1 | 0 | 1 }
/** Shown to a pilot who has only touched a gamepad while the browser waits for a key or a click. */
export const WANT_KEY = 'Press a key for sound';

/** How loud each sound is in the mix, 1 when missing. The files all have the same loudness (art/sfx/build.py); loops are 6 dB under the rest. */
export const MIX: Partial<Record<SoundName, number>> = {
  'rotor-loop': 0.4, pedal: 0.12, 'take-off': 0.4, 'land-soft': 0.6, 'land-perfect': 0.6, swim: 0.4, 'impatient-f': 0.7, 'impatient-m': 0.7, 'happy-f': 0.7, 'happy-m': 0.7,
  'ptero-flap': 0.25, 'dino-snore': 0.35, 'spider-crawl': 0.5, 'bat-screech': 0.3, 'dino-wind': 0.6, rain: 0.8, sandstorm: 0.8, blizzard: 0.8, embers: 0.7,
  'count-tick': 0.35, 'menu-move': 0.4, 'menu-confirm': 0.5, 'pay-nugget': 0.7,
};
/** Tunes and menu taps keep their pitch; everything else varies a little each time. */
const TUNED: readonly SoundName[] = ['land-perfect', 'boarded', 'delivered', 'level-clear', 'level-fail', 'count-tick', 'menu-move', 'menu-confirm', 'shop-denied'];
const VARY = 0.06, VOICE_VARY = 0.01; // a character keeps their own voice
const isVoice = (s: SoundName) => SAYINGS.some(v => s === `${v}-f` || s === `${v}-m`);

/** Seconds between two starts of one sound (GAP unless given), and how many may sound at once: of one, and in all. */
const GAP = 0.08, LONGER: Partial<Record<SoundName, number>> = { pedal: 0.3, 'bump-rock': 0.2, 'take-off': 0.8, 'call-taxi-f': 0.6, 'call-taxi-m': 0.6, 'call-help-f': 1, 'call-help-m': 1, 'impatient-f': 2, 'impatient-m': 2, 'angry-f': 0.5, 'angry-m': 0.5, thunder: 0.3, 'count-tick': 0.05, 'menu-move': 0.04 };
const SAME = 3, ALL = 16;

/** Keeps sounds from piling up. */
export class Limiter {
  private on: { sound: SoundName; from: number; to: number }[] = [];
  /** May it start at `now` and sound for `secs`? If so it counts from now on. */
  may(sound: SoundName, now: number, secs: number): boolean {
    this.on = this.on.filter(v => v.to > now || now - v.from < 2); // a short one still counts for its gap
    const live = this.on.filter(v => v.to > now), same = this.on.filter(v => v.sound === sound);
    if (live.length >= ALL || same.filter(v => v.to > now).length >= SAME || same.some(v => now - v.from < (LONGER[sound] ?? GAP))) return false;
    this.on.push({ sound, from: now, to: now + secs });
    return true;
  }
}

/** Seconds (a time constant) in which loops and the volume follow a change; a loop that should end is stopped once `OUT` seconds have faded it. */
const EASE = 0.12, OUT = 0.8;
interface Running { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; ends: number | null }

export interface Browser { context: () => AudioContext; fetch: typeof fetch; store: SoundStore; page: Document }
const HERE = (): Browser => ({ context: () => new AudioContext(), fetch: (...a) => fetch(...a), store: new SoundStore(), page: document });

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private failed = false;
  private files = new Map<SoundName, ArrayBuffer>();
  private buffers = new Map<SoundName, AudioBuffer>();
  private running = new Map<LoopName, Running>();
  private limiter = new Limiter();
  private biomes = new Set<Level['biome']>();
  private ears = new Ears();
  readonly music: Music;
  /** When (ms) sound was first asked for by a gamepad alone, which a browser may not count as leave to make it; null once a real key or click came. */
  private asked: number | null = null;
  /** Told of a change made with M, for the screen and a screen reader. */
  onMute: (label: string) => void = () => undefined;
  /** Is the player writing, so that M is a letter? */
  typing = () => this.b.page.activeElement?.tagName === 'INPUT';

  constructor(private b: Browser = HERE()) { this.music = new Music((...a) => b.fetch(...a)); }

  get settings() { return this.b.store.get(); }
  set(over: Partial<SoundSettings>) {
    this.b.store.set(over);
    if (this.ctx) this.out!.gain.setTargetAtTime(volumeOf(this.settings), this.ctx.currentTime, 0.03);
    this.music.volume(musicOf(this.settings));
  }

  /** Is sound still waiting for a real key or a click? */
  get blocked() { return this.asked !== null && !!this.ctx && this.ctx.state !== 'running' && !this.settings.muted && performance.now() - this.asked > 1000; }

  /** From the menus. Turning the effects off turns everything off, like M. Returns what to tell the player. */
  change({ what, by }: VolumeStep): string {
    const s = this.settings;
    if (what === 'music') {
      this.set({ music: by ? clamp(s.music + by, 0, MOST) : isMusicOff(s) ? s.music || FRESH.music : 0, muted: false });
      return musicLabel(this.settings);
    }
    this.set(by ? { volume: clamp(s.volume + by, 0, MOST), muted: false } : isOff(s) ? { volume: s.volume || FRESH.volume, muted: false } : { muted: true });
    this.play({ sound: 'menu-move' });
    return soundLabel(this.settings);
  }

  /** Browsers allow sound only from a key or click on: every one is a chance, until it runs. Attach before the game's own keys: M is not "any key". */
  attach(target: Window) {
    const wake = (e: Event) => { this.asked = e.isTrusted ? null : this.ctx ? this.asked : performance.now(); this.wake(); };
    for (const type of ['pointerdown', 'keydown', 'touchend']) target.addEventListener(type, wake, { capture: true });
    target.addEventListener('keydown', e => {
      if (e.code !== 'KeyM' || e.ctrlKey || e.metaKey || e.altKey || this.typing()) return;
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (this.settings.volume === 0 && this.settings.music > 0) this.set({ muted: !this.settings.muted }); // only the music is on
      else this.change({ what: 'volume', by: 0 });
      this.onMute(this.settings.muted ? 'All sound: off' : `${soundLabel(this.settings)}   ${musicLabel(this.settings)}`);
    });
    this.b.page.addEventListener('visibilitychange', () => { if (this.ctx) this.quietly(this.b.page.hidden ? this.ctx.suspend() : this.ctx.resume()); });
  }

  private quietly(p: Promise<unknown>) { p.catch(() => undefined); }

  private wake() {
    if (this.failed || this.ctx?.state === 'running' || this.b.page.hidden) return;
    try {
      if (!this.ctx) {
        const ctx = this.b.context(), end = ctx.createDynamicsCompressor(); // many sounds at once must not clip
        end.threshold.value = -9; end.knee.value = 6; end.ratio.value = 12; end.attack.value = 0.003; end.release.value = 0.2;
        this.out = ctx.createGain(); this.out.gain.value = volumeOf(this.settings);
        this.out.connect(end); end.connect(ctx.destination);
        this.ctx = ctx;
        this.music.begin(ctx, ctx.destination, musicOf(this.settings)); // past the compressor: a crash must not make the music duck
        for (const name of this.files.keys()) this.decode(name);
      }
      this.quietly(this.ctx.resume());
    } catch { this.failed = true; } // no Web Audio here
  }

  /** Fetches the files, but for the biomes' background; call it once the menu is up. One that is missing stays silent. */
  async load() {
    const later = new Set(Object.values(BACKGROUND).flatMap(bs => bs.flatMap(b => takesOf(b.sound))));
    await this.get(SOUNDS.filter(s => !later.has(s)));
  }

  /** A biome's background, when its first level starts. */
  private fetchBackground(biome: Level['biome']) {
    if (!this.ctx || this.biomes.has(biome)) return;
    this.biomes.add(biome); void this.get(filesOf(biome));
  }

  private async get(names: readonly SoundName[]) {
    await Promise.all(names.map(async name => {
      try {
        const r = await this.b.fetch(`${import.meta.env.BASE_URL}sounds/${name}.mp3`);
        if (!r.ok) return;
        this.files.set(name, await r.arrayBuffer());
        if (this.ctx) this.decode(name);
      } catch { /* silent */ }
    }));
  }

  private decode(name: SoundName) {
    const file = this.files.get(name)!;
    this.files.delete(name); // decoding takes the bytes away
    this.quietly(this.ctx!.decodeAudioData(file).then(b => { this.buffers.set(name, b); }));
  }

  /** Plays a sound now; `view`: the picture it is heard from. */
  play(cue: Cue, view?: View) {
    const ctx = this.ctx, buffer = this.buffers.get(cue.sound);
    if (!ctx || ctx.state !== 'running' || !buffer) return;
    const { gain, pan } = view ? hear(cue.at, view) : { gain: 1, pan: 0 }, level = gain * (cue.gain ?? 1) * (MIX[cue.sound] ?? 1), delay = cue.delay ?? 0;
    if (level < 0.01) return;
    const rate = (cue.rate ?? 1) * (TUNED.includes(cue.sound) ? 1 : 1 + (isVoice(cue.sound) ? VOICE_VARY : VARY) * (2 * Math.random() - 1));
    if (!this.limiter.may(cue.sound, ctx.currentTime, delay + buffer.duration / rate)) return;
    this.voice(buffer, level, pan, rate).source.start(ctx.currentTime + delay);
  }

  private voice(buffer: AudioBuffer, level: number, pan: number, rate: number) {
    const ctx = this.ctx!, source = ctx.createBufferSource(), gain = ctx.createGain(), side = ctx.createStereoPanner();
    source.buffer = buffer; source.playbackRate.value = rate; gain.gain.value = level; side.pan.value = pan;
    source.connect(gain); gain.connect(side); side.connect(this.out!);
    return { source, gain, pan: side };
  }

  /**
   * One frame of the game: `events` of its ticks, `dt` the seconds they took (0: none), heard from the picture shown.
   * `live`: false while the game stands still or another screen is up, which ends the loops. `woken`: roosts of bats that just woke.
   */
  frame(w: World, events: readonly GameEvent[], view: View, dt: number, live: boolean, woken: readonly Point[] = []) {
    const cues = [...this.ears.listen(w, events, dt), ...this.ears.bats(w, view, woken)];
    if (live && dt > 0) { this.fetchBackground(w.level.biome); cues.push(...this.ears.background(w, view, cues, dt)); }
    for (const cue of cues) this.play(cue, view);
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const want = live ? this.ears.loops(w, view) : {}, now = ctx.currentTime;
    for (const name of Object.keys(LOOPS) as LoopName[]) {
      const n = want[name], buffer = this.buffers.get(name);
      let r = this.running.get(name);
      if (n && buffer) {
        if (!r) {
          r = { ...this.voice(buffer, 0, n.pan, n.rate), ends: null };
          Object.assign(r.source, { loop: true, loopStart: LEAD, loopEnd: LEAD + LOOPS[name] });
          r.source.start(now, LEAD);
          this.running.set(name, r);
        }
        r.ends = null;
        r.gain.gain.setTargetAtTime(n.level * (MIX[name] ?? 1), now, EASE);
        r.pan.pan.setTargetAtTime(n.pan, now, EASE);
        r.source.playbackRate.setTargetAtTime(n.rate, now, EASE);
      } else if (r && r.ends === null) { r.ends = now + OUT; r.gain.gain.setTargetAtTime(0, now, EASE); }
      else if (r && now >= r.ends!) { r.source.stop(); this.running.delete(name); }
    }
  }
}
