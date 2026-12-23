# Water: how it behaves, how levels use it

## The hard rule
**Wherever there is water, there is a way to land on it and pick the passenger up. No water is a death trap.**
Every water body has an open stretch of surface where the whole drawn copter (224 px) fits with 20 px each side, with
clear air above it for the rotor and a flyable way in and out. A passenger knocked off any pad into water can be reached
in time: from that pad, a copter gets onto the surface and the swimmer reaches it within 5 s (the drown limit is 12 s, default; it was 8; the
slack is for a human pilot). `validateLevel` checks this (`rescue` rules in `src/level/validate.ts`); the autopilot test
knocks a passenger off every wet pad and saves them.

## How 2D games make water behave
- **Buoyancy and drag.** Most engines treat water as an area that adds an upward force with depth below a surface line and
  extra damping inside it; above the surface line nothing changes ([Unity Buoyancy Effector 2D](https://docs.unity.com/en-us/engine/current/manual/unity2d/2d-physics/effectors-2d/buoyancy-effector-2d-reference)).
  Hand-made versions need care at the surface, or a body entering fast is launched straight back out
  ([GameDev.tv thread](https://community.gamedev.tv/t/buoyancy-gravity-and-getting-launched-out-of-the-water/234353)). Ours: buoyancy 1.8 g scaled by how deep the copter sits, drag ×5 when fully under, so it bobs and settles about half sunk.
- **Surface and depth must read.** The surface line is the gameplay line, so it must be crisp; translucent water keeps what is
  under it visible, and water must sit *in a pit*, or it reads as "a block of water floating in the air"
  ([SRB2 wiki, water design](https://mail.wiki.srb2.org/wiki/Water_design)).
- **Levels at different heights, sources and drains.** Waterfalls are built as a higher body beside a lower one with a
  falling edge (same SRB2 page); a drain that just ends reads wrong, so players ask to *see* water leave
  ([Timberborn feedback](https://timberborn.featureupvote.com/suggestions/216149/comment/310817)). A basin looks natural
  when the pools upstream share its logic: a chain, not a box ([WaterShapes](https://watershapes.com/basin-burdens/)).
- **Currents** are pushers inside the water area (SRB2). We have none; see proposals.

## How designers use it
- **Why water levels are hated:** air timers that kill progress, slow, unfamiliar controls, poor visibility, water that only
  takes tools away and gives nothing back, and full restarts on failure ([Uli Kusterer](https://uliwitness.github.io/why-underwater-levels-suck-so-often),
  [Mein-MMO](https://mein-mmo.de/en/water-levels-in-games-are-the-final-boss-that-many-gamers-fear,1243508)). The fixes: keep
  the player's normal tools working, give a refill, make failure cheap, use water in short stretches tied to the core loop.
- **Safety net or hazard.** The same pit is a death or a soft landing depending on its rules; Mario's non-swim water is just a pit
  ([Mario Wiki: Pit](https://www.mariowiki.com/Pit)). Framing matters: a stepping stone out of cold water reads as *safe*
  ([GameDev.net, difficulty in dexterity platformers](https://www.gamedev.net/articles/game-design/game-design-and-theory/difficulty-in-dexterity-based-platform-games-r2055/)).
- **Control over water** is what players praise in water dungeons: drain or flood it themselves, never backtrack because the
  level is wrong ([Zelda Universe](https://zeldauniverse.net/features/why-we-hate-the-water-temple-and-every-other-aquatic-dungeon/)).
- **Teaching order:** meet water where failing is free, then where it costs, then under time pressure (the level-design skill's
  introduce, develop, twist, test loop).

## What water does in a pedal-copter taxi game (mechanics only)
Water is the only place to rest *off* a pad, and the only place a careless landing turns into a rescue: a knocked-off
passenger treads water and swims to a copter that floats down beside them. It turns a mistake into a short, tense recovery
with half the fare instead of a loss. The fun is the gamble: land fast near a waiting passenger over water, or approach slowly.

## Rules for our levels
1. **Always rescuable** (the hard rule above): ≥ 264 px of open surface (224 drawn + 2×20), 140 px of air above it, reachable.
2. **5-second rescue:** fly time from the pad (path length / 200 px/s + 1 s to lift off and settle) plus swim time
   (gap beyond the 95 px boarding reach, at 40 px/s) ≤ 5 s. In practice: open surface within ~250 px of the fall point.
3. **Water sits in a basin:** stepped beds (each step ≥ 100 px deep, so the copter floats everywhere), shores that step up
   in terraces, and a reason to be there: a lake running off a level edge, a spring in a cave, an overflow notch to a lower pool.
4. **One water idea per level,** said in one sentence; neighbours differ; a few levels are nearly dry for contrast.
5. **Water by exposed pads, on the side a careless copter knocks people to** (away from the approach), so the risk is real
   and the rescue is right there.
6. **Floating is the off-pad rest:** 5 stamina/s (a full bar in 20 s, against 4 s on a pad). Put a pool halfway along a heavy
   passenger's long leg (heavy climb 307 px/s, 8 stamina/s pedalling) so resting is a choice, not a requirement.
7. **Half fare on rescue** makes careful landings worth more than speed; fare lists should tempt speed: two passengers
   waiting while a third pad sits over water.
8. **Teach in order:** float and rest (no passengers at risk), then a pad beside water with a wide rescue lake, then narrow
   approaches, then wind or a pterodactyl near water.
9. **Never a slab of water on flat ground:** list a basin's widest (surface) rect first, then the deeper nested rects;
   the game treats the first rect containing a swimmer as their water body.
10. **Rising water** (in progress, `riseTo`, `riseSpeed`, `riseDelay`) keeps every rule at every height: check the lowest,
    middle and highest level, and leave a copter's full clearance above `riseTo`.

## Proposals (need code; levels work without them)
- **Decorative falling water** (no buoyancy) for waterfalls and overflow notches: a `decor` flag on water rects that the
  physics skips and the painter draws as a fall. About half a day.
- **Currents** (a push inside water): reuse wind areas limited to water. About half a day with tests.
- **Lava** for the volcano: a water rect with `hazard: lava`, no float, crash on touch, passengers never knocked into it
  (pads over lava need a rescue rule of their own). About a day. Until then the volcano uses hot springs (water) and vents (updrafts).
