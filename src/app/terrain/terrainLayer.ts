import type { GameEvent } from '../../core/events';
import type { World } from '../../core/world';
import { Backdrop } from '../backdrop';
import type { View } from '../camera';
import { enterView } from '../debugRender';
import { drawSurround } from '../surround';
import { terrainFiles } from './key';
import { TerrainImages } from './terrainImages';
import { WaterPainter } from './water';
import { CaveLight } from './caveLight';

/**
 * The world behind the sprites: the biome backdrop on its own canvas (Canvas2D), then the level's baked back walls, the
 * water and the baked rock on the game canvas; main.ts draws no level before all are here. Water is drawn live (it can
 * rise) in two passes: most of its body and the fish between the back walls and the rock (so rock in a pool stays solid,
 * tinted in the bake), and over the sprites a light veil, the surface and the foam, kept off the rock; then the grass fringe.
 */
export class TerrainLayer {
  private backdrop = new Backdrop(true); // on the #back canvas, which only it draws on
  private images = new TerrainImages();
  private water = new WaterPainter();
  /** The caves' light and dark (only for levels of the caves biome). */
  readonly cave = new CaveLight();
  private back: CanvasRenderingContext2D;
  /** What drawBelow saw this frame, for the water drawn over the sprites. */
  private wet: { w: World; dt: number; tops?: readonly number[] } | null = null;

  constructor(backCanvas: HTMLCanvasElement) {
    this.back = backCanvas.getContext('2d')!;
  }

  /**
   * Backdrop and terrain for one frame; leaves `g` holding the terrain, ready for the sprites.
   * `waterTops[i]`: water body i's surface y now, for rising water (default: its rect top); drawAbove draws the water.
   * `behind`: drawn in front of the painted sky but behind every rock, back walls too (the baskets' carrier).
   */
  drawBelow(g: CanvasRenderingContext2D, w: World, mapFile: string, view: View, dt: number, events: GameEvent[], waterTops?: readonly number[], behind?: (g: CanvasRenderingContext2D) => void) {
    const { back, png } = terrainFiles(mapFile), W = g.canvas.width, H = g.canvas.height;
    this.back.imageSmoothingEnabled = false;
    // the backdrop is far away: it scrolls with the middle of the view, but its size stays
    const { width: sw, height: sh } = this.back.canvas, far = view.z === undefined ? view : { x: view.x + (view.w - sw) / 2, y: view.y + (view.h - sh) / 2, w: sw, h: sh };
    if (!this.backdrop.draw(this.back, w.level.biome, far, w.level)) { this.back.fillStyle = '#2b2440'; this.back.fillRect(0, 0, W, H); }
    if (view.z === undefined) g.clearRect(0, 0, W, H); else { g.save(); g.resetTransform(); g.clearRect(0, 0, W, H); g.restore(); }
    this.wet = null;
    const used = view.z !== undefined; // two pilots' canvas is big: only used tiles, not the empty air
    behind?.(g);
    // back walls and cave heaps, then most of the water's body and its fish, then the rock in front of the water
    const cave = w.level.biome === 'caves' ? this.cave : null; // the caves' torches and lanterns (caveLight.ts); main.ts draws the dark
    cave?.update(w, dt);
    if (back) this.images.draw(g, back, view, w.level.width, used);
    for (const e of events) this.splashFor(w, e);
    this.water.drawUnder(g, w.level, view, waterTops, w.t);
    this.images.draw(g, png, view, w.level.width, used);
    if (view.z !== undefined) { enterView(g, view); drawSurround(g, w.level, view); g.restore(); }
    cave?.drawProps(g, w, view);
    this.wet = { w, dt, tops: waterTops };
  }

  /** Over the sprites: the water's veil (whatever is under its surface is lightly tinted), its surface, then the grass tips. */
  drawAbove(g: CanvasRenderingContext2D, mapFile: string, view: View) {
    if (!this.wet) return;
    const { w, dt, tops } = this.wet;
    this.wet = null;
    this.water.draw(g, w.level, view, dt, tops, w.t);
    if (w.level.biome === 'caves') this.cave.drawLanterns(g, w, view);
    this.images.draw(g, terrainFiles(mapFile).fringe, view, w.level.width, true);
  }

  /** Ripples where something falls into the water. */
  private splashFor(w: World, e: GameEvent) {
    if (e.type === 'passengerKnocked') { const p = w.passengers.find(q => q.id === e.passenger); if (p) this.water.splash(p.x, 300); }
    if (e.type === 'stoneSunk' && w.stone) this.water.splash(w.stone.x, 400);
  }
}
