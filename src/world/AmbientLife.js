import * as THREE from 'three';
import { GeoBuilder } from '../utils/GeoBuilder.js';
import { patchMaterial } from '../utils/patch.js';
import { settings } from '../core/Settings.js';
import { CURB_H } from './CityLayout.js';
import { HarborPatrol } from './HarborPatrol.js';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

const MAX_BIRDS = 24;

/** Build a single stylized low-poly seagull/pigeon with vertex colours for instancing. */
function makeBirdGeometry() {
  const pos = [];
  const col = [];
  const pushTri = (a, b, c, ca, cb = ca, cc = ca) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
  };
  const body = [0.92, 0.94, 0.96];
  const back = [0.68, 0.72, 0.78];
  const tip = [0.22, 0.25, 0.30];
  const beak = [0.88, 0.62, 0.20];

  // Sleek fuselage (double-sided so underside & topside read clearly from ground)
  pushTri([0, 0.03, 0.36], [-0.08, 0.01, -0.05], [0.08, 0.01, -0.05], beak, body, body);
  pushTri([0, 0.03, 0.36], [0.08, 0.01, -0.05], [-0.08, 0.01, -0.05], beak, body, body);
  pushTri([-0.08, 0.01, -0.05], [0, 0.02, -0.34], [0.08, 0.01, -0.05], body, back, body);
  pushTri([-0.08, 0.01, -0.05], [0.08, 0.01, -0.05], [0, 0.02, -0.34], body, body, back);

  // Tail fan
  pushTri([0, 0.02, -0.22], [-0.12, 0.02, -0.40], [0.12, 0.02, -0.40], back, tip, tip);
  pushTri([0, 0.02, -0.22], [0.12, 0.02, -0.40], [-0.12, 0.02, -0.40], back, tip, tip);

  // Swept inner + outer wings (both sides; |x| drives GPU wing-flap amplitude)
  for (const s of [-1, 1]) {
    // Inner wing
    pushTri([s * 0.05, 0.02, 0.14], [s * 0.36, 0.05, 0.05], [s * 0.05, 0.01, -0.10], body, back, body);
    pushTri([s * 0.05, 0.02, 0.14], [s * 0.05, 0.01, -0.10], [s * 0.36, 0.05, 0.05], body, body, back);
    // Outer wingtip
    pushTri([s * 0.36, 0.05, 0.05], [s * 0.68, 0.01, -0.14], [s * 0.28, 0.03, -0.12], back, tip, back);
    pushTri([s * 0.36, 0.05, 0.05], [s * 0.28, 0.03, -0.12], [s * 0.68, 0.01, -0.14], back, back, tip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Append one subdivided cloth banner attached at (x, yTop, z) extending along +x by w and down by h. */
function appendFlagCloth(out, x, yTop, z, w, h, topHex, midHex, botHex) {
  const segX = 8, segY = 3;
  const base = out.pos.length / 3;
  const cTop = new THREE.Color(topHex);
  const cMid = new THREE.Color(midHex);
  const cBot = new THREE.Color(botHex);

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY; // 0 = top, 1 = bottom
    const c = iy === 0 ? cTop : iy === segY ? cBot : cMid;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX; // 0 = pinned at pole, 1 = free fly edge
      out.pos.push(x + 0.08 + u * w, yTop - v * h, z);
      out.nrm.push(0, 0, 1);
      out.uv.push(u, 1 - v);
      out.col.push(c.r, c.g, c.b);
    }
  }
  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = base + iy * stride + ix;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      out.idx.push(a, d, b, b, d, e);
    }
  }
}

/**
 * Ambient world life: flocking coastal & park birds (1 instanced draw call),
 * wind-rippling landmark flags (2 merged draw calls), and downtown/industrial steam vents
 * (0 extra draw calls — reuses pooled Particles).
 */
export class AmbientLife {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group();
    this.root.name = 'ambient-life';
    game.scene.add(this.root);

    this.birds = [];
    this.birdMesh = null;
    this.birdMat = null;
    this.flagMat = null;
    this.vents = [];

    this._buildBirds();
    this._buildFlags();
    this._buildVents();
    this.patrol = new HarborPatrol(game);
    this.patrol.load(this.root);
  }

  _buildBirds() {
    const U = this.game.assets.uniforms;
    const geo = makeBirdGeometry();
    const phases = new Float32Array(MAX_BIRDS);
    for (let i = 0; i < MAX_BIRDS; i++) phases[i] = (i * 0.371 + 0.13) % 1;
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.78, metalness: 0.0,
    });
    patchMaterial(mat, 'birdFlap', (shader) => {
      shader.uniforms.uTime = U.uTime;
      shader.uniforms.uWind = U.uWind;
      shader.vertexShader = 'attribute float aPhase;\nuniform float uTime;\nuniform float uWind;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float wing = abs(transformed.x);
         if (wing > 0.07) {
           float rate = (6.4 + aPhase * 1.8) * (0.9 + uWind * 0.12);
           float glide = smoothstep(-0.35, 0.35, sin(uTime * 0.55 + aPhase * 11.0));
           float flap = sin(uTime * rate + aPhase * 6.28318) * mix(0.14, 0.52, glide);
           transformed.y += flap * wing;
         }`,
      );
    });
    this.birdMat = mat;
    this.game.shadowRig?.registerMaterial?.(mat);

    const mesh = new THREE.InstancedMesh(geo, mat, MAX_BIRDS);
    mesh.name = 'birds';
    mesh.frustumCulled = false;
    this.birdMesh = mesh;
    this.root.add(mesh);

    // Three scenic flight zones: Bayside Harbor gulls, Central Park flock, Midtown rooftop flock
    const lay = this.game.layout;
    const park = lay.specials.park?.block || { cx: -35, cz: -35 };
    const zones = [
      { cx: 18, cz: 266, rx: 46, rz: 24, yMin: 15, yMax: 27, count: 10, spd: 0.30 },
      { cx: park.cx, cz: park.cz, rx: 24, rz: 22, yMin: 16, yMax: 26, count: 6, spd: 0.38 },
      { cx: -5, cz: -25, rx: 52, rz: 48, yMin: 28, yMax: 44, count: 8, spd: 0.24 },
    ];
    let idx = 0;
    for (const z of zones) {
      for (let k = 0; k < z.count && idx < MAX_BIRDS; k++, idx++) {
        const frac = k / z.count;
        const dir = k % 2 === 0 ? 1 : -1;
        this.birds.push({
          cx: z.cx + ((idx * 17) % 19 - 9) * 1.2,
          cz: z.cz + ((idx * 23) % 17 - 8) * 1.2,
          rx: z.rx * (0.72 + ((idx * 13) % 10) * 0.055),
          rz: z.rz * (0.72 + ((idx * 19) % 10) * 0.055),
          yBase: z.yMin + (z.yMax - z.yMin) * ((idx * 0.29) % 1),
          ang: frac * Math.PI * 2,
          spd: z.spd * (0.82 + ((idx * 7) % 10) * 0.04) * dir,
          bobAmp: 1.0 + ((idx * 11) % 6) * 0.25,
          scale: 0.85 + ((idx * 5) % 7) * 0.06,
        });
      }
    }
  }

  _buildFlags() {
    const lay = this.game.layout;
    const S = lay.specials;
    const B = lay.beach;
    const U = this.game.assets.uniforms;

    const specs = [];
    if (S.police) specs.push({ x: S.police.marker.x - 10.5, z: S.police.marker.z - 2.2, y: CURB_H, h: 8.2, colors: [0x1c3d6e, 0xe8b931, 0x1c3d6e] });
    if (S.hospital) specs.push({ x: S.hospital.marker.x + 12.2, z: S.hospital.marker.z - 3.2, y: CURB_H, h: 8.0, colors: [0xf2f4f7, 0xd43838, 0xf2f4f7] });
    if (S.park) specs.push({ x: S.park.block.cx - 12.5, z: S.park.block.cz - 10.5, y: CURB_H, h: 7.4, colors: [0x2a6b48, 0xf0c243, 0x1d4d6b] });
    if (S.garage) specs.push({ x: S.garage.marker.x + 12.5, z: S.garage.marker.z - 3.0, y: CURB_H, h: 7.0, colors: [0xd96b27, 0x2a2f38, 0xd96b27] });
    if (B?.pier) specs.push({ x: B.pier.x - 2.6, z: B.pier.z1 - 2.6, y: B.pier.y, h: 6.4, colors: [0x1f7a9c, 0xf4f7fa, 0x1f7a9c] });
    if (B?.marinaPier) specs.push({ x: B.marinaPier.x + 2.3, z: B.marinaPier.z1 - 2.4, y: B.marinaPier.y, h: 6.4, colors: [0x1c355e, 0xe8c448, 0x265d82] });
    if (B?.hut) specs.push({ x: B.hut.x + 3.2, z: B.hut.z - 1.4, y: 0.02, h: 6.0, colors: [0xd9362b, 0xf2c938, 0xd9362b] });

    if (!specs.length) return;

    // 1. Flagpoles (1 draw call)
    const P = new GeoBuilder();
    const cloth = { pos: [], nrm: [], uv: [], col: [], idx: [] };
    for (const f of specs) {
      P.cyl(f.x, f.y, f.z, 0.10, 0.055, f.h, 6, 0xc4c9d0);
      P.box(f.x, f.y, f.z, 0.36, 0.24, 0.36, 0x7e858e); // concrete collar
      P.box(f.x, f.y + f.h, f.z, 0.16, 0.16, 0.16, 0xdab248); // gold finial
      appendFlagCloth(cloth, f.x, f.y + f.h - 0.12, f.z, 2.35, 1.32, f.colors[0], f.colors[1], f.colors[2]);
    }
    const poleMesh = new THREE.Mesh(P.build(), this.game.assets.mat.vertex);
    poleMesh.name = 'flagpoles';
    this.root.add(poleMesh);

    // 2. Rippling cloth flags (1 draw call)
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.Float32BufferAttribute(cloth.pos, 3));
    fGeo.setAttribute('normal', new THREE.Float32BufferAttribute(cloth.nrm, 3));
    fGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cloth.uv, 2));
    fGeo.setAttribute('color', new THREE.Float32BufferAttribute(cloth.col, 3));
    fGeo.setIndex(cloth.idx);

    const fMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide,
    });
    patchMaterial(fMat, 'flagWave', (shader) => {
      shader.uniforms.uTime = U.uTime;
      shader.uniforms.uWind = U.uWind;
      shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float pinned = uv.x;
         float phase = position.x * 0.23 + position.z * 0.19;
         float wRate = 3.2 + uWind * 2.2;
         float wave1 = sin(uTime * wRate - pinned * 5.2 + phase);
         float wave2 = sin(uTime * (wRate * 1.65) - pinned * 9.0 + phase * 1.7) * 0.35;
         float amp = (0.14 + uWind * 0.10) * pinned * pinned;
         transformed.z += (wave1 + wave2) * amp;
         transformed.y += cos(uTime * (wRate * 0.85) - pinned * 4.0 + phase) * amp * 0.25 - (1.0 - min(uWind * 0.55, 1.0)) * 0.16 * pinned;`,
      );
    });
    this.flagMat = fMat;
    this.game.shadowRig?.registerMaterial?.(fMat);

    const flagMesh = new THREE.Mesh(fGeo, fMat);
    flagMesh.name = 'flags';
    this.root.add(flagMesh);
  }

  _buildVents() {
    const lay = this.game.layout;
    // Pick ~10 downtown / industrial road manhole grates as street steam vents
    const manholes = lay.props.manholes || [];
    for (let i = 0; i < manholes.length; i++) {
      const m = manholes[i];
      if (m.z > 145 || m.x < -150) continue;
      if (i % 5 !== 0) continue;
      const dist = lay.districtAt(m.x, m.z)?.id;
      if (dist !== 'downtown' && dist !== 'industrial') continue;
      this.vents.push({ x: m.x, y: 0.09, z: m.z, rate: 0.32 + (i % 3) * 0.12, acc: (i * 0.27) % 1, roof: false });
      if (this.vents.length >= 10) break;
    }
    // Add 4 downtown / industrial rooftop HVAC steam stacks
    let roofs = 0;
    for (const bd of lay.buildings) {
      if (bd.gable || bd.h < 9 || (bd.district !== 'downtown' && bd.district !== 'industrial')) continue;
      if ((Math.abs(Math.round(bd.x + bd.z)) % 7) !== 0) continue;
      this.vents.push({
        x: bd.x + bd.w * 0.18, y: bd.y0 + bd.h + 1.4, z: bd.z - bd.d * 0.16,
        rate: 0.45, acc: Math.random(), roof: true,
      });
      if (++roofs >= 4) break;
    }
  }

  update(dt, camPos, time) {
    this.patrol.update(time);
    const env = this.game.env;
    const q = settings.get('quality');

    // 1. Update flocking birds (hidden at deep night or heavy storm)
    const hideBirds = env.nightF > 0.68 || env.stormF > 0.55;
    if (this.birdMesh) {
      this.birdMesh.visible = !hideBirds;
      if (!hideBirds) {
        const limit = q === 'high' ? MAX_BIRDS : q === 'medium' ? 18 : 10;
        this.birdMesh.count = limit;
        for (let i = 0; i < limit; i++) {
          const b = this.birds[i];
          b.ang += b.spd * dt;
          const x = b.cx + Math.cos(b.ang) * b.rx;
          const z = b.cz + Math.sin(b.ang) * b.rz;
          const vx = -Math.sin(b.ang) * b.rx * b.spd;
          const vz = Math.cos(b.ang) * b.rz * b.spd;
          const y = b.yBase + Math.sin(time * 0.75 + i * 1.3) * b.bobAmp;
          const yaw = Math.atan2(vx, vz);
          const bank = b.spd > 0 ? -0.26 : 0.26;
          _p.set(x, y, z);
          _e.set(Math.cos(time * 0.75 + i * 1.3) * 0.08, yaw, bank);
          _q.setFromEuler(_e);
          _s.setScalar(b.scale);
          _m.compose(_p, _q, _s);
          this.birdMesh.setMatrixAt(i, _m);
        }
        this.birdMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 2. Emit rising steam wisps from nearby street manholes & rooftop HVAC stacks
    if (dt > 0 && camPos && this.vents.length && settings.preset.particles > 0.25) {
      const fx = this.game.fx;
      const coolBoost = 0.55 + env.nightF * 0.55 + env.fogF * 0.6 + env.wetF * 0.4;
      const wind = 0.5 + env.stormF * 1.4;
      const maxD2 = (q === 'low' ? 36 : 60) ** 2;
      for (const v of this.vents) {
        const dx = v.x - camPos.x, dz = v.z - camPos.z;
        if (dx * dx + dz * dz > maxD2) continue;
        v.acc += dt * (v.roof ? 2.4 : 3.2) * v.rate * coolBoost;
        if (v.acc >= 1) {
          v.acc -= 1;
          fx.steam(v.x, v.y, v.z, wind, (v.roof ? 1.15 : 0.85) * Math.min(1.25, coolBoost));
        }
      }
    }
  }

  dispose() {
    this.patrol.dispose();
    this.birdMesh?.geometry.dispose();
    this.birdMat?.dispose();
    this.flagMat?.dispose();
  }
}
