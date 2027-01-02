# Ishi-heri Flying Taxi!: code design

## Decisions
- TypeScript + Vite + Vitest. SOLID, DRY, a unit test for every decision and every bug fix. Graphics are wired in later.
- Levels are made in the Tiled map editor and saved as JSON (`.tmj`); the game loads them.
- Co-op with no backend: Trystero (WebRTC). Browsers find each other by a room code through public signaling and then talk directly. The game is a static site.
- The host's browser runs the world (passengers, stone, tree, pterodactyl, score). Each player flies their own copter locally. "Simple, not 100% correct."
- Levels scroll, up to about 4–6 screens (screen 960×540). There is a minimap. Each player's camera follows their own copter.
- Physics: hand-written arcade physics, fixed 1/60 s step, Airwolf-style tilt.
- Must have the stone and the tree. Weather (rain, wind, ice) comes later.

## Layers (dependencies point down only)
```
app/     browser: keyboard, gamepads (each sends key events of its own), game loop, camera, renderers, minimap view, title menu (menu.ts logic, titleScene.ts drawing)
net/     protocol (messages) · Transport interface · TrysteroTransport · HostSession / GuestSession
level/   Tiled .tmj → Level · level validator (sizes, reachability, pacing)
core/    pure rules, no DOM: geometry, copter physics, passengers and fares, stone, tree and fruit,
         pterodactyl, water, wind, World (one tick of every system), seeded rng, events
```
- `core` knows nothing of the browser, the network or Tiled, so the whole game runs in tests.
- Every tunable number lives in one table (`core/tuning.ts`). Tests talk in copter sizes and tuning values, not in raw pixels, so retuning the feel does not break them.
- Systems (copter, passengers, stone, …) each own one rule and share one `World` state; the `World` runs them in a fixed order every tick (open for new systems, closed for edits).
- Networking sits behind a `Transport` interface; tests use an in-memory pair of transports.

## Units
Pixels at 960×540 and seconds. Copter body 116×100 (skids to rotor hub; the rotor overhang does not collide). Every physics constant in the old mockup
is scaled by SCALE = 4.5 (in `core/tuning.ts`), so it flies the same in copter lengths per second.

## Levels in Tiled
An orthogonal map with a 20 px grid, made of object layers (the world art will be drawn in code, so no tile art is needed):
- `solid`: rectangles of rock.
- `caves`: one rectangle per cave, named with its number. Its width is the landing pad; its bottom edge is the ledge top.
- `water`, `wind` (properties `ax`, `ay`: push in px/s²): rectangles.
- `things`: points `start`, `stone`, `tree`.
- `ptero`: a polyline for its flight path (property `speed`).
- Map properties: `name`, `fares` (for example `1-3,3-2:heavy,2-1@40`; `@40` = out of the cave at 40 s), `maxWaiting`, `mayLose` (passengers that may be lost whatever the 85 % rule says), `beats` (pacing, for the validator).

## Game rules
- Passengers appear at caves and wave; land on that cave's ledge to board them, then land at the cave they call out. One passenger per copter (superseded in part: see the schedule, 2026-12-22).
- The fare starts high and drops while they wait and ride; a hard landing costs a tip.
- Pedalling uses stamina: a full bar is 40 s of pedalling. Resting on a ledge (or, slower, floating on water) refills it
  slowly (1.65 a second, so about 21 s from empty; 1.5 until the user asked for 10% faster, 2026-12-24) and only up to a third (34, marked by a notch on the bar), never taking
  from a fuller bar; a fruit from the tree fills the bar at once (user, 2026-12-24: as in the original, the stone and the
  tree are what keeps you flying; measured: with rest 3 and half a bar a fetch never paid, see variant A). Every level from 07 on has a stone and a tree; levels stay winnable on rests alone. A crashed copter comes back
  with what it had, or 34 if that was less. Hits (hard landings 15, the pterodactyl 15, lightning 60) are shares of the
  bar as before; falling ash burns 0.75 times the pedalling rate, only while pedalling in the open. Races keep a bar that a rest fills in full
  (25 s flat out, refilling 25 a second; `raceStamina`, see docs/RACE.md).
- The tree (validator, `treeProblems`): no rock over the canopy unless 400 px above it, the canopy widened by a copter on
  the side it is thrown from; the fruit lands dry on rock; waiting passengers stand at least 280 px from the trunk; the
  stone lies off the pads with room to land beside it, a short flight from the tree; with rising water both stay dry 90 s.
- Crashing (too fast into rock) drops the passenger, who walks home; the copter respawns at the start.
- **No standing on a skid tip** (user, 2026-12-24). A copter whose middle is past the end of the rock it touches is not
  landed: it leans 12° toward the gap, is pushed off (`edge` in tuning) and falls clear, with no rest, boarding or
  delivery on the way. It is not a crash or a hard landing. Adjoining rocks are one ground; a gap between two skid ends,
  or a post under the middle, holds it; a copter wedged against a wall on the gap side stands (`tipping` in copter.ts).
- Only a fall at nearly terminal speed crashes: the landing-crash speed is s(130), just under terminal fall speed (s(133), about 600 px/s). Shorter drops are hard landings (over s(55)), which cost stamina and a tip. The wall crash speed is unchanged.
- Wind pushes only a copter in the air: one resting on the ground or a pad stays put, so a pad may sit in a wind area. Wind pushes it again the moment it lifts off.
- The stone (Space since 2026-12-20, see Controls): land beside it and press the key to pick it up, again to drop or, leaning, throw it. It knocks out the pterodactyl and shakes fruit from the tree.
- Single player and co-op are both supported. A level is over when its fare list is done, and cleared with 85 % delivered (see Cleared or failed). Co-op flies twice the passengers: the fare list runs once per copter, with one open fare per copter.

## Added 2026-12-20 ("default" marks a number open to tuning)
- **Bigger landing pads** (revised the same day: with knock-offs, 220 was still far too small). A pad (the cave
  rectangle's width) fits the whole drawn copter (224 px, nose to tail) beside the waiting passenger's spot (50 px) with
  80 px to spare (default): at least 360 px, derived from tuning (`minPad` in level/validate.ts, a validator rule).
- **Waiting spot.** Passengers wait at the right end of their pad, 14 px in (default), out of a centred copter's way.
- **Pushed off.** A copter whose drawn body (224 px wide, centred on the mast) touches a waiting or boarding passenger's
  sprite (40 px) while flying, landing or sliding knocks them off in a short arc away from it. One standing still on the ground does not (default).
- **Water.** Knocked into water, they tread water at the surface and drown after 12 s (default, `overboard.drown`; raised from 8 on 2026-12-22: autopilot rescues took up to 7.6 s), with
  warnings in a cloud over them: a sweat drop, then "!", then a flashing "!!" (steady with prefers-reduced-motion); the last 2 s they sink (drowning). Drowned: the fare is lost,
  counted on the stats screen, and the next fare opens. A copter floating on the same water: they swim to it
  (40 px/s, default) and climb in, paying 50 % of the fare (default).
- **Ground.** On their own ledge (default: ground at their pad's height that joins it, with no gap or wall between) they are
  stunned for 1.5 s (default), walk back and wait again, 20 off their fare (default; so more impatient). Anywhere
  else, the bottom of the level included, the fall is fatal (user, 2026-12-24): lost like the drowned. Nobody walks over air.
- **Ghost** (`app/ghost.ts`): from the impact a ghost made of their own still, pale blue and see-through with a wisp for legs,
  rises 120 px, swaying, and fades out in 2 s (`overboard.ghost`). A drawing only. If they fell out of the picture, it rises whole from the picture's nearest
  edge instead (each player's own picture), and stays there while the camera moves, until the spot itself comes in. A level that is cleared meanwhile waits for it. Sound: `land-hard`.
- **Not under a full copter.** Someone walking to their waiting spot (out of the cave, back after a knock, or home after a crash or
  a leaf landing) stops beside a copter with no seat for them that is parked over the spot or lifting off it, at the nearest place
  clear of every such copter, walking and facing that way, and walks on once it is gone; a spot the copter does not touch is kept; under it, its take-off
  knocked them off however gently it rose (two autopilots on 06b and 18, 2026-12-25).
- **Straight in** (user, 2026-12-27): someone still on the way to their waiting spot (out of the door, walking back, or home on
  foot) boards a copter parked at their cave (the usual 0.5 s hold) with a seat for them and nobody getting in or out, without
  going to the spot first, by the usual boarding steps (walk to its near edge, hop in). Someone already waiting goes first; with
  two parked (free seat, nobody getting in or out), the nearer one fetches them, waiting or on the way, whichever docked first;
  an exact tie goes by the passenger, so neither pilot always wins it. Not while its body touches them short of its edge (they hop in from the edge, never walk in under it,
  and a lift-off right beside them knocks nobody: they are only boarding when clear of it or at its edge); they board at the next
  hold check once clear or at the edge. It leaves first: they walk back to the spot as now. Patience starts once boarding; a lost
  passenger walking home is fetched before the end of the walk. Same states as before (protocol unchanged).
- **Starts.** A copter just set down within 1 px of a passenger's floor, no faster than a parked one, knocks nobody; it used to on the first tick.
- Host-run and synced like every passenger state. Stats: pushed off, fell, rescued from water, drowned.
- Art for now: a swimmer is their still cut at the water line, bobbing 1–2 px, with ripple pixels; the pose asks for a
  'swim' anim first, so a real swim animation only needs adding to the sprites.
- **Biomes.** Six biomes, seven levels each, in play order: plains (1–7), jungle (8–14), desert (15–21), winter (22–28),
  caves (29–35), volcano (36–42). A `biome` map property in Tiled (plains when missing); level names and codes are unchanged.

## Passenger schedule, 2026-12-22 ("default" marks a number open to tuning)
- Passengers come out of their caves on their own clock, or early when a pilot would have nobody to fetch (below): each walks out of the door to their
  spot at the pad's end and waits (calm, bored, impatient). Several can wait at once, at different caves, so you pick a
  route; a copter may fly empty to fetch one. Patience (the fare's drop) starts once they reach the pad.
- A fare's `at` (seconds) says when; without it: one per copter at takeoff (already waiting), then every 8-12 s (default),
  seeded by the level name. Co-op runs the list once per copter, each copy's timed fares 3 s after the last (default).
- **Nobody is left idle** (user, 2026-12-24): the next on the list comes out before their time as soon as there are more empty
  copters (nobody aboard or climbing in, not crashed) than passengers out there needing one; alone, that is right as the
  last rider is delivered. All that is left is the walk out of the cave. The times of the others stay as they are: whoever
  came early only leaves more room before the next, and a new gap calls the next one out by the same rule. So a time is
  now "at the latest", unless a taken pad or `maxWaiting` holds them. The list's order, taken pads, `maxWaiting` and flooded caves
  work as before: with two pilots one can still wait a few seconds when the next passenger's pad is taken. Weather and
  rising water stay on the level clock (`copterIdle` in src/core/passengers.ts; test/idle.test.ts checks every level).
- `maxWaiting` (default 2, co-op one more per extra copter): a passenger due while that many are out holds in the cave until
  a slot frees; so does one due at a cave whose spot is still taken.
- One passenger per copter (two with the second-seat upgrade). The minimap has every cave with its number, dimmed once
  flooded, and a dot for everyone out of their cave and not aboard: red once impatient, white in the water. Where they want to go is only in their cloud and, once
  aboard, on their pilot's display.

## Looks and handling, checked 2026-12-22
- The rotor at full speed shows a new blur phase every tick, of 4, in a scrambled order 0,2,1,3 (the painted blur frames
  barely differed, so it read as frozen; in order, the faint blade read as turning slowly); each phase is the blur bar
  with a faint blade a quarter-turn on. Landing spins it down to blades; unwinding
  shows slow blades.
- Holding a lean turns the copter round once; it then keeps facing that way.
- Momentum (pedalling and leaning flat out, measured): 220 px/s after 0.5 s, 410 after 1 s, 610 after 2 s, top about
  725. Letting go of the lean coasts: 500 px/s after 0.5 s, 320 after 1 s, 130 after 2 s. Leaning back from top speed
  stops it in 1.0 s over about 400 px.
- Swim and drown: strips of frames, side view while swimming over (facing the copter), front
  view while treading or drowning; one waterline per anim, at the chest; loops under 5 frames play back and forth.
  At most 44% of a passenger's standing height shows above the line (grandpa sat a quarter too high);
  strips 3 px or more over it are lowered at build time. The body is drawn whole; the water is drawn in two passes (most of it and the
  fish under the sprites, a thin see-through veil and the surface over them), so the part below the surface is tinted. Lying strips (every swim, pigman-a's drown) show at most half their own
  height above the line, so the belly is under and the head and leading arm are out (default 0.5); the shell man
  (dinoman-b) sits 5 px and the hat man (oldman-b) 3 px higher, so eyes, nose and chin clear it.
- Passenger signals, 2026-12-22 (comic thought clouds, stop numbers in Roman numerals, anime marks stay): a
  puffy cloud with the stop's numeral (22 px tall, 2 px strokes, about 60% of the cloud) and three shrinking dots to
  the head, popping in over 0.18 s. Shown while emerging, waiting, boarding, walking back, stunned and riding.
  Placed above the head, else higher, else beside it, inside the view, clear of other clouds,
  the face, the copters' cabins and rotors, the flags, the HUD text, the minimap and the touch buttons. A passenger off the screen has theirs at its edge, on the
  side they are. A rider's cloud goes above the copter, clear of the riders, pilot and rotor hub, the
  dots leading down to the rider's head; a second rider's cloud stacks clear of the first. Caves, minimap and HUD use
  the same numerals.
- Feelings, 2026-12-27 (user: one look for passengers and pilots, thought clouds with our own pixel symbols, each in
  its own colour, anime anger mark kept): drawn in code (src/app/glyphs.ts, made by art/emotes), no emoji font.
  - Waiting: calm, the stop alone; a bit impatient (after 8 s), the stop with an hourglass (golden sand running) on a
    cream puff at the cloud's top-right corner; very impatient, the stop with the crimson anger mark, the cloud shaking.
    The badges (about 20 px) never touch the numeral.
  - Swimming: a blue sweat drop, then an orange "!", then a red "!!" that flashes; the cloud sits just above the head.
  - Delivered: a red, beating heart when the ride earned the perfect tip (a perfect landing, no rough handling, not
    pulled from the water), else a violet note. A guest's screen knows it from the passenger's own fields: no new message.
  - The pilot, in a smaller cloud ahead of them (it flips with the copter), clear of the cabin, mast, rotor, flags and
    display: a bump, crash or hard landing, embarrassed (a face with blushing cheeks and a sweat drop); a delivery, the
    note or the heart; too fast, "!"; nearly out of stamina, panting (a face, mouth open, tongue out, breath lines).
    A symbol stays at least 0.6 s, so quick changes do not flicker; a lasting state (too fast, panting) shows for 1.6 s
    and then the pilot keeps calm until it has been over for 3 s (`THOUGHT`).
  - The ending's crowd: the cheering half think a note, by turns, placed clear of faces and of each other.
- Tilt and turn, 2026-12-24 (user: "pillows dont move with the copter; moving rotors stay horizontal even if theres
  tilt"): each pitch view's body is fitted at build to the level one turned by its pitch (`tilt` in the view); the
  blades and the blur's ghost blades are turned with it column by column (clean pixels) about the hub on the mast top.
  Worn gear hangs from points on the body (gearArt.ts gearSpots) and turns with it; in a turn view it moves about the
  mast and narrows, and what goes behind the body (the far skid's pillows and pontoons, the tail's leaf) is drawn before
  it. The hook line leaves the belly and hangs straight down. Preview: .e2e/tilt.html (?all: every view).

## Rising water, 2026-12-22 (chimney levels, caves closed by the water; "default" marks a number open to tuning)
- Tiled properties on a water rect: `riseTo` (y of the highest surface), `riseSpeed` (px/s), `riseDelay` (s, default 0).
  A rect without them stays put. The surface is a pure function of the game clock (src/core/water.ts `waterNow`), so the
  host and guest agree with nothing more synced; everything in the water (floating copters, swimmers, the stone, fruit)
  follows the current surface.
- A floating copter rises with the water as far as the rock lets it; it is pressed under a roof, never into it or crushed.
- Warning: the screen shakes (up to 3 px) for 3 s (default) before a rise, for every pilot; the minimap marks the water
  from the rumble until it stops.
- Water over a pad sweeps its waiting passenger in: a swimmer with the usual 12 s. Swimmers under a roof the water is
  closing on swim out to where a copter fits above the surface.
- A cave whose doorway is under water sends nobody out: its fares come out of the nearest dry cave instead; fares and riders
  bound for it go to the nearest dry cave (defaults), so the level stays winnable. A fare is skipped only with no such cave left.
- Fair warning (2026-12-27): the same holds for a door the water will reach within `fare.floodNotice` (30 s, about a careful
  flight across a rising-water level and back): nobody comes out of it or is booked to it, so nobody drowns because they were
  sent out too late to be fetched. Who is already out still has to be fetched before the water comes: the pressure stays.
- validateLevel: riseTo must be above the surface, still held by rock, and leave a reachable open surface for a floating
  copter; and the water may never seal off air a copter could fly in at the start (sampled as it rises). With that, no
  runtime fallback for trapped copters is needed.

## Controls, 2026-12-20 ("default" marks a number open to tuning)
- **Down / S unwinds.** The pilot back-pedals: gravity pulls 0.5× harder (default, `unwind`), up to the free-fall
  terminal speed, at no stamina cost (default). Only in the air; pedalling wins if both are held. Holding it into the
  ground still lands hard or crashes, on purpose. Looks: the rotor drops to slow blade frames, the crank and legs turn backwards.
- **Space is the stone key.** Pick up, drop, throw: leaning while pressing throws it that way at the copter's speed plus
  180 px/s, with a small toss up (defaults); no lean drops it. The guest sends its lean with the key.

## Touch (src/app/touch.ts, src/app/using.ts)
- **Buttons are keys.** Like gamepads, they send key events of their own (`TouchUp`, `TouchMenu`, …; `TOUCH_SET` in keyboard.ts), so core,
  levels, network and pause know nothing of them. `layout` (where) and `Fingers` (which finger is on what) are pure; `Touch` puts them on the page.
- **Places** come from the page's size, the safe area and the picture, read when they change, never from a phone's model. From the bottom
  corners inwards, so mostly on the strips beside the picture; over it half see-through. Never on the level's text, stamina, riders or map.
  Clouds and hints keep clear of what lies on the picture. Defaults: buttons 16 % of the height, 52 to 72 CSS px; the pedal 1.6 times that.
- **Fingers.** Left and right, pedal and down: a thumb slides between the two. Stone, gear and menu count only where a finger comes
  down, so a slip never drops the stone. Cancel, blur, a hidden page, a resize and any screen but the flight let go of everything.
- **When.** `using.touch`: from the start where the main pointer is coarse (a phone, not a laptop with a touch screen), else after a tap; off
  at the first game key, pad press or mouse click. It also picks the words (tap, not Enter) and the tiles menus are tapped on. Two at one
  computer is not offered then.
- **Stone button** only where the level has a stone, never in a race (`hasStone`); the gear button then takes its place.
- **Upright** (src/app/splash.ts), only where the main pointer is coarse, so never in a tall desktop window. `uprightScreen`: before a game a
  poster of it, in a game "Paused", online "The game goes on". `place` lays it out on a canvas at least 480 by 800 stretched over the page;
  `Splash` draws it: the title's level (so nothing more to load) seen tall, its water raised under the first ledge. index.html has the title and
  the call to turn from the first moment, as for the loading screen. The full screen tile shows only where full screen is possible.
  With prefers-reduced-motion it is a still picture; it is drawn from the frame loops, which stop with the page hidden.
- **Icons and link card.** favicon-16 and -32 are the copter drawn by hand at that size; the home screen icons are the 32 px one enlarged by a
  whole number, smaller in the maskable one, which phones cut round. `public/share-1.png` is what chats show for a link; the game never loads
  it. Chats keep it for long: a changed picture gets a new number, here and in index.html.
- **Interruptions.** Alone, a hidden page, portrait or leaving full screen opens the pause menu. Online nothing changes: a hidden page stops
  drawing and with it that side's game; the other side is told after 3 s (NET.away). In flight the screen is kept awake where the browser can.

## Nuggets, results and workshop, 2026-12-22 ("default" marks a number open to tuning)
- **Pay.** One rule, `core/fare.ts` `payment`: 100 goodwill is 10 nuggets, one lost per 5 s of waiting or riding (from the pad on),
  1 per hard landing with them aboard, 2 when knocked onto their own ledge; the least is 2. Rescued from water: half. A perfect landing
  after a ride with no mishap: +2 tip. Nuggets are the only money; the HUD counts this level's, and shows what each rider would pay now.
- **Cleared or failed** (`core/goal.ts`): a level is cleared only with at least 85 % of its passengers delivered,
  in whole numbers: up to 6 passengers all of them, 7 need 6, 8 need 7, 12 need 11. Levels 1 to 3, where new players
  learn to land, allow one lost passenger (map property `mayLose`, user 2026-12-24): the larger of the two counts, so two
  players, with 8 or 10 passengers, may lose one there as before. Delivered after a rescue counts. The drowned and the
  fallen are lost; a rider dropped in a crash walks home and can still be delivered. Defaults: fares that never came out (no
  dry cave left to stand in) leave the total; once 85 % is out of reach the level ends 2.5 s later, with no nuggets, no level code and
  no workshop; "Level failed" shows delivered, total and needed, with Try again and Leave. The HUD says how many may still be lost.
  Co-op: the same share of the doubled passengers, the host decides, and a retry waits for both. When a guest leaves, their
  passengers still to come leave the total, but the losses allowed until then stay allowed: leaving never fails the level.
- **Results** (`app/results.ts`), after a cleared level: pay breakdown and flying numbers, a column per pilot; time, average wait, pushed off, fell, fell in water,
  rescued, drowned, and how the lost were lost; one to three stones for the share of full fares earned (from 40 % and 70 %); the level code. Any key skips the count-up, then Enter or Space goes on; Esc asks "Leave?" and a second Esc leaves.
  Leave asks once more everywhere (menu, failed level, after a race: "Leave? Enter again", or a second click); moving off it takes the question back, and a held key counts once.
- **Drawing** (`app/layer.ts`): cards are painted once and kept, and the game behind them is not drawn: 4 ms a frame on the results
  and 7 ms in the workshop in headless Firefox (a level: 18 ms).
- **Workshop** (`app/workshop.ts` logic, `workshopScene.ts` drawing; the layout was chosen by the user, 2026-12-27): three coloured shelves
  (`SHELVES`: Good host, Tough nut, Strong legs), the supplies behind their own button, and a green Next level button apart from all of it, the only green thing there.
  Arrows move, off a shelf's edge into the next shelf, down to Supplies and Next level; only one thing is lit. Enter buys, X sells back at today's
  price (default) at the second press. Esc: from the supplies back to the shelves, from the shelves to Next level; while waiting for the other pilot it asks "Leave?", and a second Esc leaves. Mouse, touch and gamepad reach the same things.
  It opens on the first upgrade the pilot can buy (a next stage too), or on Next level when there is none; supplies are never pushed. A yellow mark on a shelf: something there can be bought.
- **Demos** (`app/demos.ts`, `public/demos/`): a hand-made loop of 3 to 5.5 s for 17 of the 18 items (the lucky feather has none: its icon stays), without
  and then with the item, flown by the pilot who is shopping. The files hold only the shot lists and the drawings the game does not have yet
  (308 KB, about 165 KB to download); one pack for all, asked for when the first item is looked at, and nothing waits for it: until it is here, or if it fails, the icon shows.
  Reduced motion: one still each. The shot lists and the drawings are built by `art/workshop-demos` (kept outside the repository).
- **Upgrades** (`core/upgrades.ts`): one table entry each, with one effect on the pilot's own copy of the tuning (`tuningOf`; shared one-time items also reach `teamTuning`).
  To add one: an entry there and its icon in `app/gearArt.ts`.

  | Upgrade | Effect | Prices |
  |---|---|---|
  | Pillow skids | no hard landings, short of a crash | 72 |
  | Bone bumpers | each takes one crash per level | 44, 84 |
  | Light frame | pedalling tires 15 % less per level | 20, 44, 76 |
  | Wind rudder | side wind pushes 30 % less per level; updrafts are unchanged, levels need them | 24, 56 |
  | Second seat | two passengers, both weigh | 140 |
  | Fur cushions | riders' goodwill drains 2x, 3x slower | 32, 64 |
  | Hook line | hover slowly up to 110 px over a passenger, on a pad or in water, with no rock in between, to pull them up | 108 |
  | Reed snorkels | +6 s of breath per level; the best pair on either copter counts | 12, 32 |
  | Leaf parachutes | each saves one passenger per level whose fall off a cliff would be fatal: they float down at 120 px/s, stand for 1.5 s, and 3 s later wait at their cave again, for 20 goodwill less; both pilots' leaves count together (a guest who leaves takes their leaves along, never below none), one that ends in water is used up too | 40, 76 |
  | Log pontoons | float higher, leave the water sooner | 32 |
  | Fruit pouch | packed with one fruit each level, eaten at 15 stamina (fills the bar); an empty pouch keeps a tree's fruit more than half of which would be wasted (above 50) | 52 |
  | Better sling | scoop a stone up to 60 px below the skids in flight, carry it at half the weight, throw it 1.5x as fast | 24 |
  | Turbo pedals (gear key) | 1.5x lift for 1.5 s, worn out or not; every 12 s | 64 |
  | Timer whistle (gear key) | everyone not on board loses no patience for 8 s; every 30 s | 52 |
  | Bone horn (gear key) | the pterodactyl keeps away for 8 s; every 40 s | 32 |

- **Bonuses** (user, 2026-12-27: nothing is ever locked, a full shelf is a small reward; `SHELVES` in `core/upgrades.ts`, the same `apply` as an upgrade).
  Every level of every upgrade on a shelf is a step. They follow from the gear owned, so nothing is saved: selling below the mark ends one, and gear bought before counts at once. None in a race.

  | Shelf | Steps | Bonus (strengths are defaults) |
  |---|---|---|
  | Good host: cushions, snorkels, parachutes, whistle, hook, seat | 9 | at 3 a perfect ride tips 3 instead of 2; at 9 everyone waits 1.2x longer, for both pilots (the longer of the two counts, not both) |
  | Tough nut: pontoons, bumpers, sling, horn, skids | 6 | at 3 back in the air 0.5 s after a crash instead of 1 s; at 6 one more crash per level is taken, like a bumper |
  | Strong legs: frame, rudder, pouch, turbo | 7 | at 3 stamina comes back 1.2x as fast; at 7 about 9 % more top speed sideways (less drag; climbing, falling and landing are as before) |

  A full shelf's badge hangs under the copter's tail, clear of every other item, seen by both players. An active item owned but not in use counts as a step and does nothing else:
  `fitted` keeps it at level 0, and online it travels in an optional `spare` beside the gear (docs/PROTOCOL.md).
  Supplies are no steps; one from a basket works on top of any bonus, and is never packed for the next level.
  Simulated on all 35 levels with the same gear, without and with: tip bonus +6 % nuggets (good pilot +12 %), patience +10 % (+14 %), the other four about 0. No level needs one.
  Bought in order of price, a normal pilot has a first bonus after level 7 (good: 5) and the last after 35 (24). With them the steps bought by levels 5, 10, 20 and 35 go
  from 5, 10, 16, 21 to 5, 10, 16, 22 (good: 7, 13, 19, 22 to 7, 13, 20, 22), flying with what was bought. Checked: every level's rules (pads, passages, rescue, weather) with everything fitted, and the faster copter clears them all without a crash.
- **Gear key** (its rules are defaults): Shift. The active items share it, one per level,
  chosen in the workshop (Enter on an owned one). A press with nothing to do (no pterodactyl about, nobody waiting) is not spent.
  The HUD shows the item, dim while it recovers. The rest of the second set always works. No level needs any of it.
  In co-op each machine keeps its own copter's cooldown and reports the press (`gearUsed`); the host applies the horn and the
  whistle for both, and both see the rings or the puffs. A peer may bring one active item at most.
- **Supplies** (user, 2026-12-27; `SUPPLIES` in `core/upgrades.ts`, the same entry shape as `UPGRADES`; behind the workshop's Supplies button,
  which shows what is packed). Cheap items used once, one of each at most,
  returned before flying for the full price. Strengths are defaults, chosen so each one shows but no level needs it:

  | Item | Effect, for one level | Price | Whose |
  |---|---|---|---|
  | Honey cake | stamina comes back 1.5x as fast (still only up to the notch; the fruit fills the rest) | 4 | the pilot who brought it |
  | Drum song | goodwill drains 1.5x slower while waiting (not on board: that is the cushions) | 5 | both pilots; two drums are one |
  | Lucky feather | one more passenger may be lost, on top of the 85 % rule or a level's own `mayLose` | 5 (8 until the user lowered it, 2026-12-27) | both pilots; two feathers are one |

  Used up when a level is cleared, only the ones it was flown with; a failed level keeps them for the retry. A race neither uses nor
  spends them (`allowed` strips all gear there). Leaving half-way, reloading, or a level code keep them in the purse until
  a level is cleared, so nobody pays twice or keeps one for ever; saves keep them in `gear` (older saves have none and load as before).
  The HUD shows the ones at work as small marks after the parachute leaves. A guest who leaves with a feather: it passes to the
  host for this level, so it counts once however often they come back.
  Online they travel beside the gear, in an optional `kit` (hello, ready, snapshot), never in it: a build of protocol 6 from before
  them refuses a whole message with an unknown id but ignores an unknown field. A guest's items work only once the host's snapshot
  lists them, so with an older host they do nothing and are not used up; an older guest of a newer host does not see the host's
  feather in its own count (the host decides cleared or failed for both, so only that count can be one off).
  Simulated on all 35 levels (`test/earnings.ts`; economy.test.ts keeps it): the drum earns a normal pilot 3.7 nuggets a level more
  (good: 3.9), close to its price but never above it; the cake saves 6 s a level (good: 8 s, up to 33 s on a long one) and pays nothing
  much; the feather changes nothing for a pilot who loses no one, as it should. No level is cleared only with them. A normal pilot who
  buys all three (14 nuggets then, 17 since 2026-12-31) before every level from level 2 spends 476 and earns 130 more, and can still buy 3, 6, 10 and 16 of the
  22 steps by levels 5, 10, 20 and 35 (5, 9, 14, 20 without them); a good one 5, 10, 15 and 22 (7, 12, 18, 22 without).
- **Left out: stone net** (a spare stone). It would work in 8 levels only, where the sling already saves the landing for the stone
  and the horn does its main job.

  Everything costs 1368 since 2026-12-31: every price went up 16 % (upgrades to the nearest 4 nuggets, supplies 5/6/6; 16 % is what keeps a good pilot under 1.5 workshops) once the caves made 42 levels and a normal pilot earned 1.01 of the old 1180 over them all. Before: 1180 (1475 until 2026-12-27, when the user lowered every price by another 20 %). The first eight together paid 14 % more over the 35 levels, everything with the whistle 26 % more, so upgrades help without
  carrying the game; two heavy riders plus the stone in full rain are too heavy to climb until the stone is dropped.
- **Earnings behind the prices** (simulated on all 35 levels, `test/earnings.ts`; test/economy.test.ts keeps the balance). Good:
  the autopilot, which never dawdles and always lands perfectly. Normal: the same, standing 4 s after each pick-up and delivery,
  bumping every third rider, missing every other tip.

  | Nuggets in the purse after level | 1 | 2 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | per level |
  |---|---|---|---|---|---|---|---|---|---|---|
  | normal | 26 | 58 | 136 | 279 | 423 | 543 | 679 | 837 | 971 | 28 |
  | good | 40 | 82 | 193 | 431 | 649 | 836 | 1057 | 1317 | 1557 | 44 |

  Run on 2026-12-25 with no upgrades (rerun after stamina rest 1.65 and the passenger-under-a-full-copter fix); neither pilot failed a level. Prices were lowered by about 20 % that day and by another 20 % on
  2026-12-27: one run now buys 82 % of the workshop for a normal pilot (66 % before, 53 % at first), replays pay the rest; a good one
  has bought all of it after level 28 (132 %; was level 34). Cheapest next step first, a normal pilot can buy 5, 9, 14 and 20 of the
  22 steps by levels 5, 10, 20 and 35 (was 4, 8, 12, 18); a good one 7, 12, 18 and all 22 (was 6, 11, 16, 22).
- **Saving** (default): nuggets, upgrades and the active item in use (optional, so older saves load) in localStorage, versioned. Invalid nuggets count as 0, an upgrade the game no longer has is
  dropped (a level it no longer has becomes the highest), the rest is kept; another version is a fresh start. The save is
  read again when another tab changes it. A level pays when it is cleared (a failed one never), once per session, so leaving one half-way loses only that level's pay. The furthest level reached is saved too (`progress.ts`, `ugh2.progress.3`; two pilots at one computer share it): the next level once one is cleared, never lower, and the last one stays after Mountain Heart; so is the last level played (see The menu).
- **Replays pay**: replaying a finished level in a later visit (by its level code) pays its nuggets again, on purpose.
- **Co-op** (default): each pilot has their own purse and upgrades. Both visit the workshop at once; the next level starts when
  both are ready, or when the guest leaves. If the host leaves, the guest is told and goes back to the title. A peer's upgrades
  are accepted only with known ids and existing levels; that they were paid for is not checked.

## Falling baskets, 2026-12-27 (src/core/baskets.ts, src/level/drops.ts, src/app/basketArt.ts; "default" marks a number open to tuning)
- **What**: one or two a level (none in races). A pterodactyl rider crosses the background, always left to right, at a steady
  120 px/s (default; a big, heavy animal), lets go of a basket over where it will land, waves and flies on. The basket falls hazed behind the rock for
  a moment, opens its leaf in front of everything, drifts down at 85 px/s, and lies 15 s (default; afloat on water it bobs), blinking
  its last 3 s. A pilot catches it by flying into it, in the air, on the ground or afloat; first there keeps it.
- **The carrier is scenery**: nothing touches it and it touches nothing. Its place is worked out from the basket alone (where,
  when it lets go, the fixed speed), so a guest draws it from the snapshot. Its let-go frames end with the basket where the falling
  basket starts. First seen on the screen before the drop, it starts off the left edge instead and makes up the way by the drop
  (faster the more zoomed out, so about as fast on the screen); once its basket is gone it flies on until off the right. Drawn between the painted sky and the rock (`behind`
  in `terrainLayer.drawBelow`): behind back walls, rock, copters and the display. It flies at the top of the open air over the
  landing spot, at most 280 px above it; under a roof lower than 150 px it flies higher, behind the rock, and the basket falls past
  the platform: see-through while in rock, where it cannot be caught, and it goes on down, never resting in rock. In a cave or
  chimney where rock hides the sky the carrier is hidden too; the basket then simply comes down from above (its leaf opens in
  front of the rock), with the carrier seen wherever the sky shows.
- **Where**: `dropSpots` (once per level): every 30 px along rock tops and water surfaces with room for the basket and a copter over
  it; never on or by a pad, under water, or under where rising water ends; only where a copter can fly from the start (the
  validator's flight grid; a copter up to two basket widths aside still touches it); a pillar too narrow for the 30 px steps gets its
  middle. A drop goes near a living pilot (420 x 240 px, default, so it lands on their screen), the pilots taken in a seeded turn so
  neither is always the one; with nobody near a spot it waits, up to the last trip.
- **When**: the first 12 to 18 s in (default); a second 25 to 31 s later where the level's length (the last fare's time or 16 s a
  fare) leaves 90 s from the first: 10 of 35 levels (docs/LEVELS-v2.md has the measured counts). Never on the last trip (the rest of the plan is dropped). Seeded by the level's name on its own stream: no other random sequence changes.
- **What is in it** (odds in 100, default): nuggets 33 (4-8), fruit 27 (stamina full), honey cake 10, drum song 7, lucky feather 3
  (each working at once for the rest of the level, used up with it like a bought one), bees 10 (push the copter about for 3 s, never
  hurt it), mushroom 10 (left and right swapped for 10 s). The basket never shows what is inside; the catch shows it in a cloud over
  the pilot. Not wasted: an item already working for that pilot, or a prank while another is on, is nuggets instead.
- **Pranks**: none on the learning levels (`mayLose`: 1-3) nor with rising water (chimneys, closing caves: no place to lose control);
  there a prank's share is nuggets. A crash and the level's end stop the mushroom. The swap is done to the pilot's `PilotInput`
  where the copter is flown (`pranked` in `flyCopters`), so keys, pad and touch swap alike, and once (the host never flies the
  guest's copter). Bees nudge the copter's speed (`buzz`), no stamina cost.
- **Money**: nuggets found go with the level's pay, as "From baskets" on the results when there are any (`afterLevel.earned`; a failed level pays nothing). All the nugget baskets of all
  35 levels hold about 8% of a normal pilot's pay (test: at most 10%).
- **Shown**: the swap sign (its bar showing the time left) and the prize go through the cloud placement, clear of flags, stop numbers
  and faces; stars round the pilot (larger in the zoomed-out view of two). On touch, Left and Right turn violet, each keeping its
  arrow, with the swap sign once above them. Reduced motion: stars still, bees at half speed, a steady fade instead of blinking, the
  prize does not rise. A screen reader hears what was caught, that left and right are swapped, and when they are back. Catch sound:
  the workshop's buy sound.
- **Online**: the host decides drops, contents and catches; a guest has no message for a basket. The snapshot carries `baskets`
  (optional) and a `basketCaught` event, only to a guest whose `hello` says `baskets: true`; with an older guest there are none while
  it is in the game (see PROTOCOL.md).
- **Art**: `art/baskets` (frames, anchors, times and the carrier's basket point in `frames.json` and `rider.json`), packed by
  `node tools/build-baskets.mjs` into `public/sprites/baskets.webp` (lossless; about 105 KB) and `.json` (7 KB), loaded only for levels (not races).
  Stage lengths come from the data, so new art needs no code.

## Two pilots on one computer (src/core/pair.ts, src/app/camera.ts followPair, src/app/pairCanvas.ts)
- **One picture, never split**: it holds both copters, from full size down to what the level needs, shrinking quickly and
  growing back slowly, with no sudden change. Rules, passengers and pay as in online co-op; each pilot has their own purse and character.
- **No limit** (default): the picture never holds a copter back. It gets as small as one copter against the level's roof and the
  other on its floor need (`smallest`): a third in levels up to 1460 px high, less in taller ones, 1/6.5 in The Chimney.
- **Start** (default): side by side on the start pad, clear of the waiting passenger; alone and online everyone starts on the level's one start.
- **After a crash** (default) you come back at your own start.
- **Beside a small level** (default) the picture shows rock in the biome's colours.
- **Telling them apart** (default): pilot 1 red, pilot 2 blue (wings, tail, rotor tips), and a numbered flag on each mast.
  The flags (`Flags`, src/app/pilotMarks.ts) are drawn over the display and slide down their masts to keep clear of both pilots' panels and of
  each other. Copters may fly through one another; whichever flag is lower gives way, and stays the one while they are close, so they do not swap to and fro.
- **Choosing** (menu.ts `pair`, seats.ts): both choose at once with their own keys, never the same pilot; then their key caps light up
  while they hold them together, so a key the keyboard loses is seen before the flight. A pad takes pilot 2 with its first press and
  pilot 1 gets the whole keyboard; two pads fly one each. An unplugged pad pauses and the keyboard is shared again; plugged in again,
  its first press in the pause menu takes the seat back.
- **Display**: pilot 1's stamina, nuggets, gear and destination top left, pilot 2's top right, the map top centre, with the caves' numbers large beside it, each on a faint line to its pad; always at screen size.
- **The map gives way** (`mapSolid`, alone and for two): see-through with a copter behind it, half with the tree, the stone, a fruit, a passenger, the pterodactyl or a thought cloud; it goes quickly and comes back slowly, so it does not flicker.
  Only the land on it goes: numbers and dots stay readable. The dark backing of the text does the same (`hudSolid`), but only for copters, people and the pterodactyl. Behind the screens after a flight the display is not drawn.
- **Small windows** (`soloMap`): on a picture shown with fewer than 960 pixels across, the map of a pilot alone has its numbers large and beside it, as for two; strokes one pixel wide would be lost.
- **Rest hint** (`RestHint`, src/app/hints.ts; alone, for two, online for the own copter, and in races): after 1 s of pedalling on a bar of 10 or less, until they rest or eat; once per level or race and three times a session.
- **Where a hint goes** (`placeHint`, src/app/hintPlace.ts; every hint): at the bottom, else near the top, else half way up, wherever it covers no copter, tree, stone, fruit, passenger, cloud or part of the display. It stays there while it shows, half see-through if something comes behind it. Two pilots' own hints have their number and colour, at their own side while there is room.
- **Agreeing** (`stepShared`): either pauses, moves the cursor and carries on; restarting, leaving, trying again, racing again and going
  on to the workshop need the stone key of both. The mouse asks but cannot agree with itself. Screens ignore keys for their first 0.5 s. On the failed
  screen and the race results each early press starts that again, up to 2 s; in the workshop the stone key does, with no limit (`Deaf`).
- **Workshop by turns**, pilot 1 first; the other one's keys do nothing meanwhile. Purses: `ugh2.purse` and `ugh2.purse2`.
- **Best times**: the better time of the two is offered to the course's one best time, unless it has seconds added for being brought
  up to the leader; then the other one's is. Added seconds show as "+3 s" beside the racer and in the results.
- Races: docs/RACE.md.

## The journey map (src/app/journey.ts)

A level's first title card: the island of all the lands, with the copters flying from the last level's stop to this one's. `LANDS` holds the
stops in the order the levels are played; more levels need their stops there and a picture (`public/journey.png`) that has the place. The
picture is asked for after the title's own and never waited for: without it, or without a stop for the level, the short title card shows.

## The ending (src/app/ending.ts)
- After the last level's results: the flight home (`flightHome.ts` where and when, `endingScene.ts` drawing), the party, the totals, the
  credits (`credits.ts`), the title. One key or tap moves on, not in a part's first 0.5 s (`Deaf`); either of two pilots may press it. Races have none of it.
- **Credits** roll page by page: the title, the pilots, the passengers, the CC BY sounds in full, "With thanks to" everyone whose
  sound ships (`SOUND_MAKERS`, as art/sfx/LICENSES.md "In the game" spells them; a test keeps the two in step; user 2026-12-27), and
  the thanks for playing. The screen reader hears all of it.
- **Flight**: 5 s through one level of each land, then 13 s home to the first level, to its music. The next land's pictures load while
  this one shows; one that does not come within 6 s is left out. Without motion (prefers-reduced-motion) each shot is a still.
- **Party** (`party.ts`; user 2027-01-02): all four pilots on a stone couch by the fire, guests behind, the golden copter outside; "The end"
  and the new copter's line stand on it, and it stays darkened behind the totals and credits. One file, `public/ending/party.png`: the
  picture, and in a strip under it two more fires and four pairs of closed eyes. It is asked for as the ending begins and never waited for:
  if it is not here 10 s into the last leg, "The end" shows over home as before. Skipping the flight leads to it. Without motion it is a still.
- **Totals** (`career.ts`, `ugh2.career` and `ugh2.career2`): cleared levels only, added with the pay and under its guard; failed or
  restarted flights count for nothing. Rescued, drowned and fell are counted for the level, so for each of its pilots. The screen
  says from which day and level they count.
- **Golden copter** for clearing the last level, however it was reached: looks only (`woodToGold`; red and blue stay the pilots').
  Up/Down or a tap where the pilot is chosen changes it for the wooden one. Online each player sees only their own.

## The menu (src/app/menu.ts: a state machine; titleScene.ts draws, main.ts carries out)
- Title: Continue (only with a saved level) · Play alone · Online co-op (Invite a friend, Join with a room code) · Two players, one computer (not on touch) · Race · Settings.
  One item on a screen is the usual choice: a plate, the largest there. Esc goes one step back, to the item that led there.
  **Continue** (user, 2026-12-27) is chosen on opening and flies at once: alone, at the last level played, with the pilot who last
  flew as the only pilot at this computer (alone or online), no pilot screen. If the last level was played two at one computer
  (the save's `two` and `pair`, both pilots in their places; checked on reading like the rest; older saves have neither and continue
  alone), its small line adds "2 players" and one press opens the two-player screen at that level with both pilots chosen: each
  presses their own stone key or pad button to be ready, as ever; Back returns to the title on Continue. Alone does not forget the
  pair's pilots and the other way round, so Two players, one computer also starts with last time's two. On a touch screen, which has
  no two-player item, Continue flies alone with the solo pilot (`resumeFor`). An invite link still opens the join screen.
- **Where to start** is one screen (`start`) for alone, host and two here: Continue (the last level played, chosen already),
  Highest level (only when the furthest reached is higher, so a replay never hides it), New game, Enter a level code. New game starts from nothing:
  the nuggets and gear of whoever plays are gone once the game begins (`fresh`; user, 2027-01-02); the golden copter, totals, race
  times and furthest level stay, and a guest online keeps theirs. The level travels
  with the screens (`Flight`) to the game. `?level=N` offers level N as Continue.
- **Saves from earlier orders of the levels.** The caves came in between winter and the volcano (2026-12-31, key
  `ugh2.progress.2`) and moved after it, last (2027-01-02, key `ugh2.progress.3`). While the newest key is missing or broken the
  next older one is read: `ugh2.progress` (before the caves) numbers its 35 levels as now; `ugh2.progress.2`, and an old-key save
  marked `caves`, has the caves at 28–34 and the volcano at 35–41, moved to the same maps (`progress.ts` `fromBetween`). Older keys are
  never written, so an old build in an open tab moves nothing. Who had only just cleared the winter (furthest 28) goes on at Rush
  Hour, as a new player would. The career's "from level N" is not moved: words only.
- **Last played** (`progress.ts`, the same `ugh2.progress.3` object, fields `last` and `pilot` beside `reached`): starting any level
  of the game saves it (a race never), clearing one saves the next. Older saves without `last` continue at the furthest. Like the
  furthest, it is saved by an online guest and with `?level=N` too, since clearing a level already counts there. Read values are
  checked (whole level numbers, clamped; a known pilot) and a refused or full store only forgets at the page's end.
- **Invite** (`invite.ts`): the page's own address + `#join=CODE`. Only a code `roomCodeFrom` accepts is read from it, and it leaves the
  address at once, so a reload does not knock at an old room. An open page takes it by `hashchange`; a running game only says so.
  Share: `navigator.share` on touch, else the clipboard, else the link in a box to copy. It needs a real tap or key press.
- A page back after 5 s or more out of sight calls the introduction servers anew (`onReturn` in trystero.ts): a phone lets their
  lines die without telling. A friend who came in meanwhile reads "No word from the other pilot..." and starts with the host.
- A level code typed as a room code, or the other way round, is told where it belongs.

## Not now
The title menu shows the most scenic level panning slowly over dusk sky bands; public/sprites/title-bg.png, if present, replaces the bands (rerun npm run build:sprites).
