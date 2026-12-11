import { ACTIONS, bindingLabel, rebind } from '../core/Input.js';
import { settings } from '../core/Settings.js';

const CONTROL = 'button:not(:disabled):not(.disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]';

export class MenuInput {
  constructor(game) {
    this.game = game;
    this.screen = null;
    this.focusMemory = new WeakMap();
    this.bindButtons = new Map();
    this.listening = null;
    this.padAccept = false;
    this.padBack = false;
    this.padDirection = '';
    this.padRepeatAt = 0;
    this.gamepadsEnabled = typeof navigator.getGamepads === 'function';
    this.status = document.getElementById('binding-status');
    this.buildBindings(document.getElementById('key-bindings'));
    document.getElementById('btn-reset-bindings')?.addEventListener('click', () => {
      this.cancelBinding('Default bindings restored.');
      settings.set('bindings', {});
      game.audio.click();
    });

    for (const field of document.querySelectorAll('[data-setting]')) {
      const label = field.closest('.row')?.querySelector('label');
      if (label) {
        field.id ||= `setting-${field.dataset.setting}`;
        label.htmlFor = field.id;
      }
    }

    window.addEventListener('keydown', (event) => this.onKey(event), true);
    window.addEventListener('pointerdown', (event) => {
      if (this.listening && !this.listening.contains(event.target)) this.cancelBinding();
    }, true);
    settings.on('change', (key) => {
      if (key === 'bindings') this.refreshBindings();
      if (key === 'uiScale' || key === 'subtitleSize' || key === 'colorblind') this.applyAccessibility();
    });
    this.applyAccessibility();
  }

  applyAccessibility() {
    const root = document.documentElement;
    root.style.setProperty('--ui-scale', settings.get('uiScale'));
    root.style.setProperty('--sub-size', `${settings.get('subtitleSize')}px`);
    root.dataset.colorblind = String(!!settings.get('colorblind'));
  }

  buildBindings(list) {
    if (!list) return;
    for (const [name, [label]] of Object.entries(ACTIONS)) {
      const row = document.createElement('div');
      row.className = 'key-row';
      const text = document.createElement('span');
      text.textContent = label;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'key-bind-btn';
      button.dataset.action = name;
      button.addEventListener('click', () => {
        this.cancelBinding();
        this.listening = button;
        button.classList.add('listening');
        button.textContent = 'Press a key';
        this.status.textContent = `Choose a key for ${label.toLowerCase()}. Escape cancels.`;
        this.game.audio.click();
      });
      this.bindButtons.set(name, button);
      row.append(text, button);
      list.append(row);
    }
    this.refreshBindings();
  }

  refreshBindings() {
    for (const [name, button] of this.bindButtons) {
      const key = bindingLabel(name);
      button.textContent = button === this.listening ? 'Press a key' : key;
      button.setAttribute('aria-label', `${ACTIONS[name][0]}: ${key}. Change key.`);
    }
  }

  cancelBinding(message = '') {
    if (this.listening) {
      this.listening.classList.remove('listening');
      this.listening.textContent = bindingLabel(this.listening.dataset.action);
      this.listening = null;
    }
    if (this.status) this.status.textContent = message;
  }

  setScreen(screen) {
    const active = document.activeElement;
    if (screen === this.screen) {
      if (screen && !screen.contains(active)) this.focusFirst();
      return;
    }
    if (this.screen?.contains(active)) this.focusMemory.set(this.screen, active);
    active?.classList.remove('nav-focus');
    this.cancelBinding();
    this.screen = screen;
    this.game.input.reset();
    if (screen) this.focusFirst();
  }

  controls(includeInactiveTabs = false) {
    if (!this.screen) return [];
    return [...this.screen.querySelectorAll(CONTROL)].filter((el) =>
      (el.tabIndex >= 0 || (includeInactiveTabs && el.matches('[role="tab"]'))) && el.getClientRects().length && !el.closest('[inert]'));
  }

  focusFirst() {
    const controls = this.controls();
    const prev = this.focusMemory.get(this.screen);
    const next = controls.includes(prev) ? prev : controls.find((el) => el.hasAttribute('data-menu-focus')) || controls[0];
    next?.focus({ preventScroll: !prev });
    return next;
  }

  moveFocus(direction, gamepad = false) {
    const controls = this.controls(gamepad);
    if (!controls.length) return;
    const active = document.activeElement;
    const index = controls.indexOf(active);
    active?.classList.remove('nav-focus');
    const next = controls[index < 0 ? 0 : (index + direction + controls.length) % controls.length];
    next.focus();
    if (gamepad) next.classList.add('nav-focus');
    if (next !== active) this.game.audio.hover();
  }

  onKey(event) {
    if (!this.screen || event.defaultPrevented) return;
    if (this.listening) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.code === 'Escape') {
        this.cancelBinding('Key change canceled.');
        return;
      }
      if (event.ctrlKey || event.metaKey) return;
      const action = this.listening.dataset.action;
      const error = rebind(action, event.code);
      if (error) {
        this.status.textContent = error;
        this.game.audio.error();
      } else {
        this.cancelBinding(`${ACTIONS[action][0]}: ${bindingLabel(action)}.`);
        this.game.audio.click();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.screen.id === 'screen-weapons' && !(event.code === 'Tab' && event.shiftKey)
      && this.game.input.matches('weaponWheel', event.code)) return;

    const active = document.activeElement;
    active?.classList.remove('nav-focus');
    if (event.code === 'Tab') {
      const controls = this.controls();
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (active === edge || !controls.includes(active)) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
      }
      return;
    }
    if (active?.matches('input, select, textarea, canvas, [role="application"]')) return;
    if (active?.matches('#pause-tabs [role="tab"]') && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) return;
    if (event.code === 'ArrowDown' || event.code === 'ArrowRight' || event.code === 'ArrowUp' || event.code === 'ArrowLeft') {
      event.preventDefault();
      this.moveFocus(event.code === 'ArrowDown' || event.code === 'ArrowRight' ? 1 : -1);
    }
  }

  update(now = performance.now()) {
    if (!this.screen || !this.gamepadsEnabled) return;
    let pads;
    try { pads = navigator.getGamepads(); }
    catch { this.gamepadsEnabled = false; return; }
    let pad;
    for (const candidate of pads) {
      if (candidate?.mapping === 'standard') { pad = candidate; break; }
    }
    const accept = !!pad?.buttons[0]?.pressed;
    const back = !!pad?.buttons[1]?.pressed;
    const triggerAccept = accept && !this.padAccept;
    const triggerBack = back && !this.padBack;
    this.padAccept = accept;
    this.padBack = back;
    if (!pad) return;

    if (triggerBack) {
      if (this.listening) this.cancelBinding('Key change canceled.');
      else this.game.onKey('Escape');
      return;
    }
    if (triggerAccept) {
      const focused = this.screen.contains(document.activeElement) ? document.activeElement : this.focusFirst();
      if (focused?.matches('button, input[type="checkbox"], a[href], [role="button"]')) focused.click();
      return;
    }
    if (this.listening) return;

    const up = pad.buttons[12]?.pressed || pad.axes[1] < -0.55;
    const down = pad.buttons[13]?.pressed || pad.axes[1] > 0.55;
    const left = pad.buttons[14]?.pressed || pad.axes[0] < -0.55;
    const right = pad.buttons[15]?.pressed || pad.axes[0] > 0.55;
    const direction = up ? 'up' : down ? 'down' : left ? 'left' : right ? 'right' : '';
    const first = direction !== this.padDirection;
    this.padDirection = direction;
    if (!direction || (!first && now < this.padRepeatAt)) return;
    this.padRepeatAt = now + (first ? 310 : 125);

    const active = document.activeElement;
    const horizontal = left || right;
    const delta = up || left ? -1 : 1;
    if (horizontal && this.screen.contains(active) && active.matches('input[type="range"], select')) {
      if (active.matches('select')) {
        const next = active.selectedIndex + delta;
        if (!active.options[next] || active.options[next].disabled) return;
        active.selectedIndex = next;
      } else if (delta > 0) active.stepUp();
      else active.stepDown();
      active.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    this.moveFocus(delta, true);
  }
}
