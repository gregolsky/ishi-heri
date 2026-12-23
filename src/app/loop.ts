/**
 * Turns real elapsed time into whole fixed game ticks. A long pause (a background tab) is capped,
 * so the game does not try to catch up thousands of ticks at once.
 */
export class FixedStep {
  private acc = 0;
  constructor(readonly dt: number, readonly maxTicks = 5) {}
  /** How many ticks to run for this much real time. */
  advance(seconds: number): number {
    this.acc = Math.min(this.acc + seconds, this.dt * this.maxTicks);
    const n = Math.floor(this.acc / this.dt + 1e-9);
    this.acc -= n * this.dt;
    return n;
  }
}
