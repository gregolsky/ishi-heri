import type { Copter } from '../core/copter';
import type { GameEvent } from '../core/events';
import type { World } from '../core/world';
import type { View } from './camera';
import { enterView, pairPanels, pinned } from './debugRender';
import { DecorLayer, toCanvas } from './decorLayer';
import { axolotlReach, drawLife, lifeAt, type Critter, type Reach } from './caveLife';
import { edgesOf } from './terrain/rockEdge';
import { fruitShroom } from './decorArt';
import { bodyPose, drawGear, drawLeaf, drawUse, HOOK_HANG, LAMP_HOOK, onBody } from './gearArt';
import { bubbleSize, drawBubble, drawText, LETTERS, textWidth, type Box, type Content, type Pic } from './bubble';
import { placeBubbles } from './bubblePlace';
import { Ghosts } from './ghost';
import { artSize, BADGES, drawArt, GLYPHS, type Art } from './glyphs';
import { bubbleOf, copterLayers, type Thought, hopPath, nearest, newLook, passengerPose, pilotSprite, poseOf, riderAnim, stepLook, type CopterLook, type CopterPose } from './look';
import { clothOf, drawFlag, Flags, redToBlue, repainted, woodToGold, type Flag } from './pilotMarks';
import { toRoman } from './roman';
import { ACTOR_LAYERS, spiderClip, breath, GLIDE_AFTER, groundLip, treeSprite, breathMouths, dinoSpot, facesLeft, hangingFruit, pteroKind } from './worldLook';
import { canopy, fruitAt } from '../core/stone';
import { ridersOf } from '../core/passengers';
import { pteroAt } from '../core/ptero';
import { spiderBox, spidersNow } from '../core/spider';
import { boxAt, grow, overlaps } from '../core/geom';
import { tuningOf } from '../core/upgrades';
import { animLength, animOver, drawFrame, drawPlanted, frameAt, frameNo, playBetween, type CopterView, type Frame, type Pt, type Sprite, type SpriteSet } from './sprites';
/** Breaths before each peek (see playBetween). */
const PEEK_AFTER = 3;

/** Composite canvas for one copter, with the copter's anchor (the ground point under the mast) at (AX, AY). */
const CW = 280, CH = 200, AX = 140, AY = 180;
/** A "!!" flashes: on for this share of each `FLASH` s (steady with prefers-reduced-motion). */
const FLASH = 0.5, FLASH_ON = 0.65;
/** A pilot's cloud's key among the passengers' (their ids are small). */
const PILOT_KEY = 1e6;
/** Below this size of the view the stop numbers cut into the signs get too small to read, and are drawn again at screen size. */
const SIGNS = 0.8;
/** A standing passenger's body above their feet, roughly (px), for the baskets' clouds to keep off. */
export const BODY = { w: 40, h: 84 };
/** A pilot's flag flies from the top of the mast, this far above the ground under it. */
const FLAG_UP = 166;

/** A rider's head top from the copter's anchor: the k-th rider squeezed in 22 px behind the first and 6 px higher (as compose draws them). */
export function riderHead(cop: Sprite, rider: Sprite, view: string, flip: boolean, k: number): Pt {
  const v = cop.views![view] ?? cop.views!.p0!, [sx, sy] = v.seats.rear, seated = rider.anims.seated!.frames[0]!;
  const x = sx - 22 * k;
  return [flip ? -x : x, (v.riders === 'front' ? sy - seated.h : sy - seated.ay) - 6 * k];
}
/** Where a copter sprite's lantern hangs in `view` (the pitch views tilt, the turn views yaw it), from the anchor, mirrored as the copter is. */
export function lampHook(name: string, cop: Sprite, view: string, flip: boolean): Pt {
  const v = cop.views?.[view] ? view : 'p0', p = onBody(bodyPose(v, cop.views?.[v]), ...(LAMP_HOOK[name] ?? LAMP_HOOK['copter-v5']!));
  return [Math.round(flip ? -p.x : p.x), Math.round(p.y)];
}
/** The copter's cabin up to the rotor, from its anchor: riders, pilot, mast and blades, which the clouds keep clear of. */
export function copterBox(cop: Sprite, view: string, flip: boolean): Box {
  const name = cop.anims[`body:${view}`] ? view : 'p0', b = cop.anims[`body:${name}`]!.frames[0]!, r = cop.anims[`rotor:${name}`]?.frames[0];
  const top = Math.min(-b.ay, r ? -r.ay : 0), x0 = Math.min(-b.ax, r ? -r.ax : 0), x1 = Math.max(b.w - b.ax, r ? r.w - r.ax : 0);
  return { x: flip ? -x1 : x0, y: top, w: x1 - x0, h: b.h - b.ay - top };
}

/** What a thought cloud holds, at `t`: the stop number and its badge, or a symbol; a flashing one off on its off beats. */
export function contentOf(th: Pick<Thought, 'text' | 'glyph' | 'badge' | 'flash'>, t: number, still: boolean, small = false): Content {
  const pic = (a: Art, on = true) => ({ ...artSize(a), draw: (g: CanvasRenderingContext2D, x: number, y: number) => { if (on) drawArt(g, a, x, y, still ? 0 : t); } });
  const on = !th.flash || still || (t % FLASH) / FLASH < FLASH_ON;
  return { ...(th.text !== undefined ? { text: th.text } : {}), ...(th.glyph ? { pic: pic(GLYPHS[th.glyph], on) } : {}), ...(th.badge ? { badge: pic(BADGES[th.badge]) } : {}), small };
}

/** A cave's number board, painted once: letter by letter it is hundreds of fills. As the baked one (tools/terrain/surface.mjs). */
function signBoard(text: string): HTMLCanvasElement {
  const c = document.createElement('canvas'), wide = textWidth(text) + 12, high = LETTERS.I!.length + 8;
  c.width = wide + 4; c.height = high + 2;
  const g = c.getContext('2d')!;
  g.fillStyle = '#241a1c'; g.fillRect(0, 0, wide + 4, high + 2);
  g.fillStyle = '#d6c8b2'; g.fillRect(2, 2, wide, high);
  g.fillStyle = '#b4a69e'; g.fillRect(2, high - 1, wide, 3);
  drawText(g, text, 8, 6);
  return c;
}

/**
 * Characters and copters as sprites, drawn over the world backdrop on the same Canvas2D for now
 * (the backdrop can move to its own WebGL canvas underneath without touching this).
 */
export class SpriteRenderer {
  private looks = new Map<number, CopterLook>();
  private canvases = new Map<number, HTMLCanvasElement>();
  /** Fruit shaken loose this level, to empty the tree's hang points. */
  private fallen = 0;
  private world: World | null = null;
  private decor = new DecorLayer();
  /** The roosts of bats woken since the last call. */
  takeWoken() { return this.decor.bats.takeWoken(); }
  /** The caves' fruit tree (decorArt.ts fruitShroom), drawn once. */
  private shroom: HTMLCanvasElement | null = null;
  private ghosts = new Ghosts();
  /** When each spider (by its index) last touched a copter, game time. */
  private startled = new Map<number, number>();
  /** Two pilots on this computer: each with a numbered flag, the second one's reds made blue. */
  marked = false;
  /** Are the pilots' panels at the top of the screen, for the flags to keep clear of? */
  panels = true;
  /** The ids of the pilots whose copter is golden. */
  gold: ReadonlySet<number> = new Set();
  /** The sheets by paint: blue is 1, gold 2, both 3. */
  private paints: (SpriteSet | undefined)[] = [];
  private view: View = { x: 0, y: 0, w: 0, h: 0 };

  constructor(private s: SpriteSet) { this.decor.sprites = s; }

  get set() { return this.s; }
  private sprite(id: string): Sprite { return this.s.m.sprites[id]!; }

  /** Advances the looks by `dt` seconds of game time, with every event those ticks raised. */
  update(w: World, events: readonly GameEvent[], dt: number) {
    if (w !== this.world) { this.world = w; this.fallen = 0; this.startled.clear(); } // a new world, also when the same level starts again
    // a touch: the spider whose box the shoved copter is at (a pterodactyl's touch finds none)
    for (const e of events) if (e.type === 'pteroHit') {
      const c = w.copters.find(k => k.id === e.copter), box = c && grow(boxAt(c, w.T.copter.w, w.T.copter.h), 24);
      spidersNow(w).forEach((p, i) => { if (box && overlaps(box, spiderBox(p.x, p.y, w.T))) this.startled.set(i, w.t); });
    }
    for (const c of w.copters) this.looks.set(c.id, stepLook(this.looks.get(c.id) ?? newLook(), c, events, dt, w.T));
    this.decor.update(w, dt);
    this.ghosts.update(w, events, dt);
    this.fallen += events.filter(e => e.type === 'fruitFell').length;
  }

  /**
   * `hud`: what is drawn over the picture (screen px), which the bubbles keep clear of. `over`: where clouds, marks and flags
   * go, at screen size whatever the view's: a canvas of its own when the view is shown smaller. `later`: the clouds are left
   * for drawThoughts (the caves draw their dark in between).
   */
  draw(g: CanvasRenderingContext2D, w: World, view: View, hud: readonly Box[] = [], over = g, later = false) {
    g.imageSmoothingEnabled = (view.s ?? 1) < 1;
    this.view = view;
    enterView(g, view);
    for (const layer of ACTOR_LAYERS) switch (layer) {
      case 'back': this.decor.draw(g, w, view, false); this.drawLife(g, w, view, false); this.drawBack(g, w); this.drawSigns(g, w); break;
      case 'passengers': this.drawPassengers(g, w); break;
      case 'stone': this.drawStone(g, w); break;
      case 'fruit': if (w.fruit) { const a = this.sprite('fruit').anims.still!; drawFrame(g, this.s, a, a.frames[0]!, w.fruit.x, w.fruit.y); } break;
      case 'copters': for (const c of w.copters) if (c.dead <= 0) this.drawCopter(g, w, c); break;
      case 'hops': this.drawPassengers(g, w, true); break;
      case 'spiders': this.drawSpiders(g, w, false); break;
      case 'ptero': if (w.level.ptero && w.ptero && w.ptero.out <= 0) {
        const p = pteroAt(w.level.ptero, w.t, w.T), bird = this.sprite(pteroKind(w.level.name)), { anim, frame } = playBetween(bird.anims.fly!, GLIDE_AFTER, bird.anims.glide, w.t);
        drawFrame(g, this.s, anim, frame, p.x, p.y, facesLeft(p.dir));
      }
    }
    this.decor.draw(g, w, view, true);
    this.ghosts.draw(g, this.s, view);
    g.restore();
    if (!later) this.drawThoughts(w, view, hud, over);
  }

  /**
   * The spiders: each its thread from the rock down to its body, then the body; `eyes`: only their glowing eyes, drawn
   * again over the caves' dark (the same pixels as in the body's frame, so in the light nothing changes).
   */
  drawSpiders(g: CanvasRenderingContext2D, w: World, eyes: boolean) {
    const body = this.s.m.sprites.spider, look = this.s.m.sprites[eyes ? 'spider-eyes' : 'spider'];
    const th = body?.thread;
    if (!th || !look) return;
    const startle = animLength(body.anims.startled!);
    spidersNow(w).forEach((p, i) => {
      const clip = spiderClip(p, w.t - (this.startled.get(i) ?? -99), startle), a = look.anims[clip]!;
      const at = clip === 'startled' ? w.t - this.startled.get(i)! : w.t + i * 0.37; // each its own step
      if (!eyes) { g.globalAlpha = th.alpha; g.fillStyle = th.color; g.fillRect(Math.round(p.x), w.level.spiders![i]!.top, th.width, Math.round(p.y) - w.level.spiders![i]!.top); g.globalAlpha = 1; }
      drawFrame(g, this.s, a, frameAt(a, at), p.x, p.y);
    });
  }

  /** The spiders' eyes and the small creatures' glow over the caves' dark, in the world's view. */
  drawSpiderEyes(g: CanvasRenderingContext2D, w: World, view: View) {
    if (w.level.biome !== 'caves') return;
    enterView(g, view); g.imageSmoothingEnabled = (view.s ?? 1) < 1;
    if (w.level.spiders?.length) this.drawSpiders(g, w, true);
    this.drawLife(g, w, view, true);
    g.restore();
  }

  /** The caves' small creatures (caveLife.ts), worked out once a frame; `glow`: only their glowing pixels. */
  private drawLife(g: CanvasRenderingContext2D, w: World, view: View, glow: boolean) {
    if (w.level.biome !== 'caves') return;
    if (this.life.w !== w || this.life.t !== w.t) this.life = { w, t: w.t, cs: lifeAt(w.level, w.t, w.copters.filter(c => c.dead <= 0), this.still, this.axo ??= axolotlReach(this.s), edgesOf(w.level)) };
    drawLife(g, this.s, this.life.cs, view, glow);
  }
  private life: { w: World | null; t: number; cs: Critter[] } = { w: null, t: -1, cs: [] };
  private axo: Reach | undefined;

  /** The thought clouds, marks and flags, over everything (foreground plants included), at screen size. */
  drawThoughts(w: World, view: View, hud: readonly Box[], over: CanvasRenderingContext2D) {
    const z = view.z ?? 1;
    enterView(over, { ...view, x: view.x * z, y: view.y * z });
    if (this.marked) this.placeFlags(w, view);
    if (this.thoughts) this.drawBubbles(over, w, view, hud); // over everything, foreground plants included
    over.restore();
  }

  /** Do passengers think of their stops? Not behind the title menu. */
  thoughts = true;
  /** More clouds over the copters, placed with the rest (the baskets' prize and swap sign, basketArt.ts); `kind` 0 or 1 keeps their keys apart. */
  more: (w: World) => readonly { kind: number; copter: number; pic: Pic }[] = () => [];
  /** Which passengers show their cloud (the ending's crowd: the cheering ones); null: all. */
  thinks: ((p: World['passengers'][number]) => boolean) | null = null;
  /** Where the clouds are on the screen, as last drawn. */
  clouds: Box[] = [];
  /** When each passenger's bubble appeared, and what it said (a new or changed one pops). */
  private bubbles = new Map<number, { text: string; at: number }>();
  /** prefers-reduced-motion: a flashing symbol stays steady, animated ones hold their first frame. */
  still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /**
   * Thought clouds: riders' first (where to fly), then the pilots' feelings, then the waiting, swimming and thanking;
   * placed together so none overlap, clear of the copters' cabins and rotors, the flags and `hud` (displays, touch buttons).
   */
  private drawBubbles(g: CanvasRenderingContext2D, w: World, shown: View, hud: readonly Box[]) {
    // at screen size: the world's places times z
    const z = shown.z ?? 1, view = { x: shown.x * z, y: shown.y * z, w: shown.w * z, h: shown.h * z };
    const items: { key: number; th: Thought; content: Content; ax: number; ay: number; w: number; h: number; side?: -1 | 1; rank: number; avoid?: readonly Box[] }[] = [], avoid: Box[] = hud.map(b => ({ ...b, x: b.x + view.x, y: b.y + view.y }));
    const cop = this.sprite(this.s.m.copter), push = (key: number, th: Thought, ax: number, ay: number, rank: number, side?: -1 | 1, small = false) => {
      const content = contentOf(th, w.t, this.still, small);
      items.push({ key, th, content, ax: ax * z, ay: ay * z, ...bubbleSize(content), rank, ...(side ? { side } : {}) });
    };
    for (const c of w.copters) {
      if (c.dead > 0) continue;
      const cp = poseOf(this.looks.get(c.id) ?? newLook(), c, w.T.maxTilt), oy = c.y + w.T.copter.h / 2, box = copterBox(cop, cp.view, cp.flip);
      avoid.push({ x: (c.x + box.x) * z, y: (oy + box.y) * z, w: box.w * z, h: box.h * z });
      if (!cp.glyph) continue;
      // the pilot's cloud: ahead of them, the side the copter faces, its puffs down to the head
      const v = cop.views![cp.view] ?? cop.views!.p0!, seated = this.sprite(pilotSprite(c.pilot)).anims.seated!.frames[0]!, [sx, sy] = v.seats.pilot;
      push(PILOT_KEY + c.id, { kind: 'cloud', glyph: cp.glyph }, c.x + (cp.flip ? -sx : sx), oy + sy - seated.ay + 2, 1, cp.flip ? -1 : 1, true);
    }
    // the baskets' clouds keep off the passengers on foot too (their own clouds and the pilots' only keep off faces)
    const more = this.more(w), people: Box[] = more.length ? w.passengers.flatMap(p => { const pose = passengerPose(p, w); return pose.copter !== null ? [] : [{ x: (pose.x - BODY.w / 2) * z, y: (pose.y - BODY.h) * z, w: BODY.w * z, h: BODY.h * z }]; }) : [];
    for (const m of more) {
      const c = w.copters.find(k => k.id === m.copter);
      if (!c || c.dead > 0) continue;
      const cp = poseOf(this.looks.get(c.id) ?? newLook(), c, w.T.maxTilt), top = c.y + w.T.copter.h / 2 + copterBox(cop, cp.view, cp.flip).y, content: Content = { pic: m.pic };
      items.push({ key: PILOT_KEY * (2 + m.kind) + c.id, th: { kind: 'cloud', text: String(m.kind) }, content, ax: c.x * z, ay: top * z, ...bubbleSize(content), rank: 1, avoid: people });
    }
    for (const p of w.passengers) {
      const th = bubbleOf(p, w), pose = passengerPose(p, w);
      if (!th || (this.thinks && !this.thinks(p))) continue;
      let ax = pose.x, ay = pose.y - 84;
      if (p.state === 'riding') { // above the copter, behind the pilot, the puffs down to the head
        const c = w.copters.find(k => k.id === p.copter); if (!c) continue;
        const cp = poseOf(this.looks.get(c.id) ?? newLook(), c, w.T.maxTilt), oy = c.y + w.T.copter.h / 2;
        const [hx, hy] = riderHead(cop, this.sprite(pose.sprite), cp.view, cp.flip, ridersOf(w, c.id).indexOf(p));
        push(p.id, th, c.x + hx, oy + hy + 2, 0, cp.flip ? 1 : -1);
        continue;
      }
      // just above the head, a swimmer's too (on their waterline, sunk by `drop`)
      const a = this.sprite(pose.sprite).anims[pose.anim] ?? this.sprite(pose.sprite).anims.idle!;
      ay = (pose.swim ? pose.swim.line + pose.swim.drop : pose.y) - frameAt(a, pose.t).ay + 2;
      push(p.id, th, ax, ay, 2);
    }
    items.sort((a, b) => a.rank - b.rank || a.key - b.key);
    for (const f of this.flags) { const b = clothOf(f); avoid.push({ x: b.x + view.x, y: b.y + view.y, w: b.w, h: Math.max(b.h, f.y - f.top) }); }
    const boxes = placeBubbles(items, view, avoid);
    this.clouds = boxes.map(b => ({ ...b, x: b.x - view.x, y: b.y - view.y }));
    const seen = new Set<number>();
    // back to front in reverse placement: the nearest cloud, placed first, covers the farther ones' tail puffs
    items.map((it, i) => [it, i] as const).reverse().forEach(([it, i]) => {
      const was = this.bubbles.get(it.key), said = `${it.th.text ?? ''}/${it.th.glyph ?? ''}/${it.th.badge ?? ''}`;
      if (!was || was.text !== said) this.bubbles.set(it.key, { text: said, at: w.t });
      seen.add(it.key);
      drawBubble(g, it.th.kind, it.content, boxes[i]!, it.ax, it.ay, it.key, w.t, w.t - this.bubbles.get(it.key)!.at);
    });
    for (const id of this.bubbles.keys()) if (!seen.has(id)) this.bubbles.delete(id);
  }

  /** Passengers on foot; with `hopping`, only those hopping over a tub rim (drawn in front of the copters). */
  private drawPassengers(g: CanvasRenderingContext2D, w: World, hopping = false) {
    for (const p of w.passengers) {
      const pose = passengerPose(p, w);
      if (pose.copter !== null || !!pose.hop !== hopping) continue;
      const anims = this.sprite(pose.sprite).anims, want = anims[pose.anim];
      const a = want && !animOver(want, pose.t) ? want : anims.idle!; // a one-shot bow, once played, stands back up
      const seat = pose.hop && this.seatAt(w, pose.hop.copter);
      const [x, y] = pose.hop && seat ? hopPath([pose.x, pose.y], seat, pose.hop.u) : [pose.x, pose.y];
      g.globalAlpha = pose.alpha;
      const f = frameAt(a, pose.t);
      if (pose.leaf !== undefined) drawLeaf(g, Math.round(x), Math.round(y), pose.leaf);
      if (pose.swim) { // in the water, with ripple pixels around them; the see-through water drawn over the sprites tints what is under it
        const { line, drop } = pose.swim, lx = Math.round(x), ly = Math.round(line);
        drawFrame(g, this.s, a, f, x, line + drop, pose.flip);
        g.fillStyle = '#d8f0ff';
        for (const [dx, k] of [[-16, 0], [-9, 1], [9, 2], [15, 3]] as const) if ((Math.floor(pose.t * 6) + k) % 4 < 2) g.fillRect(lx + dx, ly - 1, 3, 1);
        g.fillStyle = '#8fc8f0'; g.fillRect(lx - 12, ly, 24, 1);
      } else if (pose.bow) { // the code bow: squash the still from the feet up by `bow` px
        g.save(); g.translate(Math.round(x), Math.round(y)); g.scale(1, (f.h - pose.bow) / f.h);
        drawFrame(g, this.s, a, f, 0, 0, pose.flip); g.restore();
      } else drawFrame(g, this.s, a, f, x, y, pose.flip);
      g.globalAlpha = 1;
    }
  }

  private flags: Flag[] = [];
  private staff = new Flags();
  private flagsAt = 0;
  private placeFlags(w: World, view: View) {
    const z = view.z ?? 1, feet = w.copters.filter(c => c.dead <= 0).map(c => ({ id: c.id, x: (c.x - view.x) * z, y: (c.y + w.T.copter.h / 2 - FLAG_UP - view.y) * z }));
    if (w.t < this.flagsAt) this.staff = new Flags(); // a new flight
    this.flags = this.staff.place(feet, this.panels ? pairPanels(w) : [], w.T.screen.h, Math.max(0, w.t - this.flagsAt));
    this.flagsAt = w.t;
  }
  /** Two pilots' flags, on the screen as last placed: over the display, which they keep clear of only as far as it is the pilots' own. */
  drawFlags(g: CanvasRenderingContext2D) { for (const f of this.flags) drawFlag(g, f); }

  private signs = new Map<number, HTMLCanvasElement>();
  /** The caves' numbers at screen size over their signs, coming in as the view gets too small for the cut ones. */
  private drawSigns(g: CanvasRenderingContext2D, w: World) {
    const z = this.view.z ?? 1;
    if (z >= SIGNS || w.level.race) return; // a course has rest pads, not stops
    g.globalAlpha = Math.min(1, (SIGNS - z) / 0.1);
    for (const c of w.level.caves) {
      const sign = this.signs.get(c.n) ?? signBoard(toRoman(c.n));
      this.signs.set(c.n, sign);
      pinned(g, this.view, c.x + 13 + (sign.width - 16) / 2, c.floor, (x, y) => { g.imageSmoothingEnabled = false; g.drawImage(sign, Math.round(x - sign.width / 2), Math.round(y) - sign.height); });
    }
    g.globalAlpha = 1;
  }

  /** The copter's art for this pilot. */
  paintOf(id: number): SpriteSet {
    const blue = this.marked && id === 1, gold = this.gold.has(id), kind = Number(blue) + 2 * Number(gold);
    if (!kind) return this.s;
    const paint = (px: Uint8ClampedArray) => { if (blue) redToBlue(px); if (gold) woodToGold(px); };
    return this.paints[kind] ??= { ...this.s, sheets: this.s.sheets.map((img, i) => Object.values(this.sprite(this.s.m.copter).anims).some(a => a.sheet === i) ? repainted(img, paint) as ImageBitmap : img) };
  }

  /** Behind the actors: the sleeping dinos (each the source of a sideways wind) with their breath, the tree and the fruit still hanging on it. */
  private drawBack(g: CanvasRenderingContext2D, w: World) {
    const dino = this.sprite('dino-a'), lv = w.level;
    for (const z of lv.wind) {
      const s = dinoSpot(lv, z);
      if (!s) continue;
      if (!lv.race) this.drawDino(g, s.x, s.y, s.flip, Math.abs(s.tail - s.x), w.t);
      g.fillStyle = '#ffffff';
      for (const m of breathMouths(lv, s, dino.mouth![1])) for (const p of breath(m, s, w.t)) {
        g.globalAlpha = 0.9 * (1 - p.life * 0.7);
        const len = 10 + Math.round(14 * p.life);
        g.fillRect(Math.round(p.x) - (s.dir > 0 ? len : 0), Math.round(p.y), len, 2);
      }
      g.globalAlpha = 1;
    }
    const tree = this.sprite(treeSprite(lv.biome)), leaves = canopy(lv, w.T);
    if (lv.tree && leaves) {
      const a = tree.anims.idle!, fruit = this.sprite('fruit').anims.still!, t = lv.tree;
      const f = frameAt(a, w.t);
      if (lv.biome === 'caves') { this.shroom ??= toCanvas(fruitShroom()); const c = this.shroom; drawPlanted(g, t.x, t.y, lv.solids, dy => g.drawImage(c, t.x - 85, t.y + dy - 254), undefined); } // the caves: a giant glowing mushroom
      else drawPlanted(g, t.x, t.y, lv.solids, dy => drawFrame(g, this.s, a, f, t.x, t.y + dy), groundLip(lv.biome));
      const pts = (tree.fruit ?? []).map(([x, y]) => ({ x: t.x + x, y: t.y + y }));
      for (const p of hangingFruit(pts, fruitAt(leaves), this.fallen)) drawFrame(g, this.s, fruit, fruit.frames[0]!, p.x, p.y);
    }
  }

  /**
   * The dino, head on the ground at (x, y). Left of its neck piece (manifest `neck`) the frame's shoulder is replaced by
   * that piece repeated upwind for `reach` px from the mouth, and cut there (the level edge or a wall face).
   */
  private drawDino(g: CanvasRenderingContext2D, x: number, y: number, flip: boolean, reach: number, t: number) {
    // every few breaths it peeks with one eye: breath frame 0 with the idle patch (the eye) over it; each dino on its own beat
    const d = this.sprite('dino-a'), a = d.anims.breath!, now = playBetween(a, PEEK_AFTER, d.anims.idle, t + (Math.abs(Math.round(x)) % 7));
    const f = now.anim === a ? now.frame : a.frames[0]!, img = this.s.sheets[a.sheet]!, [nx, nw] = d.neck!;
    g.save();
    g.translate(Math.round(x), Math.round(y)); if (flip) g.scale(-1, 1);
    g.beginPath(); g.rect(-Math.round(reach), -f.ay - 1, Math.round(reach) + f.w, f.h + 2); g.clip();
    g.drawImage(img, f.x + nx, f.y, f.w - nx, f.h, nx - f.ax, -f.ay, f.w - nx, f.h);
    for (let sx = nx - f.ax - nw; sx + nw > -reach; sx -= nw) g.drawImage(img, f.x + nx, f.y, nw, f.h, sx, -f.ay, nw, f.h);
    if (now.anim !== a) { const e = now.frame; g.drawImage(this.s.sheets[now.anim.sheet]!, e.x, e.y, e.w, e.h, -e.ax, -e.ay, e.w, e.h); }
    g.restore();
  }

  /** The stone sits on its bottom (the physics box's), hanging from its rope while carried. */
  private drawStone(g: CanvasRenderingContext2D, w: World) {
    const s = w.stone;
    if (!s || s.gone > 0) return;
    const S = w.T.stone, a = this.sprite('stone').anims.still!, f = a.frames[0]!, bottom = s.y + S.h / 2;
    if (s.heldBy !== null) {
      g.strokeStyle = '#c8b890'; g.lineWidth = 2; g.beginPath();
      g.moveTo(Math.round(s.x), Math.round(s.y - S.h / 2 - S.rope)); g.lineTo(Math.round(s.x), Math.round(bottom - f.ay + 4)); g.stroke();
    }
    drawFrame(g, this.s, a, f, s.x, bottom);
  }

  /** The rear seat's cushion in the world, in the copter's current view (where a hop in ends). */
  private seatAt(w: World, id: number): Pt | undefined {
    const c = w.copters.find(k => k.id === id);
    if (!c) return undefined;
    const cop = this.sprite(this.s.m.copter), pose = poseOf(this.looks.get(id) ?? newLook(), c, w.T.maxTilt);
    const [sx, sy] = (cop.views![pose.view] ?? cop.views!.p0!).seats.rear;
    return [c.x + (pose.flip ? -sx : sx), c.y + w.T.copter.h / 2 + sy];
  }

  /** Where copter `c`'s lantern hangs in the world: on its nose, in the view it is drawn in now. */
  lampHook(w: World, c: Copter): Pt {
    const pose = poseOf(this.looks.get(c.id) ?? newLook(), c, w.T.maxTilt), [x, y] = lampHook(this.s.m.copter, this.sprite(this.s.m.copter), pose.view, pose.flip);
    return [Math.round(c.x) + x, Math.round(c.y + w.T.copter.h / 2) + y]; // as drawCopter places it
  }

  drawCopter(g: CanvasRenderingContext2D, w: World, c: Copter) {
    const cop = this.sprite(this.s.m.copter), pose = poseOf(this.looks.get(c.id) ?? newLook(), c, w.T.maxTilt);
    const name = cop.views![pose.view] ? pose.view : 'p0', v = cop.views![name]!; // a copter without pitch frames stays level
    const comp = this.compose(c.id, cop, name, v, pose, w);
    g.save();
    g.translate(Math.round(c.x), Math.round(c.y + w.T.copter.h / 2));
    g.globalAlpha = c.hurt > 0 && Math.floor(w.t * 10) % 2 ? 0.4 : 1;
    g.save(); if (pose.flip) g.scale(-1, 1); // mirrored about the mast
    const body = bodyPose(name, v), gear = w.gear[c.id];
    drawGear(g, gear, c.plates, 0, body, true); // the far skid's, behind the body
    g.drawImage(comp, -AX, -AY);
    const reeled = w.passengers.find(p => p.state === 'hopIn' && p.copter === c.id), feet = c.y + w.T.copter.h / 2;
    drawGear(g, gear, c.plates, c.ground ? 0 : HOOK_HANG + (reeled ? Math.max(0, reeled.y - w.T.overboard.body.h - feet) * reeled.back / w.T.walk.hop : 0), body);
    g.restore();
    drawUse(g, tuningOf(w, c.id).active, c.wait);
    g.restore();
  }

  /** Layers back to front as copterLayers lists them (compose-v4.cjs); riders are clipped at the view's cut row. */
  private compose(id: number, cop: Sprite, name: string, v: CopterView, pose: CopterPose, w: World): HTMLCanvasElement {
    let cv = this.canvases.get(id);
    if (!cv) { cv = document.createElement('canvas'); cv.width = CW; cv.height = CH; this.canvases.set(id, cv); }
    const g = cv.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, CW, CH);
    const layer = (kind: string, k: number | ((n: number) => number) = 0) => {
      const a = cop.anims[`${kind}:${name}`];
      if (a) drawFrame(g, this.paintOf(id), a, frameNo(a, typeof k === 'function' ? k(a.frames.length) : k), AX, AY);
    };
    const wing = v.wings.length ? v.wings.indexOf(nearest(v.wings, pose.wing)) : 0;
    const c = w.copters.find(k => k.id === id)!, riders = ridersOf(w, id);
    const pilot = this.sprite(pilotSprite(c.pilot)), pick = riderAnim(v.riders, 'pilot', pose.pilot, !!pilot.anims.pedal);
    const split = pick?.anim === 'pedal' && !!v.pilotAxle && !!pilot.anims['pedal-near']; // the pilot's pedal layers go around the crank
    const clipped = (draw: () => void) => { g.save(); g.beginPath(); g.rect(0, 0, CW, AY + v.cutY); g.clip(); draw(); g.restore(); };
    const pedal = (k: string) => clipped(() => { const a = pilot.anims[k]!; drawFrame(g, this.s, a, frameNo(a, pose.crank), AX + v.pilotAxle![0], AY + v.pilotAxle![1]); });
    for (const l of copterLayers(split)) {
      if (l === 'riders') clipped(() => {
        for (const who of v.order) {
          if (who === 'pilot' && split) continue; // drawn in its pedal layers
          if (who === 'pilot') { this.rider(g, pilotSprite(c.pilot), who, v, pose); continue; }
          // the second seat is squeezed in behind the first, a little higher
          for (const [k, r] of [...riders.entries()].reverse()) { g.save(); g.translate(-22 * k, -6 * k); this.rider(g, passengerPose(r, w).sprite, who, v, pose); g.restore(); }
        }
      });
      else if (l.startsWith('pedal-')) pedal(l);
      else if (l === 'wingB' || l === 'wingF') layer(l, wing);
      else if (l === 'crank') layer('crank', n => Math.floor(pose.crank * n / 8)); // the turn views have 2 crank steps (0 and 2 of 8)
      else if (l === 'tail') layer(pose.blur ? 'tailBlur' : 'tail', pose.tail);
      else if (l === 'rotor') layer(pose.blur ? 'blur' : 'rotor', pose.rotor);
      else layer(l);
    }
    return cv;
  }

  /** A rider: front sprites top-aligned with where the seated sprite's top would be; a side pilot hip on pilotHip; else bottom on the cushion. */
  private rider(g: CanvasRenderingContext2D, who: string, seat: 'pilot' | 'rear', v: CopterView, pose: CopterPose) {
    const anims = this.sprite(who).anims, pick = riderAnim(v.riders, seat, pose.pilot, !!anims.pedal);
    if (!pick) return;
    const a = anims[pick.anim] ?? anims.seated!, f: Frame = pick.anim === 'pedal' ? frameNo(a, pose.crank) : a.frames[0]!;
    const [sx, sy]: Pt = v.seats[seat], seated = anims.seated!.frames[0]!;
    if (pick.anim === 'front') {
      const w = Math.round(f.w * v.squeeze);
      g.drawImage(this.s.sheets[a.sheet]!, f.x, f.y, f.w, f.h, AX + sx - Math.round(f.ax * v.squeeze), AY + sy - seated.h - f.ay, w, f.h);
      return;
    }
    if (pick.anim === 'pedal' && v.pilotAxle) { drawFrame(g, this.s, a, f, AX + v.pilotAxle[0], AY + v.pilotAxle[1]); return; }
    if (seat === 'pilot' && v.pilotHip) { drawFrame(g, this.s, a, f, AX + v.pilotHip[0], AY + v.pilotHip[1], pick.flip); return; }
    drawFrame(g, this.s, a, f, AX + sx, AY + sy - (f.h - f.ay), pick.flip);
  }
}
