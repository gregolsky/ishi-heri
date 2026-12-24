# Race: two copters, left to right (2026-12-23)

A horizontal sprint for two copters: pure speed and carefulness around the
terrain and floating islands, passenger characters are decorations in race levels. There are no fares, stones, fruit or
upgrades in a race. Everything here is new: names, courses and ideas.

- Rules and menu: `core/race.ts` (COUNTDOWN, gateAt, passes, legDir, raceClock, raceSystems, standings, placeOf).
- Courses: `races/race-*.tmj`, written by `node tools/make-races.ts`, read by `src/level/races.ts` (RACES, RACE_FILES).
- Checks: `courseProblems` in `src/level/validate.ts`; proof in `test/races.test.ts`.

## The flight numbers, and what they give

Measured with the game's own physics. Screen 960×540; copter box 116×100.

- Flat out (full pedal, full lean): about 745 px/s, and stamina lasts 25 s (burn 4 a second; it was 8 until 2026-12-24).
- Level cruise: about 397 px/s; stamina lasts 44 s.
- Exhausted: sinks at about 113 px/s.
- A crash into a wall comes from 495 px/s, into the ground from 585 px/s.
- Resting on a pad refills 25 stamina per second, so 4 s from empty.

8 screens straight take only 11–12 s flat out, so the race is **two laps, out and back**: four legs of the same 8-screen
course. A good pilot flies the race line at about 500 px/s and rests about 4 s for every 25 s of flying, which gives
**65–75 s** on the five courses (`test/races.test.ts` computes this from the grid path through every gate).

### Why the burn is 4 (2026-12-24)
With 8, a test pilot was at 6% after 27 s, gate 5 of 14, and the race became stop-and-go. Measured on the race line
(grid path through every gate, pads where they lie, pedalling all the time, 1.5 s lost per stop, a stop only when the
bar would not reach the next pad, then rest just enough): a lap is out and back, 14 gates.

| burn | pilot | lap (s) | stops a lap | share resting |
|---|---|---|---|---|
| 8 | good (500 px/s) | 39–46 | 3–3.5 | 18% |
| 8 | fast (650 px/s) | 29–35 | 1.5–3 | 17% |
| 8 | sloppy (420 px/s, line 15% longer) | 54–61 | 3.5 | 19–20% |
| **4** | good | 33–38 | 1–1.5 | 8–9% |
| **4** | fast | 24–29 | 0.5–1.5 | 6–7% |
| **4** | sloppy | 45–51 | 1.5–2 | 9–10% |

Burn 3.5 gives the good line exactly one stop but only 5–7% resting; 5 still needs 1.5–2 stops on the good line. 4 is the
round number: speed decides, a stop is a choice. The cautious autopilot racer (which rests at every pad below 65) went
from 61–108 s a lap and 14–15% resting to 58–125 s and 7–9%; it is a safety proof, not a pilot. There are no medal or
target times: only each pilot's best time is kept.

## Rules

- **Start:** pad 1 against the left wall and a ledge straight above it. start1 is on the pad, start2 on the ledge, at the
  same x, so both are the same distance from gate 1. 3 s count-down; the copters are held until "go".
- **Gates:** numbered stone-post gates, one per screen, 40 px wide and as tall as the opening. A gate counts when the
  copter box touches it. The order is 1, 2..n, then n−1..1, and the same again for lap 2; the far gate and gate 1 count
  once at each turn. A missed gate must be gone back for. The display counts within the lap (`Lap 2/2  Gate 3/14`, `lapGate`): the
  gate being flown to, of the 14 passes a lap has; before gate 1 it says `Start gate`.
- **Copters pass through each other.** Passing means a better line, not shoving. Every screen has at least one place wide
  enough for both: a free vertical run of 260 px across a strip of copter width + 40.
- **A crash costs time, never the race:** the copter comes back after 1 s at the centre of the last gate it passed, with
  its stamina but never less than 30, so crashing is no free refuel.
- **Stamina is the decision:** flat out empties the bar in 25 s, so a good line stops about once a lap, a sloppy one
  more often (table below). Rest pads (the start, the mid-course hilltop and the far
  turn) refill it. There is no fruit: fruit only falls when a stone hits a tree, and races have no stone.
- **Finish:** first through the last gate wins. The other pilot gets 30 s more to finish; after that no gate or finish counts.
  Equal times (to the game's tick, 1/60 s) are a "Draw", first place for both.
- **After it:** Race again (online once both want it) or Leave, which asks once more. Esc goes to Leave; while waiting for the other pilot, Esc twice leaves.
- **Clock:** each pilot's own from "go" on; see "A race" in docs/PROTOCOL.md.
- **Camera:** shared while the copters are up to about 1 600 px apart, then two half-height lanes. Online, each pilot has
  their own screen.

### Two racers on one computer
The picture follows the leader. A racer more than 2000 px behind, out of the smallest picture, is brought to the
last gate the leader passed, with 3 s added to their time for every gate this skips. A gate takes at most 2.2 s at racing pace and
2.6 s with rests, so it never pays. Helped times are not saved as a best time. Once the leader has finished nobody is brought on:
the picture goes on with the other racer, who has the usual 30 s.

## Course map format

`races/race-<biome>.tmj`, 7680×810 (8 × 1.5 screens), tile 20. Map properties: `name`, `biome`, `laps` (2).

| Layer | Holds |
|---|---|
| solid | rock rects: the floor (y 740), stepped hills, floating islands (stepped rects, tapering down), hanging rocks, arches |
| water, wind, ptero | rare; as in levels |
| caves | rest pads, each ≥ 360 px; pad 1 is the start |
| things | points `start1` (pad 1, floor − 51) and `start2` (the ledge, ledge top − 51) |
| gates | rects named 1..n from the left |
| scenes | points, name = kind, at the feet: decor characters only, no part in play |

Scene kinds: `campfire`, `tree`, `edgeL`/`edgeR` (sitting on a ledge corner), `cheer` (by the start and the turn),
`point`, `fish` (on a bank), `chat`.

## Course rules (`courseProblems`)

- at least 2 gates;
- the centre of every gate is clear of rock and water by the copter box plus 20 px, so a respawn there is safe;
- every gate can be flown to from the one before (gate 1 from start1);
- both starts share one x and stand on rock;
- every rest pad is at least 360 px wide;
- every screen has room for two copters to pass;
- every leg (gate to gate, both ways) has a line with 160 px of real room for the copter's box, counting rock that
  overlaps sideways, not only vertical gaps;
- no pocket: wherever the bare copter fits, such a line is within 100 px, so nothing looks open and is a dead end.

Also: no rock thinner than the minimum, no water that leaks, and every decor spot stands on rock (edge spots at a rock
end), away from the gates. The autopilot racer (`test/autopilot.ts` racer) flies every course, both laps, without a
crash. It is a safety proof, not a lap time: it stays under the wall-crash speed, brakes at every waypoint and rests
often, so it takes 190–300 s.

## How the courses are built

`tools/make-races.ts` lays out each course by hand on one frame: the start, gates at x 540 1480 2520 3440 4380 5240 6200
7160, the mid rest pad on a hilltop, the turn, and a rolling floor of 120-240 px steps (at most 60 high, dips to y 780).
The rules that keep it flyable:
- every gap is 180 px or more, or closed;
- a free island keeps 180 px of sky above and 180 px of air below (its underside at y 540 at most);
- two islands are 180 px apart up and down, or 200 px apart sideways;
- too little room means moving, thinning or dropping the island, never a stem to the sky;
- rock reaching the sky or the floor is meant to be there: stalactites, mesas, a cliff, a pillar.

## The five courses

1. **Tallgrass Run (plains):** open and rolling. Free islands with wide sky and air, one floating arch, mounds, a pond.
   No columns, wind, birds or weather.
2. **Liana Line (jungle):** weaving between staggered islands, high and low at varied heights, three a screen. One thick
   stalactite over the mid pad; a bird high over the clearing.
3. **Sun Gully (desert):** two mesas, a cliff with an overhang, two floating arches; a headwind across the top of the
   middle screens.
4. **Icicle Alley (winter):** hanging ice rock of all lengths, ice islands between, a frozen pond with an angler.
5. **Cinder Chase (volcano):** the tightest. Stacked pairs of islands (three lanes of 180), hanging rock facing mounds
   180 px below, one pillar, two hot vents (updrafts).

## Open questions

- A light bump between copters (now they pass through each other).
- Weather on race courses: not used yet; the courses work without it.
