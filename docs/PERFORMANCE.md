# Performance and test measurements, 2026-12-23

Measured on a frozen copy of the tree taken at 11:16, production build (`vite build`) served by `vite preview` on
127.0.0.1, headless browsers with temporary profiles on the development laptop (Linux, Intel graphics). The scripts
were not kept. The machine was doing other work too: the 1-minute load is given per run.

## Tests

| Check | Result |
|---|---|
| tsc --noEmit | clean |
| vitest run, twice | 38 files, 832 tests, all pass both times (38.8 s, 36.6 s); no flake |
| coverage | not measured: no coverage provider installed |
| production build | 20 MB; main script 646.2 kB (gzip 145.8 kB) |
| e2e:coop (two headless Chromium, mDNS hiding off in the tool) | 13 PASS, 0 FAIL, 29.1 s |

## Load (cold profile, local server, 3 runs each)

| | Chromium 159 | Firefox 162 |
|---|---|---|
| DOMContentLoaded | 316–355 ms | 534–581 ms |
| title menu up (upper bound, 50 ms polling) | 582–611 ms | 866–1133 ms |
| bytes at the menu | 2.23 MB (script 159 kB, sprites 1.65 MB, terrain 339 kB, backgrounds 91 kB) | same |
| level 16 chosen to playable (includes the script's 340 ms key pause) | 359–361 ms; its 3 images (573 kB) in 150–158 ms | 465–581 ms; images in 141–264 ms |
| race course 0 chosen to images loaded (5 files, 579 kB) | 167–190 ms | 197–249 ms |

Build contents: terrain 17 MB (91 files, the largest 537 kB), sprites 2.1 MB, backgrounds 336 kB, script 632 kB.

## Frame times (10 s of flight after 2 s warm-up, 3 runs, ranges over the runs)

Late = rAF interval > 22 ms. Firefox headless runs at 60 Hz (WebGL reports "Intel(R) HD Graphics, or similar", a
generic string; whether Canvas2D is GPU-drawn there is not known). Headless Chromium has no WebGL2 here (software
drawing) and paces rAF at a fixed 30 Hz, so it was measured uncapped (`--disable-frame-rate-limit
--disable-gpu-vsync`): its interval is the real cost of one frame.

### Firefox, 60 Hz (ms)

| Level | median | p95 | p99 | late % (runs 1/2/3) | max | load |
|---|---|---|---|---|---|---|
| 1 First Flight | 16.6–16.7 | 17.3–17.4 | 17.5 | 0 / 0 / 0 | 18 | 1.24 / 1.54 / 1.68 |
| 13 Canopy | 16.6–16.7 | 17.3–17.4 | 17.5–50.5 | 1.7 / 0.2 / 0 | 18–83 | 1.26 / 1.58 / 2.04 |
| 16 Big Drop | 16.7 | 17.3 | 17.4–17.5 | 0.2 / 0 / 0 | 18–83 | 1.05 / 1.76 / 1.81 |
| 21 Haboob | 16.7 | 17.3 | 17.4–17.5 | 0.2 / 0.3 / 0 | 18–67 | 0.96 / 2.02 / 1.47 |
| 22 Frozen Lake | 16.7 | 17.3 | 17.5 | 0 / 0 / 0.3 | 18–34 | 1.35 / 1.78 / 1.29 |
| 27 Ice Cavern | 16.7 | 17.3 | 17.5 | 0 / 0.2 / 0 | 18–33 | 1.71 / 1.38 / 1.67 |
| 34 Ashfall | 16.6–16.7 | 17.3–17.4 | 17.5 | 0 / 0.2 / 0 | 18–67 | 2.15 / 1.08 / 1.97 |
| R0 Tallgrass Run | 16.7 | 17.3–17.4 | 17.4–17.5 | 0 / 0 / 0 | 18 | 1.86 / 1.37 / 2.06 |
| R1 Liana Line | 16.5–16.7 | 17.3 | 17.4–17.5 | 0 / 0 / 0.2 | 17–33 | 1.40 / 1.71 / 1.68 |
| R2 Sun Gully | 16.4–16.6 | 17.3 | 17.4–17.5 | 0 / 0 / 0 | 17–18 | 1.85 / 1.62 / 1.34 |
| R3 Icicle Alley | 16.7 | 17.3–17.4 | 17.5 | 0.2 / 0 / 0 | 17–33 | 2.05 / 1.28 / 1.91 |
| R4 Cinder Chase | 16.5–16.7 | 17.3–17.4 | 17.5 | 0.2 / 0 / 0.2 | 18–33 | 1.81 / 1.44 / 2.38 |
### Chromium, uncapped, software drawing: cost of a frame (ms)

| Level | median | p95 | p99 | > 22 ms % | max | load |
|---|---|---|---|---|---|---|
| 1 First Flight | 7–8.3 | 8.6–11.3 | 9.1–13.6 | 0 / 0.1 / 0.2 | 10–26 | 1.58 / 2.70 / 4.25 |
| 13 Canopy | 7.3–9 | 9–12.3 | 10.7–14.7 | 0 / 0.1 / 0.1 | 15–44 | 1.75 / 2.61 / 4.05 |
| 16 Big Drop | 6.7–8.2 | 8.9–11.3 | 9.7–14.3 | 0.2 / 0.1 / 0.3 | 27–29 | 1.80 / 2.77 / 4.36 |
| 21 Haboob | 6.8–8.3 | 11.2–14.5 | 11.8–16.4 | 0.2 / 0.1 / 0.7 | 25–42 | 1.91 / 2.53 / 4.35 |
| 22 Frozen Lake | 6.5–7.9 | 8.3–10.7 | 9.7–13.6 | 0.1 / 0.1 / 0.1 | 25–43 | 1.93 / 2.61 / 4.44 |
| 27 Ice Cavern | 7–9 | 9–13.3 | 10.9–15.7 | 0 / 0.1 / 0.3 | 13–34 | 2.09 / 2.63 / 4.25 |
| 34 Ashfall | 8.3–10 | 10.8–13.6 | 13.5–16 | 0.3 / 0.3 / 0.4 | 29–35 | 2.08 / 2.70 / 4.04 |
| R0 Tallgrass Run | 7.8–9.2 | 9.4–12.3 | 10–14 | 0 / 0 / 0 | 14–18 | 2.17 / 3.01 / 3.68 |
| R1 Liana Line | 7.7–9.2 | 9.6–12 | 12.7–13.8 | 0.2 / 0 / 0 | 17–27 | 2.26 / 3.02 / 3.75 |
| R2 Sun Gully | 8.9–11.6 | 10.7–14.5 | 11.7–16.9 | 0 / 0.6 / 0.2 | 19–33 | 2.12 / 3.49 / 3.65 |
| R3 Icicle Alley | 7–8.5 | 8.4–11.7 | 9.2–13 | 0 / 0 / 0 | 12–16 | 2.18 / 3.57 / 3.68 |
| R4 Cinder Chase | 8–9.4 | 9.5–11.9 | 10.6–13.9 | 0 / 0.1 / 0.2 | 13–26 | 2.33 / 3.71 / 4.05 |
Runs 2 and 3 of the Chromium set overlapped other work (load 2.5–4.4); run 1 is the quiet one.
Earlier numbers (Firefox): L1 0 % / 5 %, L16, L21, L34 0 %, Tallgrass Run 0–3 %, Cinder Chase 0 %. Now all 0–1.7 %.

## Where a frame goes (Chromium CPU profile, dev server, 100 us sampling, 8 s, 30 Hz)

| Level | simulation (src/core, src/net) | game drawing/UI JS (src/app, main.ts) | canvas calls | browser (raster, compositing) | GC |
|---|---|---|---|---|---|
| 1 First Flight | 0.22 ms | 1.1 ms | 1.74 ms | 6.22 ms | 0.03 ms |
| 21 Haboob | 0.21 ms | 1.03 ms | 2.55 ms | 5.47 ms | 0.03 ms |
| 34 Ashfall | 0.22 ms | 1.32 ms | 3.43 ms | 5.39 ms | 0.02 ms |
| R0 Tallgrass Run | 0.17 ms | 1.33 ms | 2.17 ms | 6.98 ms | 0.03 ms |
| R2 Sun Gully | 0.17 ms | 1.75 ms | 2.67 ms | 7.91 ms | 0.03 ms |

Costliest functions by self time (ms per frame):

- 1 First Flight: drawImage :0 1.08 ms/frame; fillRect :0 0.37 ms/frame; frame src/main.ts:114 0.12 ms/frame; paint src/app/bubble.ts:156 0.07 ms/frame
- 21 Haboob: drawImage :0 1.94 ms/frame; fillRect :0 0.33 ms/frame; paint src/app/bubble.ts:156 0.10 ms/frame; frame src/main.ts:114 0.07 ms/frame
- 34 Ashfall: drawImage :0 2.09 ms/frame; fillRect :0 0.64 ms/frame; save :0 0.46 ms/frame; paint src/app/bubble.ts:156 0.16 ms/frame
- R0 Tallgrass Run: drawImage :0 1.33 ms/frame; fillRect :0 0.62 ms/frame; drawText src/app/pixelFont.ts:82 0.23 ms/frame; frame src/main.ts:114 0.09 ms/frame
- R2 Sun Gully: drawImage :0 1.64 ms/frame; fillRect :0 0.80 ms/frame; drawText src/app/pixelFont.ts:82 0.22 ms/frame; drawDots src/app/decorLayer.ts:114 0.16 ms/frame

## Memory

| Run | start | end | note |
|---|---|---|---|
| Chromium, 10 levels cleared in one page | heap 4.4 MB, browser 523 MB | heap 5.4 MB, browser 755 MB | browser memory 523, 553, 550, 569, 592, 610, 632, 684, 704, 730, 755 |
| Firefox, the same | browser 817 MB | browser 888 MB | 817, 867, 883, 985, 1063, 868, 896, 967, 934, 905, 888 (rises and falls) |
| Chromium, 5 min on L21 | heap 4.4 MB, browser 530 MB | heap 4.9 MB, browser 536 MB | sampled every 30 s: flat |

Heap: JS heap after a forced GC. Browser: proportional set size of all the browser's processes.

### Is Chromium's growth a leak? No (measured 12:32-12:55, same build)

| Run (Chromium, one page) | browser memory | after a critical memory-pressure notice |
|---|---|---|
| all 35 levels in a row | 521 MB, then about +23 MB a level up to level 20 (950 MB), then flat at 946-956 MB to level 35 | 459 MB |
| 20 levels, terrain images blocked | 487 -> 518 MB | 464 MB |
| level 1 failed and tried again 12 times | 520 -> 524 MB (498-524) | 436 MB |
| 25 levels, test build that drops every terrain image not used for 3 s and closes its bitmap | 523 -> 955 MB at level 20, then flat: the same curve | 465 MB |

The JS heap stays 4.3-6.0 MB throughout. What grows is the browser's own cache of decoded terrain images: it grows
only with new terrain images (not with sprites, backgrounds or replays), stops at a cap (about 430 MB here), and is
given back when the system asks for memory, even while the game still holds the images. Dropping the game's
references (src/app/terrain/terrainImages.ts) does not change it, so there is nothing to fix in the game. Firefox
shows no such growth (it rises and falls, table above).

## Two players on one computer (headless Firefox, 2026-12-23)

Sound and music on, balanced power profile, clock 0.8-3.8 GHz as needed. Median milliseconds of script per frame / share of frames
later than 22 ms. It holds 60 Hz at every size; alone, the same build has 5.0-9.9 ms, at most 1.1 % late.

| Level | full size | 1/2 | 1/3 | 1/3 in low-power mode |
|---|---|---|---|---|
| Vine Tunnels | 9.1 / 1.1 % | 7.0 / 0.3 % | 7.5 / 0.6 % | 25.7 / 80 % |
| Monsoon, rain | 6.9 / 0 % | 7.5 / 0.8 % | 8.1 / 0.3 % | 26.7 / 83 % |
| Haboob, sandstorm | 7.3 / 0 % | 7.2 / 0 % | 9.6 / 0.8 % | 32.1 / 92 % |
| Whiteout, blizzard | 6.7 / 0.6 % | 7.5 / 5.3 % | 8.1 / 1.4 % | 26.5 / 87 % |
| Ashfall, ash | 9.0 / 0 % | 7.3 / 0.3 % | 8.7 / 1.9 % | 29.0 / 86 % |
| The Chimney | 7.8 / 0 % | 6.3 / 1.9 % | 6.5 / 2.2 % | 19.0 / 60 % |
| Liana Line, race | 5.4 / 0 % | 7.1 / 1.1 % | 6.7 / 1.7 % | 22.5 / 69 % |

In the laptop's low-power profile (0.8-1.0 GHz of 4.9 even under load, other work running, no sound) two players get about 30 Hz at 1/2 and
1/3, and full size has 3-56 % late. Drawing at half detail instead of two thirds took 21.7-25.3 ms there: too little gained to use it.
The first version drew at full detail and took 37 ms at 1/3 in Vine Tunnels. What helped: the world on its own canvas that the browser
shrinks, drawn at two thirds below half size; pictures kept shrunk; every second dot. What did not: a separate canvas for the land.

### Tall levels, smaller than 1/3 (2026-12-24)

Same way of measuring, balanced profile, sound on; one copter above the top pad, the other at the lowest water or pad.

| Level | size | ms / late | | Level | size | ms / late |
|---|---|---|---|---|---|---|
| Long Haul | 0.24 | 7.8 / 1.4 % | | Meltwater Shaft | 0.22 | 7.6 / 0 % |
| The Stone and the Tree | 0.27 | 8.2 / 0 % | | Monsoon, rain | 0.26 | 10.3 / 0 % |
| Heavy Load | 0.24 | 7.9 / 0.8 % | | Whiteout, blizzard | 0.29 | 9.5 / 0 % |
| Flash Flood | 0.24 | 7.9 / 0.3 % | | The Chimney, roof to floor | 0.16 | 12.1 / 0 % |

Below 1/4 the world is drawn at half detail (`TINY`), which still is more than a 1920 px wide screen can show.

## Co-op network (headless, both on this machine, 20 s, both copters flying)

| Pair | connect | host sends | guest sends |
|---|---|---|---|
| chromium host, chromium guest | 2.4 s | 20.1 msg/s, 34.7 kB/s, 1727 B/msg | 30.2 msg/s, 9.5 kB/s, 314 B/msg |
| chromium host, chromium guest | 2.2 s | 20.1 msg/s, 34.7 kB/s, 1728 B/msg | 30.1 msg/s, 9.5 kB/s, 314 B/msg |
| chromium host, chromium guest | 2.2 s | 20.1 msg/s, 34.7 kB/s, 1728 B/msg | 30.1 msg/s, 9.5 kB/s, 314 B/msg |
| firefox host, chromium guest | 4.5 s | 19.9 msg/s, 34.4 kB/s, 1725 B/msg | 30.1 msg/s, 9.4 kB/s, 314 B/msg |

Counted at RTCDataChannel.send (payload bytes, without SCTP/DTLS/UDP overhead). Local-address hiding (mDNS) was turned
off for these runs: on this machine connections fail without it (known, also with older builds; a machine/network
matter, not the game). Co-op frame times: Firefox host 16.4 ms median, p95 17.2, 1 % late; Chromium pages 30 Hz paced.

## A full race

Tallgrass Run, solo against the clock, headless Chromium (dev server), driven by test/autopilot.ts `racer`: finished
2:07.13, all 29 gates, 0 crashes; the screen said "Finished. 1st You, 2:07.13. New best".
