import { DIVE_SITES } from '../world/Waterways.js';
import { BOUNDS, DISTRICT_META } from '../world/CityLayout.js';
import { BAR, PIER } from '../world/BeachClub.js';
import { drawAtlas, HALF_W, HALF_H, LAND } from './CityAtlas.js';
import { roadRoute } from '../world/Navigation.js';
import { SHOP_META } from '../economy/Shops.js';
import { clamp } from '../utils/math.js';

const GPS = '#f0b429';
const POLICE = { label: 'Police', color: '#608ffc', icon: '★' };
const LEGEND = [
  { color:'#51ecda', icon:'↓', label:'Dive site' },
  { color: '#ffd23c', icon: 'M', label: 'Mission' },
  {color:'#fd91ae',icon:'♥',label:'City life'}, ...Object.values(SHOP_META), POLICE, { color: 'var(--col-gps)', icon: '⚑', label: 'Waypoint' },
];

const DISTRICT_LABELS = [
  ...DIVE_SITES.map(s=>[s.name.toUpperCase(),s.x,s.z+46]),
  ['LANTERN HILL',-280,366], ['MIRROR LAKE', 518, 20], ['VISTA PARKWAY', -405, -563], ['HAPPINESS', -348, 286], ['S O L A R A   S E A', 110, 328],
  ['SOLARA BEACH', -323, 99], ['PORT COBRE', 324, 36],
  ['CROWN HEIGHTS', -140, -317], ['PACIFIC AIRFIELD', 190, -453],
  ['OAKWOOD', -168, -75],
  ['MIDTOWN', -35, -35],
  ['EASTSIDE INDUSTRIAL', 145, -100],
  ['EASTWAY', 210, -235],
  ['BAYSIDE HARBOR', 0, 190],
];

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

    this.radius = 105;
    this.t = 0;
    this._route = null;
    this._routeTarget = null;
    this._routeTime = 0;
    this._shopBlips = null;
  }

  buildMap(layout) {
    drawAtlas(this.map, layout);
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
    out.push({...BAR,icon:'♥',color:'#fd91ae',label:'Happiness Beach Bar'},
      {...PIER,icon:'♥',color:'#fd91ae',label:'Sunset date'});
    this._shopBlips = out;
    return out;
  }

  route(waypoint) {
    waypoint ||= this.game.mission.active ? this.game.mission.active.blips()[0] : this.game.mission.next?.start;
    if (!waypoint) { this._routeTarget = null; this._route = null; return null; }
    const p = this.game.player;
    if (waypoint.x !== this._routeTarget?.x || waypoint.z !== this._routeTarget?.z || this.t - this._routeTime > 1 || Math.hypot(p.x - this._routeX, p.z - this._routeZ) > 5) {
      this._routeTarget = waypoint;
      this._routeTime = this.t;
      this._routeX = p.x;
      this._routeZ = p.z;
      this._route = (waypoint.onFoot || (waypoint.z > 310 && !(waypoint.x>=-330&&waypoint.x<=-218&&waypoint.z<=417))) ? [{ x: p.x, z: p.z }, waypoint] : roadRoute(p.x, p.z, waypoint);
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
    ctx.drawImage(this.map, -HALF_W, -HALF_H, HALF_W * 2, HALF_H * 2);
    this.drawRoute(ctx, this.route(waypoint), 2.8);
    ctx.restore();

    const phi = yaw - Math.PI, cs = Math.cos(phi), sn = Math.sin(phi);
    this.north.style.left = `${50 + sn * 45}%`;
    this.north.style.top = `${50 - cs * 45}%`;
    const district = g.layout.districtAt(p.x, p.z).id;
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
    for (const b of DIVE_SITES) drawBlip(b,false);
    for (const b of this.shopBlips()) drawBlip(b, false);
    for (const b of blips) drawBlip(b, b.pulse || b.kind === 'objective' || b.kind === 'mission');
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
    if (g.police?.searching) {
      const lk = g.police.lastKnown;
      const sx = D / 2 + ((lk.x - p.x) * cs - (lk.z - p.z) * sn) * k;
      const sz = D / 2 + ((lk.x - p.x) * sn + (lk.z - p.z) * cs) * k;
      ctx.save();
      ctx.beginPath();
      ctx.arc(D / 2, D / 2, D / 2 - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(sx, sz, (g.police.searchRadius || 48) * k, 0, Math.PI * 2);
      ctx.fillStyle = cvd ? 'rgba(86, 180, 233, 0.14)' : 'rgba(96, 143, 252, 0.14)';
      ctx.fill();
      ctx.strokeStyle = cvd ? '#56b4e9' : '#608ffc';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }
    const color = flash ? (cvd ? '#56b4e9' : '#608ffc') : (cvd ? '#e69f00' : '#ff6171');
    for (const b of police) drawBlip({ x: b.x, z: b.z, color, icon: b.icon, small: !b.icon }, false);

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
        <div class="map-status">${this.game.input?.touch ? 'Drag to pan · Use + and − to zoom · Tap to set a waypoint' : 'Drag to pan · Scroll to zoom · Click to set a waypoint'}</div>
      </div>
      <div class="map-legend">${LEGEND.map(({ color, icon, label }) => `<span><b style="background:${color}">${icon}</b>${label}</span>`).join('')}</div>`;
    const canvas = mount.querySelector('canvas');
    const view = {
      mount, canvas, ctx: canvas.getContext('2d'), x: 0, z: -110, zoom: 1, scale: 1,
      drag: null, w: 0, h: 0, pixelRatio: 1, dirty: true, lastDraw: 0,
      clear: mount.querySelector('[data-map-action="clear"]'),
    };
    const repaint = () => {
      view.dirty = true;
      this.drawWorld(this.game.getBlips(), this.game.waypoint);
    };
    const pointAt = (x, y) => ({
      x: clamp(view.x + (x - view.w / 2) / view.scale, BOUNDS.west, BOUNDS.east),
      z: clamp(view.z + (y - view.h / 2) / view.scale, BOUNDS.north, BOUNDS.south),
    });
    const pan = (dx, dy) => {
      view.x = clamp(view.x + dx / view.scale, BOUNDS.west, BOUNDS.east);
      view.z = clamp(view.z + dy / view.scale, BOUNDS.north, BOUNDS.south);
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
        const x = (e.clientX - rect.left) * view.w / rect.width;
        const y = (e.clientY - rect.top) * view.h / rect.height;
        const pin = view.pins?.find(p => Math.hypot(p.x-x,p.y-y)<p.r+3);
        setWaypoint(pin ? { x:pin.place.x,z:pin.place.z } : pointAt(x,y));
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
    const k = view.scale = Math.min(w/1440,h/1250) * view.zoom;
    view.clear.disabled = !waypoint;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.fillStyle = '#131c26';
    ctx.fillRect(0, 0, w, h);
    const X = (x) => (x - view.x) * k + w / 2;
    const Z = (z) => (z - view.z) * k + h / 2;
    ctx.save();
    ctx.translate(X(0), Z(0));
    ctx.scale(k, k);
    ctx.drawImage(this.map, -HALF_W, -HALF_H, HALF_W * 2, HALF_H * 2);
    this.drawRoute(ctx, this.route(waypoint), 3.4);
    ctx.restore();

    // Reserve the arrow and spread overlapping icons around their anchors.
    const p = g.player, yaw = p.inVehicle?.yaw ?? p.yaw;
    const occupied = [{ x:X(p.x),y:Z(p.z),r:14 }];
    view.pins = [];
    const pin = (place,r) => {
      const x0=X(place.x),y0=Z(place.z);
      if (x0 < -10 || y0 < -10 || x0 > w+10 || y0 > h+10) return;
      let x=x0,y=y0;
      for(let n=0;n<55;n++) {
        if (occupied.every(q=>Math.hypot(x-q.x,y-q.y)>=r+q.r+3)) break;
        const radius=22+Math.floor(n/10)*11;
        x=x0+Math.cos(n*2.4)*radius; y=y0+Math.sin(n*2.4)*radius;
      }
      const mark={x,y,r,place};
      occupied.push(mark);
      view.pins.push(mark);
      if(x!==x0 || y!==y0) {
        ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x,y);
        ctx.strokeStyle='#18222c';ctx.lineWidth=3;ctx.stroke();
        ctx.strokeStyle='#f6eace';ctx.lineWidth=1;ctx.stroke();
      }
    };
    if (waypoint) pin({...waypoint,color:document.documentElement.dataset.colorblind==='true'?'#cc79a7':GPS,icon:'⚑'},11);
    for(const b of DIVE_SITES) pin(b,10);
    for(const b of this.shopBlips()) pin(b,9);
    for(const b of blips) pin(b,b.small?5:10);
    if (g.police?.searching) {
      const lk = g.police.lastKnown;
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(X(lk.x), Z(lk.z), Math.max(12, (g.police.searchRadius || 48) * k), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(96, 143, 252, 0.14)';
      ctx.fill();
      ctx.strokeStyle = POLICE.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    for(const b of g.getPoliceBlips()) pin({...b,color:POLICE.color},b.icon?8:5);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
    const boxes=[];
    function label(text,x,y,size,color) {
      ctx.font='700 '+size+'px "Barlow Condensed", "Arial Narrow", sans-serif';
      const half=ctx.measureText(text).width/2+4;
      if(x-half<1||x+half>w-1)return;
      for(const dy of [0,-17,17,-34,34]) {
        const v=y+dy;
        if(v<10||v>h-10||occupied.some(q=>Math.abs(x-q.x)<half+q.r && Math.abs(v-q.y)<size*.6+q.r))continue;
        if(boxes.some(q=>Math.abs(x-q.x)<q.half+half && Math.abs(v-q.v)<size+5))continue;
        boxes.push({x,v,half});
        ctx.strokeStyle='#102230cb';ctx.lineWidth=3.6;ctx.strokeText(text,x,v);
        ctx.fillStyle=color;ctx.fillText(text,x,v);return;
      }
    }
    for(const {x,y,r,place} of view.pins) {
      ctx.beginPath();ctx.arc(x,y,r,0,7);
      ctx.fillStyle=place.color;ctx.fill();
      ctx.strokeStyle='#0d1928';ctx.lineWidth=2;ctx.stroke();
      if(place.icon) {
        ctx.font='bold 12px "Barlow Condensed", sans-serif';
        ctx.fillStyle='#0d1928';ctx.fillText(place.icon,x,y+.5);
      }
      if(view.zoom>1.3 && place.label)label(place.label,x,y+19,12,'#fffbe9');
    }
    for(const [name,x,z] of DISTRICT_LABELS)label(name,X(x),Z(z),k<.5?11:14,'#f5f6ea');
    ctx.fillStyle='#fff';ctx.font='700 12px sans-serif';
    ctx.fillText('N',w-31,22);
    ctx.beginPath();ctx.moveTo(w-31,31);ctx.lineTo(w-23,54);ctx.lineTo(w-31,48);ctx.lineTo(w-39,54);ctx.fill();
    const meters=k>1.4?50:100;
    ctx.fillRect(18,36,k*meters,2);
    ctx.fillText(meters+' m',18+k*meters/2,24);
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
