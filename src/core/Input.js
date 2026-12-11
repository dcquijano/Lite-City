import { Emitter } from './Emitter.js';

const PREVENT = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'AltLeft', 'AltRight', 'F1', 'F3', 'F5']);

/** Keyboard + mouse + pointer lock. Gameplay code polls this each frame. */
export class Input extends Emitter {
  constructor(target) {
    super();
    this.target = target;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.mouseDown = [false, false, false];
    this.mousePressed = [false, false, false];
    this.mouseReleased = [false, false, false];
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
    this.locked = false;
    this.fallback = false; // pointer-lock unavailable => free look
    this.enabled = false; // gameplay input enabled
    this.mx = 0;
    this.my = 0;

    window.addEventListener('keydown', (e) => this._key(e, true));
    window.addEventListener('keyup', (e) => this._key(e, false));
    window.addEventListener('blur', () => this.reset());
    target.addEventListener('mousedown', (e) => this._mouse(e, true));
    window.addEventListener('mouseup', (e) => this._mouse(e, false));
    window.addEventListener('mousemove', (e) => this._move(e));
    window.addEventListener('wheel', (e) => { if (this.enabled) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    window.addEventListener('contextmenu', (e) => { if (e.target === target || this.enabled) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === target;
      if (this.locked) { this.lockFails = 0; this.fallback = false; }
      if (was && !this.locked) this.emit('unlock');
      if (!was && this.locked) this.emit('lock');
    });
    document.addEventListener('pointerlockerror', () => {
      // only switch to free-look after repeated failures (e.g. sandboxed iframe)
      this.lockFails = (this.lockFails || 0) + 1;
      if (this.lockFails >= 3) this.fallback = true;
      this.emit('lockerror');
    });
  }

  _key(e, isDown) {
    if (PREVENT.has(e.code) && (this.enabled || e.code === 'Tab')) e.preventDefault();
    if (e.repeat) return;
    if (isDown) {
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      this.emit('keydown', e.code, e);
    } else {
      this.down.delete(e.code);
      this.released.add(e.code);
    }
  }

  _mouse(e, isDown) {
    if (!this.enabled) return;
    if (e.button > 2) return;
    if (isDown) {
      if (!this.mouseDown[e.button]) this.mousePressed[e.button] = true;
      this.mouseDown[e.button] = true;
    } else {
      this.mouseDown[e.button] = false;
      this.mouseReleased[e.button] = true;
    }
  }

  _move(e) {
    this.mx = e.clientX;
    this.my = e.clientY;
    if (!this.enabled) return;
    if (this.locked || this.fallback) {
      this.dx += e.movementX || 0;
      this.dy += e.movementY || 0;
    }
  }

  requestLock() {
    if (this.locked) return;
    try {
      const p = this.target.requestPointerLock?.();
      if (p && p.catch) p.catch(() => { this.lockFails = (this.lockFails || 0) + 1; if (this.lockFails >= 3) this.fallback = true; });
    } catch (err) {
      this.fallback = true;
    }
  }
  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(code) {
    return this.down.has(code);
  }
  wasPressed(code) {
    return this.pressed.has(code);
  }
  wasReleased(code) {
    return this.released.has(code);
  }
  anyDown(...codes) {
    return codes.some((c) => this.down.has(c));
  }

  /** Clear per-frame edge triggers (call at end of each frame). */
  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mousePressed[0] = this.mousePressed[1] = this.mousePressed[2] = false;
    this.mouseReleased[0] = this.mouseReleased[1] = this.mouseReleased[2] = false;
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
  }

  reset() {
    this.down.clear();
    this.mouseDown[0] = this.mouseDown[1] = this.mouseDown[2] = false;
  }
}
