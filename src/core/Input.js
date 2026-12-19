import { Emitter } from './Emitter.js';
import { settings } from './Settings.js';
import { clamp } from '../utils/math.js';

const PREVENT = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'AltLeft', 'AltRight']);
const CODE_FORMAT = /^[A-Z][A-Za-z0-9]{0,39}$/;
const ALTERNATE = { ShiftLeft: 'ShiftRight', AltLeft: 'AltRight' };
const ALIAS = { ShiftRight: 'ShiftLeft', AltRight: 'AltLeft' };
const KEY_LABELS = {
  Mouse0: 'Left mouse', Mouse2: 'Right mouse', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  ShiftLeft: 'Shift', AltLeft: 'Alt', Escape: 'Esc',
};

export const ACTIONS = {
  forward: ['Move forward / accelerate', 'KeyW'],
  back: ['Move backward / brake or reverse', 'KeyS'],
  left: ['Move or steer left', 'KeyA'],
  right: ['Move or steer right', 'KeyD'],
  lookLeft: ['Look left', 'ArrowLeft'],
  lookRight: ['Look right', 'ArrowRight'],
  lookUp: ['Look up', 'ArrowUp'],
  lookDown: ['Look down', 'ArrowDown'],
  sprint: ['Sprint', 'ShiftLeft'],
  walk: ['Walk slowly', 'AltLeft'],
  jump: ['Jump / rise / handbrake', 'Space'],
  crouch: ['Crouch / dive', 'KeyC'],
  vehicle: ['Enter / exit vehicle', 'KeyF'],
  interact: ['Interact', 'KeyE'],
  attack: ['Attack / fire', 'Mouse0'],
  aim: ['Aim', 'Mouse2'],
  reload: ['Reload', 'KeyR'],
  weaponWheel: ['Weapon wheel', 'Tab'],
  weapon1: ['Fists', 'Digit1'],
  weapon2: ['Baseball bat', 'Digit2'],
  weapon3: ['Pistol', 'Digit3'],
  weapon4: ['SMG', 'Digit4'],
  weapon5: ['Shotgun', 'Digit5'],
  weapon6: ['Heavy MG', 'Digit6'],
  weapon7: ['Bazooka', 'Digit7'],
  weapon8: ['Plasma Rifle', 'Digit8'],
  horn: ['Horn / toggle siren', 'KeyH'],
  radio: ['Radio', 'KeyQ'],
  camera: ['Switch camera view', 'KeyV'],
  map: ['World map', 'KeyM'],
  life: ['City life', 'KeyL'],
  dance: ['Dance / stop', 'KeyG'],
};

export const WEAPON_ACTIONS = ['weapon1', 'weapon2', 'weapon3', 'weapon4', 'weapon5', 'weapon6', 'weapon7', 'weapon8'];
export const bindingCode = (action) => settings.get('bindings')?.[action] || ACTIONS[action]?.[1];
export const keyLabel = (code) => typeof code === 'string' && CODE_FORMAT.test(code)
  ? KEY_LABELS[ALIAS[code] || code] || code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')
  : 'Unassigned';
let padActive=false;
const padLabels={jump:'A',crouch:'B',interact:'X',vehicle:'Y',weaponWheel:'LB',sprint:'RB',aim:'LT',attack:'RT',
  camera:'View',horn:'LS',reload:'RS',map:'D-up',life:'D-down',radio:'D-left',dance:'D-right'};
export const bindingLabel = (action) => (padActive && padLabels[action]) || keyLabel(bindingCode(action));

export function rebind(action, code) {
  if (!Object.hasOwn(ACTIONS, action)) return 'Unknown action.';
  if (typeof code !== 'string' || !CODE_FORMAT.test(code) || /^(Escape|Backquote|Unidentified|CapsLock|NumLock|ScrollLock|PrintScreen|Pause|F\d+|(?:Control|Meta)(?:Left|Right))$/.test(code)) {
    return 'Choose a different key. Escape closes menus.';
  }
  code = ALIAS[code] || code;
  const conflict = Object.keys(ACTIONS).find((other) => other !== action && bindingCode(other) === code);
  if (conflict) return `${keyLabel(code)} is assigned to ${ACTIONS[conflict][0]}.`;
  const bindings = { ...settings.get('bindings') };
  if (code === ACTIONS[action][1]) delete bindings[action];
  else bindings[action] = code;
  settings.set('bindings', bindings);
  return '';
}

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
    this.touch = false; // on-screen controls drive input; there is no pointer to lock
    this.enabled = false; // gameplay input enabled
    this.gameplayContext = () => true;
    this.mx = 0;
    this.my = 0;
    this._lastMoveX = null;
    this._lastMoveY = null;
    this._skipNextMove = 0;
    this._clickLockPending = false;

    window.addEventListener('pointerdown',()=>{padActive=false});
    window.addEventListener('keydown', (e) => this._key(e, true));
    window.addEventListener('keyup', (e) => this._key(e, false));
    window.addEventListener('blur', () => this.reset());
    target.addEventListener('mousedown', (e) => this._mouse(e, true));
    window.addEventListener('mouseup', (e) => this._mouse(e, false));
    window.addEventListener('mousemove', (e) => this._move(e));
    window.addEventListener('wheel', (e) => { if (this.gameplayActive) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    window.addEventListener('contextmenu', (e) => { if (e.target === target || this.gameplayActive) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === target;
      this._clickLockPending = false;
      if (this.locked) {
        this.lockFails = 0;
        this.fallback = false;
        this._skipNextMove = 1;
        this.dx = this.dy = 0;
      }
      if (was && !this.locked) this.emit('unlock');
      if (!was && this.locked) this.emit('lock');
    });
    document.addEventListener('pointerlockerror', () => {
      // Only switch to free-look after repeated failures on actual user clicks,
      // not on Esc-cooldown or programmatic lock attempts (map/pause close).
      if (this._clickLockPending) this._recordLockFail();
      this._clickLockPending = false;
      this.emit('lockerror');
    });
  }

  get gameplayActive() { return this.enabled && this.gameplayContext(); }

  _key(e, isDown) {
    padActive=false;
    if (!isDown) {
      this.down.delete(e.code);
      this.released.add(e.code);
      return;
    }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return;
    const active = this.gameplayActive;
    if (active && PREVENT.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (active) {
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    }
    this.emit('keydown', e.code, e);
  }

  _mouse(e, isDown) {
    if (e.button > 2) return;
    if (isDown) {
      if (!this.gameplayActive) return;
      // Clicking the canvas solely to acquire desktop pointer lock must not fire a stray shot.
      if (e.button === 0 && !this.locked && !this.fallback && !this.touch && this.target?.requestPointerLock) {
        return;
      }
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
    if (!this.gameplayActive) return;
    if (this.locked || this.fallback) {
      if (this._skipNextMove > 0) {
        this._skipNextMove--;
        this._lastMoveX = e.clientX;
        this._lastMoveY = e.clientY;
        return;
      }
      let dx = e.movementX || 0;
      let dy = e.movementY || 0;
      if (!dx && !dy && this.fallback && !this.touch && this._lastMoveX != null) {
        dx = e.clientX - this._lastMoveX;
        dy = e.clientY - this._lastMoveY;
      }
      this._lastMoveX = e.clientX;
      this._lastMoveY = e.clientY;
      this.dx += clamp(dx, -220, 220);
      this.dy += clamp(dy, -220, 220);
    }
  }

  /** Touch devices have no cursor: look deltas always apply and pointer lock is never requested. */
  enableTouch() {
    this.touch = true;
    this.fallback = true;
  }

  /** Virtual key used by on-screen controls. Mirrors a physical key press, including the `keydown` event. */
  virtualKey(code, isDown) {
    if (!isDown) {
      if (this.down.delete(code)) this.released.add(code);
      return;
    }
    if (this.down.has(code)) return;
    if (this.gameplayActive) {
      this.pressed.add(code);
      this.down.add(code);
    }
    this.emit('keydown', code, { code, shiftKey: false, repeat: false, target: null, preventDefault() {} });
  }

  /** Press or release whichever physical input is currently bound to `action`. */
  virtualAction(action, isDown) {
    const code = bindingCode(action);
    if (code === 'Mouse0' || code === 'Mouse2') {
      const button = code === 'Mouse0' ? 0 : 2;
      if (isDown) {
        if (!this.gameplayActive) return;
        if (!this.mouseDown[button]) this.mousePressed[button] = true;
        this.mouseDown[button] = true;
      } else {
        if (this.mouseDown[button]) this.mouseReleased[button] = true;
        this.mouseDown[button] = false;
      }
      return;
    }
    this.virtualKey(code, isDown);
  }

  /** Camera drag from a touch look pad, in CSS pixels. */
  addLook(dx, dy) {
    if (!this.gameplayActive) return;
    this.dx += dx;
    this.dy += dy;
  }

  _recordLockFail() {
    this.lockFails = (this.lockFails || 0) + 1;
    if (this.lockFails >= 3) this.fallback = true;
  }

  requestLock(fromClick = false) {
    if (this.locked || this.touch) return;
    this._clickLockPending = fromClick;
    try {
      if (!this.target.requestPointerLock) { this.fallback = true; this._clickLockPending = false; return; }
      const p = this.target.requestPointerLock();
      if (p && p.catch) {
        p.catch(() => {
          if (!this.locked && fromClick) this._recordLockFail();
          this._clickLockPending = false;
        });
      }
    } catch (err) {
      if (fromClick) this._recordLockFail();
      this._clickLockPending = false;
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

  matches(action, code) {
    return bindingCode(action) === (ALIAS[code] || code);
  }

  weaponSlot(code) {
    return WEAPON_ACTIONS.findIndex((action) => this.matches(action, code));
  }

  // Standard mapping. Dispatch only edges so reconnects and menu changes cannot repeat actions.
  pollController(dt, driving) {
    let pad;
    try{pad=Array.from(navigator.getGamepads?.() || []).find(p=>p?.mapping==='standard')}
    catch{/* Some embedded browsers disable controller access. */}
    if(!pad&&!this.padKeys?.size&&!padActive){
      if(settings.get('toggleAim')&&this.wasActionPressed('aim'))this.aimLatched=!this.aimLatched;
      return;
    }
    const prior=this.padKeys || new Set(), held=new Set();
    const axes=pad?.axes || [];
    const actions=['jump','crouch','interact','vehicle','weaponWheel','sprint',driving?'back':'aim',
      driving?'forward':'attack','camera','pause','horn','reload','map','life','radio','dance'];
    const menu=!this.gameplayActive;
    if(pad&&!document.hidden){
      pad.buttons.forEach((b,i)=>{if(b.pressed&&actions[i])held.add(actions[i])});
      if(axes[0]<-.32)held.add('left');
      if(axes[0]>.32)held.add('right');
      if(axes[1]<-.32)held.add('forward');
      if(axes[1]>.32)held.add('back');
      const axis=v=>Math.abs(v)>.16?v:0;
      const scale=settings.get('padSensitivity')*dt*690;
      this.addLook(axis(axes[2])*scale,axis(axes[3])*scale);
    }
    const emit=(key,down)=>key==='pause'?this.virtualKey('Escape',down):this.virtualAction(key,down);
    for(const key of prior)if(!held.has(key))emit(key,false);
    for(const key of held)if(!prior.has(key)){
      padActive=true;
      // MenuInput owns menu navigation, including A/B and focus repeats.
      if(!menu||key==='pause')emit(key,true);
    }
    if(!pad&&padActive){this.aimLatched=false;padActive=false}
    this.padKeys=held;
    if(settings.get('toggleAim') && this.wasActionPressed('aim'))this.aimLatched=!this.aimLatched;
  }

  isActionDown(action) {
    if(action==='aim' && settings.get('toggleAim'))return !!this.aimLatched;
    const code = bindingCode(action);
    if (code === 'Mouse0') return this.mouseDown[0];
    if (code === 'Mouse2') return this.mouseDown[2];
    return this.down.has(code) || this.down.has(ALTERNATE[code]);
  }

  wasActionPressed(action) {
    const code = bindingCode(action);
    if (code === 'Mouse0') return this.mousePressed[0];
    if (code === 'Mouse2') return this.mousePressed[2];
    return this.pressed.has(code) || this.pressed.has(ALTERNATE[code]);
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
    this.aimLatched=false;
    this.down.clear();
    this.mouseDown[0] = this.mouseDown[1] = this.mouseDown[2] = false;
    this._lastMoveX = this._lastMoveY = null;
    this.endFrame();
  }
}
