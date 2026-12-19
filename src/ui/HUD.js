import { bindingLabel } from '../core/Input.js';
import { Vector3 } from 'three';
import { fmtMoney, fmtTime, clamp } from '../utils/math.js';
import { settings } from '../core/Settings.js';
import { Minimap } from './Minimap.js';
import { uiIcon, weaponIcon } from './icons.js';
import { DISPATCH, MAX_WANTED } from '../police/Dispatch.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const GAUGE_START = 135, GAUGE_SWEEP = 270;
const polar = (r, deg) => [100 + r * Math.cos((deg * Math.PI) / 180), 100 + r * Math.sin((deg * Math.PI) / 180)];
const formatDistance = (meters) => meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;

function meter(fill, value) {
  const width = `${clamp(Math.round(value), 0, 100)}%`;
  if (fill.style.width === width) return;
  fill.style.width = width;
  fill.parentElement.setAttribute('aria-valuenow', width.slice(0, -1));
}

/** In-game heads-up display. */
export class HUD {
  constructor(game) {
    this.game = game;
    this.root = $('hud');
    this.el = {
      cash: $('cash-val'), cashWrap: $('hud-cash'), cashDelta: $('hud-cash-delta'), stars: $('hud-stars'), clock: $('clock-val'), weather: $('weather-val'),
      hp: $('bar-hp'), hpT: $('bar-hp-t'), armor: $('bar-armor'), stamina: $('bar-stamina'),
      obj: $('hud-objective'), objTitle: $('obj-title'), objLines: $('obj-lines'), objTimer: $('obj-timer'), objDistance: $('obj-dist'),
      wIcon: $('weapon-icon'), wName: $('weapon-name'), wAmmo: $('weapon-ammo'), reload: $('weapon-reload'),
      speedo: $('hud-speedo'), speed: $('speed-val'), speedRpm: $('speed-rpm'), speedVeh: $('speed-veh'), vehBar: $('bar-veh'), gear: $('speed-gear'), condition: $('speed-dmg-value'), radio: $('speed-radio'),
      fuelBar: $('bar-fuel'), fuelVal: $('fuel-val'), tempBar: $('bar-temp'), tempVal: $('temp-val'),
      prompt: $('hud-prompt'), toasts: $('hud-toasts'), banner: $('hud-banner'), bannerT: $('banner-title'), bannerS: $('banner-sub'),
      arrest: $('hud-arrest'), arrestFill: $('arrest-fill'), fps: $('hud-fps'), dev: $('hud-dev'), lock: $('hud-lock'), damage: $('hud-damage'),
      lowHealth: $('hud-lowhp'), dirDamage: $('hud-dir-dmg'), subtitle: $('hud-subtitle'),
      cross: $('crosshair'), hit: $('hitmarker'), wp: $('hud-waypoint'), hint: $('hud-pickup-hint'),
    };
    this.el.stars.innerHTML = ('<i>' + uiIcon('star') + '</i>').repeat(MAX_WANTED);
    this.root.querySelector('.bar-ico.hp').innerHTML = uiIcon('heart');
    this.root.querySelector('.bar-ico.armor').innerHTML = uiIcon('shield');
    this.root.querySelector('.bar-ico.stamina').innerHTML = uiIcon('bolt');
    $('speed-dmg-icon').innerHTML = uiIcon('wrench');
    this._hpGhost = this.el.hp.previousElementSibling;
    this._reloadFill = this.el.reload.firstElementChild;
    this.minimap = new Minimap(game);
    this._cash = -1;
    this._stars = -1;
    this._prompt = '';
    this._promptProjection = new Vector3();
    this._damageSourceX = 0;
    this._damageSourceZ = 0;
    this._damageDirectionTime = 0;
    this._bannerT = 0;
    this._hintT = 0;
    this._subtitleT = 0;
    this._objKey = '';
    this._objDistance = null;
    this._weaponKey = '';
    this._cashShown = 0;
    this._gaugeMax = 0;
    this._mapElapsed = 0;
    this._gaugeEl = { ticks: $('gauge-ticks'), arc: $('gauge-arc'), rpmArc: $('rpm-arc') };
    this._needle = 0;
    this._rpmNeedle = 0;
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

  subtitle(text, durationMs = 3000) {
    this.el.subtitle.style.fontSize='var(--sub-size,16px)';
    this.el.subtitle.textContent = text;
    this.el.subtitle.classList.toggle('hidden', !text);
    this._subtitleT = text ? durationMs / 1000 : 0;
  }

  flashDamage(a = 0.5, sourceX, sourceZ) {
    this.el.damage.style.opacity = String(clamp(0.35 + a, 0, 1));
    clearTimeout(this._dmgT);
    this._dmgT = setTimeout(() => { this.el.damage.style.opacity = '0'; }, 140);
    if (Number.isFinite(sourceX) && Number.isFinite(sourceZ)) {
      this._damageSourceX = sourceX;
      this._damageSourceZ = sourceZ;
      this._damageDirectionTime = 0.8;
    }
  }

  hitMarker() {
    const h = this.el.hit;
    h.classList.remove('show');
    void h.offsetWidth;
    h.classList.add('show');
    this.game.audio.hitMarker();
  }

  setWanted(n, pursuing, cooldownFraction = 0) {
    if (n !== this._stars) {
      this._stars = n;
      const unit = DISPATCH[n].unit;
      const label = unit === 'police' ? '' : unit.toUpperCase();
      for (let i = 0; i < MAX_WANTED; i++) this.el.stars.children[i].classList.toggle('on', i < n);
      this.el.stars.dataset.unit = label;
      this.el.stars.setAttribute('aria-label', `Wanted level ${n} of ${MAX_WANTED} ${label}`.trim());
    }
    this.el.stars.classList.toggle('chase', !!pursuing && n > 0);
    this.el.stars.classList.toggle('cooldown', !pursuing && n > 0);
    this.el.stars.style.opacity = 1 - clamp(cooldownFraction, 0, 1) * 0.55;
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
      this._objDistance = null;
      return;
    }
    this._objDistance = o.distance ?? null;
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
    if (g.player.swimming) {
      if (this._weaponKey !== 'depth') {
        this._weaponKey = 'depth';
        this.el.wIcon.innerHTML = uiIcon('water');
        this.el.wName.textContent = 'Water depth';
        this.el.wAmmo.classList.remove('empty');
        this._depth = null;
      }
      const p = g.player, air = Math.ceil(p.air);
      const depth = p.diveDepth.toFixed(1) + ' / ' + p.waterDepth.toFixed(1) + ' m';
      const label = p.surfacing ? 'Resurfacing' : p.diveDepth > .55 ? 'Air ' + air + '%' :
        g.input.touch ? 'Dive / Rise' : bindingLabel('crouch') + ' ↓  ' + bindingLabel('jump') + ' ↑';
      if (depth + label !== this._depth) {
        this._depth = depth + label;
        this.el.wName.textContent = label;
        this.el.wAmmo.textContent = depth;
        this.el.wAmmo.classList.toggle('empty', air < 20);
      }
      return;
    }
    if (g.player.inVehicle?.turret) {
      this._weaponKey = 'cannon';
      this.el.wIcon.innerHTML = weaponIcon('cannon');
      this.el.wName.textContent = 'Tank cannon';
      this.el.wAmmo.classList.remove('empty');
      this.el.wAmmo.textContent = '∞';
      return;
    }
    const w = g.combat.currentWeapon, st = g.combat.state;
    const key = `${w.id}:${st?.mag}:${st?.reserve}:${!!g.cheats?.ammo}`;
    if (key === this._weaponKey) return;
    this._weaponKey = key;
    const e = this.el;
    e.wIcon.innerHTML = weaponIcon(w.id);
    e.wName.textContent = w.name;
    if (w.type === 'ranged') {
      e.wAmmo.innerHTML = g.cheats?.ammo ? '∞' : `${st.mag}<small> / ${st.reserve}</small>`;
      e.wAmmo.classList.toggle('empty', !g.cheats?.ammo && st.mag === 0 && st.reserve === 0);
    } else {
      e.wAmmo.textContent = '—';
      e.wAmmo.classList.remove('empty');
    }
  }

  setPrompt(html, x, y, z) {
    const e = this.el.prompt;
    if (html !== this._prompt) {
      this._prompt = html;
      e.innerHTML = html || '';
      e.classList.toggle('hidden', !html);
    }
    // Keep the cannon sight clear, including when parked near an interaction.
    const hasAnchor = !!html && !this.game.player.inVehicle?.turret &&
      Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
    if (hasAnchor) this._promptProjection.set(x, y, z).project(this.game.camera);
    const projected = this._promptProjection;
    const visible = hasAnchor && projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < 0.65 && Math.abs(projected.y) < 0.78;
    if (visible !== this._promptAnchored) {
      this._promptAnchored = visible;
      e.classList.toggle('anchored', visible);
      if (!visible) e.style.left = e.style.top = '';
    }
    if (visible) {
      e.style.left = `${((projected.x + 1) * 50).toFixed(1)}%`;
      e.style.top = `${((1 - projected.y) * 50).toFixed(1)}%`;
    }
  }

  /** Per-frame refresh. */
  update(dt, fps) {
    const g = this.game, p = g.player, e = this.el;
    // cash (animated)
    const cash = g.economy.cash;
    if (cash !== this._cash) {
      if (this._cash >= 0) {
        const delta = cash - this._cash;
        e.cashDelta.textContent = `${delta < 0 ? '−' : '+'}${fmtMoney(Math.abs(delta))}`;
        e.cashDelta.className = '';
        void e.cashDelta.offsetWidth;
        e.cashDelta.className = delta < 0 ? 'minus' : 'plus';
        e.cashWrap.classList.remove('pop'); void e.cashWrap.offsetWidth; e.cashWrap.classList.add('pop');
      } else this._cashShown = cash;
      this._cash = cash;
    }
    this._cashShown += (cash - this._cashShown) * Math.min(1, dt * 8);
    if (Math.abs(this._cashShown - cash) < 1) this._cashShown = cash;
    const visibleCash = Math.floor(this._cashShown);
    if (visibleCash !== this._visibleCash) {
      this._visibleCash = visibleCash;
      e.cash.textContent = visibleCash.toLocaleString('en-US');
    }

    meter(e.hp, p.health);
    this._hpGhost.style.width = e.hp.style.width;
    const health = Math.ceil(p.health);
    if (health !== this._health) { this._health = health; e.hpT.textContent = health; }
    meter(e.armor, p.armor);
    meter(e.stamina, p.stamina);
    e.stamina.style.opacity = p.exhausted ? 0.5 : 1;
    const lowHealth = p.alive && p.health <= 25;
    e.lowHealth.classList.toggle('on', lowHealth);
    e.hp.parentElement.classList.toggle('low', lowHealth);
    const clock = g.env.clockString;
    if (clock !== this._clock) { this._clock = clock; e.clock.textContent = this._clock; }
    const weather = g.env.stormF > 0.35 ? 'storm' : g.env.rainF > 0.25 ? 'rain' : g.env.fogF > 0.45 ? 'fog'
      : g.env.overcastF > 0.45 ? 'cloud' : g.env.isNight ? 'moon' : 'sun';
    if (weather !== this._weather) {
      this._weather = weather;
      e.weather.innerHTML = uiIcon(weather);
      e.weather.title = weather === 'sun' ? 'Clear' : weather === 'moon' ? 'Clear night' : weather === 'cloud' ? 'Overcast' : weather;
    }

    // speedometer + tachometer + fuel & engine temp
    const v = p.inVehicle;
    if (v) {
      e.speedo.classList.remove('hidden');
      const maxKmh = Math.ceil((v.type.maxSpeed * 3.6 * 1.1) / 20) * 20;
      this.buildGauge(maxKmh);
      this._needle += (Math.min(v.speedKmh, maxKmh) - this._needle) * Math.min(1, dt * 10);
      const percent = (this._needle / maxKmh) * 100;
      this._gaugeEl.arc.setAttribute('stroke-dasharray', `${percent.toFixed(1)} 100`);
      this._gaugeEl.arc.classList.toggle('red', percent >= 85);

      const rpmTarget = clamp((v.rpmNorm ?? 0) * 100, 0, 100);
      this._rpmNeedle += (rpmTarget - this._rpmNeedle) * Math.min(1, dt * 16);
      if (this._gaugeEl.rpmArc) {
        this._gaugeEl.rpmArc.setAttribute('stroke-dasharray', `${this._rpmNeedle.toFixed(1)} 100`);
        this._gaugeEl.rpmArc.classList.toggle('red', this._rpmNeedle >= 85);
      }
      const rpmRounded = Math.round((v.rpm || 800) / 50) * 50;
      if (e.speedRpm && rpmRounded !== this._rpmShown) {
        this._rpmShown = rpmRounded;
        e.speedRpm.textContent = `${rpmRounded} RPM`;
        e.speedRpm.classList.toggle('red', this._rpmNeedle >= 85);
      }

      const speed = Math.round(v.speedKmh);
      if (speed !== this._speed) { this._speed = speed; e.speed.textContent = speed; }
      const gear = speed === 0 && !v.controls.throttle && v.gear !== 'R' ? 'N' : String(v.gear);
      if (gear !== this._gear) { this._gear = gear; e.gear.textContent = gear; }
      if (v.type !== this._vehicleType) { this._vehicleType = v.type; e.speedVeh.textContent = v.type.name; }
      meter(e.vehBar, v.healthPct * 100);
      if (e.vehBar.style.width !== this._condition) { this._condition = e.vehBar.style.width; e.condition.textContent = this._condition; }
      e.vehBar.parentElement.classList.toggle('low', v.healthPct < 0.3);
      e.vehBar.parentElement.parentElement.classList.toggle('low', v.healthPct < 0.3);

      if (e.fuelBar && e.fuelVal) {
        const fuelPct = Math.round((v.fuelPct ?? 1) * 100);
        meter(e.fuelBar, fuelPct);
        e.fuelBar.parentElement.classList.toggle('low', fuelPct <= 15);
        if (fuelPct !== this._fuelShown) {
          this._fuelShown = fuelPct;
          e.fuelVal.textContent = `${fuelPct}%`;
        }
      }
      if (e.tempBar && e.tempVal) {
        const tempC = Math.round(v.engineTemp ?? 85);
        const tempBarPct = clamp(((tempC - 40) / 85) * 100, 0, 100);
        meter(e.tempBar, tempBarPct);
        e.tempBar.parentElement.classList.toggle('hot', tempC >= 108 || !!v.overheating);
        if (tempC !== this._tempShown) {
          this._tempShown = tempC;
          e.tempVal.textContent = `${tempC}°`;
        }
      }

      const station = g.audio.radioOn ? g.radioName : '';
      if (station !== this._station) { this._station = station; e.radio.textContent = station ? `♪ ${station}` : ''; }
    } else { this._needle = 0; this._rpmNeedle = 0; e.speedo.classList.add('hidden'); }

    // crosshair
    const w = g.combat.currentWeapon;
    const cannon = !!v?.turret;
    const showCross = (cannon || (!v && !p.swimming && w.type === 'ranged')) && p.alive && g.state === 'playing' && !g.ui.modalOpen;
    e.cross.classList.toggle('on', showCross);
    e.cross.classList.toggle('aim', p.aiming);
    if (showCross) {
      const gap = cannon ? Math.round(5 + 12 * (1 - g.combat.cannonCharge))
        : Math.round((p.aiming ? 3 : 6) + w.spread * 80 + Math.min(8, p.speedNow * 1.2) + (p.grounded ? 0 : 5));
      if (gap !== this._gap) { this._gap = gap; e.cross.style.setProperty('--cross-gap', `${gap}px`); }
    }
    if (p.swimming || this._weaponKey === 'depth') this.updateWeapon();
    const loading = cannon ? g.combat.cannonCharge < 1 : !p.swimming && g.combat.reloading;
    e.reload.classList.toggle('hidden', !loading);
    if (loading) this._reloadFill.style.width = `${(cannon ? g.combat.cannonCharge : clamp(1 - g.combat.reloadT / w.reload, 0, 1)) * 100}%`;

    if (this._damageDirectionTime > 0) {
      this._damageDirectionTime -= dt;
      const relative = Math.atan2(this._damageSourceX - p.x, this._damageSourceZ - p.z) - g.cam.yaw;
      e.dirDamage.style.transform = `rotate(${-relative}rad)`;
      e.dirDamage.style.opacity = clamp(this._damageDirectionTime * 2.5, 0, 1);
    }

    // fps & developer performance overlay
    e.fps.classList.toggle('hidden', !settings.get('showFps'));
    if (settings.get('showFps')) e.fps.textContent = `${Math.round(fps)} FPS · ${g.frameMsEMA.toFixed(1)} ms · ${Math.round(g.dynRes * 100)}%`;

    if (e.dev) {
      const showDev = !!settings.get('devOverlay');
      e.dev.classList.toggle('hidden', !showDev);
      if (showDev) {
        const info = g.renderer?.info;
        const calls = info?.render?.calls ?? 0;
        const tris = info?.render?.triangles ?? 0;
        const tex = info?.memory?.textures ?? 0;
        const geos = info?.memory?.geometries ?? 0;
        let vehActive = 0, pedActive = 0, fxActive = 0;
        for (const vv of g.vehicles.list) if (vv.active) vehActive++;
        for (const pp of g.peds.pool) if (pp.active) pedActive++;
        if (g.fx?.life) for (let i = 0; i < g.fx.life.length; i++) if (g.fx.life[i] > 0) fxActive++;
        const maxMs = g.slowestFrameMs ? g.slowestFrameMs.toFixed(1) : g.frameMsEMA.toFixed(1);
        const cap = g.perfCapture;
        if (cap?.capturing && g.state === 'playing' && !document.hidden) {
          cap.recordSample({
            frameMs: dt * 1000,
            calls,
            triangles: tris,
            geometries: geos,
            textures: tex,
            loadedObjects: g.scene?.children?.length ?? (geos + tex),
            trafficActive: vehActive,
            pedsActive: pedActive,
            fxActive,
            width: g.renderer?.domElement?.width || window.innerWidth,
            height: g.renderer?.domElement?.height || window.innerHeight,
            dpr: window.devicePixelRatio || 1,
            dynResPct: Math.round(g.dynRes * 100),
          });
        }
        this._ensureDevPanel();
        if (this._devText) {
          const capText = cap?.capturing ? ` · REC (${cap.frameMs.length})` : '';
          this._devText.textContent =
            `FPS ${Math.round(fps)} (${g.frameMsEMA.toFixed(1)} ms · max ${maxMs} ms) · ${settings.get('quality').toUpperCase()}${capText}\n` +
            `Calls ${calls} · Tris ${(tris / 1000).toFixed(1)}k · Tex ${tex} · Geo ${geos}\n` +
            `Veh ${vehActive} · Ped ${pedActive} · FX ${fxActive} · Res ${Math.round(g.dynRes * 100)}%`;
        }
        if (this._devBtn) {
          this._devBtn.textContent = cap?.capturing ? 'Stop & Export Report' : 'Capture Run';
        }
      }
    }

    // banner / hint timers
    if (this._bannerT > 0) {
      this._bannerT -= dt;
      if (this._bannerT <= 0) e.banner.classList.add('hidden');
    }
    if (this._hintT > 0) {
      this._hintT -= dt;
      if (this._hintT <= 0) e.hint.classList.add('hidden');
    }
    if (this._subtitleT > 0) {
      this._subtitleT -= dt;
      if (this._subtitleT <= 0) e.subtitle.classList.add('hidden');
    }

    // waypoint distance
    const wp = g.waypoint;
    if (wp) {
      const d = Math.hypot(wp.x - p.x, wp.z - p.z);
      e.wp.classList.remove('hidden');
      const distance = formatDistance(d);
      if (distance !== this._waypointDistance) {
        this._waypointDistance = distance;
        e.wp.innerHTML = uiIcon('pin') + distance;
      }
      if (d < 6) { g.waypoint = null; g.hud.toast('Waypoint reached', 'good', 1500); }
    } else e.wp.classList.add('hidden');

    if (this._objKey) {
      const distance = this._objDistance;
      e.objDistance.classList.toggle('hidden', distance == null);
      if (distance != null) {
        const label = formatDistance(distance);
        if (label !== this._objectiveLabel) { this._objectiveLabel = label; e.objDistance.textContent = label; }
      }
    }
    // The radar does its own motion smoothing. Tick at up to 30 Hz independently of the 3D renderer.
    if (!g.ui.modalOpen) {
      this._mapElapsed += dt;
      if (this._mapElapsed >= 0.032) {
        this.minimap.draw(this._mapElapsed, g.getBlips(), g.waypoint);
        this._mapElapsed = 0;
      }
    }
  }

  _ensureDevPanel() {
    const dev = this.el.dev;
    if (!dev || this._devText) return;
    dev.style.pointerEvents = 'auto';
    dev.style.zIndex = '40';
    dev.textContent = '';
    this._devText = document.createElement('div');
    this._devText.style.whiteSpace = 'pre-line';
    this._devBtn = document.createElement('button');
    this._devBtn.type = 'button';
    this._devBtn.id = 'dev-capture-btn';
    this._devBtn.style.cssText = 'margin-top:6px;padding:4px 8px;border:1px solid rgba(255,255,255,0.28);border-radius:6px;background:rgba(15,23,42,0.85);color:#f8fafc;font:600 11px system-ui;cursor:pointer;pointer-events:auto;';
    this._devBtn.onclick = () => this.togglePerfCapture();
    dev.append(this._devText, this._devBtn);
  }

  togglePerfCapture() {
    const g = this.game;
    const cap = g.perfCapture;
    if (!cap) return;
    if (!cap.capturing) {
      const rendererName = g.renderer?.capabilities?.isWebGL2 ? 'webgl2' : (g.renderer?.isSoftware ? 'canvas-2d' : 'webgl');
      cap.start({ label: 'harbor-route', preset: settings.get('quality'), rendererName });
      this.toast('Perf capture started', 'good', 1400);
    } else {
      const json = cap.exportJSON();
      if (json && typeof document !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `litecity-perf-${settings.get('quality')}-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
      this.toast('Perf report exported', 'good', 1800);
    }
  }
}
