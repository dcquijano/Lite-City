import { settings } from '../core/Settings.js';
import { bindingLabel } from '../core/Input.js';

/** True on phones and tablets (and with `?touch=1` for testing on a desktop). */
export function detectTouch() {
  try {
    const flag = new URLSearchParams(location.search).get('touch');
    if (flag === '1') return true;
    if (flag === '0') return false;
    if (window.Capacitor?.isNativePlatform?.()) return true;
    return window.matchMedia('(pointer: coarse)').matches && (navigator.maxTouchPoints || 0) > 0;
  } catch {
    return false;
  }
}

const STICK_RADIUS = 58; // px of knob travel
const STICK_DEAD = 0.26;
const SPRINT_AT = 0.94;
const LOOK_GAIN = 1.9; // touch px -> mouse-equivalent px

// r / b are offsets from the bottom-right corner, in px.
const PAD = [
  // on foot
  { mode: 'foot', label: 'FIRE', action: 'attack', size: 90, r: 18, b: 18, cls: 'primary no-swim' },
  { mode: 'foot', label: 'JUMP', action: 'jump', size: 66, r: 120, b: 20 },
  { mode: 'foot', label: 'USE', action: 'interact', size: 56, r: 18, b: 118, hint: true },
  { mode: 'foot', label: 'CAR', action: 'vehicle', size: 56, r: 88, b: 104, hint: true },
  { mode: 'foot', label: 'AIM', action: 'aim', size: 54, r: 156, b: 100, cls: 'no-swim' },
  { mode: 'foot', label: 'RELOAD', action: 'reload', size: 48, r: 18, b: 186, small: true, cls: 'no-swim' },
  { mode: 'foot', label: 'GUNS', action: 'weaponWheel', size: 48, r: 80, b: 172, small: true, cls: 'no-swim' },
  { mode: 'foot', label: 'VIEW', action: 'camera', size: 45, r: 204, b: 166, small: true },
  { mode: 'foot', label: 'DANCE', action: 'dance', size: 46, r: 144, b: 166, small: true, cls: 'no-swim' },
  { mode: 'foot', label: 'DUCK', action: 'crouch', size: 48, r: 202, b: 22, small: true },
  // driving
  { mode: 'veh', label: 'GAS', action: 'forward', size: 96, r: 18, b: 18, cls: 'primary' },
  { mode: 'veh', label: 'BRAKE', action: 'back', size: 72, r: 126, b: 18 },
  { mode: 'veh', label: 'DRIFT', action: 'jump', size: 56, r: 210, b: 22, small: true },
  { mode: 'veh', label: 'EXIT', action: 'vehicle', size: 56, r: 18, b: 126, hint: true },
  { mode: 'veh', label: 'USE', action: 'interact', size: 56, r: 88, b: 112, hint: true },
  { mode: 'veh', label: 'HORN', action: 'horn', size: 48, r: 156, b: 108, small: true },
  { mode: 'veh', label: 'CAM', action: 'camera', size: 48, r: 214, b: 108, small: true },
  { mode: 'veh', label: 'RADIO', action: 'radio', size: 48, r: 18, b: 194, small: true },
  { mode: 'veh', label: 'FIRE', action: 'attack', size: 62, r: 80, b: 178, cls: 'primary cannon' },
];

const TOP = [
  { label: 'MAP', action: 'map' },
  { label: 'LIFE', action: 'life' },
  { label: 'PAUSE', key: 'Escape' },
];

/**
 * On-screen controls for phones and tablets. They feed the same `Input` object as the keyboard
 * and mouse, so rebinding, menus and every gameplay system behave identically.
 */
export class TouchControls {
  constructor(game) {
    this.game = game;
    this.input = game.input;
    this.visible = false;
    this.mode = 'foot';
    this.buttons = [];
    this.stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.stickState = { forward: false, back: false, left: false, right: false, sprint: false };
    this.look = { id: null, x: 0, y: 0 };
    document.documentElement.dataset.touch = 'true';
    this.build();
  }

  build() {
    const root = document.createElement('div');
    root.id = 'touch-ui';
    root.className = 'hidden';
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    const lookPad = document.createElement('div');
    lookPad.id = 'touch-look';
    const movePad = document.createElement('div');
    movePad.id = 'touch-move';
    this.base = document.createElement('div');
    this.base.className = 'stick-base';
    this.knob = document.createElement('div');
    this.knob.className = 'stick-knob';
    this.base.append(this.knob);
    movePad.append(this.base);

    root.append(lookPad, movePad);
    this.bindLook(lookPad);
    this.bindStick(movePad);

    const top = document.createElement('div');
    top.className = 'touch-top';
    for (const def of TOP) top.append(this.makeButton({ ...def, size: 0 }, 'touch-chip'));
    root.append(top);

    for (const def of PAD) {
      const el = this.makeButton(def, 'touch-btn' + (def.cls ? ` ${def.cls}` : '') + (def.small ? ' small' : ''));
      el.dataset.mode = def.mode;
      el.dataset.action=def.action;
      if (def.action === 'crouch') this.dive = el;
      if (def.mode === 'foot' && def.action === 'jump') this.rise = el;
      if (def.mode === 'veh' && def.action === 'attack') this.cannon = el;
      el.style.width = el.style.height = `${def.size}px`;
      el.style.right = `calc(${def.r}px + env(safe-area-inset-right, 0px))`;
      el.style.bottom = `calc(${def.b}px + env(safe-area-inset-bottom, 0px))`;
      root.append(el);
    }

    this.root = root;
    document.getElementById('app').append(root);
    this.setMode('foot');
  }

  makeButton(def, cls) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = cls;
    el.append(document.createTextNode(def.label));
    if (def.hint) {
      const hint = document.createElement('small');
      hint.textContent = bindingLabel(def.action);
      el.append(hint);
    }
    const press = (down) => {
      if (def.key) this.input.virtualKey(def.key, down);
      else this.input.virtualAction(def.action, down);
    };
    // Changing screens on pointerdown allows the synthesized click to hit a tab below.
    if (cls === 'touch-chip' && def.action) {
      el.addEventListener('click', e=>{e.preventDefault();e.stopPropagation();press(true);press(false);});
      el.releaseNow=()=>{};
      this.buttons.push(el);
      return el;
    }
    const release = (e) => {
      if (!el.classList.contains('down')) return;
      el.classList.remove('down');
      press(false);
      if (e?.pointerId != null && el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
      this.game.audio.init();
      if (el.classList.contains('down')) return;
      el.classList.add('down');
      navigator.vibrate?.(8);
      press(true);
    });
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
    el.releaseNow = () => release(null);
    this.buttons.push(el);
    return el;
  }

  bindStick(pad) {
    const move = (e) => {
      if (e.pointerId !== this.stick.id) return;
      let dx = e.clientX - this.stick.ox;
      let dy = e.clientY - this.stick.oy;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) { dx = (dx / len) * STICK_RADIUS; dy = (dy / len) * STICK_RADIUS; }
      this.stick.x = dx / STICK_RADIUS;
      this.stick.y = dy / STICK_RADIUS;
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.applyStick();
    };
    const end = (e) => {
      if (e.pointerId !== this.stick.id) return;
      this.resetStick();
    };
    pad.addEventListener('pointerdown', (e) => {
      if (this.stick.id !== null) return;
      e.preventDefault();
      pad.setPointerCapture?.(e.pointerId);
      this.game.audio.init();
      this.stick.id = e.pointerId;
      this.stick.ox = e.clientX;
      this.stick.oy = e.clientY;
      this.base.style.left = `${e.clientX}px`;
      this.base.style.top = `${e.clientY}px`;
      this.base.classList.add('active');
      move(e);
    });
    pad.addEventListener('pointermove', move);
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    pad.addEventListener('lostpointercapture', end);
  }

  applyStick() {
    const { x, y } = this.stick;
    const mag = Math.hypot(x, y);
    const next = {
      left: x < -STICK_DEAD,
      right: x > STICK_DEAD,
      forward: y < -STICK_DEAD,
      back: y > STICK_DEAD,
      sprint: mag >= SPRINT_AT && this.mode === 'foot',
    };
    for (const action of Object.keys(next)) {
      if (next[action] !== this.stickState[action]) {
        this.stickState[action] = next[action];
        this.input.virtualAction(action, next[action]);
      }
    }
  }

  resetStick() {
    this.stick.id = null;
    this.stick.x = this.stick.y = 0;
    this.knob.style.transform = '';
    this.base.classList.remove('active');
    this.applyStick();
  }

  bindLook(pad) {
    pad.addEventListener('pointerdown', (e) => {
      if (this.look.id !== null) return;
      e.preventDefault();
      pad.setPointerCapture?.(e.pointerId);
      this.game.audio.init();
      this.look.id = e.pointerId;
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.look.id) return;
      const gain=LOOK_GAIN*settings.get('touchSensitivity');
      this.input.addLook((e.clientX - this.look.x) * gain, (e.clientY - this.look.y) * gain);
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    });
    const end = (e) => { if (e.pointerId === this.look.id) this.look.id = null; };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    pad.addEventListener('lostpointercapture', end);
  }

  setMode(mode) {
    this.mode = mode;
    this.root.dataset.mode = mode;
    if (mode !== 'foot' && this.stickState.sprint) {
      this.stickState.sprint = false;
      this.input.virtualAction('sprint', false);
    }
  }

  releaseAll() {
    for (const button of this.buttons) button.releaseNow();
    this.look.id = null;
    if (this.stick.id !== null) this.resetStick();
  }

  /** Called every frame: shown only while playing with no menu open. */
  sync(active, inVehicle) {
    const trip=this.game.excursions?.active;
    if(this.trip!==trip){
      this.trip=trip;
      const actions={
        meeting:['interact'],ferry:['interact'],cafe:['interact','jump'],house:['interact'],mall:['interact'],
        course:['jump','forward','back','vehicle','interact'],tunnel:['jump','forward','back','vehicle','interact'],
        boat:['jump','vehicle','interact'],ski:['jump','vehicle','interact','camera'],
        plane:['camera','jump','crouch','interact','reload'],heli:['camera','jump','crouch','interact','reload']
      }[trip];
      for(const b of this.buttons){
        const hide=actions&&(b.dataset.action?!actions.includes(b.dataset.action):!b.textContent.startsWith('PAUSE'));
        if(hide)b.releaseNow();
        b.style.visibility=hide?'hidden':'';
        if(b.dataset.action==='reload')b.textContent=trip?'RESET':'RELOAD';
      }
    }
    const scale=Math.min(settings.get('touchScale'),Math.max(.85,window.innerHeight/330));
    if(this.scale!==scale){
      this.scale=scale;
      for(const el of this.buttons)if(el.dataset.mode)el.style.zoom=scale;
    }
    const swimming = !!this.game.player?.swimming&&!trip;
    if (swimming !== this.swimming) {
      this.swimming = swimming;
      this.root.dataset.swim = swimming ? 'true' : 'false';
      this.dive.textContent = swimming ? 'DIVE' : 'DUCK';
      this.rise.textContent = swimming ? 'RISE' : 'JUMP';
      if (swimming) {
        for (const btn of this.buttons) if (btn.classList.contains('no-swim')) btn.releaseNow();
      }
    }
    if(this.wasAir!==!!this.game.excursions?.air||this.lastTrip!==trip){
      this.lastTrip=trip;this.wasAir=!!this.game.excursions?.air;
      this.dive.textContent=swimming||trip&&this.wasAir?'DIVE':'DUCK';
      this.rise.textContent=swimming||trip&&this.wasAir?'RISE':'JUMP';
    }
    const cannon = !!this.game.player?.inVehicle?.turret;
    if (!cannon) this.cannon.releaseNow();
    this.cannon.classList.toggle('hidden', !cannon);
    const mode = inVehicle ? 'veh' : 'foot';
    if (mode !== this.mode) {
      this.releaseAll();
      this.setMode(mode);
    }
    if (active === this.visible) return;
    this.visible = active;
    if (!active) this.releaseAll();
    this.root.classList.toggle('hidden', !active);
  }
}
