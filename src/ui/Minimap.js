import { PITCH, NB, ROAD_W, HWY_W, SIDEWALK, lineC, roadWX, SHORE_Z, EXTENT, DISTRICT_META } from '../world/CityLayout.js';
import { SHOP_META } from '../economy/Shops.js';
import { clamp } from '../utils/math.js';

const MAP_HALF = 310;
const MAP_PX = 1024;
const S = MAP_PX / (MAP_HALF * 2);
const ROAD_END = 217;
const LAND = '#26392f';
const SEA = '#192d42';
const GPS = '#f0b429';
const POLICE = { label: 'Police', color: '#608ffc', icon: '★' };
const LEGEND = [
  { color: '#ffd23c', icon: 'M', label: 'Mission' },
  ...Object.values(SHOP_META), POLICE, { color: 'var(--col-gps)', icon: '⚑', label: 'Waypoint' },
];

const BLD_COLORS = {
  police: '#4c617e', hospital: '#867a77', gasshop: '#7f6b59', garage: '#7e7454', clothes: '#776477', ammo: '#677050',
  house: '#5a635b', apt: '#697482', mid: '#65717c', podium: '#5a6877', tower: '#687a8e', warehouse: '#655e54',
};

const DISTRICT_LOT = {
  downtown: '#354453',
  residential: '#354c44',
  industrial: '#51473d',
  harbor: '#324b55',
};

const DISTRICT_LABELS = [
  ['OAKWOOD', -168, -75],
  ['MIDTOWN', -35, -35],
  ['EASTSIDE INDUSTRIAL', 145, -100],
  ['EASTWAY', 210, -235],
  ['BAYSIDE HARBOR', 0, 190],
];

// Project to the nearest actual road segment and record its junctions.
function roadAccess(x, z) {
  let best;
  let bestDist = Infinity;
  for (let i = 0; i <= NB; i++) {
    const center = lineC(i);
    const verticalZ = clamp(z, i === NB ? -MAP_HALF : -EXTENT, ROAD_END);
    const horizontalX = clamp(x, -EXTENT, EXTENT);
    const verticalDist = (x - center) ** 2 + (z - verticalZ) ** 2;
    const horizontalDist = (x - horizontalX) ** 2 + (z - center) ** 2;
    if (verticalDist < bestDist) { bestDist = verticalDist; best = { x: center, z: verticalZ, vertical: true }; }
    if (horizontalDist < bestDist) { bestDist = horizontalDist; best = { x: horizontalX, z: center, vertical: false }; }
  }
  const along = best.vertical ? best.z : best.x;
  const lower = clamp(Math.floor((along + EXTENT) / PITCH), 0, NB);
  const upper = clamp(Math.ceil((along + EXTENT) / PITCH), 0, NB);
  best.junctions = [lower, upper].map((i) => best.vertical ? { x: best.x, z: lineC(i) } : { x: lineC(i), z: best.z });
  return best;
}

function roadRoute(fromX, fromZ, target) {
  const from = roadAccess(fromX, fromZ);
  const to = roadAccess(target.x, target.z);
  if (from.vertical === to.vertical && (from.vertical ? from.x === to.x : from.z === to.z)) return [from, to, target];
  const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
  let bestCost = Infinity;
  let a, b;
  for (const start of from.junctions) {
    for (const end of to.junctions) {
      const cost = distance(from, start) + distance(start, end) + distance(end, to);
      if (cost < bestCost) { bestCost = cost; a = start; b = end; }
    }
  }
  const corner = from.vertical ? { x: a.x, z: b.z } : { x: b.x, z: a.z };
  return [from, a, corner, b, to, target];
}

/** Pre-renders the city once and draws the circular minimap + the world map. */
export class Minimap {
  constructor(game) {
    this.game = game;
    this.mini = document.getElementById('minimap');
    this.mctx = this.mini.getContext('2d');
    this.north = document.getElementById('minimap-n');
    this.district = document.getElementById('minimap-district');
    this.frame = document.getElementById('minimap-frame');
    this.views = [];
    this.map = document.createElement('canvas');
    this.map.width = this.map.height = MAP_PX;
    this.radius = 105;
    this.t = 0;
    this._route = null;
    this._routeTarget = null;
    this._routeTime = 0;
    this._shopBlips = null;
  }

  buildMap(layout) {
    const c = this.map.getContext('2d');
    const X = (x) => (x + MAP_HALF) * S;
    const rect = (x0, z0, x1, z1, color) => {
      c.fillStyle = color;
      c.fillRect(X(x0), X(z0), (x1 - x0) * S, (z1 - z0) * S);
    };
    rect(-MAP_HALF, -MAP_HALF, MAP_HALF, MAP_HALF, LAND);
    rect(-MAP_HALF, ROAD_END, MAP_HALF, SHORE_Z + 4, '#6d6350');
    rect(-MAP_HALF, SHORE_Z, MAP_HALF, MAP_HALF, SEA);
    // roads
    for (let i = 0; i <= NB; i++) {
      const w = roadWX(i);
      rect(lineC(i) - w / 2, i === NB ? -MAP_HALF : -EXTENT - ROAD_W / 2, lineC(i) + w / 2, ROAD_END, '#9ba7ae');
    }
    for (let j = 0; j <= NB; j++) rect(-EXTENT - ROAD_W / 2, lineC(j) - ROAD_W / 2, EXTENT + HWY_W / 2, lineC(j) + ROAD_W / 2, '#9ba7ae');
    // Lane dividers leave a gap at junctions.
    for (let i = 0; i <= NB; i++) {
      for (let j = 0; j < NB; j++) {
        rect(lineC(i) - 0.35, lineC(j) + 8, lineC(i) + 0.35, lineC(j + 1) - 8, '#6d7e8a');
        rect(lineC(j) + 11, lineC(i) - 0.35, lineC(j + 1) - 11, lineC(i) + 0.35, '#6d7e8a');
      }
    }
    rect(lineC(NB) - 0.7, -MAP_HALF, lineC(NB) + 0.7, -EXTENT - 8, '#c2a672');
    // boardwalk + piers + lighthouse jetty
    rect(-MAP_HALF, 217, MAP_HALF, 224, '#a98a63');
    const p = layout.beach.pier;
    rect(p.x - p.w / 2, p.z0, p.x + p.w / 2, p.z1, '#8a6a46');
    const mp = layout.beach.marinaPier;
    if (mp) rect(mp.x - mp.w / 2, mp.z0, mp.x + mp.w / 2, mp.z1, '#8a6a46');
    if (layout.beach.lighthouse) {
      const lh = layout.beach.lighthouse;
      rect(lh.x - 5, SHORE_Z - 2, lh.x + 5, lh.z + 4, '#6d7076');
    }
    // blocks (district-coded)
    for (const b of layout.blocks) {
      rect(b.x0, b.z0, b.x1, b.z1, '#62717a');
      const L = b.lot;
      let lotCol = DISTRICT_LOT[b.district] || '#465664';
      if (b.type === 'park') lotCol = '#345744';
      else if (b.type === 'parking' || b.type === 'gas') lotCol = '#484a4d';
      rect(L.x0, L.z0, L.x1, L.z1, lotCol);
      for (const bd of b.buildings) {
        c.fillStyle = BLD_COLORS[bd.kind] || '#98a2b0';
        c.fillRect(X(bd.x - bd.w / 2), X(bd.z - bd.d / 2), bd.w * S, bd.d * S);
        c.strokeStyle = 'rgba(0,0,0,0.35)';
        c.lineWidth = 1;
        c.strokeRect(X(bd.x - bd.w / 2), X(bd.z - bd.d / 2), bd.w * S, bd.d * S);
      }
    }
    const park = layout.specials.park;
    if (park) {
      c.fillStyle = '#3d86b8';
      c.beginPath();
      c.arc(X(park.cx + 13), X(park.cz - 11), 8 * S, 0, 7);
      c.fill();
    }
  }

  shopBlips() {
    if (this._shopBlips) return this._shopBlips;
    const S2 = this.game.layout.specials;
    const out = [];
    const add = (key, pos) => out.push({ x: pos.x, z: pos.z, color: SHOP_META[key].color, icon: SHOP_META[key].icon, label: SHOP_META[key].label, kind: 'shop' });
    if (S2.garage) add('garage', S2.garage.marker);
    if (S2.hospital) add('hospital', S2.hospital.marker);
    if (S2.gas) add('gas', S2.gas.marker);
    if (S2.clothes) add('clothes', S2.clothes.marker);
    if (S2.ammo) add('ammo', S2.ammo.marker);
    if (S2.police) out.push({ x: S2.police.marker.x, z: S2.police.marker.z, ...POLICE, label: 'Police Station', kind: 'shop' });
    this._shopBlips = out;
    return out;
  }

  route(waypoint) {
    if (!waypoint) { this._routeTarget = null; this._route = null; return null; }
    const p = this.game.player;
    if (waypoint !== this._routeTarget || this.t - this._routeTime > 1 || Math.hypot(p.x - this._routeX, p.z - this._routeZ) > 5) {
      this._routeTarget = waypoint;
      this._routeTime = this.t;
      this._routeX = p.x;
      this._routeZ = p.z;
      this._route = roadRoute(p.x, p.z, waypoint);
    }
    return this._route;
  }

  drawRoute(ctx, route, width) {
    if (!route) return;
    ctx.beginPath();
    ctx.moveTo(this.game.player.x, this.game.player.z);
    for (const point of route) ctx.lineTo(point.x, point.z);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = width + 2.2;
    ctx.strokeStyle = '#10141c';
    ctx.stroke();
    ctx.lineWidth = width;
    ctx.strokeStyle = document.documentElement.dataset.colorblind === 'true' ? '#cc79a7' : GPS;
    ctx.stroke();
  }

  /** Draw the circular minimap. */
  draw(dt, blips, waypoint) {
    const g = this.game;
    const ctx = this.mctx, D = this.mini.width;
    this.t += dt;
    const p = g.player;
    const targetR = p.inVehicle ? 85 + Math.min(70, Math.abs(p.inVehicle.speed) * 2.2) : 80;
    this.radius += (targetR - this.radius) * Math.min(1, dt * 3);
    const R = this.radius;
    const k = D / (2 * R);
    const yaw = g.cam.yaw;
    ctx.fillStyle = LAND;
    ctx.fillRect(0, 0, D, D);
    ctx.save();
    ctx.translate(D / 2, D / 2);
    ctx.rotate(yaw - Math.PI);
    ctx.scale(k, k);
    ctx.translate(-p.x, -p.z);
    ctx.drawImage(this.map, -MAP_HALF, -MAP_HALF, MAP_HALF * 2, MAP_HALF * 2);
    this.drawRoute(ctx, this.route(waypoint), 2.8);
    ctx.restore();

    const phi = yaw - Math.PI, cs = Math.cos(phi), sn = Math.sin(phi);
    this.north.style.left = `${50 + sn * 45}%`;
    this.north.style.top = `${50 - cs * 45}%`;
    const i = clamp(Math.floor((p.x + EXTENT) / PITCH), 0, NB - 1);
    const j = clamp(Math.floor((p.z + EXTENT) / PITCH), 0, NB - 1);
    const tile = g.layout.blocks[j * NB + i];
    const district = Math.abs(p.x - EXTENT) < HWY_W / 2 && p.z < ROAD_END ? 'highway' : p.z >= ROAD_END ? 'harbor' : tile.district;
    if (this._district !== district) { this._district = district; this.district.textContent = DISTRICT_META[district].name; }
    const edge = D / 2 - 16;
    const drawBlip = (b, clamp) => {
      const rx = b.x - p.x, rz = b.z - p.z;
      let sx = (rx * cs - rz * sn) * k, sy = (rx * sn + rz * cs) * k;
      const d = Math.hypot(sx, sy);
      let clamped = false;
      if (d > edge) {
        if (!clamp) return;
        sx = (sx / d) * edge; sy = (sy / d) * edge; clamped = true;
      }
      const x = D / 2 + sx, y = D / 2 + sy;
      let r = b.small ? 7 : 13;
      if (b.pulse) r += Math.sin(this.t * 6) * 2;
      ctx.beginPath();
      if (clamped) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.atan2(sy, sx));
        ctx.moveTo(r, 0); ctx.lineTo(-r, -r * 0.9); ctx.lineTo(-r, r * 0.9);
        ctx.closePath();
        ctx.fillStyle = b.color;
        ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.stroke();
        ctx.restore();
        return;
      }
      ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = b.color;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.stroke();
      if (b.icon && !b.small) {
        ctx.fillStyle = '#111';
        ctx.font = 'bold 15px Segoe UI, Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.icon, x, y + 1);
      }
    };
    for (const b of this.shopBlips()) drawBlip(b, false);
    for (const b of blips) drawBlip(b, b.pulse || b.kind === 'mission' || b.kind === 'objective');
    const cvd = document.documentElement.dataset.colorblind === 'true';
    if (waypoint) drawBlip({ x: waypoint.x, z: waypoint.z, color: cvd ? '#cc79a7' : GPS, icon: '⚑', pulse: true }, true);
    const flash = Math.floor(this.t * 5) % 2 === 0;
    const police = g.getPoliceBlips();
    const nearPolice = police.some((b) => (b.x - p.x) ** 2 + (b.z - p.z) ** 2 < 85 ** 2);
    this.frame.classList.toggle('alert', nearPolice);
    if (nearPolice) {
      const pulse = (this.t / 1.65) % 1;
      ctx.beginPath();
      ctx.arc(D / 2, D / 2, pulse * edge, 0, Math.PI * 2);
      ctx.strokeStyle = cvd ? '#e69f00' : '#ff6171';
      ctx.globalAlpha = (1 - pulse) * 0.8;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const color = flash ? (cvd ? '#56b4e9' : '#608ffc') : (cvd ? '#e69f00' : '#ff6171');
    for (const b of police) drawBlip({ x: b.x, z: b.z, color, small: true }, false);

    // player arrow
    ctx.save();
    ctx.translate(D / 2, D / 2);
    ctx.rotate(yaw - (p.inVehicle?.yaw ?? p.yaw));
    ctx.beginPath();
    ctx.moveTo(0, -14); ctx.lineTo(10, 11); ctx.lineTo(0, 6); ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#111';
    ctx.stroke();
    ctx.restore();
  }

  // ---- world map -----------------------------------------------------------------------------------------
  createView(mount) {
    mount.innerHTML = `
      <div class="map-tools" aria-label="Map tools">
        <button class="btn inline" type="button" data-map-action="in" aria-label="Zoom in">+</button>
        <button class="btn inline" type="button" data-map-action="out" aria-label="Zoom out">−</button>
        <button class="btn inline" type="button" data-map-action="recenter">Recenter</button>
        <button class="btn inline" type="button" data-map-action="waypoint">Set waypoint at center</button>
        <button class="btn inline" type="button" data-map-action="clear">Clear waypoint</button>
      </div>
      <div class="map-canvas-wrap">
        <canvas tabindex="0" aria-label="City map. Arrow keys to pan, plus or minus to zoom, Enter sets a waypoint at the center."></canvas>
        <div class="map-reticle" aria-hidden="true"></div>
        <div class="map-status">Drag to pan · Scroll to zoom · Click to set a waypoint</div>
      </div>
      <div class="map-legend">${LEGEND.map(({ color, icon, label }) => `<span><b style="background:${color}">${icon}</b>${label}</span>`).join('')}</div>`;
    const canvas = mount.querySelector('canvas');
    const view = {
      mount, canvas, ctx: canvas.getContext('2d'), x: 0, z: 0, zoom: 1, scale: 1,
      drag: null, w: 0, h: 0, pixelRatio: 1, dirty: true, lastDraw: 0,
      clear: mount.querySelector('[data-map-action="clear"]'),
    };
    const repaint = () => {
      view.dirty = true;
      this.drawWorld(this.game.getBlips(), this.game.waypoint);
    };
    const pointAt = (x, y) => ({
      x: clamp(view.x + (x - view.w / 2) / view.scale, -MAP_HALF, MAP_HALF),
      z: clamp(view.z + (y - view.h / 2) / view.scale, -MAP_HALF, MAP_HALF),
    });
    const pan = (dx, dy) => {
      view.x = clamp(view.x + dx / view.scale, -MAP_HALF, MAP_HALF);
      view.z = clamp(view.z + dy / view.scale, -MAP_HALF, MAP_HALF);
      repaint();
    };
    const zoomAt = (factor, x = view.w / 2, y = view.h / 2) => {
      const zoom = clamp(view.zoom * factor, 0.9, 5);
      if (zoom === view.zoom) return;
      const ratio = zoom / view.zoom;
      view.zoom = zoom;
      pan((x - view.w / 2) * (1 - 1 / ratio), (y - view.h / 2) * (1 - 1 / ratio));
    };
    const setWaypoint = (point) => {
      const g = this.game, prev = g.waypoint;
      const clear = !point || (prev && Math.hypot(prev.x - point.x, prev.z - point.z) * view.scale < 13);
      if (clear && !prev) return;
      g.waypoint = clear ? null : point;
      g.hud.toast(clear ? 'Waypoint removed' : 'Waypoint set', clear ? 'info' : 'good', 1200);
      repaint();
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      view.drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    });
    canvas.addEventListener('pointermove', (e) => {
      const d = view.drag;
      if (d?.id !== e.pointerId) return;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return;
      d.moved = true;
      const rect = canvas.getBoundingClientRect();
      pan((d.x - e.clientX) * view.w / rect.width, (d.y - e.clientY) * view.h / rect.height);
      d.x = e.clientX; d.y = e.clientY;
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = view.drag;
      if (d?.id !== e.pointerId) return;
      view.drag = null;
      if (!d.moved) {
        const rect = canvas.getBoundingClientRect();
        setWaypoint(pointAt((e.clientX - rect.left) * view.w / rect.width, (e.clientY - rect.top) * view.h / rect.height));
      }
    });
    canvas.addEventListener('lostpointercapture', () => { view.drag = null; });
    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); setWaypoint(null); });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      zoomAt(e.deltaY > 0 ? 1 / 1.18 : 1.18,
        (e.clientX - rect.left) * view.w / rect.width, (e.clientY - rect.top) * view.h / rect.height);
    }, { passive: false });
    const keyActions = {
      ArrowLeft: () => pan(-45, 0), ArrowRight: () => pan(45, 0),
      ArrowUp: () => pan(0, -45), ArrowDown: () => pan(0, 45),
      '+': () => zoomAt(1.25), '=': () => zoomAt(1.25), '-': () => zoomAt(0.8),
      Enter: () => setWaypoint(pointAt(view.w / 2, view.h / 2)), Delete: () => setWaypoint(null),
    };
    canvas.addEventListener('keydown', (e) => {
      const action = keyActions[e.key];
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      action();
    });
    const toolActions = {
      in: () => zoomAt(1.25), out: () => zoomAt(0.8),
      recenter: () => {
        view.x = this.game.player.x;
        view.z = this.game.player.z;
        repaint();
      },
      waypoint: keyActions.Enter, clear: keyActions.Delete,
    };
    for (const button of mount.querySelectorAll('[data-map-action]')) {
      button.addEventListener('click', () => { this.game.audio.click(); toolActions[button.dataset.mapAction](); });
    }
    new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      view.w = width;
      view.h = height;
      view.pixelRatio = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * view.pixelRatio);
      canvas.height = Math.round(height * view.pixelRatio);
      repaint();
    }).observe(canvas);
    this.views.push(view);
  }

  drawWorld(blips, waypoint, force = false) {
    if (!this.views.length) for (const mount of document.querySelectorAll('[data-map-view]')) this.createView(mount);
    const now = performance.now();
    for (const view of this.views) {
      if (!view.w || view.mount.closest('.hidden') || (!force && !view.dirty && now - view.lastDraw < 140)) continue;
      view.dirty = false;
      view.lastDraw = now;
      this.paintWorld(view, blips, waypoint);
    }
  }

  paintWorld(view, blips, waypoint) {
    const g = this.game, { ctx, w, h, pixelRatio } = view;
    const k = view.scale = Math.min(w, h) * view.zoom / (MAP_HALF * 2);
    view.clear.disabled = !waypoint;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.fillStyle = '#131c26';
    ctx.fillRect(0, 0, w, h);
    const X = (x) => (x - view.x) * k + w / 2;
    const Z = (z) => (z - view.z) * k + h / 2;
    ctx.save();
    ctx.translate(X(0), Z(0));
    ctx.scale(k, k);
    ctx.drawImage(this.map, -MAP_HALF, -MAP_HALF, MAP_HALF * 2, MAP_HALF * 2);
    this.drawRoute(ctx, this.route(waypoint), 3.4);
    ctx.restore();

    // The rotating minimap uses a fixed district readout. The north-up map labels the terrain.
    ctx.font = '700 15px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10, 12, 16, 0.55)';
    ctx.fillStyle = 'rgba(240, 244, 248, 0.83)';
    for (const [label, x, z] of DISTRICT_LABELS) {
      const tx = X(x), tz = Z(z);
      ctx.strokeText(label, tx, tz);
      ctx.fillText(label, tx, tz);
    }

    const dot = (b, r = 11) => {
      const x = X(b.x), z = Z(b.z);
      if (x < -20 || z < -20 || x > w + 20 || z > h + 20) return;
      ctx.beginPath();
      ctx.arc(x, z, r, 0, Math.PI * 2);
      ctx.fillStyle = b.color;
      ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.stroke();
      if (b.icon) {
        ctx.fillStyle = '#111';
        ctx.font = '700 13px "Barlow Condensed", "Segoe UI", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(b.icon, x, z + 1);
      }
    };
    const label = (b) => {
      if (!b.label || view.zoom < 1.2) return;
      ctx.font = '600 11px "Inter", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(b.label, X(b.x), Z(b.z) + 12);
      ctx.fillStyle = '#fff';
      ctx.fillText(b.label, X(b.x), Z(b.z) + 12);
    };
    for (const b of this.shopBlips()) { dot(b, 8); label(b); }
    for (const b of blips) { dot(b, b.small ? 5 : 9); label(b); }
    for (const b of g.getPoliceBlips()) dot({ x: b.x, z: b.z, color: POLICE.color }, 5);
    if (waypoint) dot({ x: waypoint.x, z: waypoint.z, color: document.documentElement.dataset.colorblind === 'true' ? '#cc79a7' : GPS, icon: '⚑' }, 10);

    const p = g.player, yaw = p.inVehicle?.yaw ?? p.yaw;
    ctx.save();
    ctx.translate(X(p.x), Z(p.z));
    ctx.rotate(Math.PI - yaw);
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(8, 8); ctx.lineTo(0, 4); ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.stroke();
    ctx.restore();
  }
}

export const _px = PITCH + SIDEWALK;
