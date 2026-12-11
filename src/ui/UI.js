import { settings, PRESETS } from '../core/Settings.js';
import { SaveSystem } from '../economy/SaveSystem.js';
import { getShop } from '../economy/Shops.js';
import { WEAPONS, WEAPON_ORDER } from '../combat/Weapons.js';
import { fmtMoney, fmtTime } from '../utils/math.js';
import { weaponIcon } from './icons.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');

const OUT_FMT = {
  drawDistance: (v) => `${Math.round(v)} m`,
  resScale: (v) => `${Math.round(v * 100)}%`,
  pedDensity: (v) => `${Math.round(v * 100)}%`,
  trafficDensity: (v) => `${Math.round(v * 100)}%`,
  master: (v) => `${Math.round(v * 100)}%`,
  sfx: (v) => `${Math.round(v * 100)}%`,
  music: (v) => `${Math.round(v * 100)}%`,
  ambient: (v) => `${Math.round(v * 100)}%`,
  dayLength: (v) => `${v} min`,
  sensitivity: (v) => `${Number(v).toFixed(2)}×`,
};
const TIPS = [
  'Tip: Press F next to any vehicle to jump in — NPC drivers will not be happy.',
  'Tip: Break line of sight and hide to cool down the police.',
  'Tip: The Handbrake (Space) lets you drift around tight corners.',
  'Tip: Visit the Gun & Ammo store to stock up on ammunition and armor.',
  'Tip: Hidden packages are scattered across the city — find all 12 for a big bonus.',
  'Tip: Pedestrians wait for the lights. So should you.',
  'Tip: Press M to open the map and click to set a waypoint.',
  'Tip: Press Q in a vehicle to switch on the radio.',
];

/** All menu screens, overlays and shop rendering. */
export class UI {
  constructor(game) {
    this.game = game;
    this.stack = [];
    this.settingsReturn = 'main';
    this.shopId = null;
    this.shopTab = null;
    this.confirmYes = null;
    this.selectedSwatch = {};
    this.screens = {};
    for (const el of document.querySelectorAll('.screen')) this.screens[el.id.replace('screen-', '')] = el;
    this.bind();
  }

  get modalOpen() {
    return this.stack.length > 0;
  }

  bind() {
    const g = this.game;
    const on = (id, fn) => $(id).addEventListener('click', () => { g.audio.init(); g.audio.click(); fn(); });
    // main menu
    on('btn-continue', () => g.continueGame());
    on('btn-new', () => {
      if (SaveSystem.has()) this.confirm('Start a new game?', 'Your existing save will be overwritten.', () => g.startNewGame());
      else g.startNewGame();
    });
    on('btn-main-settings', () => this.openSettings('main'));
    on('btn-main-controls', () => this.open('controls'));
    on('btn-delete-save', () => this.confirm('Delete save?', 'This permanently removes your progress.', () => { SaveSystem.clear(); this.refreshMain(); }));
    // pause
    on('btn-resume', () => g.resume());
    on('btn-missions', () => { this.renderMissions(); this.open('missions'); });
    on('btn-restart-mission', () => { this.closeAll(); g.mission.restart(); g.resume(); });
    on('btn-abort-mission', () => { g.mission.abort(); this.refreshPause(); });
    on('btn-save', () => { g.saveGame(false); this.refreshPause(); });
    on('btn-pause-settings', () => this.openSettings('pause'));
    on('btn-pause-controls', () => this.open('controls'));
    on('btn-quit', () => this.confirm('Quit to main menu?', 'Progress since the last save will be saved automatically.', () => g.quitToMenu()));
    // settings / controls / missions back
    on('btn-settings-back', () => this.back());
    on('btn-controls-back', () => this.back());
    on('btn-missions-back', () => this.back());
    // shop
    on('btn-shop-close', () => g.closeShop());
    // game over
    on('btn-go-respawn', () => g.respawn());
    on('btn-go-load', () => g.loadFromSave());
    on('btn-go-menu', () => g.quitToMenu());
    on('btn-mf-retry', () => { this.hide('missionfail'); g.resume(true); g.mission.restart(); });
    on('btn-mf-quit', () => { this.hide('missionfail'); g.resume(true); });
    // confirm
    $('btn-confirm-no').addEventListener('click', () => { g.audio.click(); this.hide('confirm'); });
    $('btn-confirm-yes').addEventListener('click', () => { g.audio.click(); this.hide('confirm'); const f = this.confirmYes; this.confirmYes = null; f && f(); });

    // settings tabs
    for (const t of document.querySelectorAll('#settings-tabs .tab')) {
      t.addEventListener('click', () => {
        g.audio.click();
        document.querySelectorAll('#settings-tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
        for (const b of document.querySelectorAll('#screen-settings .tab-body')) b.classList.toggle('hidden', b.id !== 'tab-' + t.dataset.tab);
      });
    }
    // settings controls
    for (const el of document.querySelectorAll('[data-setting]')) {
      const key = el.dataset.setting;
      el.addEventListener('input', () => {
        let v;
        if (el.type === 'checkbox') v = el.checked;
        else if (el.type === 'range') v = parseFloat(el.value);
        else v = el.dataset.num ? parseInt(el.value, 10) : el.value;
        settings.set(key, v);
        if (['drawDistance', 'resScale', 'shadows', 'postfx', 'ibl'].includes(key)) {
          settings.set('quality', 'custom');
          settings.set('autoQuality', false);
        }
        if (key === 'antialias') $('settings-msg').textContent = 'Reload the page to apply anti-aliasing.';
        this.refreshSettings();
        if (el.type !== 'range') g.audio.click();
      });
    }
    for (const b of document.querySelectorAll('#preset-seg button')) {
      b.addEventListener('click', () => {
        g.audio.click();
        if (b.dataset.preset === 'auto') g.runAutoBenchmark();
        else { settings.applyPreset(b.dataset.preset); this.refreshSettings(); }
      });
    }
    // hover blips
    for (const b of document.querySelectorAll('.btn')) b.addEventListener('mouseenter', () => g.audio.hover());
    // map click => waypoint
    $('worldmap').addEventListener('click', (e) => {
      const w = g.hud.minimap.toWorld(e.clientX, e.clientY);
      if (g.waypoint && Math.hypot(g.waypoint.x - w.x, g.waypoint.z - w.z) < 14) {
        g.waypoint = null;
        g.hud.toast('Waypoint removed', 'info', 1200);
      } else {
        g.waypoint = w;
        g.hud.toast('Waypoint set', 'good', 1200);
      }
      g.audio.click();
      this.drawMap();
    });
    $('worldmap').addEventListener('contextmenu', (e) => { e.preventDefault(); g.waypoint = null; this.drawMap(); });
    this.refreshSettings();
  }

  // ---- generic screen stack -------------------------------------------------------------------------------
  show(name) {
    this.screens[name]?.classList.remove('hidden');
  }
  hide(name) {
    this.screens[name]?.classList.add('hidden');
    const i = this.stack.indexOf(name);
    if (i >= 0) this.stack.splice(i, 1);
  }
  open(name) {
    const top = this.stack[this.stack.length - 1];
    if (top && ['pause', 'settings', 'controls', 'missions'].includes(top) && ['settings', 'controls', 'missions'].includes(name)) {
      this.screens[top].classList.add('hidden');
    }
    if (!this.stack.includes(name)) this.stack.push(name);
    this.show(name);
  }
  back() {
    const cur = this.stack.pop();
    if (cur) this.screens[cur].classList.add('hidden');
    const top = this.stack[this.stack.length - 1];
    if (top) this.show(top);
    else if (this.game.state === 'menu') this.show('main');
  }
  closeAll() {
    for (const n of [...this.stack]) this.screens[n].classList.add('hidden');
    this.stack = [];
  }

  confirm(title, text, yes) {
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    this.confirmYes = yes;
    this.show('confirm');
  }

  // ---- loading ------------------------------------------------------------------------------------------------
  setLoading(f, text) {
    $('loading-fill').style.width = `${Math.round(f * 100)}%`;
    if (text) $('loading-text').textContent = text;
  }
  showLoading(show) {
    this.screens.loading.classList.toggle('hidden', !show);
    if (show) $('loading-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
  }

  // ---- main menu ----------------------------------------------------------------------------------------------
  showMain() {
    this.closeAll();
    this.show('main');
    this.refreshMain();
  }
  refreshMain() {
    const info = SaveSystem.info();
    $('btn-continue').classList.toggle('disabled', !info);
    $('btn-delete-save').classList.toggle('hidden', !info);
    $('menu-save-info').innerHTML = info
      ? `Saved game: <b>${fmtMoney(info.cash)}</b> · ${info.missions} mission${info.missions === 1 ? '' : 's'} complete · ${Math.floor(info.playTime / 60)} min played<br/>${new Date(info.savedAt).toLocaleString()}`
      : 'No saved game yet — start a new one!';
  }

  // ---- pause --------------------------------------------------------------------------------------------------------
  showPause() {
    this.refreshPause();
    this.open('pause');
  }
  refreshPause() {
    const g = this.game;
    const m = g.mission.active;
    $('btn-restart-mission').classList.toggle('hidden', !(m || g.mission.last));
    $('btn-abort-mission').classList.toggle('hidden', !m);
    const st = g.economy.stats;
    $('pause-stats').innerHTML = `
      <span>Cash <b>${fmtMoney(g.economy.cash)}</b></span><span>Time <b>${g.env.clockString}</b></span>
      <span>Missions <b>${Object.values(g.mission.progress).filter((x) => x.completed).length}/${g.mission.defs.length}</b></span>
      <span>Packages <b>${g.pickups.foundIds.length}/${g.pickups.collectibles.length}</b></span>
      <span>Play time <b>${fmtTime(st.playTime)}</b></span><span>Wanted <b>${'★'.repeat(g.police.wanted) || '—'}</b></span>`;
  }

  // ---- settings -----------------------------------------------------------------------------------------------------
  openSettings(from) {
    this.settingsReturn = from;
    this.refreshSettings();
    this.open('settings');
  }
  refreshSettings() {
    for (const el of document.querySelectorAll('[data-setting]')) {
      const v = settings.get(el.dataset.setting);
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = String(v);
    }
    for (const o of document.querySelectorAll('[data-out]')) {
      const k = o.dataset.out;
      const f = OUT_FMT[k];
      o.textContent = f ? f(settings.get(k)) : settings.get(k);
    }
    for (const b of document.querySelectorAll('#preset-seg button')) {
      const p = b.dataset.preset;
      const on = p === 'auto' ? !!settings.get('autoQuality') : !settings.get('autoQuality') && p === settings.get('quality');
      b.classList.toggle('on', on);
    }
  }

  // ---- missions & progress ----------------------------------------------------------------------------------
  renderMissions() {
    const g = this.game, list = $('mission-list');
    list.innerHTML = '';
    for (const d of g.mission.defs) {
      const pr = g.mission.prog(d.id);
      const row = document.createElement('div');
      row.className = 'mission-row' + (pr.completed ? ' done' : '');
      row.innerHTML = `<div class="ico">${pr.completed ? '✓' : d.icon}</div>
        <div><h4>${d.name} <small style="color:#9aa6bd;font-weight:400">${'★'.repeat(d.difficulty)}</small></h4><p>${d.brief}</p></div>
        <div class="meta"><b>${fmtMoney(d.reward)}</b>${pr.completed ? `Done ×${pr.count}${pr.best != null ? ' · best ' + fmtTime(pr.best) : ''}` : 'Not completed'}</div>`;
      const btn = document.createElement('button');
      btn.className = 'btn inline';
      btn.textContent = 'Set waypoint';
      btn.onclick = () => { g.audio.click(); g.waypoint = { x: d.start.x, z: d.start.z }; g.hud.toast(`Waypoint set: ${d.name}`, 'good', 1500); };
      row.querySelector('.meta').appendChild(btn);
      list.appendChild(row);
    }
    const st = g.economy.stats;
    $('progress-extra').innerHTML = `Hidden packages: <b>${g.pickups.foundIds.length}/${g.pickups.collectibles.length}</b> &nbsp;·&nbsp; Pedestrians KO'd: <b>${st.kills}</b> &nbsp;·&nbsp; Officers down: <b>${st.copsKilled}</b> &nbsp;·&nbsp; Total earned: <b>${fmtMoney(st.earned)}</b>`;
  }

  // ---- shop ----------------------------------------------------------------------------------------------------------
  openShop(id) {
    this.shopId = id;
    this.shopTab = null;
    this.selectedSwatch = {};
    $('shop-msg').textContent = '';
    this.renderShop();
    this.open('shop');
  }
  renderShop(msg = null, ok = true) {
    const g = this.game;
    const shop = getShop(g, this.shopId);
    $('shop-title').textContent = shop.title;
    $('shop-sub').textContent = shop.subtitle;
    $('shop-cash').textContent = fmtMoney(g.economy.cash);
    if (!this.shopTab || !shop.tabs.find((t) => t.id === this.shopTab)) this.shopTab = shop.tabs[0].id;
    const tabs = $('shop-tabs');
    tabs.innerHTML = '';
    tabs.classList.toggle('hidden', shop.tabs.length < 2);
    for (const t of shop.tabs) {
      const b = document.createElement('button');
      b.className = 'tab' + (t.id === this.shopTab ? ' active' : '');
      b.textContent = t.name;
      b.onclick = () => { g.audio.click(); this.shopTab = t.id; this.renderShop(); };
      tabs.appendChild(b);
    }
    const box = $('shop-items');
    box.innerHTML = '';
    const tab = shop.tabs.find((t) => t.id === this.shopTab);
    for (const it of tab.items) box.appendChild(this.shopCard(it));
    const m = $('shop-msg');
    if (msg) { m.textContent = msg; m.className = ok ? '' : 'err'; }
  }
  shopCard(it) {
    const g = this.game;
    const card = document.createElement('div');
    card.className = 'card';
    const sw = it.swatch != null ? `<span class="sw" style="background:${hex(it.swatch)}"></span>` : '';
    card.innerHTML = `<h4>${sw}${it.name}</h4><p>${it.desc || ''}</p>`;
    if (it.swatches) {
      const wrap = document.createElement('div');
      wrap.className = 'swatches';
      const cur = this.selectedSwatch[it.id] ?? 0;
      it.swatches.forEach((c, i) => {
        const s = document.createElement('i');
        s.style.background = hex(c);
        if (i === cur) s.className = 'on';
        s.onclick = () => { this.selectedSwatch[it.id] = i; g.audio.click(); this.renderShop(); };
        wrap.appendChild(s);
      });
      card.appendChild(wrap);
    }
    const acts = document.createElement('div');
    acts.className = 'acts';
    const doRun = (fn) => {
      const r = fn(this.selectedSwatch[it.id] ?? 0);
      if (r.ok) { g.audio.cash(); g.saveGame(true); } else g.audio.error();
      this.renderShop(r.msg, r.ok);
    };
    if (it.actions) {
      for (const a of it.actions) {
        const b = document.createElement('button');
        b.className = 'btn inline';
        b.textContent = a.label;
        b.disabled = !!a.disabled;
        b.onclick = () => doRun(a.run);
        acts.appendChild(b);
      }
    } else {
      if (!it.noPrice) {
        const pr = document.createElement('span');
        pr.className = 'price';
        pr.textContent = it.price ? fmtMoney(it.price) : 'Free';
        acts.appendChild(pr);
      }
      const b = document.createElement('button');
      b.className = 'btn inline primary';
      b.textContent = it.label || 'Buy';
      b.disabled = !!it.disabled || !it.run;
      if (it.run) b.onclick = () => doRun(it.run);
      acts.appendChild(b);
    }
    card.appendChild(acts);
    return card;
  }
  closeShop() {
    this.hide('shop');
  }

  // ---- weapons ---------------------------------------------------------------------------------------------------------
  openWeapons() {
    this.renderWeapons();
    this.open('weapons');
  }
  renderWeapons() {
    const g = this.game, box = $('weapon-list');
    box.innerHTML = '';
    WEAPON_ORDER.forEach((id, i) => {
      const w = WEAPONS[id], st = g.economy.weapons[id];
      const owned = !!st?.owned;
      const d = document.createElement('div');
      d.className = 'wslot' + (g.economy.equippedWeapon === id ? ' sel' : '') + (owned ? '' : ' locked');
      d.innerHTML = `<div class="k">${i + 1}</div><div class="ic">${weaponIcon(id)}</div><div class="nm">${w.name}</div><div class="am">${w.type === 'ranged' ? (owned ? `${st.mag} / ${st.reserve}` : '—') : owned ? 'Melee' : 'Locked'}</div>`;
      if (owned) d.onclick = () => { g.combat.select(id); g.audio.click(); g.closeWeapons(); };
      box.appendChild(d);
    });
  }

  // ---- map ------------------------------------------------------------------------------------------------------------------
  openMap() {
    const legend = $('map-legend');
    legend.innerHTML = '';
    const items = [['#ffd23c', 'M', 'Mission'], ['#f2b200', 'G', 'Garage'], ['#ff4d4d', '+', 'Hospital'], ['#ff8a3c', '⛽', 'Gas / Market'], ['#ff5fb0', 'C', 'Clothing'], ['#9bd13a', 'A', 'Gun & Ammo'], ['#4a7bff', '★', 'Police'], ['#ff4b4b', '⚑', 'Waypoint']];
    for (const [c, ic, t] of items) legend.insertAdjacentHTML('beforeend', `<span><b style="background:${c}">${ic}</b>${t}</span>`);
    this.drawMap();
    this.open('map');
  }
  drawMap() {
    this.game.hud.minimap.drawWorld(this.game.getBlips(), this.game.waypoint);
  }

  // ---- end screens ----------------------------------------------------------------------------------------------------------
  showGameOver(kind, sub = '') {
    const t = $('go-title');
    t.textContent = kind === 'busted' ? 'BUSTED' : 'WASTED';
    t.style.color = kind === 'busted' ? '#6aa0ff' : '';
    t.style.textShadow = kind === 'busted' ? '0 0 40px rgba(80,140,255,0.6)' : '';
    $('go-sub').textContent = sub;
    $('btn-go-respawn').textContent = kind === 'busted' ? 'Back to the streets' : 'Respawn at hospital';
    $('btn-go-load').classList.toggle('disabled', !SaveSystem.has());
    this.open('gameover');
  }
  showMissionFail(def, reason) {
    $('mf-reason').textContent = `${def.name}: ${reason}`;
    this.game.pause(true);
    this.open('missionfail');
  }
}

export const _presets = PRESETS;
