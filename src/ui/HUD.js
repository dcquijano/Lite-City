import { fmtMoney, fmtTime, clamp } from '../utils/math.js';
import { settings } from '../core/Settings.js';
import { Minimap } from './Minimap.js';
import { weaponIcon } from './icons.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const GAUGE_START = 135, GAUGE_SWEEP = 270;
const polar = (r, deg) => [100 + r * Math.cos((deg * Math.PI) / 180), 100 + r * Math.sin((deg * Math.PI) / 180)];

/** In-game heads-up display. */
export class HUD {
  constructor(game) {
    this.game = game;
    this.root = $('hud');
    this.el = {
      cash: $('cash-val'), cashWrap: $('hud-cash'), stars: $('hud-stars'), clock: $('clock-val'), weather: $('weather-val'),
      hp: $('bar-hp'), hpT: $('bar-hp-t'), armor: $('bar-armor'), stamina: $('bar-stamina'),
      obj: $('hud-objective'), objTitle: $('obj-title'), objLines: $('obj-lines'), objTimer: $('obj-timer'),
      wIcon: $('weapon-icon'), wName: $('weapon-name'), wAmmo: $('weapon-ammo'),
      speedo: $('hud-speedo'), speed: $('speed-val'), speedVeh: $('speed-veh'), vehBar: $('bar-veh'), radio: $('speed-radio'),
      prompt: $('hud-prompt'), toasts: $('hud-toasts'), banner: $('hud-banner'), bannerT: $('banner-title'), bannerS: $('banner-sub'),
      arrest: $('hud-arrest'), arrestFill: $('arrest-fill'), fps: $('hud-fps'), lock: $('hud-lock'), damage: $('hud-damage'),
      cross: $('crosshair'), hit: $('hitmarker'), wp: $('hud-waypoint'), hint: $('hud-pickup-hint'),
    };
    this.minimap = new Minimap(game);
    this._cash = -1;
    this._stars = -1;
    this._flash = false;
    this._prompt = '';
    this._bannerT = 0;
    this._hintT = 0;
    this._objKey = '';
    this._weaponKey = '';
    this._cashShown = 0;
    this.toastCount = 0;
    this._gaugeMax = 0;
    this._gaugeEl = { ticks: $('gauge-ticks'), needle: $('gauge-needle') };
    this._needle = 0;
  }

  /** (Re)build gauge tick marks for a vehicle's speed range. */
  buildGauge(maxKmh) {
    if (maxKmh === this._gaugeMax) return;
    this._gaugeMax = maxKmh;
    const g = this._gaugeEl.ticks;
    g.innerHTML = '';
    const step = maxKmh > 150 ? 10 : 5;
    for (let v = 0; v <= maxKmh; v += step) {
      const major = v % (step * 2) === 0;
      const a = GAUGE_START + (v / maxKmh) * GAUGE_SWEEP;
      const [x1, y1] = polar(major ? 76 : 83, a), [x2, y2] = polar(90, a);
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('class', 'g-tick' + (major ? ' major' : '') + (v > maxKmh * 0.85 ? ' red' : ''));
      g.appendChild(l);
      if (major && v % (step * 4) === 0) {
        const [tx, ty] = polar(63, a);
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', tx); t.setAttribute('y', ty + 4); t.setAttribute('class', 'g-num');
        t.textContent = v;
        g.appendChild(t);
      }
    }
  }

  show() { this.root.classList.remove('hidden'); }
  hide() { this.root.classList.add('hidden'); }

  toast(msg, kind = 'info', ms = 2200) {
    // collapse duplicates
    const last = this.el.toasts.lastElementChild;
    if (last && last.dataset.msg === msg) {
      last.classList.remove('out');
      clearTimeout(last._t);
      last._t = setTimeout(() => this._dismiss(last), ms);
      return;
    }
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = msg;
    d.dataset.msg = msg;
    this.el.toasts.appendChild(d);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstElementChild.remove();
    d._t = setTimeout(() => this._dismiss(d), ms);
  }
  _dismiss(d) {
    d.classList.add('out');
    setTimeout(() => d.remove(), 450);
  }

  banner(title, sub = '', kind = '', ms = 3500) {
    const b = this.el.banner;
    this.el.bannerT.textContent = title;
    this.el.bannerS.textContent = sub;
    b.className = kind;
    b.classList.remove('hidden');
    b.style.animation = 'none';
    void b.offsetWidth;
    b.style.animation = '';
    this._bannerT = ms / 1000;
  }

  hint(text, ms = 1200) {
    this.el.hint.textContent = text;
    this.el.hint.classList.remove('hidden');
    this._hintT = ms / 1000;
  }

  flashDamage(a = 0.5) {
    this.el.damage.style.opacity = String(clamp(0.35 + a, 0, 1));
    clearTimeout(this._dmgT);
    this._dmgT = setTimeout(() => { this.el.damage.style.opacity = '0'; }, 140);
  }

  hitMarker() {
    const h = this.el.hit;
    h.classList.remove('show');
    void h.offsetWidth;
    h.classList.add('show');
    this.game.audio.hitMarker();
  }

  setWanted(n, flashing) {
    if (n !== this._stars) {
      this._stars = n;
      [...this.el.stars.children].forEach((s, i) => s.classList.toggle('on', i < n));
    }
    if (flashing !== this._flash) {
      this._flash = flashing;
      this.el.stars.classList.toggle('flash', !!flashing && n > 0);
    }
  }

  setArrest(f) {
    const on = f > 0.02;
    this.el.arrest.classList.toggle('hidden', !on);
    if (on) this.el.arrestFill.style.width = `${clamp(f, 0, 1) * 100}%`;
  }

  setObjective(o) {
    const e = this.el;
    if (!o) {
      if (this._objKey !== '') { e.obj.classList.add('hidden'); this._objKey = ''; }
      return;
    }
    e.obj.classList.remove('hidden');
    const key = o.title + '|' + o.lines.join('|');
    if (key !== this._objKey) {
      this._objKey = key;
      e.objTitle.textContent = o.title;
      e.objLines.innerHTML = '';
      for (const l of o.lines) {
        const d = document.createElement('div');
        d.textContent = l;
        e.objLines.appendChild(d);
      }
    }
    if (o.timer != null) {
      e.objTimer.textContent = fmtTime(o.timer);
      e.objTimer.classList.toggle('warn', o.timer < 10);
      e.objTimer.style.display = '';
    } else e.objTimer.style.display = 'none';
  }

  updateWeapon() {
    const g = this.game;
    if (!g.combat) return;
    const w = g.combat.currentWeapon, st = g.combat.state;
    const e = this.el;
    e.wIcon.innerHTML = weaponIcon(w.id);
    e.wName.textContent = w.name;
    if (w.type === 'ranged') {
      e.wAmmo.innerHTML = `${st.mag}<small> / ${st.reserve}</small>`;
      e.wAmmo.classList.toggle('empty', st.mag === 0 && st.reserve === 0);
    } else {
      e.wAmmo.textContent = '—';
      e.wAmmo.classList.remove('empty');
    }
  }

  setPrompt(html) {
    if (html === this._prompt) return;
    this._prompt = html;
    if (!html) this.el.prompt.classList.add('hidden');
    else { this.el.prompt.innerHTML = html; this.el.prompt.classList.remove('hidden'); }
  }

  /** Per-frame refresh. */
  update(dt, fps) {
    const g = this.game, p = g.player, e = this.el;
    // cash (animated)
    const cash = g.economy.cash;
    if (cash !== this._cash) {
      if (this._cash >= 0 && cash > this._cash) {
        e.cashWrap.classList.remove('pop'); void e.cashWrap.offsetWidth; e.cashWrap.classList.add('pop');
      }
      this._cash = cash;
    }
    this._cashShown += (cash - this._cashShown) * Math.min(1, dt * 8);
    if (Math.abs(this._cashShown - cash) < 1) this._cashShown = cash;
    e.cash.textContent = Math.floor(this._cashShown).toLocaleString('en-US');

    e.hp.style.width = `${clamp(p.health, 0, 100)}%`;
    e.hpT.textContent = Math.ceil(p.health);
    e.armor.style.width = `${clamp(p.armor, 0, 100)}%`;
    e.stamina.style.width = `${clamp(p.stamina, 0, 100)}%`;
    e.stamina.style.opacity = p.exhausted ? 0.5 : 1;
    e.clock.textContent = g.env.clockString;
    e.weather.textContent = g.env.stormF > 0.35 ? '⛈'
      : g.env.rainF > 0.25 ? '🌧'
        : g.env.fogF > 0.45 ? '🌫'
          : g.env.overcastF > 0.45 ? '☁'
            : g.env.isNight ? '🌙' : '☀';

    // speedometer
    const v = p.inVehicle;
    if (v) {
      e.speedo.classList.remove('hidden');
      const maxKmh = Math.ceil((v.type.maxSpeed * 3.6 * 1.1) / 20) * 20;
      this.buildGauge(maxKmh);
      this._needle += (Math.min(v.speedKmh, maxKmh) - this._needle) * Math.min(1, dt * 10);
      this._gaugeEl.needle.setAttribute('transform', `rotate(${GAUGE_START + 90 + (this._needle / maxKmh) * GAUGE_SWEEP} 100 100)`);
      e.speed.textContent = Math.round(v.speedKmh);
      e.speedVeh.textContent = v.type.name;
      e.vehBar.style.width = `${v.healthPct * 100}%`;
      e.vehBar.style.background = v.healthPct < 0.3 ? 'linear-gradient(#ff8a8a,#d12a2a)' : '';
      e.radio.textContent = g.audio.radioOn ? `♪ ${g.radioName || ''}` : '';
    } else e.speedo.classList.add('hidden');

    // crosshair
    const w = g.combat.currentWeapon;
    const showCross = !v && p.alive && w.type === 'ranged' && g.state === 'playing';
    e.cross.classList.toggle('on', showCross);
    e.cross.classList.toggle('aim', p.aiming);

    // fps
    e.fps.classList.toggle('hidden', !settings.get('showFps'));
    if (settings.get('showFps')) e.fps.textContent = `${Math.round(fps)} FPS · ${g.frameMsEMA.toFixed(1)} ms · ${Math.round(g.dynRes * 100)}%`;

    // banner / hint timers
    if (this._bannerT > 0) {
      this._bannerT -= dt;
      if (this._bannerT <= 0) e.banner.classList.add('hidden');
    }
    if (this._hintT > 0) {
      this._hintT -= dt;
      if (this._hintT <= 0) e.hint.classList.add('hidden');
    }

    // waypoint distance
    const wp = g.waypoint;
    if (wp) {
      const d = Math.hypot(wp.x - p.x, wp.z - p.z);
      e.wp.classList.remove('hidden');
      e.wp.textContent = `⚑ ${d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m'}`;
      if (d < 6) { g.waypoint = null; g.hud.toast('Waypoint reached', 'good', 1500); }
    } else e.wp.classList.add('hidden');

    // minimap
    this.minimap.draw(dt, g.getBlips(), g.waypoint);
  }
}
