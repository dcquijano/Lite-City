import * as THREE from 'three';
import { clamp, lerp, smoothstep, damp, rand } from '../utils/math.js';
import { settings } from '../core/Settings.js';

const C = (h) => new THREE.Color(h);
const _c1 = new THREE.Color(), _c2 = new THREE.Color(), _c3 = new THREE.Color(), _c4 = new THREE.Color();

/**
 * Sky palette keyframes by sun elevation (sin of solar altitude).
 * zen = zenith, mid = mid-sky, hor = horizon (also used as fog colour so
 * distant geometry fades into exactly the sky colour).
 */
const SKY_KEYS = [
  { e: -0.3, zen: C(0x01030a), mid: C(0x040814), hor: C(0x0a1222), sun: C(0xffffff), expo: 1.9 },
  { e: -0.1, zen: C(0x0a1636), mid: C(0x1b2d52), hor: C(0x34456a), sun: C(0xff9a60), expo: 1.45 },
  { e: 0.03, zen: C(0x28487c), mid: C(0x7488ae), hor: C(0xf0a15a), sun: C(0xffa760), expo: 1.05 },
  { e: 0.16, zen: C(0x2b5fb0), mid: C(0x7aa8dc), hor: C(0xd6d9d2), sun: C(0xffd9a8), expo: 0.9 },
  { e: 0.45, zen: C(0x2461b9), mid: C(0x6aa2e0), hor: C(0xbad6f0), sun: C(0xfff1dc), expo: 0.8 },
  { e: 1.0, zen: C(0x1f58b0), mid: C(0x649cdc), hor: C(0xb2d0ee), sun: C(0xfff4e6), expo: 0.76 },
];
const OVERCAST = { zen: C(0x59616d), mid: C(0x8a929c), hor: C(0xaab1ba) };
const GROUND = C(0x2e3326);

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uZen; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uGround;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uGlow;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col;
  if (h >= 0.0) {
    col = mix(uHor, uMid, smoothstep(0.0, 0.32, h));
    col = mix(col, uZen, smoothstep(0.22, 0.95, h));
    col = mix(col, uHor, exp(-h * 10.0) * 0.55);
  } else {
    col = mix(uHor, uGround, smoothstep(0.0, 0.3, -h));
  }
  float s = max(dot(d, uSunDir), 0.0);
  float glow = pow(s, 5.0) * 0.20 + pow(s, 48.0) * 0.45 + pow(s, 1400.0) * 14.0;
  col += uSunCol * glow * uGlow * (h > -0.02 ? 1.0 : 0.0);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const RAIN_VERT = /* glsl */ `
uniform vec3 uCam; uniform float uTime; attribute float aTail;
void main(){
  vec3 p = position;
  p.y = mod(p.y - uTime * 24.0, 30.0);
  p.x += uTime * 2.5;
  vec3 base = uCam + vec3(-30.0, -14.0, -30.0);
  vec3 w;
  w.x = base.x + mod(p.x - base.x, 60.0);
  w.z = base.z + mod(p.z - base.z, 60.0);
  w.y = base.y + p.y;
  w.y += aTail * 0.8; w.x -= aTail * 0.14;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const RAIN_FRAG = /* glsl */ `
uniform float uOpacity;
void main(){
  gl_FragColor = vec4(0.78, 0.84, 0.95, 0.38 * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lerpColor = (out, a, b, t) => out.copy(a).lerp(b, t);

/** Piece-wise sample of the sky keyframes at sun elevation e. */
function sampleSky(e, out) {
  let i = 0;
  while (i < SKY_KEYS.length - 2 && e > SKY_KEYS[i + 1].e) i++;
  const a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
  const t = clamp((e - a.e) / (b.e - a.e), 0, 1);
  lerpColor(out.zen, a.zen, b.zen, t);
  lerpColor(out.mid, a.mid, b.mid, t);
  lerpColor(out.hor, a.hor, b.hor, t);
  lerpColor(out.sun, a.sun, b.sun, t);
  out.expo = lerp(a.expo, b.expo, t);
  return out;
}
const _sky = { zen: new THREE.Color(), mid: new THREE.Color(), hor: new THREE.Color(), sun: new THREE.Color(), expo: 1 };

/**
 * Day/night cycle, procedural sky dome, image-based lighting (PMREM),
 * exposure, fog, clouds, stars and rain. Lighting for the sun/moon is
 * delegated to ShadowRig (single map / cascades / blob shadows).
 */
export class Environment {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.time = 9.0; // hours
    this.nightF = 0;
    this.lampF = 0;
    this.dayF = 1;
    this.rainF = 0;
    this.rainTarget = 0;
    this.weatherTimer = rand(60, 150);
    this.sunElev = 1;
    this.envTime = -99;
    this.envReal = 0;
    this.envRT = null;
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.lightDir = new THREE.Vector3(0, 1, 0);
    this.lightColor = new THREE.Color();
    this.lightIntensity = 0;

    this.hemi = new THREE.HemisphereLight(0xbcd6ff, 0x59604a, 1.0);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.position.set(80, 120, 40);
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog(0xbddcf5, 60, 220);

    // sky dome
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uZen: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
        uGround: { value: GROUND.clone() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color() }, uGlow: { value: 1 },
      },
    });
    this.skyGeo = new THREE.SphereGeometry(450, 24, 14);
    this.sky = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // PMREM environment (refreshed every few seconds of game time)
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.envScene.add(this.envSky);
    this.pmrem = null;

    // stars
    const N = 520;
    const sp = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      sp[i * 3] = Math.cos(a) * r * 430;
      sp[i * 3 + 1] = Math.abs(u) * 430 * 0.98 + 10;
      sp[i * 3 + 2] = Math.sin(a) * r * 430;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    // moon
    const glow = game.assets.tex.glow;
    this.moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xdfe8ff, fog: false, depthWrite: false, transparent: true }));
    this.moonSprite.scale.set(46, 46, 1);
    this.moonSprite.renderOrder = -9;
    this.scene.add(this.moonSprite);

    // clouds
    this.clouds = [];
    this.cloudMat = new THREE.SpriteMaterial({ map: game.assets.tex.cloud, color: 0xffffff, fog: false, depthWrite: false, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(this.cloudMat);
      const sz = rand(120, 230);
      s.scale.set(sz, sz * 0.38, 1);
      s.renderOrder = -8;
      this.scene.add(s);
      this.clouds.push({ s, a: Math.random() * Math.PI * 2, r: rand(250, 420), h: rand(60, 150), v: rand(0.002, 0.006) });
    }

    // rain streaks
    const RN = 1500;
    const rp = new Float32Array(RN * 2 * 3), rt = new Float32Array(RN * 2);
    for (let i = 0; i < RN; i++) {
      const x = Math.random() * 60, y = Math.random() * 30, z = Math.random() * 60;
      for (let k = 0; k < 2; k++) {
        rp[(i * 2 + k) * 3] = x; rp[(i * 2 + k) * 3 + 1] = y; rp[(i * 2 + k) * 3 + 2] = z;
        rt[i * 2 + k] = k;
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rg.setAttribute('aTail', new THREE.BufferAttribute(rt, 1));
    this.rainMat = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, fog: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uOpacity: { value: 0 } },
    });
    this.rain = new THREE.LineSegments(rg, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 5;
    this.scene.add(this.rain);
    this.rainClock = 0;
    this.exposure = 1;
  }

  get hourOfDay() {
    return this.time % 24;
  }
  get isNight() {
    return this.nightF > 0.55;
  }
  get clockString() {
    const h = Math.floor(this.hourOfDay), m = Math.floor((this.hourOfDay % 1) * 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }
  setTime(h) {
    this.time = h;
    this.envTime = -99; // force IBL refresh
  }

  /** Called when graphics settings change. */
  applyQuality() {
    if (!settings.get('ibl')) {
      this.scene.environment = null;
      if (this.envRT) { this.envRT.dispose(); this.envRT = null; }
    } else this.envTime = -99;
  }

  _refreshEnv(force = false) {
    const g = this.game;
    if (!settings.get('ibl') || !g.renderer) return;
    const high = settings.get('quality') === 'high';
    const step = high ? 0.12 : 0.3; // game hours between refreshes
    const stale = this.envTime < -50 || Math.abs(this.time - this.envTime) > step;
    const nowMs = performance.now();
    if (!force && (!stale || nowMs - this.envReal < 2500)) return;
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(g.renderer);
    const rt = this.pmrem.fromScene(this.envScene, 0, 1, 1000);
    this.scene.environment = rt.texture;
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.envTime = this.time;
    this.envReal = nowMs;
  }

  update(dt, camera, focus) {
    const game = this.game;
    // advance clock
    this.time = (this.time + dt * (24 / (settings.get('dayLength') * 60))) % 24;
    // weather
    const wmode = settings.get('weather');
    if (wmode === 'clear') this.rainTarget = 0;
    else if (wmode === 'rain') this.rainTarget = 1;
    else {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        this.rainTarget = this.rainTarget > 0 ? 0 : Math.random() < 0.35 ? 1 : 0;
        this.weatherTimer = this.rainTarget ? rand(50, 130) : rand(90, 240);
      }
    }
    this.rainF = damp(this.rainF, this.rainTarget, 0.35, dt);
    if (Math.abs(this.rainF - this.rainTarget) < 0.01) this.rainF = this.rainTarget;
    const rain = this.rainF;

    // sun position
    const a = ((this.time - 6) / 12) * Math.PI;
    const e = Math.sin(a);
    this.sunElev = e;
    const sunDir = this.sunDir.set(Math.cos(a) * 0.92, e, 0.38).normalize();
    const sky = sampleSky(e, _sky);
    const dayW = smoothstep(0.05, 0.4, e);
    const nightW = 1 - smoothstep(-0.18, 0.02, e);
    this.dayF = dayW;
    this.nightF = nightW;
    // lamps, windows and headlights ease on through dusk
    const dusk = 1 - smoothstep(-0.13, 0.12, e);
    this.lampF = clamp(Math.max(dusk, rain * 0.6 * (1 - dayW * 0.4)), 0, 1);

    // overcast blend
    const ov = rain * 0.8;
    const zen = _c1.copy(sky.zen).lerp(_c3.copy(OVERCAST.zen).multiplyScalar(0.25 + 0.75 * clamp(dayW + 0.25, 0, 1)), ov);
    const mid = _c2.copy(sky.mid).lerp(_c3.copy(OVERCAST.mid).multiplyScalar(0.2 + 0.8 * clamp(dayW + 0.2, 0, 1)), ov);
    const hor = _c4.copy(sky.hor).lerp(_c3.copy(OVERCAST.hor).multiplyScalar(0.18 + 0.82 * clamp(dayW + 0.15, 0, 1)), ov);
    const U = this.skyMat.uniforms;
    U.uZen.value.copy(zen); U.uMid.value.copy(mid); U.uHor.value.copy(hor);
    U.uGround.value.copy(GROUND).multiplyScalar(0.12 + 0.88 * clamp(dayW + 0.1, 0, 1));
    U.uSunDir.value.copy(sunDir);
    U.uSunCol.value.copy(sky.sun);
    U.uGlow.value = e > -0.05 ? (1 - rain * 0.95) : 0;

    // fog matches the horizon colour exactly
    this.scene.fog.color.copy(hor);
    if (game.renderer) game.renderer.setClearColor(hor);
    const far = settings.get('drawDistance') * lerp(1.0, 0.55, rain) * 1.05;
    this.scene.fog.far = far;
    this.scene.fog.near = far * lerp(0.3, 0.06, rain);

    // exposure follows time of day (eyes adapt)
    this.exposure = damp(this.exposure, sky.expo * lerp(1, 1.12, rain), 3, dt);
    if (game.renderer) game.renderer.toneMappingExposure = this.exposure;

    // sun / moon light
    let ldir, lint;
    const lcol = this.lightColor;
    if (e > 0) {
      ldir = this.lightDir.copy(sunDir);
      lint = 3.4 * smoothstep(0, 0.28, e) * (1 - rain * 0.7);
      lcol.copy(sky.sun);
    } else {
      ldir = this.lightDir.set(-sunDir.x, Math.max(0.35, -sunDir.y), -sunDir.z).normalize();
      lint = 0.55 * smoothstep(0, -0.25, e) * (1 - rain * 0.4);
      lcol.setHex(0x8aa2e8);
    }
    this.lightIntensity = lint;

    // ambient: hemisphere fill (less when IBL supplies skylight)
    const ibl = !!this.scene.environment;
    const hemiDay = clamp(dayW + smoothstep(-0.1, 0.1, e) * 0.5, 0, 1);
    this.hemi.intensity = (ibl ? lerp(0.28, 0.32, hemiDay) : lerp(0.75, 1.15, hemiDay)) * lerp(1, 0.9, rain);
    this.hemi.color.copy(zen).lerp(_c3.setHex(0xffffff), 0.35 * hemiDay).multiplyScalar(1.0);
    this.hemi.groundColor.copy(GROUND).multiplyScalar(0.5 + 0.7 * hemiDay);
    this.scene.environmentIntensity = lerp(0.55, 1.0, hemiDay) * lerp(1, 0.8, rain);
    this.scene.environmentRotation?.set(0, 0, 0);

    game.shadowRig.update(ldir, lint, lcol, focus, camera);

    // sky objects follow the camera
    const cp = camera.position;
    this.sky.position.copy(cp);
    this.stars.position.copy(cp);
    this.starMat.opacity = clamp(nightW * (1 - rain), 0, 1);
    this.moonSprite.position.set(cp.x - sunDir.x * 400, cp.y - sunDir.y * 400, cp.z - sunDir.z * 400);
    this.moonSprite.material.opacity = clamp(smoothstep(0.05, -0.15, e), 0, 1) * (1 - rain);
    const cl = lerp(0.14, 1, hemiDay);
    this.cloudMat.color.setRGB(cl, cl, cl * 1.02).lerp(_c3.copy(OVERCAST.mid), rain * 0.8);
    // warm the underside of clouds at dawn/dusk
    if (e < 0.25 && e > -0.12) this.cloudMat.color.lerp(_c3.copy(sky.hor), 0.35);
    this.cloudMat.opacity = 0.55 + 0.4 * rain;
    for (const c of this.clouds) {
      c.a += c.v * dt;
      c.s.position.set(cp.x + Math.cos(c.a) * c.r, c.h, cp.z + Math.sin(c.a) * c.r);
    }

    // rain
    this.rain.visible = rain > 0.03;
    if (this.rain.visible) {
      this.rainClock += dt;
      this.rainMat.uniforms.uTime.value = this.rainClock;
      this.rainMat.uniforms.uCam.value.copy(cp);
      this.rainMat.uniforms.uOpacity.value = rain * settings.preset.particles;
    }

    // emissive things
    const M = game.assets.mat;
    M.building.emissiveIntensity = clamp(this.lampF * 1.35, 0, 1.35);
    M.glow.opacity = this.lampF * 0.5;
    M.lampHead.color.copy(M.lampHead.userData.base).multiplyScalar(0.35 + 1.6 * this.lampF);
    M.beam.opacity = this.lampF * 0.55;

    this._refreshEnv();
  }

  dispose() {
    this.envRT?.dispose();
    this.pmrem?.dispose();
    this.skyGeo.dispose();
    this.skyMat.dispose();
  }
}
