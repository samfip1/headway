// Channels (CANVAS-003, design spec §7): numbers that chase a target on the render side, for pop-ins, hover glows
// and fades. Each frame moves `value` the same share of the way whatever the frame rate.
import type { Motion } from './renderer';

export class Channel {
  target: number;

  /** `k` is the chase rate in 1/s: after 5/k seconds the value is within 1 % of where it was heading. */
  constructor(
    public value: number,
    readonly k: number,
  ) {
    this.target = value;
  }

  /** Moves `value` towards `target` over `dt` seconds and returns it. Under reduced motion it lands at once. */
  step(dt: number, motion: Motion): number {
    this.value =
      motion === 'reduced'
        ? this.target
        : this.value + (this.target - this.value) * (1 - Math.exp(-this.k * dt));
    return this.value;
  }
}

/**
 * One channel per entity, made on first `get`. A layer calls `get` for every entity it still has, then `sweep()`
 * once a frame; channels whose entity wasn't asked for are dropped, so removed stations and trains don't pile up.
 */
export class ChannelMap<Id> {
  private readonly channels = new Map<Id, Channel>();
  private readonly seen = new Set<Id>();

  constructor(
    readonly k: number,
    readonly initial = 0,
  ) {}

  get(id: Id): Channel {
    let c = this.channels.get(id);
    if (!c) this.channels.set(id, (c = new Channel(this.initial, this.k)));
    this.seen.add(id);
    return c;
  }

  /** Drops every channel not fetched since the last sweep. */
  sweep(): void {
    for (const id of this.channels.keys()) if (!this.seen.has(id)) this.channels.delete(id);
    this.seen.clear();
  }

  get size(): number {
    return this.channels.size;
  }
}
