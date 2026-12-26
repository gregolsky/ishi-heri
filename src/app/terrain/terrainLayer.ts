import type { GameEvent } from '../../core/events';
import type { World } from '../../core/world';
import { Backdrop } from '../backdrop';
import type { View } from '../camera';
import { enterView } from '../debugRender';
import { drawSurround } from '../surround';
import { terrainFiles } from './key';
import { TerrainImages } from './terrainImages';
import { WaterPainter } from './water';

/**
 * The world behind the sprites: the biome backdrop on its own canvas (Canvas2D), then the level's baked terrain PNG on
 * the game canvas; main.ts draws no level before both are here. Water is drawn live on the game canvas (it can rise) in
 * two passes: most of its body and the fish under the sprites (the decor's water life goes on that), a light veil, the
 * surface and the foam over them; then the grass fringe.
 */
export class TerrainLayer {
  private backdrop = new Backdrop(true); // on the #back canvas, which only it draws on
  private images = new TerrainImages();
  private water = new WaterPainter();
  private back: CanvasRenderingContext2D;
  /** What drawBelow saw this frame, for the water drawn over the sprites. */
  private wet: { w: World; dt: number; tops?: readonly number[] } | null = null;

  constructor(backCanvas: HTMLCanvasElement) {
    this.back = backCanvas.getContext('2d')!;
  }

  /**
   * Backdrop and terrain for one frame; leaves `g` holding the terrain, ready for the sprites.
   * `waterTops[i]`: water body i's surface y now, for rising water (default: its rect top); drawAbove draws the water.
   */
  drawBelow(g: CanvasRenderingContext2D, w: World, mapFile: string, view: View, dt: number, events: GameEvent[], waterTops?: readonly number[]) {
    const png = terrainFiles(mapFile).png, W = g.canvas.width, H = g.canvas.height;
    this.back.imageSmoothingEnabled = false;
    // the backdrop is far away: it scrolls with the middle of the view, but its size stays
    const { width: sw, height: sh } = this.back.canvas, far = view.z === undefined ? view : { x: view.x + (view.w - sw) / 2, y: view.y + (view.h - sh) / 2, w: sw, h: sh };
    if (!this.backdrop.draw(this.back, w.level.biome, far, w.level)) { this.back.fillStyle = '#2b2440'; this.back.fillRect(0, 0, W, H); }
    if (view.z === undefined) g.clearRect(0, 0, W, H); else { g.save(); g.resetTransform(); g.clearRect(0, 0, W, H); g.restore(); }
    this.wet = null;
    this.images.draw(g, png, view, w.level.width, view.z !== undefined); // two pilots' canvas is big: only used tiles, not the empty air
    if (view.z !== undefined) { enterView(g, view); drawSurround(g, w.level, view); g.restore(); }
    for (const e of events) this.splashFor(w, e);
    this.water.drawUnder(g, w.level, view, waterTops, w.t); // most of the water's body, and its fish, under the sprites
    this.wet = { w, dt, tops: waterTops };
  }

  /** Over the sprites: the water's veil (whatever is under its surface is lightly tinted), its surface, then the grass tips. */
  drawAbove(g: CanvasRenderingContext2D, mapFile: string, view: View) {
    if (!this.wet) return;
    const { w, dt, tops } = this.wet;
    this.wet = null;
    this.water.draw(g, w.level, view, dt, tops, w.t);
    this.images.draw(g, terrainFiles(mapFile).fringe, view, w.level.width, true);
  }

  /** Ripples where something falls into the water. */
  private splashFor(w: World, e: GameEvent) {
    if (e.type === 'passengerKnocked') { const p = w.passengers.find(q => q.id === e.passenger); if (p) this.water.splash(p.x, 300); }
    if (e.type === 'stoneSunk' && w.stone) this.water.splash(w.stone.x, 400);
  }
}
