import { BIOMES, type Level } from '../core/level';

/** The music: which track goes with which level, and the player. Like sound.ts, whatever goes wrong here is silence. */

/** The files in public/music: a biome's number, and its first (a) or second (b) song. */
export const TRACKS = ['1a', '1b', '2a', '2b', '3a', '3b', '4a', '4b', '5a', '5b', '6a', '6b'] as const;
export type Track = typeof TRACKS[number];

/** Played by the B track of their biome: the stormy, the closed in, the last. */
const B: readonly string[] = ['Stalactites', 'Thunderhead', 'The Chimney', 'Vine Tunnels', 'Monsoon', 'Cistern', 'Stormy Ridge', 'Haboob', 'Meltwater Shaft', 'Ice Cavern', 'Whiteout', 'Sealed Grotto', 'Ashfall', 'Caldera', 'Spider Hall', 'Rising Dark', 'Mountain Heart',
  'Sun Gully' /* a race: the desert's B is its fast one */];
export const trackOf = (l: Pick<Level, 'name' | 'biome'>) => `${BIOMES.indexOf(l.biome) + 1}${B.includes(l.name) ? 'b' : 'a'}` as Track;
/** The first level's too, so it plays on into it. */
export const TITLE_TRACK: Track = '1a';

/** 'soft': behind the results and the workshop; 'paused': duller too. Shares of the volume, and the highest tones let through (Hz). */
export type Mood = 'play' | 'soft' | 'paused';
const MOODS: Record<Mood, { level: number; tones: number }> = { play: { level: 1, tones: 20000 }, soft: { level: 0.6, tones: 20000 }, paused: { level: 0.6, tones: 600 } };
/** Time constants (s) of a change of mood and of the crossfade between tracks, and when a faded one is stopped. */
const EASE = 0.25, CROSS = 0.6, GONE = 3;

/**
 * Plays one track at a time, whole and over again, from a decoded buffer: a media element streams, but cannot repeat without a gap.
 * shortcut: up to 80 MB while a long track plays, twice that in a crossfade; ship shorter songs if a small machine struggles.
 */
export class Music {
  private on: { ctx: AudioContext; volume: GainNode; mood: GainNode; tones: BiquadFilterNode } | null = null;
  private playing: { track: Track; source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private track: Track | null = null;
  private mood: Mood = 'play';

  constructor(private fetch: typeof globalThis.fetch) {}

  /** There is sound now: the browser has let us. */
  begin(ctx: AudioContext, out: AudioNode, volume: number) {
    const on = { ctx, volume: ctx.createGain(), mood: ctx.createGain(), tones: ctx.createBiquadFilter() };
    on.volume.gain.value = volume; on.mood.gain.value = 1; on.tones.type = 'lowpass'; on.tones.frequency.value = MOODS.play.tones;
    on.tones.connect(on.mood); on.mood.connect(on.volume); on.volume.connect(out);
    this.on = on;
  }

  volume(v: number) { this.on?.volume.gain.setTargetAtTime(v, this.on.ctx.currentTime, 0.03); }

  /** What should be playing now; call it every frame. The same track goes on where it is. One that does not come leaves the old one on, or with none on, the title's. */
  want(track: Track, mood: Mood = 'play') {
    const { on } = this;
    if (!on) return;
    if (mood !== this.mood) {
      this.mood = mood;
      on.mood.gain.setTargetAtTime(MOODS[mood].level, on.ctx.currentTime, EASE); on.tones.frequency.setTargetAtTime(MOODS[mood].tones, on.ctx.currentTime, EASE);
    }
    if (track === this.track) return;
    this.track = track;
    if (this.playing?.track === track) return; // changed its mind while another one loaded
    const fetch = (t: Track): Promise<unknown> => this.load(on.ctx, t, track).then(buffer => {
      if (this.track !== track) return;
      if (buffer) this.cross(on, t, buffer); else if (!this.playing && t !== TITLE_TRACK) return fetch(TITLE_TRACK);
    });
    void fetch(track);
  }

  /** `file`'s sound, unless something else than `track` is wanted by then. */
  private async load(ctx: AudioContext, file: Track, track: Track): Promise<AudioBuffer | null> {
    try {
      const r = await this.fetch(`${import.meta.env.BASE_URL}music/${file}.mp3`);
      return r.ok && this.track === track ? await ctx.decodeAudioData(await r.arrayBuffer()) : null;
    } catch { return null; }
  }

  /** Fades the old track out and the new one in. */
  private cross(on: NonNullable<Music['on']>, track: Track, buffer: AudioBuffer) {
    const old = this.playing, now = on.ctx.currentTime;
    this.playing = null;
    if (old) { old.gain.gain.setTargetAtTime(0, now, CROSS); old.source.stop(now + GONE); old.source.onended = () => old.gain.disconnect(); }
    const source = on.ctx.createBufferSource(), gain = on.ctx.createGain();
    Object.assign(source, { buffer, loop: true });
    gain.gain.value = 0; gain.gain.setTargetAtTime(1, now, old ? CROSS : 0.1);
    source.connect(gain); gain.connect(on.tones); source.start();
    this.playing = { track, source, gain };
  }
}
