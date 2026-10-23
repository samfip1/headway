// A binary min-heap of (key, value) number pairs, for Dijkstra (ROUTE-001). Duplicates are allowed: callers
// push again on a better key and skip stale pops ("lazy deletion"), which is simpler than decrease-key.
export class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  /** The key of the value most recently popped. */
  lastKey = 0;

  get size(): number {
    return this.keys.length;
  }

  clear(): void {
    this.keys.length = 0;
    this.vals.length = 0;
  }

  push(key: number, val: number): void {
    const { keys, vals } = this;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      keys[i] = keys[parent]!;
      vals[i] = vals[parent]!;
      i = parent;
    }
    keys[i] = key;
    vals[i] = val;
  }

  /** Remove and return the value with the smallest key (its key goes to `lastKey`). The heap must not be empty. */
  pop(): number {
    const { keys, vals } = this;
    const top = vals[0]!;
    this.lastKey = keys[0]!;
    const key = keys.pop()!;
    const val = vals.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1]! < keys[child]!) child++;
        if (keys[child]! >= key) break;
        keys[i] = keys[child]!;
        vals[i] = vals[child]!;
        i = child;
      }
      keys[i] = key;
      vals[i] = val;
    }
    return top;
  }
}
