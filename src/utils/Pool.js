/**
 * Generic object pool. `create` builds a new item, `reset` is optional and
 * called whenever an item is handed out. Items are never garbage-collected
 * while the pool lives, which keeps allocations out of the hot path.
 */
export class Pool {
  constructor(create, reset = null, prewarm = 0) {
    this.create = create;
    this.reset = reset;
    this.free = [];
    this.all = [];
    for (let i = 0; i < prewarm; i++) {
      const it = create();
      this.all.push(it);
      this.free.push(it);
    }
  }
  acquire() {
    let it = this.free.pop();
    if (!it) {
      it = this.create();
      this.all.push(it);
    }
    if (this.reset) this.reset(it);
    return it;
  }
  release(it) {
    if (!this.free.includes(it)) this.free.push(it);
  }
  get activeCount() {
    return this.all.length - this.free.length;
  }
}
