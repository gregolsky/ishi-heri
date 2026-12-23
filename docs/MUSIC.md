# Music: Suno prompts, two tracks per biome

Direction: mid-90s 16-bit console RPG prehistory (chiptune/MIDI) crossed with dark tribal ambient
from a late-90s post-apocalyptic CRPG. Every biome has instruments no other biome uses.

How to use: Custom mode, **Instrumental on**, paste Style into the style field and the bracketed Structure into the
lyrics field. Prompts name no games or artists: Suno may reject them, and the music should be our own.
Track A is for ordinary flying, track B for the biome's harder or stranger levels.

Exclude styles (all tracks): `vocals, lyrics, singing, rap, orchestral trailer, EDM drop, rock guitar solo, lo-fi hiss, fade out`

## 1. Plains: bone flute, marimba, log drums

**1A. First Flight**
Style: `16-bit console RPG soundtrack, SNES-style sampled MIDI, prehistoric tribal, playful and bouncy, 112 BPM, D mixolydian, bone flute lead melody, marimba ostinato, hollow log drums, hand claps, plucky chip bass, short catchy hook, warm and sunny, dry mix, seamless game loop, instrumental`
Structure: `[Intro: log drums and claps] [Theme A: bone flute hook] [Theme B: marimba answers flute] [Break: log drums only] [Theme A] [Loop end: no fade]`

**1B. Hunters in the Tall Grass**
Style: `dark tribal ambient meets 16-bit console RPG, 92 BPM, D minor pentatonic, low breathy bone flute, muted marimba, slow log drum heartbeat, distant stomps, square-wave bass drone, sparse and watchful, sudden playful marimba runs, seamless game loop, instrumental`
Structure: `[Intro: wind and heartbeat drum] [Theme: low flute call] [Build: marimba joins] [Stalk: drums and bass only] [Theme] [Loop end: no fade]`

## 2. Jungle: didgeridoo, rain stick, frog guiro

**2A. Vine Runner**
Style: `16-bit console RPG jungle theme, tribal percussion workout, 126 BPM, E dorian, rhythmic didgeridoo bassline, rain stick sweeps, wooden frog guiro, fast congas, chip square-wave lead with vibrato, call and response, humid and energetic, SNES-style samples, seamless game loop, instrumental`
Structure: `[Intro: rain stick into didgeridoo pulse] [Theme A: chip lead] [Theme B: guiro and congas trade] [Break: didgeridoo solo] [Theme A] [Loop end: no fade]`

**2B. Something Under the Canopy**
Style: `dark tribal ambient, 78 BPM, E phrygian, deep didgeridoo drone, slow rain stick, croaking guiro, wet cave echo, soft detuned chip arpeggio, distant hand drums, mysterious and damp, 16-bit console RPG colour, seamless game loop, instrumental`
Structure: `[Intro: didgeridoo drone and rain stick] [Pulse: hand drums far away] [Theme: chip arpeggio] [Deep: drone alone] [Pulse] [Loop end: no fade]`

## 3. Desert: duduk, frame drum, oud

**3A. Dune Sea**
Style: `epic desert ambient meets 16-bit console RPG, 88 BPM, D phrygian dominant, wailing duduk lead, heavy frame drums, plucked oud ostinato, deep sub pulse like something moving under the sand, sampled MIDI strings, vast and mystical, seamless game loop, instrumental`
Structure: `[Intro: sub pulse and wind] [Theme A: duduk] [Groove: frame drums and oud] [Theme B: duduk over full drums] [Drop to sub pulse] [Loop end: no fade]`

**3B. Dust Devil Chase**
Style: `fast desert tribal chiptune, 132 BPM, odd 7/8 groove, D phrygian dominant, nimble oud riff, snapping frame drum rolls, short duduk stabs, square-wave bass, whirling and mischievous, 16-bit console RPG, seamless game loop, instrumental`
Structure: `[Intro: frame drum roll] [Riff: oud] [Theme: duduk stabs over riff] [Whirl: drums speed up in rolls] [Riff] [Loop end: no fade]`

## 4. Winter: sleigh bells, celesta, glockenspiel

**4A. Mammoth Sleigh**
Style: `cheerful prehistoric winter theme, 16-bit console RPG, 120 BPM, G major, jingling sleigh bells, celesta melody, glockenspiel sparkles, stomping fur-boot tribal drums, bouncy tuba-like chip bass, cosy and silly, SNES-style samples, original melody, seamless game loop, instrumental`
Structure: `[Intro: sleigh bells and stomps] [Theme A: celesta] [Theme B: glockenspiel and bass] [Break: bells and drums] [Theme A] [Loop end: no fade]`

**4B. Under the Ice**
Style: `icy tribal ambient, 72 BPM, B minor, lonely celesta notes, bowed glockenspiel shimmer, faint slow sleigh bells, deep cracking ice booms, soft chip pad, frozen cave reverb, beautiful and lonely, 16-bit console RPG, seamless game loop, instrumental`
Structure: `[Intro: ice booms] [Theme: solo celesta] [Shimmer: bowed glockenspiel] [Theme with slow bells] [Near silence: one boom] [Loop end: no fade]`

## 5. Volcano: drones, glitch percussion, struck stone and anvil

**5A. Magma Stutter**
Style: `tribal glitch hop, 96 BPM half-time swing, F minor, growling bass drone, stuttering chopped percussion, struck stone lithophone riff, anvil hits, bitcrushed 16-bit chip stabs, heavy lurching groove, hot and dangerous, seamless game loop, instrumental`
Structure: `[Intro: drone and crackle] [Groove: glitch drums and stone riff] [Theme: chip stabs] [Break: stutter edits] [Groove: anvil added] [Loop end: no fade]`

**5B. The Mountain Breathes**
Style: `dark volcanic drone ambient, 64 BPM, F phrygian, layered metallic drones, slow breathing sub bass, sparse glitch crackles, distant anvil, scraped stone, ritual low drums, ominous late-90s CRPG tribal atmosphere, bitcrushed texture, seamless game loop, instrumental`
Structure: `[Intro: breathing drone] [Ritual: low drums] [Glitch: crackles answer drums] [Swell: all drones] [Breath: drone alone] [Loop end: no fade]`

## Picking and handing over
- Make 2-4 takes per prompt. Keep the ones that still work quietly on the tenth listen; a busy lead will fight the sound effects.
- Put the takes in `art/music/` as `1a.mp3` to `5b.mp3`, then run `python3 art/music/build.py`: it finds the two bar lines most alike, crossfades
  there, evens the loudness, drops the tags, and prints how good each loop is. A new take may need its tempo changed in `BPM`.
- Which level plays track B is the list in `src/app/music.ts`; all others play A.
- Check that the Suno plan used allows the use you want, commercial use in particular, before release.
