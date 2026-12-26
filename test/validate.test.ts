import { describe, expect, it } from 'vitest';
import { testLevel } from '../src/core/level';
import { courseProblems, hangSpot, knockedLanding, minPad, rescueSeconds, treeProblems, validateLevel, waterBodyAt } from '../src/level/validate';
import { T } from './helpers';

const problems = (over: Parameters<typeof testLevel>[0] = {}) => validateLevel(testLevel(over), T);

describe('level rules', () => {
  it('the test level passes', () => expect(problems()).toEqual([]));
  it('a level smaller than a screen is refused', () => expect(problems({ width: 800 }).join()).toContain('smaller than one screen'));
  it('a level bigger than six screens is refused', () => expect(problems({ width: 960 * 7, height: 540 }).join()).toContain('screens big'));
  it('the narrowest pad fits the whole drawn copter beside the waiting passenger with 80 px to spare (360 for the v5 copter)', () => {
    expect(minPad(T)).toBe(360);
    expect(minPad({ ...T, copter: { ...T.copter, drawn: 200 } })).toBe(330);
    expect(problems({ caves: [{ n: 1, x: 100, w: 340, floor: 900 }, { n: 2, x: 1500, w: 360, floor: 900 }] }).join()).toContain('cave 1: pad is 340 wide, needs 360');
  });
  it('pads must fit a copter with room to spare', () => expect(problems({ caves: [{ n: 1, x: 100, w: 140, floor: 900 }, { n: 2, x: 1600, w: 200, floor: 900 }] }).join()).toContain('cave 1: pad is 140 wide'));
  it('the pterodactyl never reaches a copter parked anywhere on a pad (it kept shoving a parked copter off)', () => {
    const over = (y: number) => problems({ ptero: { points: [{ x: 300, y }, { x: 1700, y }], speed: 300 } }).join();
    expect(over(820)).toContain('cave 1: the pterodactyl passes within');
    expect(over(700)).not.toContain('pterodactyl');
  });
  it('a pad must sit on rock', () => expect(problems({ caves: [{ n: 1, x: 100, w: 200, floor: 700 }, { n: 2, x: 1600, w: 200, floor: 900 }] }).join()).toContain('cave 1: pad does not sit on one rock'));
  it('caves are numbered 1..n', () => expect(problems({ caves: [{ n: 1, x: 100, w: 200, floor: 900 }, { n: 3, x: 1600, w: 200, floor: 900 }] }).join()).toContain('numbered'));
  it('a pad under a low ceiling has no headroom', () => {
    const solids = [...testLevel().solids, { x: 0, y: 780, w: 400, h: 40 }];
    expect(problems({ solids }).join()).toContain('cave 1: not enough headroom');
  });
  it('a cave sealed off by rock cannot be reached', () => {
    const solids = [...testLevel().solids, { x: 400, y: 0, w: 40, h: 900 }];
    expect(problems({ solids }).join()).toContain('cave 1: a copter cannot fly there');
  });
  it('a gap narrower than a copter plus flying room blocks the way', () => {
    const gap = T.copter.h + 20, solids = [...testLevel().solids, { x: 400, y: 0, w: 40, h: 900 - gap - 300 }, { x: 400, y: 900 - 300, w: 40, h: 300 }];
    expect(problems({ solids }).join()).toContain('cave 1: a copter cannot fly there');
  });
  it('water must be deep enough to float in', () => expect(problems({ water: [{ x: 400, y: 860, w: 200, h: 40 }] }).join()).toContain('shallower'));
  it('rock thinner than the collision step is refused', () => expect(problems({ solids: [...testLevel().solids, { x: 900, y: 300, w: 10, h: 100 }] }).join()).toContain('thinner'));
  it('every fare goes between real caves', () => expect(problems({ fares: [{ from: 1, to: 5, weight: 'normal' }] }).join()).toContain('no cave 5'));
  it('one pacing beat per fare', () => expect(problems({ beats: [] }).join()).toContain('0 beats for 1 fares'));
  it('the first fare teaches', () => expect(problems({ beats: [0.8] }).join()).toContain('should teach'));
  it('no more than two hard fares in a row', () => {
    const fares = Array.from({ length: 4 }, (_, i) => ({ from: 1 + (i % 2), to: 2 - (i % 2), weight: 'normal' as const }));
    expect(problems({ fares, beats: [0.2, 0.8, 0.8, 0.8] }).join()).toContain('fare 4 makes 3 hard fares in a row');
  });
  it('a sideways wind must start at the level edge it blows from (the dino lies there)', () => {
    expect(problems({ wind: [{ area: { x: 400, y: 0, w: 600, h: 500 }, ax: 300, ay: 0 }] }).join()).toContain('must start at the level edge it blows from (left)');
    expect(problems({ wind: [{ area: { x: 400, y: 0, w: 600, h: 500 }, ax: -300, ay: 0 }] }).join()).toContain('(right)');
    expect(problems({ wind: [{ area: { x: 0, y: 0, w: 600, h: 500 }, ax: 300, ay: 0 }] })).toEqual([]);
    expect(problems({ wind: [{ area: { x: 1400, y: 0, w: 600, h: 500 }, ax: -300, ay: 0 }] })).toEqual([]);
    expect(problems({ wind: [{ area: { x: 400, y: 0, w: 200, h: 500 }, ax: 0, ay: -700 }] })).toEqual([]); // updrafts go anywhere
  });
  it('the stone stands on rock', () => expect(problems({ stone: { x: 500, y: 500 } }).join()).toContain('stone does not stand on rock'));
});

// user, 2026-12-24: "make sure the tree is accessible enough and not right below the platform"; coordinator's play test of 07:
// a ledge 30 px over the canopy made every throw pass under the leaves, and a passenger waiting by the trunk was stunned.
describe('stone and tree rules', () => {
  const tree = { x: 900, y: 900 }, stone = { x: 700, y: 900 }, ground = testLevel().solids;
  const trees = (over: Parameters<typeof testLevel>[0] = {}) => treeProblems(testLevel({ tree, stone, ...over }), T);
  it('a tree in the open with its stone nearby passes', () => expect(trees()).toEqual([]));
  it('the two come together', () => {
    expect(trees({ stone: null }).join()).toContain('needs a stone');
    expect(trees({ tree: null }).join()).toContain('a stone without a tree');
  });
  it('no rock over the canopy unless 400 px above it, the canopy widened by a copter on one side', () => {
    // the canopy spans x 825..975, its top is at y 650
    expect(trees({ solids: [...ground, { x: 800, y: 500, w: 400, h: 40 }] }).join()).toContain('rock above or beside it');
    expect(trees({ solids: [...ground, { x: 800, y: 200, w: 400, h: 40 }] })).toEqual([]);
    expect(trees({ solids: [...ground, { x: 1000, y: 500, w: 400, h: 40 }] })).toEqual([]); // thrown from the left
    expect(trees({ solids: [...ground, { x: 1000, y: 500, w: 400, h: 40 }, { x: 400, y: 500, w: 400, h: 40 }] }).join()).toContain('rock above or beside it'); // and no room on the left
  });
  // user, 2026-12-24: picked three tree spots under rock themselves; those levels say so, and must leave room to hang the stone
  describe('a tree under rock on purpose (treeUnderRock)', () => {
    const roof = (y: number) => [...ground, { x: 700, y, w: 500, h: 40 }]; // over the canopy (825..975, top 650) and both its sides
    it('still fails without the mark', () => expect(trees({ solids: roof(440) }).join()).toContain('rock above or beside it'));
    it('passes when a copter fits over the canopy with the stone hanging in it, reachable from a pad', () => {
      expect(trees({ solids: roof(440), treeUnderRock: true })).toEqual([]);
      expect(hangSpot(testLevel({ tree, stone, solids: roof(440), treeUnderRock: true }), T)).toMatchObject({ x: 900 });
    });
    it('fails when the rock is too low for that, by the copter\'s height and a margin', () => {
      expect(trees({ solids: roof(560), treeUnderRock: true }).join()).toContain('rock above or beside it');
      expect(hangSpot(testLevel({ tree, stone, solids: roof(560), treeUnderRock: true }), T)).toBeUndefined();
    });
    it('in the open the stone is let go just inside the top of the leaves, over the trunk', () =>
      expect(hangSpot(testLevel({ tree, stone }), T)).toEqual({ x: 900, y: 650 + 10 - T.copter.h / 2 - T.stone.rope - T.stone.h / 2 }));
  });
  it('no rock right beside the trunk either', () => expect(trees({ solids: [...ground, { x: 980, y: 700, w: 40, h: 200 }] }).join()).toContain('rock above or beside it'));
  it('the sky over the map top is air', () => expect(trees({ tree: { x: 900, y: 600 }, stone: { x: 700, y: 600 }, solids: [...ground, { x: 500, y: 600, w: 600, h: 40 }] })).toEqual([]));
  it('the fruit lands on rock, not in water or over a crack', () => {
    expect(trees({ water: [{ x: 910, y: 880, w: 200, h: 20 }] }).join()).toContain('water over it or where the fruit lands');
    expect(trees({ solids: [{ x: 0, y: 900, w: 910, h: 100 }, { x: 930, y: 900, w: 1070, h: 100 }] }).join()).toContain('need rock under them');
  });
  it('a waiting passenger stands clear of the throwing line', () => {
    expect(trees({ tree: { x: 600, y: 900 }, stone: { x: 800, y: 900 } }).join()).toContain("pad 1's waiting passenger stands");
    expect(trees({ tree: { x: 760, y: 900 }, stone: { x: 900, y: 900 } })).toEqual([]);
  });
  // play test (Cistern): the stone lay by a pad's waiting spot, so landing beside it knocked the passenger off the ledge
  it('a copter landing beside the stone touches no waiting passenger', () => {
    expect(trees({ stone: { x: 560, y: 900 } }).join()).toContain("pad 1's waiting passenger");
    expect(trees({ stone: { x: 700, y: 900 } })).toEqual([]);
    // the near side counts even where the ground under it is two rock rects
    expect(trees({ stone: { x: 560, y: 900 }, solids: [{ x: 0, y: 900, w: 520, h: 100 }, { x: 520, y: 900, w: 1480, h: 100 }] }).join()).toContain("pad 1's waiting passenger");
  });
  it('the tree and the stone stay off the pads', () => {
    expect(trees({ tree: { x: 1500, y: 900 } }).join()).toContain('stands on pad 2');
    expect(trees({ stone: { x: 300, y: 900 } }).join()).toContain('lies on pad 1');
  });
  it('the stone lies where a copter lands beside it', () => expect(trees({ solids: [...ground, { x: 560, y: 800, w: 120, h: 100 }, { x: 720, y: 800, w: 120, h: 100 }] }).join()).toContain('no room to land beside it'));
  it('the stone is a short flight from the tree', () => expect(trees({ width: 4000, solids: [{ x: 0, y: 900, w: 4000, h: 100 }], stone: { x: 2500, y: 900 } }).join()).toContain('px from the tree, at most'));
  it('the tree is a short detour from a pad', () => {
    const far = { width: 4000, solids: [{ x: 0, y: 900, w: 4000, h: 100 }], caves: [{ n: 1, x: 100, w: 360, floor: 900 }, { n: 2, x: 460, w: 360, floor: 900 }] };
    expect(trees({ ...far, tree: { x: 3000, y: 900 }, stone: { x: 2800, y: 900 } }).join()).toContain('from the nearest pad, the detour is at most');
  });
  it('with rising water, the fruit and the stone stay dry for a good part of the level', () => {
    const flood = (delay: number) => trees({ water: [{ x: 0, y: 990, w: 2000, h: 10, rise: { to: 860, speed: 10, delay } }] }).join();
    expect(flood(10)).toContain('goes under the rising water');
    expect(flood(100)).not.toContain('rising water');
  });
});

describe('water rescue rule (wherever there is water there is a way to land on it)', () => {
  // floor with a pool cut into it; cave 1 stands right at the pool's left shore, so a knocked passenger falls in
  const pool = (over: Parameters<typeof testLevel>[0] = {}) => testLevel({
    solids: [{ x: 0, y: 900, w: 800, h: 100 }, { x: 1300, y: 900, w: 700, h: 100 }],
    water: [{ x: 800, y: 900, w: 500, h: 100 }],
    caves: [{ n: 1, x: 420, w: 360, floor: 900 }, { n: 2, x: 1560, w: 360, floor: 900 }],
    start: { x: 200, y: 849 }, ...over,
  });
  const rescueProblems = (lv: ReturnType<typeof testLevel>) => validateLevel(lv, T).filter(p => /water|rescue/.test(p));
  it('a pool with open surface beside the pad passes, and its rescue takes under 5 s', () => {
    const lv = pool();
    expect(validateLevel(lv, T)).toEqual([]);
    const land = knockedLanding(lv, T, lv.caves[0]!, 1);
    expect(land.water).toBe(true);
    expect(rescueSeconds(lv, T, { x: 600, y: 850 }, land.x, land.y)).toBeLessThan(5);
  });
  it('water narrower than the drawn copter plus margins is refused', () => {
    const lv = pool({ solids: [{ x: 0, y: 900, w: 800, h: 100 }, { x: 1000, y: 900, w: 1000, h: 100 }], water: [{ x: 800, y: 900, w: 200, h: 100 }] });
    expect(rescueProblems(lv).join()).toContain('water at 800,900: no reachable open surface 264 px wide');
  });
  it('water under a low ceiling is refused', () => {
    const lv = pool({ solids: [...pool().solids, { x: 780, y: 800, w: 540, h: 40 }] });
    expect(rescueProblems(lv).join()).toContain('no reachable open surface');
  });
  it('water sealed off from the flyable air is refused', () => {
    const lv = pool({
      caves: [{ n: 1, x: 100, w: 360, floor: 900 }, { n: 2, x: 1560, w: 360, floor: 900 }],
      solids: [...pool().solids, { x: 760, y: 560, w: 580, h: 40 }, { x: 760, y: 600, w: 40, h: 300 }, { x: 1300, y: 600, w: 40, h: 300 }],
    });
    expect(rescueProblems(lv).join()).toContain('no reachable open surface');
  });
  it('a swimmer too far from any open surface is refused', () => {
    const lv = pool({
      solids: [{ x: 0, y: 900, w: 800, h: 100 }, { x: 800, y: 820, w: 600, h: 20 }, { x: 1400, y: 500, w: 600, h: 40 }],
      water: [{ x: 800, y: 900, w: 1200, h: 100 }],
      caves: [{ n: 1, x: 420, w: 360, floor: 900 }, { n: 2, x: 1560, w: 360, floor: 500 }],
    });
    expect(rescueProblems(lv).join()).toMatch(/cave 1: a passenger knocked right into water at \d+ needs [\d.]+ s rescue/);
  });
});

describe('water is held by rock (never a wall of water beside open air)', () => {
  const held = (water: { x: number; y: number; w: number; h: number }[], solids = [{ x: 0, y: 900, w: 800, h: 100 }, { x: 1300, y: 900, w: 700, h: 100 }]) =>
    validateLevel(testLevel({ solids, water, caves: [{ n: 1, x: 100, w: 360, floor: 900 }, { n: 2, x: 1560, w: 360, floor: 900 }], start: { x: 200, y: 849 } }), T)
      .filter(p => p.includes('not held'));
  it('a pool cut into the floor, its bed the level bottom, is held', () => expect(held([{ x: 800, y: 900, w: 500, h: 100 }])).toEqual([]));
  it('a lake running off the level edge is held by the edge', () =>
    expect(held([{ x: 1300, y: 900, w: 700, h: 100 }], [{ x: 0, y: 900, w: 1300, h: 100 }])).toEqual([]));
  it('nested steps of one basin hold each other', () =>
    expect(held([{ x: 800, y: 900, w: 500, h: 60 }, { x: 900, y: 900, w: 300, h: 100 }], [...testLevel().solids.slice(0, 0), { x: 0, y: 900, w: 800, h: 100 }, { x: 1300, y: 900, w: 700, h: 100 }, { x: 800, y: 960, w: 100, h: 40 }, { x: 1200, y: 960, w: 100, h: 40 }])).toEqual([]));
  it('water whose surface stands above its bank is refused', () =>
    expect(held([{ x: 800, y: 800, w: 500, h: 200 }]).join()).toContain('water at 800,800 is not held by rock: open left side'));
  it('water over a gap in its bed is refused', () =>
    expect(held([{ x: 800, y: 700, w: 500, h: 100 }], [{ x: 0, y: 700, w: 800, h: 300 }, { x: 1300, y: 700, w: 700, h: 300 }]).join()).toContain('open bed'));
  it('stacked pools: the water body is the one whose surface the swimmer is at, as the game picks it', () => {
    const upper = { x: 800, y: 500, w: 400, h: 120 }, lower = { x: 600, y: 900, w: 800, h: 100 };
    const lv = testLevel({ water: [upper, lower], solids: [{ x: 0, y: 900, w: 600, h: 100 }, { x: 1400, y: 900, w: 600, h: 100 }, { x: 760, y: 500, w: 40, h: 160 }, { x: 1200, y: 500, w: 40, h: 160 }, { x: 760, y: 620, w: 480, h: 40 }] });
    expect(waterBodyAt(lv, 1000, 500)).toBe(upper);
    expect(waterBodyAt(lv, 1000, 900)).toBe(lower);
    expect(waterBodyAt(lv, 700, 500)).toBeUndefined();
  });
});


describe('race course rules', () => {
  // 3000 x 600, floor at 540 (200 px under the ledge, so the start has a roomy line), pads at both ends, three gates, start spots at one x on the pad and a ledge above
  const course = (over: Parameters<typeof testLevel>[0] = {}) => testLevel({
    width: 3000, height: 600, solids: [{ x: 0, y: 540, w: 3000, h: 60 }, { x: 0, y: 300, w: 400, h: 40 }],
    caves: [{ n: 1, x: 20, w: 380, floor: 540 }, { n: 2, x: 2600, w: 380, floor: 540 }], fares: [], beats: [], start: { x: 200, y: 490 },
    race: { laps: 2, starts: [{ x: 200, y: 490 }, { x: 200, y: 250 }], gates: [500, 1500, 2500].map(x => ({ x, y: 100, w: 40, h: 440 })) }, ...over });
  const issues = (over: Parameters<typeof testLevel>[0] = {}) => courseProblems(course(over), T).join();
  it('the test course passes', () => expect(issues()).toBe(''));
  it('a crash respawn at a gate centre must be clear of rock', () =>
    expect(issues({ solids: [...course().solids, { x: 1460, y: 280, w: 120, h: 40 }] })).toContain('gate 2: a copter respawned at its centre'));
  it('every gate must be reachable from the one before', () =>
    expect(issues({ solids: [...course().solids, { x: 1000, y: 0, w: 60, h: 540 }] })).toContain('gate 2: cannot be reached from gate 1'));
  it('a course needs two gates or more', () => {
    const gates = (n: number) => issues({ race: { ...course().race!, gates: course().race!.gates.slice(0, n) } });
    expect(gates(1)).toContain('needs at least two gates'); expect(gates(2)).toBe('');
  });
  it('both start spots at one x, each standing on rock', () => {
    expect(issues({ race: { ...course().race!, starts: [{ x: 200, y: 490 }, { x: 330, y: 250 }] } })).toContain('starts: not fair');
    expect(issues({ race: { ...course().race!, starts: [{ x: 200, y: 490 }, { x: 200, y: 200 }] } })).toContain('start 2: not standing on rock');
  });
  it('each screen has room for two copters to pass', () => {
    const wall = [900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000].map(x => ({ x, y: 0, w: 20, h: 300 })), low = { x: 900, y: 440, w: 1200, h: 100 };
    expect(issues({ solids: [...course().solids, ...wall, low], race: { ...course().race!, gates: [500, 2500].map(x => ({ x, y: 100, w: 40, h: 440 })) } })).toContain('no room for two copters to pass');
  });
  // a racer stuck for a minute at Tallgrass Run's gate 8 (the old zig-zag)
  it('every leg has a line with 160 px of room, counting rock that overlaps sideways', () => {
    // a hanging rock to 300 and an island at 420, only 100 apart sideways: 120 px up and down, a 20 px window for the centre
    const zig = [{ x: 1700, y: 0, w: 100, h: 300 }, { x: 1900, y: 420, w: 220, h: 40 }, { x: 1860, y: 460, w: 300, h: 80 }, { x: 2185, y: 0, w: 50, h: 320 }];
    expect(issues({ solids: [...course().solids, ...zig] })).toContain('gate 3: no line with 160 px of room from gate 2');
    // opened as in the fix: the west rock shorter, the east one gone
    expect(issues({ solids: [...course().solids, ...zig.filter(r => r.x !== 2185).map(r => (r.x === 1700 ? { ...r, h: 220 } : r))] })).not.toContain('gate 3: no line');
  });
  it('no pocket: wherever a copter fits, a line with room is near', () => {
    const room = [{ x: 940, y: 0, w: 60, h: 340 }, { x: 1300, y: 0, w: 60, h: 340 }, { x: 1000, y: 300, w: 300, h: 40 }];
    expect(issues({ solids: [...course().solids, ...room] })).toMatch(/pocket at 1\d\d\d,/);
    expect(issues({ solids: [...course().solids, ...room.slice(0, 2)] })).not.toContain('pocket');
  });
});
