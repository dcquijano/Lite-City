/** Minimal pub/sub bus. */
export class Emitter {
  constructor() {
    this._l = new Map();
  }
  on(evt, fn) {
    if (!this._l.has(evt)) this._l.set(evt, new Set());
    this._l.get(evt).add(fn);
    return () => this.off(evt, fn);
  }
  off(evt, fn) {
    this._l.get(evt)?.delete(fn);
  }
  emit(evt, ...args) {
    const set = this._l.get(evt);
    if (!set) return;
    for (const fn of [...set]) fn(...args);
  }
}
