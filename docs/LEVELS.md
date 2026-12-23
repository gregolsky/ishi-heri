# The first 30 levels

Each new thing is introduced where failing is cheap, then made harder (the level-design skill's teaching loop).
The maps are in `levels/*.tmj`; open them in Tiled. `npm test` checks every map against the rules in `src/level/validate.ts`.
`tools/make-levels.ts` writes them (`node tools/make-levels.ts levels --force`); it never overwrites a map unless given `--force`.

Rebuilt on 2026-12-22 (version 2): the full plan, water ideas, fares and difficulty are in `docs/LEVELS-v2.md`.

| # | Name | Size (px) | What it teaches or tests |
|---|---|---|---|
| 1 | First Flight | 1280×1280 | flight only: lift, lean, land softly  |
| 2 | Step Up | 1440×1440 | pads at three heights: plan the climb  |
| 3 | First Splash | 1440×1440 | water: float, rest, first rescue  |
| 4 | Stalactites | 1440×1600 | a low roof of stalactites: skim low or climb round  |
| 5 | Long Haul | 1280×2240 | a long climb with rest stops: stamina  |
| 6 | The Updraft | 1600×1600 | an updraft (wind)  |
| 7 | Thunderhead | 1760×1760 | WEATHER thunderstorm: gusts, and lightning on the hilltop; shelter under the overhang  |
| 8 | The Stone and the Tree | 1440×2000 | stone and fruit tree: feed yourself  |
| 9 | Heavy Load | 1280×2160 | heavy passengers  |
| 10 | The Chimney | 960×3240 | rising water (gentle) and a tall shaft  |
| 11 | Pterodactyl Gorge | 1600×1920 | the pterodactyl  |
| 12 | Vine Tunnels | 1600×1920 | tunnels: one opening per floor (light rain)  |
| 13 | Canopy | 1760×1760 | stone, tree and pterodactyl together, heavy fares  |
| 14 | Monsoon | 1440×1920 | WEATHER downpour: soaked weight while the gorge pool rises  |
| 15 | Crosswind | 1840×1600 | a sideways wind from the level edge (the dino)  |
| 16 | Big Drop | 2080×1480 | a dry level: long drops, soft landings  |
| 17 | Cistern | 1760×1760 | a wind over water: rest is upwind (light sandstorm)  |
| 18 | Flash Flood | 1440×2160 | rising water floods the low caves: fare order matters  |
| 19 | Stormy Ridge | 2000×1520 | winds on both sides of a ridge, pterodactyl  |
| 20 | Dune Sea | 2080×1480 | wind plus an updraft over open sand  |
| 21 | Haboob | 2000×1480 | WEATHER sandstorm: a push that turns round, haze, pads stay readable  |
| 22 | Frozen Lake | 2160×1440 | long water crossings: float to rest  |
| 23 | Meltwater Shaft | 1200×2560 | rising water lifts you to the high ledges  |
| 24 | Island Hop | 2160×1440 | island hops: separate pools  |
| 25 | The Tower | 1440×2160 | a tall tower: heavy fare to the top  |
| 26 | Sunken Village | 2160×1440 | mostly water: islands and stilted ledges  |
| 27 | Ice Cavern | 2160×1440 | a roofed cavern, pterodactyl (light blizzard)  |
| 28 | Whiteout | 1440×2000 | WEATHER blizzard: rotor ice on a tall climb, shed it landed or sheltered  |
| 29 | Rush Hour | 1760×1760 | ten fares, three waiting at once  |
| 30 | The Vents | 1600×1920 | two vents (updrafts)  |
| 31 | Sealed Grotto | 2160×1440 | rising water seals a cavern: two exits  |
| 32 | Sea Stacks | 2160×1440 | stack-top pads over open water  |
| 33 | The Big Valley | 2160×1440 | everything together  |
| 34 | Ashfall | 2160×1440 | WEATHER ash: stamina burns in the open, rest under rock  |
| 35 | Caldera | 2160×1440 | finale: eight fares, three heavy, three waiting  |

## Checked by the tests
Pads at least 360 wide and on rock, headroom over each pad, every cave reachable by a copter with 20 px to spare,
water deep enough to float in, no rock thinner than the collision step, at most 6 screens, fares between real caves,
one pacing beat per fare, the first fare easy, never more than two hard fares in a row.

Every level's fare list is also flown in single player by a test-only autopilot (`test/autopilot.ts`, `test/flyable.test.ts`)
with the real physics, stamina, wind, water and pterodactyl: it must clear with no crash. Levels that cannot are listed
in `KNOWN_BROKEN` in that test, with the reason. Levels 12 (Crosswind) and 30 were listed there until wind stopped
pushing a grounded copter; their pads in wind areas now park fine.

## Sideways winds start at a level edge
The sleeping dino that blows a sideways wind lies at the level edge it blows from, only its face in the level and its body
off it. `validateLevel` refuses a sideways wind that does not touch that edge. Changed (2026-12-19):
- 12 Crosswind: the wind (was 960–1900, −350) now runs 960 to the right edge at −300, over the second wall too; cave 3
  moved from 2520 to 2300, out of the dino's face.
- 23 Stormy Ridge: winds already touched the edges; caves 2 and 4 moved inward on their ledges (160 wide) to clear the faces.
- 27 The Gauntlet: the headwind (was 2000–2800, −250) now runs 2000 to the right edge at −200, longer but weaker; cave 2
  moved from 4440 to 4200.
- 29 The Big Valley: the tailwind (was 1300–2000) now starts at the left edge, same strength; cave 1 moved right on its
  ledge (300 wide at 300), the start and stone with it.
- 30, the last level: the crosswind (was 1100–1780, −300) now runs 1100 to the right edge at −250; cave 4 moved inward (160 wide at 2480).

## Wider pads, water by the pads, biomes (2026-12-20)
- Pads are at least 220 px (the skids plus 60): widened in 5, 7, 13, 14 (and their ledges, to 280), 23 and 30.
  In 23 and 30 the edge pads moved inward again on wider ledges, clear of the dino's face.
- Water under or beside a pad, where a knocked-off passenger falls in: already in 7, 11, 13, 19, 24, 28, 29 and 30;
  pools added on the floor beside a ledge in 3 (500–740), 14 (560–840) and 20 (420–1060), so every biome has some.
- Biomes by map property: 1–6 plains, 7–12 jungle, 13–18 desert, 19–24 winter, 25–30 volcano.
- Later the same day pads grew to at least 360 px (the whole copter beside the passenger, plus room): every cave under
  360 was widened about its centre. Short ledges grew to 400 px (5, 7, 13, 14, 24, 26) or 380 px at the walls (9, 16);
  27's cave 3 moved right of the post; in 23 and 30 the edge ledges grew to 640 px so the pads stay clear of the dino face.

## First vertical route pass (2026-12-20)

Levels 1, 2, 4 and 5 were rebuilt as square or taller routes. All five opening levels now use vertical space and have water.
The first pool teaches that a copter can float and rest; later pools sit below route choices and ledges where a knocked
passenger can fall. Level 4's ceiling teeth taper in four collision-safe steps instead of hanging as blunt rectangles.
The other one-row maps, 7, 10, 11, 12, 13, 17, 22 and 27, now have vertical routes with water as well. Across the 30
maps, the validator and flight autopilot pass. Player testing is still needed to tune the new routes' pacing and sightlines.

## Water route revision (2026-12-20)

The first eight maps now use different water and shore layouts; the route graphs and evidence are in [ROUTES.md](ROUTES.md).
The later water audit gave 10, 11 and 22 split crossings with a dry neck or island; 13 retains an eastern pool. Level 24
keeps its broad flooded village with raised homes, while 28 keeps open water under high sky islands. The dry maps remain
breathing room between water lessons. The level validator and real-flight autopilot pass on all 30 maps after these edits.

## Rescue clearance pass (2026-12-22)

The newer rescue rule needs a 264 px open surface with 140 px of clear air. Basins in 2, 4, 6, 7, 11, 14 and 22 were
widened or moved; 7's rest islet shifted to leave a swimmer pickup lane. Level 13's low western pool was removed because
its overhead landing pad blocked the entire pickup lane. Dry catch shelves under high pads in 28 and 30 prevent a long
fall from becoming a rescue that exceeds the passenger's drowning time. Level 12's wider second pool retains an open
pickup lane beside a dry catch shelf, and level 30 gained another catch shelf below cave 5. All changed terrain was rebaked.
