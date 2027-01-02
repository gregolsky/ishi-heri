# Levels, version 2 (2026-12-22; weather levels added the same day)

All 42 maps are built by `tools/make-levels.ts` (`node tools/make-levels.ts levels --force`), checked by
`src/level/validate.ts` and flown by the test autopilot (`test/flyable.test.ts`), including a rescue run for every
pad a passenger can be knocked off into water. Contact sheet: `docs/levels-v2.png` (`node tools/levels-sheet.mjs levels docs/levels-v2.png`).
Water rules: `docs/WATER.md`.

## Measured metrics (src/core/tuning.ts, SCALE 4.5)

| | empty | normal | heavy |
|---|---|---|---|
| terminal climb (px/s) | 654 | 411 | 307 |
| climb in the first second (px) | 243 | 153 | 114 |
| full-tilt horizontal speed (px/s) | 691 | 553 | 494 |

Free fall tops out at 597 px/s; a fall of 84 px already lands hard, a crash takes 1810 px (4.1 s). A full stamina bar
is 12.5 s of pedalling, so a climb of more than about 3000 px empty (1500 px heavy) needs a rest stop on the way:
that sets the shaft heights (levels 5, 8, 9, 20). Pads are at least 360 px wide (the copter is 224 px drawn), with
140 px of air over the copter. A knocked passenger drowns after 12 s (was 8 until 2026-12-22); every one must be reachable in 5 s.

## The levels

Fares: `from-to`, `H` heavy, `L` light, `@s` the second the passenger comes out (a timed fare: go now, or finish the other leg first).
Difficulty is the mean of the fare beats (0 easy, 1 hard).

| # | Name | Biome | Size px (screens) | Teaches or tests | Water idea | Weather | Pads | Wind | Objects | Fares | Difficulty |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | First Flight | plains | 1280×1280 (1.3×2.4) | flight only: lift, lean, land softly | none on purpose: a dry terraced hill, flight only | - | 3 | - | - | 1-2L 2-3L 3-1L@20 1-2 | 0.20 |
| 2 | Step Up | plains | 1440×1440 (1.5×2.7) | pads at three heights: plan the climb | a hilltop pond in a hollow: the first float, nobody at risk | - | 4 | - | - | 1-2L 3-4@24 2-3L 4-1@50 1-4L | 0.22 |
| 3 | First Splash | plains | 1440×1440 (1.5×2.7) | water: float, rest, first rescue | a lake running off the right edge under an exposed headland: the first rescue | - | 4 | - | - | 1-2 2-3 3-1@16 4-1@24 1-4 | 0.30 |
| 4 | Stalactites | plains | 1440×1600 (1.5×3.0) | a low roof of stalactites: skim low or climb round | a flooded passage under a stalactite roof, open to the sky by a shaft | - | 4 | - | - | 1-3L 2-4@16 3-2 4-1@40 1-4L | 0.36 |
| 5 | Long Haul | plains | 1280×2240 (1.3×4.1) | a long climb with rest stops: stamina | tiered pools held on terraces by rock lips: rest stops on a long climb | - | 4 | - | - | 1-4L 3-2@20 4-1 2-3@55 1-4L | 0.38 |
| 6 | The Updraft | plains | 1600×1600 (1.7×3.0) | an updraft (wind) | a crater pool with terraced beds at the foot of the updraft | - | 4 | up | - maxWaiting 3 | 1-2 2-3@0 3-4@6 4-1 1-3@20 | 0.32 |
| 7 | Thunderhead | plains | 1760×1760 (1.8×3.3) | WEATHER thunderstorm: gusts, and lightning on the hilltop; shelter under the overhang | a pond in the lee of the lightning hill, under the right ledge | storm | 4 | - | - | 1-4 4-2 2-3@30 3-1 1-2@60 2-4 | 0.42 |
| 8 | The Stone and the Tree | jungle | 1440×2000 (1.5×3.7) | stone and fruit tree: feed yourself | a jungle river along the floor, under a root ledge that juts over it | - | 5 | - | stone tree | 1-4 4-2 2-3@20 3-5 5-1@50 | 0.34 |
| 9 | Heavy Load | jungle | 1280×2160 (1.3×4.0) | heavy passengers | a cenote: a deep sinkhole pool in the rock halfway up, the rest stop for heavy climbs | - | 4 | - | - | 1-3 3-4H@20 4-1 2-3@50 | 0.35 |
| 10 | The Chimney | jungle | 960×3240 (1.0×6.0) | rising water (gentle) and a tall shaft | the shaft floor is a pool that slowly rises to the lowest ledge: float higher, rest closer (rises 3060->2960 @2/s after 30s) | - | 7 | - | - | 1-3 3-2 2-5@30 5-4 4-7@70 7-6 | 0.42 |
| 11 | Pterodactyl Gorge | jungle | 1600×1920 (1.7×3.6) | the pterodactyl | a gorge river with a gravel bar breaking the surface, under the pterodactyl | - | 4 | - | stone ptero | 1-2 2-3@16 3-4 4-1@60 1-3 2-4 | 0.45 |
| 12 | Vine Tunnels | jungle | 1600×1920 (1.7×3.6) | tunnels: one opening per floor (light rain) | nearly dry on purpose: one drip pool in the lowest tunnel | downpour light | 6 | - | stone tree | 1-4 3-5@14 4-2 6-1@60 | 0.43 |
| 13 | Canopy | jungle | 1760×1760 (1.8×3.3) | stone, tree and pterodactyl together, heavy fares | root pools: separate swamp pools between the giant trunk's roots | - | 6 | - | stone tree ptero | 1-3 2-5H@6 3-6 5-4H 4-1@60 6-2 | 0.45 |
| 14 | Monsoon | jungle | 1440×1920 (1.5×3.6) | WEATHER downpour: soaked weight while the gorge pool rises | monsoon rain fills the gorge pool: it climbs towards the lowest ledge, under the right-hand ledges (rises 1800->1600 @1.5/s after 23s) | downpour | 5 | - | - maxWaiting 3 | 2-1 1-3 3-4@6 4-5H 5-1@25 1-2 3-2 | 0.47 |
| 15 | Crosswind | desert | 1840×1600 (1.9×3.0) | a sideways wind from the level edge (the dino) | an oasis spring at the canyon foot, the only water: rest before beating the wind | - | 4 | left | - | 1-3 3-2 2-4@12 4-1 1-2@30 3-4 | 0.38 |
| 16 | Big Drop | desert | 2080×1480 (2.2×2.7) | a dry level: long drops, soft landings | dry on purpose: mesas and deep trenches, long drops | - | 5 | - | - | 1-4 3-5@8 5-2 2-3@40 4-1 | 0.42 |
| 17 | Cistern | desert | 1760×1760 (1.8×3.3) | a wind over water: rest is upwind (light sandstorm) | a cistern: a flooded cave under the plateau, reached down a shaft | sandstorm light | 4 | right | - | 1-4 4-3@14 2-1 3-2 4-2@60 1-3 | 0.43 |
| 18 | Flash Flood | desert | 1440×2160 (1.5×4.0) | rising water floods the low caves: fare order matters | a flash flood fills the slot canyon from the floor: the two low alcoves drown first, so fly their fares early (rises 2040->1380 @6/s after 30s) | - | 5 | - | - maxWaiting 3 | 1-2 2-4H 1-3@12 2-5@28 3-4H 5-3@60 4-1 | 0.47 |
| 19 | Stormy Ridge | desert | 2000×1520 (2.1×2.8) | winds on both sides of a ridge, pterodactyl | a salt pan at the left foot of the ridge, under pads the crosswind pushes you towards; the right foot is dry ground with the tree | - | 5 | right | ptero | 1-2 3-4@16 5-1 2-5@70 4-3 1-4 | 0.45 |
| 20 | Dune Sea | desert | 2080×1480 (2.2×2.7) | wind plus an updraft over open sand | a waterhole at the bend of a dry riverbed, the only rest in the dunes | - | 4 | left+up | stone ptero maxWaiting 3 | 1-3 2-4@6 3-2H 4-1H 1-2@30 3-4 | 0.47 |
| 21 | Haboob | desert | 2000×1480 (2.1×2.7) | WEATHER sandstorm: a push that turns round, haze, pads stay readable | an oasis pool between the low terrace and the mesa, under the first pad | sandstorm | 5 | - | - maxWaiting 3 | 3-1 1-2 2-4@10 4-5H 5-3@30 1-4 | 0.43 |
| 22 | Frozen Lake | winter | 2160×1440 (2.3×2.7) | long water crossings: float to rest | a long lake running off both edges, ice shelves jutting over it | - | 5 | - | - | 1-3 3-2 2-4@12 4-5H 5-1@36 1-2 | 0.37 |
| 23 | Meltwater Shaft | winter | 1200×2560 (1.3×4.7) | rising water lifts you to the high ledges | meltwater fills the shaft and lifts you: the two low ledges drown, the climb gets shorter (rises 2400->1560 @5/s after 40s) | - | 5 | - | - | 3-1 1-2 2-5@20 5-4 4-3@50 3-5 | 0.43 |
| 24 | Island Hop | winter | 2160×1440 (2.3×2.7) | island hops: separate pools | an island chain: separate pools between rock islands, each wide enough to land on | - | 5 | - | - maxWaiting 3 | 1-3 2-4@0 3-5H 4-1H 5-2@20 1-2 2-3H | 0.49 |
| 25 | The Tower | winter | 1440×2160 (1.5×4.0) | a tall tower: heavy fare to the top | a moat on both sides of an ice tower, ledges low over each | - | 4 | - | ptero maxWaiting 4 | 1-4 2-3@0 4-2H 3-1H 2-4@20 1-4H 4-3 3-2 | 0.49 |
| 26 | Sunken Village | winter | 2160×1440 (2.3×2.7) | mostly water: islands and stilted ledges | a high tarn on a terrace above a low lake, a spill notch between them | - | 4 | - | ptero | 1-2 3-4@8 2-1 4-3 1-3@45 2-4 | 0.43 |
| 27 | Ice Cavern | winter | 2160×1440 (2.3×2.7) | a roofed cavern, pterodactyl (light blizzard) | a deep cavern lake under a roof hung with icicles | blizzard light | 5 | - | ptero maxWaiting 3 | 1-4 3-2@0 5-3 2-5H 4-1@25 5-2 1-3 | 0.46 |
| 28 | Whiteout | winter | 1440×2000 (1.5×3.7) | WEATHER blizzard: rotor ice on a tall climb, shed it landed or sheltered | a lake at the foot of the climb, under the first ice shelf | blizzard | 5 | - | - maxWaiting 3 | 3-1 1-2@0 2-5@8 5-4H 4-1H@24 1-5H 5-3H 3-2 | 0.49 |
| 29 | Rush Hour | volcano | 1760×1760 (1.8×3.3) | ten fares, three waiting at once | hot springs on terraces, one beside each low pad | - | 4 | - | - maxWaiting 4 | 1-3 2-4@0 3-1@6 4-2H 1-4@20 2-3 3-2H@36 4-1 1-2@56 2-1H 3-4H | 0.48 |
| 30 | The Vents | volcano | 1600×1920 (1.7×3.6) | two vents (updrafts) | nearly dry on purpose: one hot spring on a basalt column between vents | - | 4 | up+up | - maxWaiting 4 | 1-2 3-4@0 2-3 4-1H 1-3@10 2-4H 3-2H 4-3 1-4 | 0.49 |
| 31 | Sealed Grotto | volcano | 2160×1440 (2.3×2.7) | rising water seals a cavern: two exits | the lake rises and seals the grotto mouth under the curtain; after that the only way out is the roof chimney (rises 1260->940 @2/s after 60s) | - | 4 | - | - | 1-3 3-2 2-4@12 4-1H 1-2@32 3-4 | 0.48 |
| 32 | Sea Stacks | volcano | 2160×1440 (2.3×2.7) | stack-top pads over open water | sea stacks in a crater lake: each stack top a pad above open water | - | 5 | - | stone tree ptero | 1-4 2-5@6 4-3 5-1 3-2H@50 1-5 | 0.48 |
| 33 | The Big Valley | volcano | 2160×1440 (2.3×2.7) | everything together | a river through the valley, draining off the right edge under a natural bridge | - | 5 | right+up | stone tree ptero | 1-3 3-5@14 5-2 2-4H 4-5@75 5-1 | 0.47 |
| 34 | Ashfall | volcano | 2160×1440 (2.3×2.7) | WEATHER ash: stamina burns in the open, rest under rock | a hot spring below the first pad, the only open water under the ash | ash | 5 | - | - maxWaiting 3 | 3-1 1-2@0 2-4@6 4-5H 5-3@22 1-4H 3-5 5-2H 2-1 | 0.50 |
| 35 | Caldera | volcano | 2160×1440 (2.3×2.7) | the volcano's last: eight fares, three heavy, three waiting | a caldera lake round a central spire, every low pad above it | - | 5 | left | stone tree ptero maxWaiting 3 | 1-5H 5-3 3-2@10 2-4H 4-1@40 1-3 3-5@70 5-2H | 0.51 |

Since 2026-12-24 every level from 07 (The Stone and the Tree) on has a stone and a fruit tree, whatever its Objects column
says, and the levels before it have neither: resting only refills a third of the bar. Placements are in tools/make-levels.ts
and pass `treeProblems` (src/level/validate.ts); test/trees.test.ts flies a fetch in each at human precision. Levels whose
rock changed to give the tree open air: 07, 08, 09, 10, 11, 13, 14, 16, 18 (updraft now ends at y 900), 18b, 19, 20, 21,
22, 23, 24, 24b, 25, 26, 27, 28, 29b, 30. Rock changed for the tree's spot (user, 2026-12-24, the tree hid the dino's face):
15 (an island against the right wall), 17 (the right salt pan filled in), 29 (an island in the river). Ledges lengthened so the
roots stand on rock (2026-12-26): 09, 20, 24, 27.

## Difficulty curve (retuned 2026-12-22)

**How it is measured.**
- The test autopilot flies each level alone, standing 3 s after every pick-up and delivery, the way a person would.
- It flies once with no upgrades, and once with the upgrades a typical player owns by then.
  - The money comes from the "normal" purse in the docs/DESIGN.md income table, at the prices before 2026-12-25 (about 25 % higher).
  - The upgrades are the 15 in the workshop today.
  - The buying order is light frame, snorkel, cushions, rudder, fruit pouch, pillows, then the bigger items.
  - The three active items (turbo, whistle, horn) are left out, because the autopilot does not press their key.
  - By level 35 that means: frame 2, snorkel 1, cushions 2, rudder 2, pouch, pillows, bumper 1, pontoons, hook, second
    seat.
- One score per level, higher is harder. It is the sum of seven parts:
  - **patience:** 8 × (1 − mean pay share) + 2 × (1 − worst pay share);
  - **stamina:** (60 − lowest stamina) / 20, when the lowest point is under 60;
  - **length:** minutes to finish;
  - **hazards:** 0.4 per pterodactyl hit + 0.15 per near miss within 110 px + 1 per lightning strike, at most 4;
  - **wind:** 8 × the mean push as a share of a loaded copter's lean + 2 × the share of time spent in wind;
  - **weather:** 4 × the share of time in a full spell + 3 × the highest soak;
  - **load:** 0.35 per heavy rider, + 0.8 for rising water.
- The autopilot never crashes and never takes a detour by water, so those two count for nothing here.
- The scripts that measured this were not kept.

**The target.**
- The formula is 3 + 1.7 × biome + 1.1 × place in biome:
  - plains run from 3.0 to 9.6;
  - jungle from 4.7 to 11.3;
  - desert from 6.4 to 13.0;
  - winter from 8.1 to 14.7;
  - volcano from 9.8 to 16.4.
- That gives:
  - levels 1–5 at today's difficulty or easier;
  - a steady climb inside each biome;
  - a breather at each biome's start, about halfway down the last biome;
  - the weather level near or at the top of its biome;
  - the volcano hardest.
- The caves (2026-12-31, last since 2027-01-02) are not scored: the darkness has no part in the sum.
- "On the curve" means within ±1.2 of the target.

| # | Level | before, no upgrades | before, typical upgrades | after, no upgrades | after, typical upgrades | target | off the curve |
|---|---|---|---|---|---|---|---|
| 1 | First Flight | 2.9 | 2.9 | 2.9 | 2.9 | 3.0 |  |
| 2 | Step Up | 5.9 | 5.9 | 4.1 | 4.1 | 4.1 |  |
| 3 | First Splash | 4.4 | 4.1 | 4.4 | 4.1 | 5.2 |  |
| 4 | Stalactites | 7.7 | 7.1 | 7.0 | 6.6 | 6.3 |  |
| 5 | Long Haul | 8.8 | 7.4 | 8.1 | 6.7 | 7.4 |  |
| 6 | The Updraft | 5.8 | 4.3 | 7.1 | 5.9 | 8.5 | below (-1.4) |
| 7 | Thunderhead | 8.9 | 7.6 | 8.9 | 7.6 | 9.6 |  |
| 8 | The Stone and the Tree | 5.2 | 3.2 | 5.2 | 3.2 | 4.7 |  |
| 9 | Heavy Load | 10.7 | 9.4 | 6.7 | 4.8 | 5.8 |  |
| 10 | The Chimney | 8.9 | 7.2 | 7.7 | 6.1 | 6.9 |  |
| 11 | Pterodactyl Gorge | 9.6 | 8.7 | 8.9 | 7.8 | 8.0 |  |
| 12 | Vine Tunnels | 11.9 | 10.4 | 11.1 | 9.2 | 9.1 | above (+2.0) |
| 13 | Canopy | 10.9 | 9.5 | 10.9 | 9.5 | 10.2 |  |
| 14 | Monsoon | 7.5 | 6.1 | 10.9 | 9.8 | 11.3 |  |
| 15 | Crosswind | 3.8 | 2.6 | 7.2 | 5.5 | 6.4 |  |
| 16 | Big Drop | 8.4 | 6.6 | 8.4 | 6.6 | 7.5 |  |
| 17 | Cistern | 8.2 | 6.6 | 8.2 | 6.6 | 8.6 |  |
| 18 | Flash Flood | 7.3 | 5.3 | 9.2 | 7.7 | 9.7 |  |
| 19 | Stormy Ridge | 17.0 | 17.7 | 11.1 | 13.7 | 10.8 |  |
| 20 | Dune Sea | 7.7 | 10.7 | 11.1 | 13.5 | 11.9 |  |
| 21 | Haboob | 8.3 | 7.6 | 12.6 | 12.7 | 13.0 |  |
| 22 | Frozen Lake | 5.2 | 2.9 | 7.2 | 4.8 | 8.1 |  |
| 23 | Meltwater Shaft | 8.1 | 5.5 | 8.8 | 6.2 | 9.2 |  |
| 24 | Island Hop | 8.1 | 7.5 | 9.3 | 9.2 | 10.3 |  |
| 25 | The Tower | 7.7 | 5.7 | 12.6 | 10.4 | 11.4 | above (+1.2) |
| 26 | Sunken Village | 11.7 | 10.4 | 11.9 | 10.4 | 12.5 |  |
| 27 | Ice Cavern | 10.0 | 8.1 | 12.5 | 11.0 | 13.6 |  |
| 28 | Whiteout | 7.8 | 5.3 | 13.3 | 11.3 | 14.7 | below (-1.4) |
| 29 | Rush Hour | 7.3 | 5.6 | 9.1 | 7.5 | 9.8 |  |
| 30 | The Vents | 5.6 | 4.2 | 9.7 | 8.1 | 10.9 | below (-1.2) |
| 31 | Sealed Grotto | 8.8 | 5.9 | 11.1 | 9.1 | 12.0 |  |
| 32 | Sea Stacks | 14.3 | 12.7 | 11.3 | 9.7 | 13.1 | below (-1.8) |
| 33 | The Big Valley | 16.9 | 22.2 | 16.1 | 19.1 | 14.2 | above (+1.9) |
| 34 | Ashfall | 8.2 | 7.0 | 13.9 | 12.3 | 15.3 | below (-1.4) |
| 35 | Caldera | 17.6 | 14.3 | 16.3 | 16.3 | 16.4 |  |

**The knobs.**
- All changes are numbers, in one table: `CURVE` at the end of `tools/make-levels.ts`.
- A row overrides one level:
  - `fares` and `beats`;
  - `wait` (maxWaiting);
  - `wind` (scale of the side winds);
  - `bird` (pterodactyl speed or path; a path also adds a bird);
  - `weather` (start, spell, calm, strength).
- Deleting a row and running `node tools/make-levels.ts levels --force` turns that level back.
- No rock, pad or water was moved, so the terrain was not rebaked.

**What changed:**
- **Made easier:**
  - **Step Up:** 4 fares, light riders, timed fares later, then a 5th light fare.
  - **Stalactites and Long Haul:** two light riders each, timed fares later.
  - **Heavy Load:** 4 fares and one heavy rider instead of 6 fares and 3 heavy. It no longer stands as a wall after
    The Stone and the Tree.
  - **The Chimney:** the last fare is gone (7 to 6).
  - **Pterodactyl Gorge:** bird 300 to 220, timed fares later.
  - **Vine Tunnels:** 4 fares, light rain from 60 s.
  - **Stormy Ridge:** bird path raised from 380 to 180 and slowed (320 to 240), a timed fare later. It had been the
    hardest level of the first 30: the autopilot was hit 20 times there.
- **Made harder:**
  - **The Updraft:** fares sooner, 3 waiting.
  - **Monsoon:** rain from 6 s, calm 8 s, a heavy rider, 7 fares, 3 waiting.
  - **Crosswind:** wind ×1.2, a 6th fare, fares sooner.
  - **Flash Flood:** two heavy riders, a 7th fare, 3 waiting.
  - **Dune Sea:** two heavy riders, bird 330 to 360, 3 waiting.
  - **Haboob:** sandstorm from 10 s, calm 9 s, a heavy rider, 3 waiting.
  - **Frozen Lake:** a heavy rider, fares sooner.
  - **Meltwater Shaft:** fares sooner.
  - **Island Hop:** three heavy riders, a 7th fare, 3 waiting.
  - **The Tower:** 8 fares, three heavy, 4 waiting, and a new bird low on the left (280 px path at 260).
  - **Sunken Village:** bird 320 to 340, a fare sooner.
  - **Ice Cavern:** blizzard from 20 s at 0.7, a heavy rider, 7 fares, bird 300 to 340, 3 waiting.
  - **Whiteout:** blizzard from 8 s with 20 s spells and 4 s calm, 8 fares with four heavy, 3 waiting.
  - **Rush Hour:** 11 fares with four heavy, timed fares sooner, 4 waiting.
  - **The Vents:** 9 fares with three heavy, 4 waiting.
  - **Sealed Grotto:** a heavy rider, a 6th fare, timed fares sooner. They still come before the mouth is sealed.
  - **Ashfall:** ash from 8 s with 20 s spells and 4 s calm, 9 fares with three heavy, 3 waiting.
- **The Big Valley:** a timed fare later, and the bird moved (see below).
- **Unchanged:** First Flight, First Splash, Thunderhead, The Stone and the Tree, Canopy, Big Drop, Cistern.
- **Pterodactyl paths moved off pads** (new validator rule `pteroProblems`: a copter parked anywhere on a pad must stay at
  least 30 px from the bird, at either end of its bob):
  - **The Big Valley:** the path used to end on top of pad 4, so a parked copter was shoved on every pass. With the fruit
    pouch the autopilot was caught there for the rest of the level (132 hits, never finished). The bird now flies high
    over the valley, from 700,160 to 1450,300 at 300.
  - **Ice Cavern:** path raised from 560 to 500.
  - **Sea Stacks:** path now starts at 600, not 200; it covered pad 4.
  - **Caldera:** path now starts at 640, not 400; it grazed pad 3.
  - The same moves make Sea Stacks easier (14.3 to 11.3) and Caldera slightly easier (17.6 to 16.3).
- **Pterodactyl paths moved off waiting spots** (2026-12-27): a bird circling just over a pad shoves copters coming in to
  land into the passenger waiting there (often off a stack). Moved sideways onto routes pilots fly, so it still meets them
  in flight (33 runs each, careful / quick / two pilots; hits, then passengers pushed by a shoved copter):
  - **Sea Stacks:** 1250–1960 at 500 (over pad 2) to 600–1150 at 320, high over the water between stacks 1 and 2 and
    clear of the tree's crown (at 450 it caught the copter bringing the stone to the tree). Clears 24/33/33 to 33/33/33;
    hits 254/125/275 to 24/19/114; pushed 29/0/0 to 0/0/0.
  - **Dune Sea:** 500–1900 at 760 (over pad 3) to 500–1300 at 560. Clears 33/33/27 to 33/33/31; hits 108/116/353 to
    37/85/305; pushed 21/31/28 to 0/0/7.
  - **Caldera:** 840–1800 at 560 (over the spire's pad 5) to a climb from 900,300 to 1390,560, over the spire towards the
    right gap. Clears 33/33/33 either way; hits 360/255/616 to 22/41/245; pushed 10/21/60 to 0/0/12.
  - Not moved (pushed per 33 runs, careful / quick / two pilots): Pterodactyl Gorge 10/0/25, Canopy 11/0/6, Ice Cavern
    0/10/3, Sunken Village 0/3/9, Stormy Ridge 1/1/0, The Tower, The Big Valley 0. No simple validator rule fits: how
    high the path runs over a waiting spot does not predict the pushes (The Big Valley 189 px over one: none; Ice Cavern
    306 px: some).

**Still off the curve:**
- **The Updraft** (−1.4): fares to cave 2 after the top pad strand the autopilot in the updraft, so no 6th fare could be
  added.
- **Vine Tunnels** (+2.0): the long, narrow tunnels cost stamina and time. Easing it further needs wider tunnel
  openings, which is a rock change, so it is only listed.
- **The Tower** (+1.2): the new bird.
- **Whiteout** (−1.4), **The Vents** (−1.2) and **Ashfall** (−1.4) are close.
  - A bird on Ashfall overshot to +3.1, so it was taken out.
- **Sea Stacks** (−1.8): now that the bird no longer sits on pad 4, it is easier. A heavier fare list would bring it back
  up.
- **The Big Valley** (+1.9): wind and the bird together.
- The volcano runs 9.1, 9.7, 11.1, 11.3, 16.1, 13.9, 16.3. The Big Valley stands out before Ashfall and the Caldera.
  - The scores of the bird levels move by 1–2 with small path changes, because the hits depend on timing.
- **No sudden walls:** the biggest step from one level to the next is +4.8, Sea Stacks to The Big Valley. Every other step
  is +3.4 or less.

**Upgrades.**
- With typical upgrades, levels score about 1.5–2 lower, mostly from cushions (pay) and the light frame (stamina).
- Dune Sea, Stormy Ridge, Haboob and The Big Valley score higher with upgrades (The Big Valley takes 296 s instead of
  140 s). This is an autopilot artefact: it steers as if the
  wind rudder were not fitted. The game itself is not affected.

**Rules kept:**
- Every level is still cleared by the autopilot without upgrades (`test/flyable.test.ts`).
- The validator is green.
- Old level codes open the same maps.
- The weather test now flies each fare at its real weight, heavy included, from the moment a spell breaks (`tripAt`
  takes the weight).

## Caves (2026-12-31)

Seven levels after the volcano, inside its mountain, the last biome: files 31 to 37 (they sort after 30-caldera; each level code
opens the same map as ever). They came in between winter and the volcano as 24c to 24i and moved last on 2027-01-02 (the user's call: "I thought
we were putting them after volcano - inside the mountains where the volcano is"); Mountain Heart is the last level.
Darkness is the one new thing: the lantern sees less the faster the copter goes (src/app/terrain/caveLight.ts),
so each level is built round sight against stopping distance. Every strip has a torch within 160 px (`torchToStrip`); most
torches start dark and stay lit once a lantern passes. No sky weather: the biome's weather slot is Rising Dark's flood.
No pterodactyl: it has no glowing eyes, and at lantern range (about 300 px still) it arrives inside a second.
31 Glow Cave is the old trial map `levels/trials/caves.tmj`, unchanged.

| # | Name | Size px | The one idea | Pads | Fares | Torches lit/dark | Spiders | Difficulty |
|---|---|---|---|---|---|---|---|---|
| 31 | Glow Cave | 2160×1440 | first cave: lantern, torches, a spider; big hall, pool round a pillar, a dark side chamber | 6 | 1-3 2-4@0 3-6 6-5H 4-1@20 5-2H 4-6 | 3/9 | 2 | 0.49 |
| 32 | The Low Road | 2260×1360 | two long low galleries joined at both ends, teeth from roof and floor; nearly every torch dark, so the way out lights the way back | 6 | 1-4 5-2@0 4-6 2-5H 6-1@24 3-5 4-1 | 2/8 | 0 | 0.47 |
| 33 | Black Lake | 2200×1320 | a lake under two rock curtains that hang to 220 px over the water; the tree and stone on the island between them; the easiest of the deep caves | 5 | 1-2 4-5@0 2-3 5-1H 3-4@20 1-5 2-4H | 2/7 | 0 | 0.47 |
| 34 | Crystal Well | 1080×2880 | a tall shaft of staggered ledges and two pockets, crystals on the ledge edges, a pool at the foot: coming down with a rider | 6 | 6-2 5-1@0 1-4H 2-6 4-3@20 3-5H 6-1 | 3/6 | 0 | 0.47 |
| 35 | Spider Hall | 2270×1370 | three spiders of different lengths and rhythms across the hall, lit floor spots between them to wait on; the long way round is down the side shafts and through the tunnel | 6 | 1-3 2-4@0 3-5 6-2H 4-1@20 5-6 6-3 | 4/8 | 3 | 0.47 |
| 36 | Rising Dark | 1360×2280 | WEATHER slot: the bottom chamber floods (2140 to 1620 at 4 px/s after 30 s) and drives the work up through shelves open on alternate sides | 6 | 3-1 2-5@0 1-6 5-2H 6-3@24 4-5 1-4 6-3H | 2/7 | 0 | 0.49 |
| 37 | Mountain Heart | 1840×1680 | finale: a hub hall, tunnels off both sides (the east middle one blind), a vent down to a hot pool, heavy riders, two spiders | 6 | 5-3 2-6@0 3-1H 6-4 1-5@20 4-2H 5-6 3-4H | 5/7 | 2 | 0.49 |

Rising Dark's torches all stand above the water's last height (the two that serve the flooded ledges hang on the walls
just over it). Landmarks differ per level (crystals on Crystal Well's ledges, mushrooms in the galleries, none on Black Lake).

**Waiting at the ledge tip (2026-12-31, after a play-through).** A waiting passenger stands at the right end of their strip
(passengers.ts `waitX`). On a ledge whose tip is on the right (off a left wall, a left pocket, a shelf open to the right) that
is the side the copter comes in from, and skimming in at landing height it knocked 1 to 5 of them off per flight. The caves
fix it in the maps, not the rule, so the older levels play as before: such strips end 80 to 140 px short of the tip behind a
rock lip 40×80 (Crystal Well's pocket has its floor lowered instead, since its roof cannot go higher without closing the way past pad IV), which makes
the copter come in over their heads. Each strip whose sign stands at the far wall has a torch on that wall; the three found
late in play (Crystal Well III, Rising Dark IV, Mountain Heart II) start lit.

**Checked (scratch harness, not in the suite).** The play-through harness (test autopilot in the real world; ordinary
pilot, fast pilot at 420/330/260 px/s, and both with 0.1–0.2 s of input lag), 60 runs each. Knocks per flight for the
ordinary and the fast pilot: 0 on every cave (before: Low Road 4, Rising Dark 4–5, Crystal Well and Black Lake 2, Spider
Hall and Mountain Heart 1). With lag 0 to 0.9 (Low Road 0.85, Rising Dark 0.4–0.9, Crystal Well 0.65–0.8). Clear time
(mean s, ordinary / fast): Glow Cave 254/268, The Low Road 225/255, Black Lake 188/188, Crystal Well 220/280, Spider
Hall 230/185, Rising Dark 180/174, Mountain Heart 245/251 (before: Spider Hall 287/371, Mountain Heart 212/390). Glow
Cave's spiders now hang midway in their gaps (x 910 and 1290, the second slower): crashes per flight 0.05 → 0.02, with
lag 0.53 → 0.03, at the cost of more harmless touches (1.5 a flight). Spider Hall's spiders hang lower (to 500–540) and
its seventh trip is a short hop down the east wall (the test flight takes 267 s); Crystal Well III's knocks with lag 0.65 → 0.05; Mountain Heart's ledge VI is a single slab under a
roof 60 px higher over it, its tunnel pads have lips and pad V stands clear of the tree.

**Spider shoves.** A shove adds 405 px/s away from the spider; a wall crash is 495 px/s, so a copter already moving away
at more than about 90 px/s crashes into rock within reach. Two drafts had such a spot and were moved: Mountain Heart's
spider by the upper east tunnel (100 px from its floor face) and one tight under the west ledge. In Glow Cave the test
pilot climbed right under the rising spider at the side chamber and was shoved into the hanging rock: that was the pilot
(it now holds under a climbing spider), not the map.

**Blind check.** Falling at speed v with a heavy rider and pedalling flat out, the copter stops within 137 px from 380 px/s;
the lantern shows 204 px below its skids at that speed (81 px empty). Sideways the 380 px/s cap is the measured limit. So
a pilot at the safe speed always sees rock in time. Not safe: a free fall (600 px/s) or an exhausted copter, as anywhere.
Spiders show their eyes at least 1 s before they reach (`spiderWarn`).

## Weather levels

Each biome ends with a level built around its weather (`docs/WEATHER.md`), slotted in after the biome's sixth map as
06b, 12b, 18b, 24b and 29b (each biome's last map stays last): 7 Thunderhead (storm), 14 Monsoon (downpour, with rising water),
21 Haboob (sandstorm), 28 Whiteout (blizzard), 34 Ashfall (ash). Light weather (strength 0.5, first spell at 40 s)
was added to 12 Vine Tunnels (rain), 17 Cistern (sandstorm) and 27 Ice Cavern (blizzard). Level codes still open the same
maps (`src/level/codes.ts`); the new levels have THUNDER, MONSOON, DUSTER, FROST and CINDER.

## Rising water

- 10 The Chimney: the floor pool rises 100 px at 2 px/s after 30 s, stopping under cave 1: you float closer to the pads.
- 18 Flash Flood: the canyon fills from 2040 to 1380 at 6 px/s after 30 s. Caves 1 (1900) and 2 (1500) flood at about 52 s and 105 s;
  their fares come first; fares from or to them later than 30 s before their flood (fare.floodNotice) use the nearest dry cave. The flood starts early so that cave 1 is
  under water before the second round of fares (two pilots) would send anyone out onto it: a pilot who fetches the low
  caves first loses nobody, with one pilot or two (test/flyable.test.ts).
- 23 Meltwater Shaft: the shaft fills from 2400 to 1560 at 5 px/s after 40 s, drowning caves 1 and 2 and shortening the climb to 3–5.
- 31 Sealed Grotto: the lake rises from 1260 to 940 at 2 px/s after 60 s. A floating copter fits under the curtain until
  about 175 s; after that the only way in or out is the chimney in the roof (1200–1400), round over the roof. The
  autopilot flies cave 3 to cave 1 by the mouth before and by the chimney after, and twice its time in and out is
  still inside the time the mouth stays open (`test/flyable.test.ts`).

validateLevel checks rising water at riseTo and at every eighth of the rise: a reachable open surface for a floating
copter, the water held by rock or a level edge, and no flyable air sealed off.

## Baskets per level (2026-12-27)
Every level gets a basket, 12 to 18 s in, near the pilot (420 x 240 px, on their screen); with nobody near a spot it waits, up to the
last trip. A second follows 25 to 31 s later where the level's length (the last fare's time or 16 s a fare, from the first drop) is
at least 90 s: levels 14, 18, 24, 25, 27-30, 34, 35 (10 of 35). Measured with the careful and the quick autopilot, three seeds each:
the same counts, every drop landing on the pilot's screen (test in `test/baskets.test.ts`). Narrow pillar tops get a spot in their
middle, and a spot counts as reachable when a copter reaches it from up to two basket widths aside (it still touches the basket):
that is what gives the chimney of 06b and the learning level 01 a spot.

## Proposals (not built: they need new mechanics)

- Falling water as decoration where a pool is fed from above (half a day, art only).
- Currents in rivers that carry a swimmer and a floating copter (half a day plus tuning).
- Lava as a hazard in the volcano levels (a day; today volcano water is ordinary water).
- Water that drains (a falling surface) for a level that opens a passage as it empties.
