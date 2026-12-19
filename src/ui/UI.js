import { applyCheat, codes } from '../core/Cheats.js';
import { renderCityLife } from './LifePanel.js';
import { settings, PRESETS } from '../core/Settings.js';
import { SaveSystem } from '../economy/SaveSystem.js';
import { getShop, SHOP_META } from '../economy/Shops.js';
import { WEAPONS, WEAPON_ORDER } from '../combat/Weapons.js';
import { fmtMoney, fmtTime } from '../utils/math.js';
import { uiIcon, weaponIcon } from './icons.js';
import { MenuInput } from './MenuInput.js';
import { DesktopPanel } from './DesktopPanel.js';
import { bindingLabel, WEAPON_ACTIONS } from '../core/Input.js';

const $ = (id) => document.getElementById(id);
const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');

function wheelSector(center, half) {
  const point = (r, a) => `${200 + r * Math.cos(a)} ${200 + r * Math.sin(a)}`;
  const a = center - half, b = center + half;
  return `M${point(193, a)} A193 193 0 0 1 ${point(193, b)} L${point(76, b)} A76 76 0 0 0 ${point(76, a)} Z`;
}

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
  fov: (v) => `${v}°`,
  uiScale: (v) => `${Math.round(v * 100)}%`,
  subtitleSize: (v) => `${v} px`,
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
    this.shopId = null;
    this.shopTab = null;
    this.shopSelection = null;
    this.confirmYes = null;
    this.selectedSwatch = {};
    this.screens = {};
    for (const el of document.querySelectorAll('.screen')) this.screens[el.id.replace('screen-', '')] = el;
    this.menuInput = new MenuInput(game);
    this.pauseTabs = [...$('pause-tabs').querySelectorAll('[data-pane]')];
    for (const tab of this.pauseTabs) tab.insertAdjacentHTML('afterbegin', uiIcon(({missions:'mission',life:'heart'})[tab.dataset.pane] || tab.dataset.pane));
    if (!game.renderer) {
      for (const el of document.querySelectorAll('#preset-seg button, [data-setting="ibl"], [data-setting="antialias"], [data-setting="postfx"], [data-setting="shadows"]')) {
        el.disabled = true;
      }
      $('settings-msg').textContent = 'Software rendering active. Enable WebGL 2 for advanced lighting and 3D shop previews.';
      $('shop-preview-stage').classList.add('hidden');
    }
    this.bind();
    this.desktopPanel = new DesktopPanel(this);
  }

  get modalOpen() {
    return this.stack.length > 0;
  }

  bind() {
    const g = this.game;
    const on = (id, fn) => $(id).addEventListener('click', () => { g.audio.init(); g.audio.click(); fn(); });
    // main menu
    for (const [id, icon] of Object.entries({
      'btn-new': 'play', 'btn-continue': 'resume', 'btn-main-settings': 'settings',
      'btn-main-controls': 'controls', 'btn-main-credits': 'credits',
    })) $(id).insertAdjacentHTML('afterbegin', uiIcon(icon));
    $('harbor-pin').innerHTML = uiIcon('pin');
    on('starter-prev', () => g.opening.changeCar(-1));
    on('starter-next', () => g.opening.changeCar(1));
    const drivers = document.querySelectorAll('[data-driver]');
    for (const btn of drivers) btn.addEventListener('click', () => {
      g.opening.selectDriver(btn.dataset.driver);
      g.audio.click();
      for (const option of drivers) option.setAttribute('aria-pressed', String(btn === option));
    });
    const hours = document.querySelectorAll('[data-hour]');
    for (const btn of hours) {
      btn.insertAdjacentHTML('afterbegin', uiIcon(({ day: 'sun', sunset: 'sunset', night: 'moon' })[btn.dataset.hour]));
      btn.addEventListener('click', () => {
        g.opening.select(btn.dataset.hour);
        g.audio.click();
        for (const option of hours) option.setAttribute('aria-pressed', String(btn === option));
      });
    }
    on('btn-continue', () => g.continueGame());
    on('btn-new', () => {
      if (SaveSystem.has()) this.confirm(`Start a new game in Slot ${SaveSystem.activeSlot}?`, 'The existing save in this slot will be overwritten (a backup is kept automatically).', () => g.startNewGame());
      else g.startNewGame();
    });
    on('btn-main-settings', () => this.openSettings());
    on('btn-main-controls', () => this.open('controls'));
    on('btn-main-credits', () => this.open('credits'));
    on('btn-credits-back', () => this.back());
    for (const btn of document.querySelectorAll('#save-slots [data-slot]')) {
      btn.addEventListener('click', () => {
        g.audio.init(); g.audio.click();
        SaveSystem.setActiveSlot(parseInt(btn.dataset.slot, 10));
        $('menu-note').textContent = '';
        this.refreshMain();
      });
    }
    on('btn-export-save', () => {
      const json = SaveSystem.exportSlot();
      if (!json) { $('menu-note').textContent = 'No save in this slot to export.'; return; }
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lite-city-slot-${SaveSystem.activeSlot}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      $('menu-note').textContent = `Exported Slot ${SaveSystem.activeSlot} backup.`;
    });
    on('btn-import-save', () => $('import-save-file')?.click());
    $('import-save-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const text = await file.text();
      const res = SaveSystem.importSlot(text);
      $('menu-note').textContent = res.ok ? `Imported save into Slot ${res.slot}.` : res.error;
      this.refreshMain();
    });
    on('btn-delete-save', () => this.confirm(`Delete Slot ${SaveSystem.activeSlot} save?`, 'This permanently removes your progress and backup for this slot.', () => { SaveSystem.clear(); this.refreshMain(); }));
    // pause
    $('cheat-list').innerHTML = Object.entries(codes).map(([code,desc]) =>
      `<div><b>${code}</b>${desc}</div>`).join('');
    $('cheat-form').onsubmit = event => {
      event.preventDefault();
      if (g.state !== 'paused') return;
      const result = applyCheat(g, $('cheat-code').value);
      $('cheat-feedback').textContent = result || 'Unknown code';
      if (result) {
        this.refreshPause();
        $('cheat-code').value = '';
      }
      $('cheat-code').select();
    };
    on('btn-resume', () => g.resume());
    for (const tab of this.pauseTabs) on(tab.id, () => this.selectPause(tab.dataset.pane));
    $('pause-tabs').addEventListener('keydown', (event) => {
      const current = this.pauseTabs.indexOf(event.target);
      if (current < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const last = this.pauseTabs.length - 1;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
        : (current + (event.key === 'ArrowRight' ? 1 : last)) % this.pauseTabs.length;
      this.pauseTabs[next].click();
      this.pauseTabs[next].focus();
    });
    on('btn-restart-mission', () => { g.resume(); g.mission.restart(); });
    on('btn-abort-mission', () => { g.mission.abort(); this.refreshPause(); this.renderMissions(); });
    on('btn-save', () => {
      $('pause-save-status').textContent = g.saveGame(false) ? `Saved to Slot ${SaveSystem.activeSlot}` : 'Save unavailable';
      this.refreshPause();
    });
    on('btn-quit', () => this.confirm('Quit to main menu?', 'Progress since the last save will be saved automatically.', () => g.quitToMenu()));
    // settings / controls / missions back
    on('btn-settings-back', () => this.back());
    on('btn-controls-back', () => this.back());
    on('btn-map-close', () => g.closeMap());
    // shop
    on('btn-shop-close', () => g.closeShop());
    // game over
    on('btn-go-respawn', () => g.respawn());
    on('btn-go-retry', () => g.retryAfterDeath());
    on('btn-go-load', () => g.loadFromSave());
    on('btn-go-menu', () => g.quitToMenu());
    on('btn-mf-retry', () => { this.hide('missionfail'); g.resume(true); g.mission.restart(); });
    on('btn-mf-quit', () => { this.hide('missionfail'); g.resume(true); });
    // confirm
    on('btn-confirm-no', () => this.back());
    on('btn-confirm-yes', () => { const f = this.confirmYes; this.back(); f?.(); });

    // settings tabs
    for (const t of document.querySelectorAll('#settings-tabs .tab')) {
      t.addEventListener('click', () => {
        g.audio.click();
        const panel = t.closest('.panel') || $('screen-settings');
        panel.querySelectorAll('#settings-tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
        for (const b of panel.querySelectorAll('.tab-body')) b.classList.toggle('hidden', b.id !== 'tab-' + t.dataset.tab);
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
    // Delegate hover sounds to include dynamically rendered controls.
    document.getElementById('app').addEventListener('pointerover', (event) => {
      const button = event.target.closest('button:not(:disabled)');
      if (button && !button.contains(event.relatedTarget)) g.audio.hover();
    });
    this.refreshSettings();
  }

  // ---- generic screen stack -------------------------------------------------------------------------------
  show(name) {
    this.screens[name]?.classList.remove('hidden');
  }
  hide(name) {
    const i = this.stack.indexOf(name);
    if (i === this.stack.length - 1 && i >= 0) { this.back(); return; }
    this.screens[name]?.classList.add('hidden');
    if (i >= 0) this.stack.splice(i, 1);
    if (name === 'pause') this.restorePausePanels();
  }
  open(name) {
    const top = this.stack.at(-1) ?? (this.game.state === 'menu' ? 'main' : null);
    if (name === top) return;
    if (top && name !== 'confirm') this.screens[top].classList.add('hidden');
    this.stack.push(name);
    this.show(name);
    this.syncFocus();
  }
  back() {
    const cur = this.stack.pop();
    if (cur) this.screens[cur].classList.add('hidden');
    if (cur === 'confirm') this.confirmYes = null;
    if (cur === 'pause') this.restorePausePanels();
    const top = this.stack.at(-1);
    if (top) this.show(top);
    else if (this.game.state === 'menu') this.show('main');
    this.syncFocus();
  }
  closeAll() {
    for (const n of this.stack) this.screens[n].classList.add('hidden');
    this.stack.length = 0;
    this.confirmYes = null;
    this.restorePausePanels();
    this.syncFocus();
  }
  syncFocus() {
    const name = this.stack.at(-1) ?? (this.game.state === 'menu' ? 'main' : null);
    for (const [key, screen] of Object.entries(this.screens)) screen.inert = key !== name && key !== 'loading';
    this.menuInput.setScreen(this.screens[name] ?? null);
  }

  confirm(title, text, yes) {
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    this.confirmYes = yes;
    this.open('confirm');
  }

  // ---- loading ------------------------------------------------------------------------------------------------
  setLoading(f, text) {
    const percent = Math.round(f * 100);
    $('loading-fill').style.width = `${percent}%`;
    $('loading-fill').parentElement.setAttribute('aria-valuenow', percent);
    $('loading-pct').textContent = `${percent}%`;
    if (text) $('loading-text').textContent = text;
  }
  showLoading(show) {
    this.screens.loading.classList.toggle('hidden', !show);
    if (show) $('loading-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
  }

  // ---- main menu ----------------------------------------------------------------------------------------------
  showMain() {
    this.show('main');
    this.refreshMain();
    this.closeAll();
    this.syncFocus();
  }
  refreshMain() {
    const slots = SaveSystem.listSlots();
    for (const btn of document.querySelectorAll('#save-slots [data-slot]')) {
      const s = slots.find((item) => item.slot === parseInt(btn.dataset.slot, 10));
      btn.setAttribute('aria-pressed', String(!!s?.active));
      btn.classList.toggle('filled', !!s?.info);
    }
    const info = SaveSystem.info();
    $('btn-continue').classList.toggle('hidden', !info);
    $('btn-new').classList.toggle('primary', !info);
    $('menu-save-info').classList.toggle('hidden', !info);
    $('btn-delete-save').classList.toggle('hidden', !info);
    $('btn-export-save')?.classList.toggle('hidden', !info);
    $('menu-save-info').innerHTML = info
      ? `<b>Slot ${SaveSystem.activeSlot}</b> · <b>${fmtMoney(info.cash)}</b> · ${info.missions} mission${info.missions === 1 ? '' : 's'} complete · ${Math.floor(info.playTime / 60)} min played`
      : '';
  }

  // ---- pause --------------------------------------------------------------------------------------------------------
  showPause() {
    $('cheat-feedback').textContent = '';
    $('cheat-code').value = '';
    $('pause-save-status').textContent = '';
    this.refreshPause();
    this.open('pause');
    this.selectPause('stats');
  }
  selectPause(name) {
    this.menuInput.cancelBinding();
    for (const tab of this.pauseTabs) {
      const active = tab.dataset.pane === name;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active);
      tab.tabIndex = active ? 0 : -1;
      $(tab.getAttribute('aria-controls')).classList.toggle('hidden', !active);
    }
    if (name === 'map') this.drawMap();
    if (name === 'missions') this.renderMissions();
    if (name === 'life') renderCityLife(this.game,$('pane-life'));
    if (name === 'shop') this.renderShopDirectory();
    if (name === 'settings' || name === 'controls') {
      const panel = this.screens[name].querySelector('.panel');
      if (panel) $(`pane-${name}`).appendChild(panel);
      if (name === 'settings') this.refreshSettings();
    }
  }
  restorePausePanels() {
    for (const name of ['settings', 'controls']) {
      const panel = $(`pane-${name}`).firstElementChild;
      if (panel) this.screens[name].appendChild(panel);
    }
  }
  renderShopDirectory() {
    const box = $('shop-directory');
    box.replaceChildren();
    for (const [id, meta] of Object.entries(SHOP_META)) {
      const card = document.createElement('div');
      card.className = 'shop-dir-card';
      const shop = getShop(this.game, id);
      card.innerHTML = `<h4><span class="shop-dir-dot" style="background:${meta.color}"></span>${shop.title}</h4><p>${shop.subtitle}</p>`;
      const button = document.createElement('button');
      button.className = 'btn inline';
      button.textContent = 'Set waypoint';
      button.onclick = () => {
        const { x, z } = this.game.layout.specials[id].marker;
        this.game.waypoint = { x, z };
        this.game.audio.click();
        this.selectPause('map');
        $('btn-pause-map').focus();
      };
      card.appendChild(button);
      box.appendChild(card);
    }
  }
  refreshPause() {
    const g = this.game;
    const m = g.mission.active;
    $('btn-restart-mission').classList.toggle('hidden', !m);
    $('btn-abort-mission').classList.toggle('hidden', !m);
    const st = g.economy.stats;
    const rows = [
      ['Cash', fmtMoney(g.economy.cash)], ['City time', g.env.clockString],
      ['Missions', `${Object.values(g.mission.progress).filter((x) => x.completed).length}/${g.mission.defs.length}`],
      ['Hidden packages', `${g.pickups.foundIds.length}/${g.pickups.collectibles.length}`],
      ['Play time', fmtTime(st.playTime)], ['Wanted', '★'.repeat(g.police.wanted) || 'Clear'],
      ['Total earned', fmtMoney(st.earned)], ['Pedestrians knocked out', st.kills], ['Officers down', st.copsKilled],
    ];
    $('pause-stats').innerHTML = rows.map(([label, value], index) =>
      `<div class="stat-card${index === 0 ? ' money' : ''}"><span>${label}</span><b>${value}</b></div>`).join('');
  }

  // ---- settings -----------------------------------------------------------------------------------------------------
  openSettings() {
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
    const d = g.mission.active?.def || g.mission.next;
    if (!d) {
      list.textContent = 'Campaign complete · Choose a replay to mark its start.';
      for(const def of g.mission.defs){
        const button=document.createElement('button');
        button.className='btn inline';
        button.textContent=def.name;
        button.onclick=()=>{if(g.mission.selectReplay(def.id))g.resume();};
        list.appendChild(button);
      }
      return;
    }
    const guide = g.mission.active ? 'In progress' :
      (d.bus ? 'Get a bus in City Life. ' : '') + 'Follow the gold marker and ' +
      (g.input.touch ? 'tap Interact' : 'press ' + bindingLabel('interact')) + ' to start.';
    list.innerHTML = `<div class="mission-row">
      <div class="ico">${d.icon}</div>
      <div><div class="mission-place">${g.layout.districtAt(d.start.x,d.start.z).name}${d.needsVehicle?' · Vehicle required':''}</div>
      <h4>${d.name}</h4><p>${d.brief}</p><p>${guide}</p></div>
      <div class="meta"><b>${fmtMoney(d.reward)}</b></div></div>`;
    const ferry = g.mission.def('lastferry');
    if (ferry && !g.mission.active && g.mission.isBonusUnlocked(ferry) && g.mission.prog('lastferry').completed) {
      const btn = document.createElement('button');
      btn.className = 'btn inline';
      btn.textContent = 'Replay Last Ferry (Marina Dock)';
      btn.onclick = () => { if (g.mission.selectReplay('lastferry')) g.resume(); };
      list.appendChild(btn);
    }
  }

  // ---- shop ----------------------------------------------------------------------------------------------------------
  openShop(id) {
    this.shopId = id;
    this.shopTab = null;
    this.shopSelection = null;
    this.selectedSwatch = {};
    $('shop-msg').textContent = '';
    this.open('shop');
    this.renderShop();
    if (this.game.renderer && !this.shopPreview && !this.previewLoading) {
      this.previewLoading = import('./ShopPreview.js').then(({ ShopPreview }) => {
        this.shopPreview = new ShopPreview($('shop-preview-canvas'));
        if (this.stack.includes('shop')) this.selectShopItem(this.shopItem);
      }).catch(() => {
        $('shop-preview-stage').classList.add('hidden');
      });
    }
  }
  renderShop(msg = null, ok = true) {
    const g = this.game;
    const shop = getShop(g, this.shopId);
    $('shop-title').textContent = shop.title;
    $('shop-sub').textContent = shop.subtitle;
    $('shop-cash').textContent = fmtMoney(g.economy.cash);
    if (!this.shopTab || !shop.tabs.find((t) => t.id === this.shopTab)) this.shopTab = shop.tabs[0].id;
    const tabs = $('shop-tabs');
    tabs.replaceChildren();
    tabs.classList.toggle('hidden', shop.tabs.length < 2);
    for (const t of shop.tabs) {
      const b = document.createElement('button');
      b.className = 'tab' + (t.id === this.shopTab ? ' active' : '');
      b.textContent = t.name;
      b.dataset.shopTab = t.id;
      b.setAttribute('aria-pressed', t.id === this.shopTab);
      b.onclick = () => {
        g.audio.click();
        this.shopTab = t.id;
        this.renderShop();
        tabs.querySelector(`[data-shop-tab="${t.id}"]`)?.focus();
      };
      tabs.appendChild(b);
    }
    const box = $('shop-items');
    box.innerHTML = '';
    const tab = shop.tabs.find((t) => t.id === this.shopTab);
    for (const it of tab.items) box.appendChild(this.shopCard(it));
    this.selectShopItem(tab.items.find((it) => it.id === this.shopSelection) ?? tab.items[0]);
    const m = $('shop-msg');
    if (msg) { m.textContent = msg; m.className = ok ? '' : 'err'; }
  }
  shopCard(it) {
    const g = this.game;
    const card = document.createElement('div');
    const priced = it.price > 0 && !it.noPrice;
    const short = priced && !g.economy.canAfford(it.price);
    card.className = 'card' + (short ? ' unaffordable' : '');
    card.dataset.item = it.id;
    const sw = it.swatch != null ? `<span class="sw" style="background:${hex(it.swatch)}"></span>` : '';
    card.innerHTML = `<div class="card-head"><h4>${sw}${it.name}</h4><button class="preview-choice" aria-label="Preview ${it.name}">${uiIcon('shop')}</button></div><p>${it.desc || ''}</p>`;
    const previewButton = card.querySelector('.preview-choice');
    previewButton.onclick = () => { g.audio.click(); this.selectShopItem(it); };
    card.addEventListener('focusin', () => this.selectShopItem(it));
    if (it.swatches) {
      const wrap = document.createElement('div');
      wrap.className = 'swatches';
      const cur = this.selectedSwatch[it.id] ?? 0;
      it.swatches.forEach((c, i) => {
        const s = document.createElement('button');
        s.style.background = hex(c);
        if (i === cur) s.className = 'on';
        s.setAttribute('aria-pressed', i === cur);
        s.setAttribute('aria-label', `${it.name} paint color ${i + 1}`);
        s.onclick = () => {
          this.selectedSwatch[it.id] = i;
          for (const b of wrap.children) {
            b.classList.toggle('on', b === s);
            b.setAttribute('aria-pressed', b === s);
          }
          g.audio.click();
          this.selectShopItem(it);
        };
        wrap.appendChild(s);
      });
      card.appendChild(wrap);
    }
    const acts = document.createElement('div');
    acts.className = 'acts';
    const doRun = (fn) => {
      this.selectShopItem(it);
      const r = fn(this.selectedSwatch[it.id] ?? 0);
      if (r.ok) { g.audio.cash(); g.saveGame(true); } else g.audio.error();
      this.renderShop(r.msg, r.ok);
      const next = $('shop-items').querySelector(`[data-item="${it.id}"] .preview-choice`);
      (next ?? $('btn-shop-close')).focus();
    };
    if (it.actions) {
      for (const a of it.actions) {
        const b = document.createElement('button');
        b.className = 'btn inline';
        b.textContent = a.label;
        b.disabled = !!a.disabled || (a.price > 0 && !g.economy.canAfford(a.price));
        b.onclick = () => doRun(a.run);
        acts.appendChild(b);
      }
    } else {
      if (!it.noPrice) {
        const pr = document.createElement('span');
        pr.className = 'price' + (short ? ' short' : '');
        pr.textContent = it.price ? fmtMoney(it.price) : 'Free';
        acts.appendChild(pr);
      }
      const b = document.createElement('button');
      b.className = 'btn inline primary';
      b.textContent = short && !it.disabled ? 'Short on cash' : (it.label || 'Buy');
      b.disabled = !!it.disabled || !it.run || short;
      if (it.run) b.onclick = () => doRun(it.run);
      acts.appendChild(b);
    }
    card.appendChild(acts);
    return card;
  }
  closeShop() {
    this.shopPreview?.clear();
    this.hide('shop');
  }
  selectShopItem(item) {
    if (!item) return;
    this.shopItem = item;
    this.shopSelection = item.id;
    for (const card of $('shop-items').children) {
      const active = card.dataset.item === item.id;
      card.classList.toggle('active', active);
      card.querySelector('.preview-choice').setAttribute('aria-pressed', active);
    }
    $('shop-preview-name').textContent = item.name;
    $('shop-preview-desc').textContent = item.desc || '';
    const price = item.noPrice ? 0 : item.price;
    const short = price > this.game.economy.cash;
    $('shop-preview-meta').innerHTML = price > 0
      ? `<span class="badge ${short ? 'bad' : 'good'}">${fmtMoney(price)} · ${short ? 'Short on cash' : 'Within budget'}</span>`
      : '';
    this.shopPreview?.select(item, item.swatches?.[this.selectedSwatch[item.id] ?? 0]);
  }
  update(now) {
    this.menuInput.update(now);
    if (this.stack.includes('shop')) this.shopPreview?.update(now);
  }

  // ---- weapons ---------------------------------------------------------------------------------------------------------
  openWeapons() {
    this.renderWeapons();
    this.open('weapons');
  }
  renderWeapons() {
    const g = this.game, box = $('weapon-list');
    const hub = document.createElement('div');
    hub.className = 'wheel-hub';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'wheel-svg';
    svg.setAttribute('viewBox', '0 0 400 400');
    svg.setAttribute('aria-hidden', 'true');
    box.replaceChildren(svg, hub);
    $('wheel-close-key').textContent = bindingLabel('weaponWheel');
    const slice = Math.PI * 2 / WEAPON_ORDER.length;
    const show = (id) => {
      const w = WEAPONS[id], st = g.economy.weapons[id];
      hub.innerHTML = `<h4>${w.name}</h4><div class="hub-ammo">${st?.owned ? (w.type === 'ranged' ? (this.game.cheats?.ammo ? '∞' : `${st.mag} / ${st.reserve}`) : 'Melee') : 'Locked'}</div><div class="hub-desc">${w.desc ?? ''}</div>`;
    };
    show(g.economy.equippedWeapon);
    WEAPON_ORDER.forEach((id, i) => {
      const w = WEAPONS[id], st = g.economy.weapons[id];
      const owned = !!st?.owned;
      const angle = i * slice - Math.PI / 2;
      const sector = document.createElementNS(svg.namespaceURI, 'path');
      sector.setAttribute('d', wheelSector(angle, slice / 2 - 0.024));
      sector.setAttribute('class', 'wheel-sector' + (g.economy.equippedWeapon === id ? ' sel' : '') + (owned ? '' : ' locked'));
      const button = document.createElement('button');
      button.className = 'wheel-slot' + (owned ? '' : ' locked');
      button.disabled = !owned;
      button.style.left = `${50 + Math.cos(angle) * 33.5}%`;
      button.style.top = `${50 + Math.sin(angle) * 33.5}%`;
      button.innerHTML = `<div class="k">${bindingLabel(WEAPON_ACTIONS[i])}</div><div class="ic">${weaponIcon(id)}</div><div class="nm">${w.name}</div><div class="am">${!owned ? 'Locked' : w.type === 'ranged' ? `${st.mag} / ${st.reserve}` : 'Melee'}</div>`;
      button.setAttribute('aria-label', `${w.name}${owned ? '' : ', locked'}`);
      const choose = () => { if (g.combat.select(id)) { g.audio.click(); g.closeWeapons(); } };
      sector.onclick = owned ? choose : null;
      sector.onpointerenter = () => show(id);
      button.onclick = choose;
      button.onfocus = () => { sector.classList.add('hover'); show(id); };
      button.onblur = () => sector.classList.remove('hover');
      svg.appendChild(sector);
      box.appendChild(button);
    });
  }

  // ---- map ------------------------------------------------------------------------------------------------------------------
  openMap() {
    this.open('map');
    this.drawMap();
  }
  drawMap() {
    this.game.hud.minimap.drawWorld(this.game.getBlips(), this.game.waypoint, true);
  }

  // ---- end screens ----------------------------------------------------------------------------------------------------------
  showGameOver(kind, sub = '') {
    const t = $('go-title');
    t.textContent = kind === 'busted' ? 'Taken into custody' : 'Emergency extraction';
    t.closest('.gameover-card').classList.toggle('apprehended', kind === 'busted');
    $('go-sub').textContent = sub;
    $('btn-go-retry').classList.toggle('hidden', !this.game.failedMission);
    $('btn-go-respawn').textContent = kind === 'busted' ? 'Release from custody' : 'Respawn at hospital';
    $('btn-go-load').disabled = !SaveSystem.info();
    this.open('gameover');
  }
  showMissionFail(def, reason) {
    $('mf-reason').textContent = `${def.name}: ${reason}`;
    this.game.pause(true);
    this.open('missionfail');
  }
}

export const _presets = PRESETS;
