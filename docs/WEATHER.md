# Weather

Weather comes in spells, with calm in between: about 3 s of warning, 12 s of weather, then 15 s of calm (tuning.ts
`weather`). It is a pure function of the level and the game clock (`src/core/weather.ts`), like rising water, so co-op
needs no extra syncing. The only new copter state is `soak` (the weight of rain or ice), and it travels with the flight
fields. Every effect has shelter: rock overhead, in the copter's column, keeps it off. Map properties: `weather` (the
kind), and optional `weatherStart` (first warning, s), `weatherSpell`, `weatherCalm` and `weatherStrength` (0..1, light weather).

Lessons from other games:
- Telegraph everything. Horizon Zero Dawn's team dropped random lightning strikes because they "felt unfair"
  ([GamesRadar](https://www.gamesradar.com/horizon-zero-dawns-weather-system-nearly-had-random-lightning-strikes-but-it-just-felt-unfair)).
- One readable rule per weather, such as "lightning: stay under cover"
  ([itch.io jam game](https://kipoka.itch.io/jumping-under-the-weather)).
- Weather should change what the player does, not only how the scene looks
  ([Wayline, systemic weather](https://www.wayline.io/blog/systemic-weather-game-design); [Storm, a 2D wind and lightning puzzle-platformer](https://www.gamegrin.com/reviews/storm-review/)).
- Lightning flashes read as a warning that trouble is coming
  ([PC Gamer Q&A](https://www.pcgamer.com/what-weather-adds-the-most-to-a-game)).

| Biome | Weather | Look | Gameplay effect | Warning | Counterplay |
|---|---|---|---|---|---|
| plains | thunderstorm | slanted rain, soft glow on struck columns | gusts push sideways (direction alternates by spell); lightning hits the highest exposed point of a column and takes 60 stamina from a copter in it | darkening sky and first drops; each strike's column glows faintly for 1.8 s first | leave the glowing column, or stay under rock; lean into gusts |
| jungle | downpour | heavy straight rain | the copter soaks up to +0.2 weight; the level's pools rise (existing rising water, timed to the first spell) | drops thicken for 3 s | shelter under an overhang to drip dry; carry heavy fares between spells |
| desert | sandstorm | streaming sand, haze outside a clear circle around your copter | a steady sideways push (direction alternates by spell); you see less | sand starts streaming at the downwind edge | fly low between landmarks; the minimap shows the waiting passengers and your stop |
| winter | blizzard | driving snow | ice builds on the rotor while you fly in the open, up to +0.2 weight | snow thickens | land (sheds fast) or fly under rock (sheds slowly) |
| volcano | ash and embers | falling ash and glowing embers | out in the open, pedalling tires you 1.75 times as fast (ash burns 0.75 times the pedalling rate on top, about 1.9/s); landed, floating or gliding it burns nothing (user, 2026-12-24) | ash starts to fall, a red tint | wait under rock, or land or float until it passes |

How weather combines with the rest:
- **Water.** Floating counts as out in the open: you soak or ice up (ash burns only while you pedal, so floating waits it out). Swimmers are not affected, and a
  rescue stays possible at the worst moment (validator and autopilot rescue runs).
- **Wind.** Gusts and sand add to the level's wind zones. Together they stay under 60% of the push a heavy-laden copter
  can make (validator).
- **Stone.** Its weight adds to soak. The heaviest load (heavy fare, stone and full soak) must still climb at 1.1 g (validator).
- **Passengers.** Passengers are unaffected. Fares go on through spells; a timed fare that lands in a spell is the route choice.

Rules the validator checks (`validateLevel`):
- Every weather level has a sheltered pad.
- Pushes can be beaten and loads can still climb, at the level's strength.
- Warning is at least 2 s, and calm lasts at least as long as the warning.

The autopilot tests fly every fare of a weather level starting at the height of a spell, and run every water rescue then too.
