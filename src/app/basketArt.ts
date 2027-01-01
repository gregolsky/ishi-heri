import { inRock, mixedLeft, type Basket, type Prize } from '../core/baskets';
import type { GameEvent } from '../core/events';
import type { Level } from '../core/level';
import type { World } from '../core/world';
import type { View } from './camera';
import { enterView } from './debugRender';
import type { Files } from './files';
import type { Pic } from './bubble';
import { frameAt, type Anim, type Frame, type Pt } from './sprites';

/** The baskets' art (tools/build-baskets.mjs): anims by name, the carrier's with its basket point per frame, and the prize pictures. */
export interface BasketArt { anims: Record<string, Anim & { basket?: Pt[] }>; icons: Record<string, Anim> }
const JSON_FILE = './sprites/baskets.json', SHEET = './sprites/baskets.webp';
/** The files a level's baskets need: none on a race course (there are none there). */
export const basketFiles = (level: Level) => level.race ? [] : [JSON_FILE, SHEET];

/** Seconds: how long a catch's burst and its prize picture (in a cloud over the pilot) show; blinking before it goes. */
const BURST = 0.43, PRIZE = 1.2, BLINK = 3;
/** See-through while it passes rock (it cannot be caught there, and it does not land there: it goes on down). */
const PASSING = 0.55;
/** An anim's length in seconds (stage lengths come from the art's data, so new art needs no code). */
export const lengthOf = (a: Anim | undefined) => (a?.frames.reduce((s, f) => s + f.ms, 0) ?? 0) / 1000;

/**
 * Where the carrier's anchor is `u` s after the drop, without the swoop in: placed so that at the end of its let-go
 * frames their last basket point is where the basket is then (the basket leaves it there), moving on at `speed`.
 */
export function carrierAnchor(art: Pick<BasketArt, 'anims'>, b: Pick<Basket, 'x' | 'carrierY'>, u: number, speed: number, fallSpeed: number): { x: number; y: number } {
  const go = art.anims['rider-letgo']!, f = go.frames.at(-1)!, r = go.basket!.at(-1)!, L = lengthOf(go);
  return { x: b.x + speed * (u - L) - (r[0] - f.ax), y: b.carrierY + fallSpeed * L - (r[1] - f.ay) };
}

/** The carrier's anim and time into it, `u` s after the drop (negative: still to come): flying, letting go, waving, flying on empty. */
export function carrierPose(art: Pick<BasketArt, 'anims'>, u: number): { anim: string; t: number } {
  const letgo = lengthOf(art.anims['rider-letgo']), wave = lengthOf(art.anims['rider-wave']);
  if (u < 0) return { anim: 'rider-fly', t: u };
  if (u < letgo) return { anim: 'rider-letgo', t: u };
  if (u < letgo + wave) return { anim: 'rider-wave', t: u - letgo };
  return { anim: 'rider-empty', t: u };
}
/**
 * The basket's anim and time into it now. Falling: held by the carrier's let-go frames, then hazed behind the rock
 * (`back`) until `open` s after the drop, then in front unfolding its leaf, then drifting down.
 */
export function basketPose(art: Pick<BasketArt, 'anims'>, b: Basket, t: number, open: number, lie: number): { anim: string; t: number; back: boolean; fade: number } {
  const u = t - b.dropT, left = b.since ? lie - (t - b.since) : Infinity;
  const fade = left < BLINK ? left / BLINK : 1, unfold = lengthOf(art.anims['rider-unfold']);
  if (b.state === 'falling') {
    if (u < open) return { anim: 'rider-fall', t: u, back: true, fade };
    return u < open + unfold ? { anim: 'rider-unfold', t: u - open, back: false, fade } : { anim: 'drift', t: u - open - unfold, back: false, fade };
  }
  if (b.state === 'floating') return { anim: 'float', t: t - b.since, back: false, fade };
  return { anim: t - b.since < 0.33 ? 'land' : left < BLINK ? 'blink' : 'lying', t: t - b.since, back: false, fade };
}

/**
 * Draws the baskets: the carrier behind the rock (between the painted sky and the terrain), the basket in front from
 * its leaf opening, a catch's burst and prize picture, and the pranks round a copter. Holds the picture of the last catches.
 */
export class BasketLayer {
  private art: BasketArt | null = null;
  private sheet: ImageBitmap | null = null;
  /** Where each basket was last seen, for the burst when one is caught. */
  private last: Basket | null = null;
  /**
   * The carrier on its way: kept after its basket is gone, until it has flown off the right. `swoop`: first seen on the
   * screen before the drop, it starts off the left edge instead and makes up the way by the drop (faster, the more zoomed out).
   */
  private flight: { b: Basket; swoop: number; u0: number } | null = null;
  private pops: { x: number; y: number; prize: Prize; copter: number; at: number }[] = [];
  /** prefers-reduced-motion: an even fade, still stars, slower bees. */
  still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Takes the art once it is here (no art: nothing is drawn, the rules go on). */
  load(files: Pick<Files, 'json' | 'picture'>) { this.art ??= files.json<BasketArt>(JSON_FILE); this.sheet ??= files.picture(SHEET); }

  update(w: World, events: readonly GameEvent[]) {
    for (const e of events) if (e.type === 'basketCaught' && this.last) this.pops.push({ x: this.last.x, y: this.last.y, prize: e.prize, copter: e.copter, at: w.t });
    this.pops = this.pops.filter(p => w.t - p.at < Math.max(BURST, PRIZE) && p.at <= w.t);
    this.last = w.baskets?.basket ?? null;
  }

  private draw1(g: CanvasRenderingContext2D, f: Frame, x: number, y: number) {
    g.drawImage(this.sheet!, f.x, f.y, f.w, f.h, Math.round(x) - f.ax, Math.round(y) - f.ay, f.w, f.h);
  }
  private play(g: CanvasRenderingContext2D, name: string, t: number, x: number, y: number) {
    const a = this.art!.anims[name];
    if (a) this.draw1(g, frameAt(a, t), x, y);
  }

  /** Behind the rock: the carrier crossing left to right, and the basket until its leaf is open. */
  drawBehind(g: CanvasRenderingContext2D, w: World, view: View) {
    const b = w.baskets?.basket, A = this.art;
    if (!A || !this.sheet) return;
    if (b && b.n !== this.flight?.b.n) this.flight = { b, swoop: 0, u0: 0 };
    if (!this.flight) return;
    const B = w.T.basket, fl = this.flight, u = w.t - fl.b.dropT, pose = carrierPose(A, u), f = frameAt(A.anims[pose.anim]!, pose.t);
    const at = carrierAnchor(A, fl.b, u, B.carrierSpeed, B.fallSpeed);
    if (!fl.u0 && u < 0) { fl.u0 = u; fl.swoop = Math.min(0, view.x - 2 - (at.x - f.ax + f.w)); } // first seen: from off the left edge
    at.x += u < 0 && fl.u0 < 0 ? fl.swoop * u / fl.u0 : 0;
    if (at.x - f.ax > view.x + view.w) { if (!b) this.flight = null; return; } // gone off the right
    enterView(g, view);
    if (w.level.biome !== 'caves') this.draw1(g, f, at.x, at.y); // no flyer under a cave's roof: the basket just drops from the dark
    // the carrier's frames hold the basket until it has let go; then it falls hazed, still behind
    const bp = b && basketPose(A, b, w.t, B.open, B.lie);
    if (b && bp && b.state === 'falling' && bp.back && u >= lengthOf(A.anims['rider-letgo'])) this.play(g, bp.anim, bp.t, b.x, b.y);
    g.restore();
  }

  /** In front of the rock and copters: the basket from its leaf opening, the catches' bursts and prizes, the pranks. */
  drawFront(g: CanvasRenderingContext2D, w: World, view: View) {
    const A = this.art;
    if (!A || !this.sheet) return;
    enterView(g, view);
    const b = w.baskets?.basket, B = w.T.basket;
    if (b && b.state !== 'carried') {
      const bp = basketPose(A, b, w.t, B.open, B.lie);
      if (!bp.back) {
        // blinking its last seconds (reduced motion: fading evenly); see-through while it falls past rock
        const blink = bp.fade < 1 ? (this.still ? bp.fade : Math.floor(w.t * 5) % 2 ? 0.25 : 1) : 1;
        g.globalAlpha = blink * (b.state === 'falling' && inRock(w.level, b, B.size) ? PASSING : 1);
        this.play(g, bp.anim, bp.t, b.x, b.y);
        g.globalAlpha = 1;
      }
    }
    for (const p of this.pops) { const u = w.t - p.at; if (u < BURST) this.play(g, 'burst', u, p.x, p.y); }
    for (const c of w.copters) {
      if (c.dead > 0) continue;
      const until = w.baskets?.pranks[c.id]?.bees ?? 0, off = w.t - until, mixed = mixedLeft(w, c.id), since = w.T.basket.bees + off;
      if (off < 0) this.play(g, 'swarm', this.still ? since / 2 : since, c.x, c.y);
      else if (until && off < lengthOf(A.anims['swarm-off'])) this.play(g, 'swarm-off', off, c.x, c.y);
      // stars round the pilot's head (larger in the zoomed-out view of two, to stay readable)
      const dizzy = A.anims.dizzy, k = Math.max(1, 1 / (view.z ?? 1));
      if (mixed > 0 && dizzy) {
        const f = this.still ? dizzy.frames[0]! : frameAt(dizzy, w.t), x = c.x, y = c.y - w.T.copter.h / 2 - 6;
        g.drawImage(this.sheet, f.x, f.y, f.w, f.h, Math.round(x - f.ax * k), Math.round(y - f.ay * k), Math.round(f.w * k), Math.round(f.h * k));
      }
    }
    g.restore();
  }

  /**
   * Clouds for the sprites' cloud placement (clear of flags, stop numbers and faces): the prize just caught, over its
   * pilot, and while a mushroom lasts the sign that left and right are swapped, its bar showing the time left.
   */
  clouds(w: World): { kind: number; copter: number; pic: Pic }[] {
    const A = this.art, sheet = this.sheet;
    if (!A || !sheet) return [];
    const out: { kind: number; copter: number; pic: Pic }[] = [];
    // at most one a copter, in one place: the prize just caught, then (a mushroom) the swap sign in the same cloud
    for (const c of w.copters) {
      if (c.dead > 0) continue;
      const pop = this.pops.findLast(p => p.copter === c.id && w.t - p.at < PRIZE), icon = pop && A.icons[pop.prize]?.frames[0];
      const pic: Pic | null = icon ? { w: icon.w, h: icon.h, draw: (g, x, y) => g.drawImage(sheet, icon.x, icon.y, icon.w, icon.h, x, y, icon.w, icon.h) } : this.signOf(w, c.id);
      if (pic) out.push({ kind: 0, copter: c.id, pic });
    }
    return out;
  }
  /** The swap sign with its time bar, while left and right are swapped for copter `id`. */
  signOf(w: World, id: number): Pic | null {
    const swap = this.art?.anims.swap, left = mixedLeft(w, id);
    return swap && this.sheet && left > 0 ? swapSign(this.sheet, swap, left / w.T.basket.mixed) : null;
  }
}

/** The swap sign: its empty-bar frame (the last), with the full one's bar over it as far as `share` of the time is left. */
export function swapSign(sheet: CanvasImageSource, a: Anim, share: number): Pic {
  const full = a.frames[0]!, empty = a.frames[a.frames.length - 1]!, bar = SWAP_BAR;
  return { w: full.w, h: full.h, draw: (g, x, y) => {
    g.drawImage(sheet, empty.x, empty.y, empty.w, empty.h, x, y, empty.w, empty.h);
    const w = Math.round(1 + (full.w - 2) * Math.max(0, Math.min(1, share)));
    g.drawImage(sheet, full.x, full.y + bar, w, full.h - bar, x, y + bar, w, full.h - bar);
  } };
}
/** The row where the swap sign's time bar starts (the art's bottom bar, under the two arrows). */
const SWAP_BAR = 21;

/** What a screen reader says of the baskets for these pilots this tick: what one caught, that left and right are swapped, and when that ends. */
export function basketNews(w: Pick<World, 'baskets' | 't'>, events: readonly GameEvent[], crew: readonly number[], wasMixed: readonly boolean[]): string[] {
  const out: string[] = [], two = crew.length > 1;
  for (const e of events) {
    const i = crew.indexOf(e.type === 'basketCaught' ? e.copter : -1);
    if (e.type !== 'basketCaught' || i < 0) continue;
    out.push(`${two ? `Pilot ${i + 1}` : 'You'} caught a basket: ${PRIZE_WORDS[e.prize]}.`);
  }
  crew.forEach((id, i) => { if (wasMixed[i] && mixedLeft(w, id) <= 0) out.push(`${two ? `Pilot ${i + 1}: l` : 'L'}eft and right are back.`); });
  return out;
}
export const PRIZE_WORDS: Record<Prize, string> = {
  nuggets: 'nuggets', fruit: 'a fruit, stamina full', cake: 'honey cake for this level', drum: 'a drum song for this level', feather: 'a lucky feather for this level',
  bees: 'bees! They push you about for a moment', mushroom: 'a mushroom! Left and right are swapped for 10 seconds',
};
