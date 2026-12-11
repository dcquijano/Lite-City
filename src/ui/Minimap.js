import { PITCH, NB, ROAD_W, HWY_W, SIDEWALK, lineC, roadWX, SHORE_Z, EXTENT } from '../world/CityLayout.js';
import { SHOP_META } from '../economy/Shops.js';

const MAP_HALF = 310;
const MAP_PX = 1024;
const S = MAP_PX / (MAP_HALF * 2);

const BLD_COLORS = {
  police: '#4a6fd0', hospital: '#f4f4f4', gasshop: '#e07a2f', garage: '#d8a000', clothes: '#e08ac0', ammo: '#8aa84a',
  house: '#c4b89c', apt: '#9aa3b2', mid: '#98a2b0', podium: '#8a93a2', tower: '#78859a', warehouse: '#918678',
};

const DISTRICT_LOT = {
  downtown: '#7d8591',
  residential: '#68995a',
  industrial: '#767068',
  harbor: '#879aa3',
};

/** Pre-renders the city once and draws the circular minimap + the world map. */
export class Minimap {
  constructor(game) {
    this.game = game;
    this.mini = document.getElementById('minimap');
    this.mctx = this.mini.getContext('2d');
    this.world = document.getElementById('worldmap');
    this.wctx = this.world.getContext('2d');
    this.map = document.createElement('canvas');
    this.map.width = this.map.height = MAP_PX;
    this.radius = 105;
    this.t = 0;
    this._shopBlips = null;
  }

  buildMap(layout) {
    const c = this.map.getContext('2d');
    const X = (x) => (x + MAP_HALF) * S;
    const rect = (x0, z0, x1, z1, color) => {
      c.fillStyle = color;
      c.fillRect(X(x0), X(z0), (x1 - x0) * S, (z1 - z0) * S);
    };
    rect(-MAP_HALF, -MAP_HALF, MAP_HALF, MAP_HALF, '#3f6b43');
    rect(-MAP_HALF, 217, MAP_HALF, SHORE_Z + 4, '#d3c08e');
    rect(-MAP_HALF, SHORE_Z, MAP_HALF, MAP_HALF, '#2d78ad');
    // roads
    c.fillStyle = '#59606b';
    for (let i = 0; i <= NB; i++) {
      const w = roadWX(i);
      rect(lineC(i) - w / 2, i === NB ? -MAP_HALF : -EXTENT - ROAD_W / 2, lineC(i) + w / 2, 217, '#59606b');
    }
    for (let j = 0; j <= NB; j++) rect(-EXTENT - ROAD_W / 2, lineC(j) - ROAD_W / 2, EXTENT + HWY_W / 2, lineC(j) + ROAD_W / 2, '#59606b');
    // highway tint
    rect(lineC(NB) - HWY_W / 2, -MAP_HALF, lineC(NB) + HWY_W / 2, 217, '#6d7480');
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
      rect(b.x0, b.z0, b.x1, b.z1, '#a6abb3');
      const L = b.lot;
      let lotCol = DISTRICT_LOT[b.district] || '#848a95';
      if (b.type === 'park') lotCol = '#4f9a52';
      else if (b.type === 'parking' || b.type === 'gas') lotCol = '#666b74';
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
    // subtle district watermark labels on the map
    c.save();
    c.font = '700 22px "Bahnschrift", "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const labels = [
      ['OAKWOOD', -168, -75],
      ['MIDTOWN', -35, -35],
      ['INDUSTRIAL', 145, -100],
      ['EASTWAY', 210, -235],
      ['BAYSIDE HARBOR', 0, 190],
    ];
    for (const [text, lx, lz] of labels) {
      c.fillStyle = 'rgba(10,12,16,0.55)';
      c.fillText(text, X(lx) + 1.5, X(lz) + 1.5);
      c.fillStyle = 'rgba(240,244,248,0.68)';
      c.fillText(text, X(lx), X(lz));
    }
    c.restore();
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
    if (S2.police) out.push({ x: S2.police.marker.x, z: S2.police.marker.z, color: '#4a7bff', icon: '★', label: 'Police Station', kind: 'shop' });
    this._shopBlips = out;
    return out;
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
    ctx.fillStyle = '#26422b';
    ctx.fillRect(0, 0, D, D);
    ctx.save();
    ctx.translate(D / 2, D / 2);
    ctx.rotate(yaw - Math.PI);
    ctx.scale(k, k);
    ctx.translate(-p.x, -p.z);
    ctx.drawImage(this.map, -MAP_HALF, -MAP_HALF, MAP_HALF * 2, MAP_HALF * 2);
    ctx.restore();

    const phi = yaw - Math.PI, cs = Math.cos(phi), sn = Math.sin(phi);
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
    if (waypoint) drawBlip({ x: waypoint.x, z: waypoint.z, color: '#ff4b4b', icon: '⚑', pulse: true }, true);
    // police flashing
    const flash = Math.floor(this.t * 5) % 2 === 0;
    for (const b of g.getPoliceBlips()) drawBlip({ x: b.x, z: b.z, color: flash ? '#3a7bff' : '#ff3d4d', small: true }, false);

    // player arrow
    ctx.save();
    ctx.translate(D / 2, D / 2);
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
  toWorld(clientX, clientY) {
    const r = this.world.getBoundingClientRect();
    const u = (clientX - r.left) / r.width, v = (clientY - r.top) / r.height;
    return { x: u * MAP_HALF * 2 - MAP_HALF, z: v * MAP_HALF * 2 - MAP_HALF };
  }

  drawWorld(blips, waypoint) {
    const g = this.game, ctx = this.wctx, D = this.world.width;
    const k = D / (MAP_HALF * 2);
    ctx.clearRect(0, 0, D, D);
    ctx.drawImage(this.map, 0, 0, D, D);
    const X = (x) => (x + MAP_HALF) * k;
    const dot = (b, r = 11) => {
      ctx.beginPath();
      ctx.arc(X(b.x), X(b.z), r, 0, 7);
      ctx.fillStyle = b.color;
      ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.stroke();
      if (b.icon) {
        ctx.fillStyle = '#111';
        ctx.font = 'bold 14px Segoe UI, Arial';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(b.icon, X(b.x), X(b.z) + 1);
      }
    };
    const label = (b) => {
      if (!b.label) return;
      ctx.font = 'bold 12px Segoe UI, Arial';
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(b.label, X(b.x), X(b.z) + 14);
      ctx.fillStyle = '#fff';
      ctx.fillText(b.label, X(b.x), X(b.z) + 14);
    };
    for (const b of this.shopBlips()) { dot(b); label(b); }
    for (const b of blips) { dot(b, b.small ? 6 : 12); label(b); }
    if (waypoint) { dot({ x: waypoint.x, z: waypoint.z, color: '#ff4b4b', icon: '⚑' }, 13); }
    // player
    const p = g.player, yaw = g.cam.yaw;
    ctx.save();
    ctx.translate(X(p.x), X(p.z));
    ctx.rotate(Math.PI - yaw);
    ctx.beginPath();
    ctx.moveTo(0, -15); ctx.lineTo(11, 12); ctx.lineTo(0, 6); ctx.lineTo(-11, 12);
    ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, D - 2, D - 2);
  }
}

export const _px = PITCH + SIDEWALK;
