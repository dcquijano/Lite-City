import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { RUNWAY } from './CityLayout.js';

const TAU = Math.PI * 2;
const colors = [0xff605d, 0xffcd64, 0x48eada, 0x64abff, 0xff78aa];
const wheelX = -265, wheelZ = 245;
const wheelHeight = 24, radius = 20, cabins = 18;

// A square steel section along an arbitrary axis, batched with the rest of the structure.
function beam(b, start, end, width, color) {
  const p = new THREE.Vector3(...start), q = new THREE.Vector3(...end);
  const n = q.clone().sub(p).normalize();
  const u = new THREE.Vector3(Math.abs(n.y) > 0.95 ? 1 : 0, Math.abs(n.y) > 0.95 ? 0 : 1, 0)
    .cross(n).setLength(width / 2);
  const v = n.clone().cross(u);
  const corners = a => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([s, t]) =>
    a.clone().addScaledVector(u, s).addScaledVector(v, t).toArray());
  const a = corners(p), d = corners(q);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(a[i], a[j], d[j], d[i], color);
  }
}

export class DistrictLandmarks {
  constructor(city, ctx) {
    this.wheel = new THREE.Group();
    this.wheel.position.set(wheelX, wheelHeight, wheelZ);
    city.root.add(this.wheel);
    this.cabins = [];
    this.shot = null;
    this.showTime = 0;
    this.flight = 0;
    this.buildWheel(city, ctx);
    this.buildHarbor(ctx);
    this.buildAirport(city, ctx);
    this.buildLights(city);
    const { D, N } = ctx;
    D.cyl(27, 134.4, -320, 7, 2.3, 12, 12, 0x648ba1);
    D.cyl(27, 146, -320, 0.8, 0.14, 23, 8, 0xedebd8);
    for (let k = 0; k < 4; k++) N.cyl(27, 136 + k * 2.5, -320, 6.9 - k, 6.7 - k, 0.45, 12, 0x62dbff);
    N.box(27, 169, -320, 0.85, 0.85, 0.85, 0xff4747);
  }

  buildWheel(city, { D, N, col, signs }) {
    const mat = city.assets.mat;
    const rim = new GeoBuilder(), bulbs = new GeoBuilder();
    const point = (x, angle, r) => [x, Math.cos(angle) * r, Math.sin(angle) * r];
    for (const side of [-1, 1]) {
      const x = 1.27 * side;
      for (let i = 0; i < cabins * 3; i++) {
        const a = TAU * i / (cabins * 3), b = a + TAU / (cabins * 3);
        beam(rim, point(x, a, radius), point(x, b, radius), 0.31, 0xf0f0dc);
        beam(rim, point(x, a, 18), point(x, b, 18), 0.18, 0xc3e5ec);
        beam(rim, point(x, a, i % 2 ? 20 : 18), point(x, b, i % 2 ? 18 : 20), 0.14, 0xd4efee);
        beam(bulbs, point(x * 1.16, a, 20), point(x * 1.16, b, 20), 0.21, colors[Math.floor(i / 3) % 5]);
        if (i % 3) continue;
        beam(rim, [x, 0, 0], point(x, a, 20), 0.21, 0xd9ebf2);
        beam(bulbs, point(x * 1.1, a, 2), point(x * 1.1, a, 17.9), 0.115, colors[(i / 3) % 5]);
      }
      for (const s of [-1, 1]) {
        const foot = wheelX + 4.7 * side, z = wheelZ + 8 * s;
        beam(D, [foot, 0, z], [wheelX + 2 * side, wheelHeight, wheelZ], 1.2, 0x317583);
        D.box(foot, 0, z, 2.4, 1.5, 2.4, 0xa1b0b9);
        col(foot, 0.77, z, 1.2, 0.77, 1.2);
      }
    }
    D.cylX(wheelX, wheelHeight, wheelZ, 2.1, 6.5, 20, 0x32667a);
    N.cylX(wheelX, wheelHeight, wheelZ, 1.45, 6.7, 20, 0xffd353);
    D.flat(-276, 224, -250, 261, 0.045, 0xb39b7e);
    D.box(-254, 0, 236, 4, 3.15, 3, 0x1c7071);
    D.box(-254, 1.15, 234.48, 3.6, 1.4, 0.16, 0x233747);
    D.box(-254, 3.1, 236, 5.3, 0.4, 4.25, 0xff9245);
    col(-254, 1.7, 236, 2, 1.7, 1.5);
    signs.push({ text: 'SOLARA  •  TICKETS', x: -254, y: 3.47, z: 233.8, w: 5.4, h: 0.91, yaw: Math.PI,
      bg: '#0e3943', fg: '#fff1c3', accent: '#fcb046' });
    city._mesh(rim, mat.vertex, 'wheel-rim', { parent: this.wheel, cast: true });
    city._mesh(bulbs, mat.basic, 'wheel-lights', { parent: this.wheel });
    for (let i = 0; i < cabins; i++) {
      const cabin = new GeoBuilder();
      const color = colors[i % colors.length];
      cabin.cylX(0, 0, 0, 0.16, 3.3, 6, 0x3a5266);
      cabin.box(0, -0.48, 0, 0.3, 0.47, 0.3, 0x3a5266);
      cabin.box(0, -0.59, 0, 2.3, 0.17, 2.3, color);
      cabin.box(0, -1.79, 0, 2.04, 1.22, 2.04, 0x214b61);
      cabin.box(0, -2.54, 0, 2.2, 0.83, 2.2, color, { bottom: true });
      for (const side of [-1, 1]) cabin.box(side * 1.04, -1.8, 0, 0.1, 1.23, 0.12, 0xf1f5eb);
      const mesh = city._mesh(cabin, mat.vertex, 'gondola', { parent: this.wheel });
      mesh.matrixAutoUpdate = true;
      mesh.position.fromArray(point(0, TAU * i / cabins, radius));
      this.cabins.push(mesh);
    }
  }

  buildHarbor({ D, col, N, P }) {
    D.flat(225, 224, 420, 268, 0.057, 0x909792);
    for (let x = 228; x < 418; x += 8) {
      P.flat(x, 264, x + 4, 265, 0.071, 0xf7b945);
      D.box(x, 0, 267, 4, 0.28, 0.72, 0x41464c);
    }
    const paint = 0xd56633, steel = 0x344555;
    for (const x of [275, 355]) {
      for (const side of [-1, 1]) {
        const a = x + side * 5;
        for (const z of [237, 256]) {
          D.box(a, 0, z, 2, 22, 2, paint);
          col(a, 11, z, 1, 11, 1);
          beam(D, [a, 10, z], [a, 20, 247], 0.83, paint);
        }
        D.box(a, 21, 260, 1.6, 2.3, 83, paint);
        D.box(a, 23, 246, 1.1, 15, 1.1, steel);
        for (const z of [220, 270, 299]) beam(D, [a, 38, 246], [a, 23, z], 0.27, steel);
        N.box(a, 38, 246, 0.7, 0.69, 0.7, 0xff6445);
        D.box(x + side * 3, 12, 272, 0.12, 10, 0.12, steel);
      }
      for (let z = 220; z < 302; z += 6) D.box(x, 21.6, z, 10, 0.75, 0.6, steel);
      D.box(x, 23, 225, 10, 5, 10, 0xe3d4bc);
      D.box(x, 18.5, 249, 5, 3, 5, 0x385366);
      D.box(x, 9, 272, 11, 3, 3, 0x257381, { bottom: true });
    }
    D.box(315, -0.9, 327, 120, 7.5, 24, 0x223c51);
    D.box(315, 1.1, 327, 121, 1.1, 24.5, 0xb34332);
    D.box(273, 6.5, 327, 15, 14, 21, 0xf5eee2);
    D.box(273, 17, 327, 16, 2.6, 22, steel);
    for (let k = 0; k < 7; k++) for (let r = 0; r < 5; r++) {
      D.box(289 + k * 12, 6.6, 319 + r * 4, 11.7, 3 * (1 + (k + r) % 3), 3.65, colors[(k + r) % 5]);
    }
  }

  buildAirport(city, { D, N }) {
    D.cyl(175, 27, -451, 5.8, 9.2, 3, 12, 0xf5f3df);
    D.cyl(175, 30, -451, 9.2, 10, 4.7, 12, 0x2c4a5f);
    D.cyl(175, 34.7, -451, 10.5, 10.5, 0.65, 12, 0xf6ead3);
    D.cyl(175, 35, -451, 0.33, 0.18, 9, 8, 0x394459);
    N.cyl(175, 44, -451, 0.48, 0.48, 0.85, 8, 0xff6435);
    const lights = new GeoBuilder();
    for (let x = RUNWAY.x0; x < RUNWAY.x1; x += 9) {
      for (const side of [-1, 1]) lights.box(x, 0.06, RUNWAY.z + side * 12.7, 0.48, 0.28, 0.48,
        x < -10 || x > 412 ? 0xff742b : 0x66ecff);
    }
    city._mesh(lights, city.assets.mat.basic, 'runway-lights');
    const a = new GeoBuilder();
    a.cylX(0, 0, 0, 1.27, 19, 12, 0xeff4ee);
    a.cylX(9.5, 0, 0, 0.93, 1.4, 10, 0x324353);
    a.cylX(10.3, -0.14, 0, 0.75, 1.3, 10, 0xeaece9);
    a.box(-8.2, 0, 0, 3.1, 4.9, 0.33, 0xe95b36);
    a.box(-8, 0.8, 0, 3.3, 0.2, 9.1, 0xd4dbd9, { bottom: true });
    for (const side of [-1, 1]) {
      beam(a, [1, -0.3, 0], [-2.6, 0.5, side * 13], 0.63, 0xececeb);
      a.box(-1.2, -0.2, side * 6.4, 3.4, 0.25, 11.6, 0xc5d1d7, { bottom: true });
      a.cylX(0.7, -1.22, 4.8 * side, 0.85, 3.1, 12, 0xd95332);
      for (let k = -5; k <= 6; k++) a.box(k, 0.17, side * 1.219, 0.45, 0.4, 0.16, 0x334d66);
    }
    this.aircraft = city._mesh(a, city.assets.mat.vertex, 'pacific-express', { cast: true });
    this.aircraft.matrixAutoUpdate = true;
  }

  // Three reusable expanding bursts. Meshes also work on the software renderer.
  buildLights(city) {
    this.bursts = [];
    for (let k = 0; k < 3; k++) {
      const b = new GeoBuilder();
      for (let i = 0; i < 44; i++) {
        const y = (i + 0.5) / 22 - 1, r = Math.sqrt(1 - y * y);
        const v = new THREE.Vector3(r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4));
        beam(b, v.clone().multiplyScalar(0.84).toArray(), v.toArray(), 0.023, colors[(i % 2 + 2 * k) % 5]);
      }
      const mesh = city._mesh(b, city.assets.mat.basic, 'solara-show');
      mesh.matrixAutoUpdate = true;
      mesh.visible = false;
      this.bursts.push(mesh);
    }
  }

  celebrate() {
    this.showTime = 10;
    this.shot = { time: 0, duration: 5.5, festival: true };
  }

  flyby() {
    this.flight = 10.35;
    this.shot = { time: 0, duration: 4.7, festival: false };
  }

  // Cut to the finale only while stationary. Any player input returns control immediately.
  frameFinale(g, dt) {
    const shot = this.shot;
    if (!shot) return;
    const input = g.input;
    if (g.state !== 'playing' || g.opening.reducedMotion.matches || g.mission.active ||
        input.dx || input.dy || input.down.size || (shot.time += dt) > shot.duration) {
      this.shot = null;
      return;
    }
    const cam = g.camera, t = shot.time;
    if (shot.festival) {
      cam.position.set(-209 - t * 1.8, 8 + t * 1.3, 219 - t * 0.75);
      cam.lookAt(-267, 24, 246);
    } else {
      cam.position.set(76 + t * 13, 9, -486);
      cam.lookAt(this.aircraft.position);
    }
  }

  update(dt, cam) {
    this.wheel.visible = Math.hypot(cam.x - wheelX, cam.z - wheelZ) < 390;
    if (this.wheel.visible) {
      this.wheel.rotation.x = (this.wheel.rotation.x + dt * 0.071) % TAU;
      for (const m of this.cabins) m.rotation.x = -this.wheel.rotation.x;
    }
    this.flight = (this.flight + dt) % 37;
    const x = -540 + this.flight * 55;
    this.aircraft.visible = x < 860 && cam.z < -155;
    this.aircraft.position.set(x, 11 + Math.hypot(x - 165, 23) * 0.14, RUNWAY.z);
    this.aircraft.rotation.z = Math.atan(0.14 * Math.tanh((x - 165) / 23));
    this.showTime = Math.max(0, this.showTime - dt);
    this.bursts.forEach((m, i) => {
      const age = 10 - this.showTime - i * 0.79, t = age % 2.75;
      m.visible = this.showTime > 0 && age > 0 && t < 1.83;
      if (!m.visible) return;
      m.position.set(wheelX - 13 - i * 13, 32 + (i % 2) * 11 - 2.9 * t * t, 229 + i * 22);
      m.scale.setScalar(1 + 13 * (1 - Math.exp(-2 * t)));
      m.rotation.y = age * 0.21;
    });
  }
}
