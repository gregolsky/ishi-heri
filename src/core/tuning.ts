/**
 * Every number that sets the feel of the game, in one place. Units: px (at 960×540) and seconds.
 * The flight values are the tuned mockup's, scaled by SCALE so the copter flies the same distance
 * in its own lengths per second (the mockup copter was 28×20, ours is 116×100).
 */
export const SCALE = 4.5;
const s = (v: number) => v * SCALE;

export const TUNING = {
  dt: 1 / 60,
  screen: { w: 960, h: 540 },
  /**
   * The body box; `skids` is the drawn skid length; `drawn` the whole drawn copter, nose to tail
   * (the v5 side view spans 224 px), which sizes the landing pads and is what knocks passengers over.
   */
  copter: { w: 116, h: 100, skids: 132, drawn: 224 },
  /** Longest move in one collision sub-step: half the thinnest rock we allow, so nothing tunnels. */
  maxSubstep: 8,
  minRock: 20,

  gravity: s(120),
  lift: s(260),
  /** Lower drag lets sideways speed carry through a release or a change of lean. */
  dragX: 0.9,
  dragY: 0.9,
  softLanding: s(55),
  /** Just under terminal fall speed (gravity / dragY = s(133)): only a long free fall crashes. */
  crashSpeed: s(130),
  wallCrashSpeed: s(110),
  bounce: 0.35,
  hardLandingStamina: 15,

  maxTilt: 35,
  tiltRate: 140,
  levelRate: 180,
  landTilt: 20,
  /** A copter touching rock only past its middle slides off the edge (user, 2026-12-24): this lean, this push (px/s²). */
  edge: { tilt: 12, push: s(60) },
  /** A perfect landing: touchdown at most this fast (px/s) and this many degrees off level. Counted in the level stats. */
  perfectLanding: { speed: s(25), tilt: 5 },
  /** A waiting passenger turns impatient after this many seconds' worth of fare decay (counted in the level stats). */
  impatientAfter: 10,

  /**
   * A full bar is 40 s of pedalling. Resting (landed, or at floatRest's share afloat) refills it slowly and only up to
   * `restTo`, never lowering a fuller bar: the rest comes from the tree's fruit (user, 2026-12-24). Hits are shares of the bar.
   */
  stamina: { max: 100, tire: 2.5, rest: 1.65, restTo: 34, exhaustedLift: 0.4, floatRest: 0.5 },
  /** Races keep a bar that a rest fills in full (no trees on a course): 25 s flat out, about one stop a lap (docs/RACE.md). */
  raceStamina: { max: 100, tire: 4, rest: 25, restTo: 100, exhaustedLift: 0.4, floatRest: 0.2 },
  /** Extra weight as a share of the empty copter. */
  weight: { light: 0.15, normal: 0.25, heavy: 0.4, stone: 0.3 },

  water: { buoyancy: 1.8, drag: 4 },
  groundFriction: 0.8,
  respawnTime: 1,
  invulnerableTime: 1,

  park: { holdTime: 0.5, maxSpeed: s(4) },
  /**
   * A passenger's goodwill, `start` to `min`, and the nuggets it is worth: one per `nugget` points, plus a `tip` for a
   * perfect landing after a ride with no mishap. `ridePatience`: how many times slower goodwill drains on board, `waitPatience` off it.
   * `floodNotice`: rising water: nobody comes out of, or is taken to, a cave whose door floods within this many seconds (about a
   * careful flight across a rising-water level and back): another, dry cave stands in.
   */
  fare: { nugget: 10, tip: 2, ridePatience: 1, waitPatience: 1, start: 100, min: 20, decayPerSecond: 2, hardLandingCost: 10, respawnDelay: 3, floodNotice: 30, schedule: { gap: [8, 12] as const, coopLag: 3, maxWaiting: 2 } },
  /**
   * Passengers on foot: walking speed (px/s), where they wait (right of the cave door), the thanks, the fade into the door,
   * how far from the copter's centre they climb in and out (the drawn copter's half width, wider than its body box),
   * the hop over the tub rim (s), how clear of that edge a rider getting out must be before the next one walks up, and
   * the shortest walk to the door worth walking (shorter: they hop straight to the door). `stand`: the room a waiting
   * passenger takes on the pad (the widest sprite, 53 px, near enough, with its clearance).
   */
  walk: { speed: 50, stand: 50, edgeGap: 14, thanks: 1.6, enter: 0.8, reach: 95, hop: 0.25, clear: 20, minWalk: 20 },
  /**
   * Knocked off a pad: a passenger's body box,
   * the knock's push (px/s) and fall gravity; in water they tread for `drown` s (the last `warn` s drowning), swim to a
   * copter floating on the same water at `speed`, and pay `rescueShare` of the fare; on their own ledge they are
   * stunned for `stun` s, walk back, and lose `knockCost` of the fare (more impatient); on other ground they die, and a ghost
   * rises for `ghost` s. A leaf parachute takes `open` s to unfold and sinks at `speed`.
   */
  overboard: { body: { w: 40, h: 80 }, knockVx: s(27), knockVy: s(45), gravity: s(200), drown: 12, warn: 2, speed: 40, rescueShare: 0.5, stun: 1.5, knockCost: 20, ghost: 2, leaf: { speed: 120, open: 0.3 } },

  /** Down (unwinding) adds this share of gravity, up to the free-fall terminal speed (0.5 is the default). */
  unwind: 0.5,
  /** The stone; `scoop`: how far below the skids a copter in the air can reach it (0: only a landed one can); `throw` is its sideways speed (px/s) when let go while leaning (on top of the copter's), `toss` its lift. */
  stone: { w: 24, h: 22, rope: 22, gravity: s(200), grabReach: 30, scoop: 0, sinkReturn: 2, throw: s(40), toss: s(15) },
  tree: { canopy: { w: 150, h: 110 }, height: 250, fruitRefill: 100 },
  fruit: { size: 16, gravity: s(200) },
  /**
   * Weather (docs/WEATHER.md; defaults): spells of `warn` s warning, `spell` s weather, `calm` s calm, the first warning
   * at `start` s. Pushes in px/s² (storm gusts pulse up to `gust`), `soak` weight as a share of the empty copter (rain soaks
   * at soakRate, dries at `dry`; ice builds at iceRate in flight, sheds landed or under rock), ash burns stamina at ashBurn times the pedalling rate while the pilot pedals, lightning
   * strikes every strikeEvery s of a spell after a strikeWarn s glow, within strikeRadius px, taking `zap` stamina.
   */
  weather: { warn: 3, spell: 12, calm: 15, start: 20, gust: 220, sand: 200, soakMax: 0.2, soakRate: 0.04, dry: 0.05,
    iceRate: 0.025, shedLanded: 0.1, shedShelter: 0.05, ashBurn: 0.75, strikeEvery: 4.5, strikeWarn: 1.8, strikeRadius: 100, zap: 60 },
  /** What only workshop upgrades change (upgrades.ts): crashes a bumper takes per level, leaf parachutes for the fallen per level, seats, the share of side wind felt, the hook line. */
  plates: 0,
  chutes: 0,
  seats: 1,
  windPush: 1,
  hook: { length: 0, reach: 45, maxSpeed: s(20) },
  /** Fruit the pouch holds, full at a level's start; the pilot eats one once stamina is down to `snackAt`. */
  pouch: 0,
  snackAt: 15,
  /** What the gear key uses, if anything: it works for `time` s and is ready again `wait` s after the press. */
  active: null as { id: 'turbo' | 'whistle' | 'horn'; wait: number; time: number } | null,
  /** Lift while a turbo burst lasts, as a share of the usual. */
  turboLift: 1.5,
  /** A level is cleared with at least this many in 100 of its passengers delivered; a failed one ends `failShow` s after it is lost. */
  clearPercent: 85,
  /** Passengers that may be lost on top of what clearPercent allows (a lucky feather). */
  spareLoss: 0,
  failShow: 2.5,
  /** Shares of a full fare for every passenger that earn two and three stones on the results screen. */
  rating: [0.4, 0.7] as const,
  ptero: { w: 150, h: 60, bobAmp: 24, bobRate: 2, knockback: s(90), stamina: 15, knockedOut: 6 },
  /**
   * The caves' spiders (spider.ts): the box that shoves (w x h, hung from the thread's end: the body and the inner legs of
   * the art's 117 px spread), `rest` s at the top and at the bottom of each slide, and `climb` px/s up its thread after a
   * stone or the horn (and back down after, until it meets its round again). A touch shoves like the pterodactyl.
   */
  spider: { w: 64, h: 66, rest: 1.2, climb: 120 },
  /**
   * Baskets (baskets.ts; user, 2026-12-27): 1 or 2 a level, dropped from a pterodactyl rider crossing the background left to right
   * at `carrierSpeed` px/s (a big, heavy animal), the basket shown `lead` s before the drop; the first `first` to `first + spread` s in, a second `gap` to `gap + spread` s
   * later where the level's length (`perFare` s a fare) leaves `second` s from the first, never on the last trip. The basket falls
   * at `fallSpeed` px/s, can be caught from `open` s after the drop (the leaf is open) and lies `lie` s. It is dropped within `reach`
   * px of one pilot (chosen in turn; it waits for one to be near a spot), from about `above` px over where it lands. `odds`: of each content, in 100. Bees shove for
   * `bees` s by up to `beeShove` px/s²; a mushroom swaps left and right for `mixed` s. `nuggets`: what a nugget basket holds.
   */
  basket: { size: 32, first: 12, spread: 6, second: 90, carrierSpeed: 120, lead: 4, fallSpeed: 85, open: 0.5, lie: 15, gap: 25, perFare: 16, reach: { x: 420, y: 240 }, above: 330,
    odds: { nuggets: 33, fruit: 27, cake: 10, drum: 7, feather: 3, bees: 10, mushroom: 10 }, nuggets: [4, 8] as const, bees: 3, beeShove: 420, mixed: 10 },
};

export type Tuning = typeof TUNING;
