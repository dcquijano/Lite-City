import * as THREE from 'three';
import { settings } from '../core/Settings.js';

const VERT = /* glsl */ `
attribute vec4 aColor; attribute float aSize; varying vec4 vColor; uniform float uScale;
void main(){
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.5), 0.0, 220.0);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
varying vec4 vColor;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, 0.25, d);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** One pooled Points object powering smoke, fire, sparks and explosions. */
export class Particles {
  constructor(scene, max = 720) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max); // remaining
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.a0 = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.next = 0;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: false,
      uniforms: { uScale: { value: 400 } },
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  /** Emit one particle. `soft` particles are dropped on low particle quality. */
  emit(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, a = 0.8, grav = 0, drag = 0, soft = true) {
    if (soft && Math.random() > settings.preset.particles) return;
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life;
    this.s0[i] = s0; this.s1[i] = s1;
    this._c.set(c0);
    this.c0[i * 3] = this._c.r; this.c0[i * 3 + 1] = this._c.g; this.c0[i * 3 + 2] = this._c.b;
    this._c.set(c1);
    this.c1[i * 3] = this._c.r; this.c1[i * 3 + 1] = this._c.g; this.c1[i * 3 + 2] = this._c.b;
    this.a0[i] = a; this.grav[i] = grav; this.drag[i] = drag;
  }

  smoke(x, y, z, dark = 0.4) {
    const g = Math.floor(Math.max(0, Math.min(1, dark)) * 255);
    const hex = (g << 16) | (g << 8) | g;
    this.emit(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 0.6, 1.4 + Math.random(), (Math.random() - 0.5) * 0.6,
      1.6 + Math.random(), 0.6, 2.6, hex, 0x888888, 0.55, 0, 0.5);
  }
  tireSmoke(x, y, z, vx = 0, vz = 0, intensity = 1) {
    this.emit(x + (Math.random() - 0.5) * 0.25, y, z + (Math.random() - 0.5) * 0.25,
      vx * 0.25 + (Math.random() - 0.5) * 1.1, 0.45 + Math.random() * 0.5, vz * 0.25 + (Math.random() - 0.5) * 1.1,
      0.55 + Math.random() * 0.45, 0.35, 1.45 + intensity * 0.5, 0xd8dce0, 0xa8aeb4, 0.42 * intensity, 0.1, 1.4);
  }
  dust(x, y, z, vx = 0, vz = 0) {
    this.emit(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3,
      vx + (Math.random() - 0.5) * 1.3, 0.55 + Math.random() * 0.6, vz + (Math.random() - 0.5) * 1.3,
      0.65 + Math.random() * 0.35, 0.3, 1.25, 0xcab993, 0xa59779, 0.44, -0.3, 1.5);
  }
  exhaust(x, y, z, vx = 0, vz = 0) {
    this.emit(x, y, z, vx + (Math.random() - 0.5) * 0.35, 0.35 + Math.random() * 0.3, vz + (Math.random() - 0.5) * 0.35,
      0.45 + Math.random() * 0.25, 0.16, 0.62, 0x7b7f86, 0xa5aab0, 0.24, 0.2, 1.6);
  }
  steam(x, y, z, wind = 0.6, intensity = 1) {
    this.emit(
      x + (Math.random() - 0.5) * 0.28, y, z + (Math.random() - 0.5) * 0.28,
      wind * (0.45 + Math.random() * 0.45) + (Math.random() - 0.5) * 0.3,
      1.15 + Math.random() * 0.65,
      (Math.random() - 0.5) * 0.35,
      1.7 + Math.random() * 1.1,
      0.34, 1.85 + intensity * 0.55,
      0xdce4ec, 0xb8c4d0,
      Math.min(0.42, 0.24 * intensity), 0.15, 0.55,
    );
  }
  spray(x, y, z, vx, vz, wet) {
    const speed = Math.min(1, Math.hypot(vx, vz) / 26);
    this.emit(x, y, z, vx * 0.12, 0.6 + 1.4 * speed, vz * 0.12, 0.32 + 0.28 * speed,
      0.16, 0.55 + speed, 0xbad7e8, 0xe7f5ff, (0.12 + 0.25 * speed) * wet, 1.6, 1.3);
  }

  waterSplash(x, y, z, intensity = 1) {
    const n = Math.max(2, Math.round(5 * intensity));
    for (let k = 0; k < n; k++) {
      this.emit(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 2.8 * intensity, (1.4 + Math.random() * 2.2) * intensity, (Math.random() - 0.5) * 2.8 * intensity,
        0.35 + Math.random() * 0.25, 0.22, 0.65, 0xe8f6ff, 0x8ccbe0, 0.72, -9.5, 0.5);
    }
  }
  fire(x, y, z) {
    this.emit(x + (Math.random() - 0.5) * 0.7, y, z + (Math.random() - 0.5) * 0.7,
      (Math.random() - 0.5) * 0.8, 2 + Math.random() * 1.5, (Math.random() - 0.5) * 0.8,
      0.6 + Math.random() * 0.3, 0.7, 0.15, 0xffc030, 0xd02000, 0.9, 0, 0.3);
  }
  sparks(x, y, z, n = 6, color = 0xffd070) {
    for (let k = 0; k < n; k++) {
      this.emit(x, y, z, (Math.random() - 0.5) * 7, Math.random() * 5, (Math.random() - 0.5) * 7,
        0.25 + Math.random() * 0.25, 0.14, 0.05, color, 0xff6010, 1, -14, 0.5);
    }
  }
  puff(x, y, z, color = 0xcfc6b0, n = 3) {
    for (let k = 0; k < n; k++) {
      this.emit(x, y, z, (Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2,
        0.5 + Math.random() * 0.3, 0.3, 1.0, color, color, 0.5, 0, 1.2);
    }
  }
  explosion(x, y, z) {
    for (let k = 0; k < 34; k++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2, sp = 3 + Math.random() * 9;
      this.emit(x, y + 0.6, z, Math.cos(a) * sp * Math.cos(e), Math.sin(e) * sp + 1, Math.sin(a) * sp * Math.cos(e),
        0.55 + Math.random() * 0.6, 1.6, 4.2, 0xffd04a, 0x601000, 0.95, 0, 1.4, false);
    }
    for (let k = 0; k < 22; k++) {
      this.emit(x + (Math.random() - 0.5) * 2, y + 1, z + (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4,
        1.4 + Math.random(), 1.8, 5.5, 0x2a2a2a, 0x777777, 0.7, 0, 1.0);
    }
    this.sparks(x, y + 1, z, 20, 0xffb040);
  }

  update(dt, camera, renderer) {
    const h = renderer ? renderer.domElement.height : 720;
    this.mat.uniforms.uScale.value = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (let i = 0; i < this.max; i++) {
      let life = this.life[i];
      if (life <= 0) {
        this.size[i] = 0;
        continue;
      }
      life -= dt;
      this.life[i] = life;
      if (life <= 0) {
        this.size[i] = 0;
        continue;
      }
      const t = 1 - life / this.maxLife[i];
      const drag = Math.max(0, 1 - this.drag[i] * dt);
      const vi = i * 3;
      this.vel[vi] *= drag; this.vel[vi + 1] = this.vel[vi + 1] * drag + this.grav[i] * dt; this.vel[vi + 2] *= drag;
      this.pos[vi] += this.vel[vi] * dt;
      this.pos[vi + 1] = Math.max(0.05, this.pos[vi + 1] + this.vel[vi + 1] * dt);
      this.pos[vi + 2] += this.vel[vi + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      const ci = i * 4;
      this.col[ci] = this.c0[vi] + (this.c1[vi] - this.c0[vi]) * t;
      this.col[ci + 1] = this.c0[vi + 1] + (this.c1[vi + 1] - this.c0[vi + 1]) * t;
      this.col[ci + 2] = this.c0[vi + 2] + (this.c1[vi + 2] - this.c0[vi + 2]) * t;
      this.col[ci + 3] = this.a0[i] * (1 - t) * Math.min(1, t * 8 + 0.2);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
}
