import * as THREE from 'three';
import { clamp, lerp, smoothstep, damp, rand, pick } from '../utils/math.js';
import { cloudField } from './CloudField.js';
import { settings } from '../core/Settings.js';

const C = (h) => new THREE.Color(h);
const _c1 = new THREE.Color(), _c2 = new THREE.Color(), _c3 = new THREE.Color(), _c4 = new THREE.Color();
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const MEDIUM_SKY_CAPTURE = { size: 128 };
const HIGH_SKY_CAPTURE = { size: 256 };

/**
 * Sky palette keyframes by sun elevation (sin of solar altitude):
 * deep night -> blue hour -> golden hour -> morning -> midday.
 */
const SKY_KEYS = [
  { e: -0.35, zen: C(0x01030a), mid: C(0x040814), hor: C(0x0a1324), sun: C(0xffffff), expo: 1.88 },
  { e: -0.14, zen: C(0x061028), mid: C(0x122246), hor: C(0x28395e), sun: C(0xff8e54), expo: 1.56 },
  { e: -0.05, zen: C(0x132752), mid: C(0x2c4678), hor: C(0x6e688c), sun: C(0xff9658), expo: 1.28 }, // blue hour
  { e: 0.035, zen: C(0x223869), mid: C(0xaa739a), hor: C(0xff8651), sun: C(0xff9841), expo: 1.12 },
  { e: 0.095, zen: C(0x204b85), mid: C(0xb68ea8), hor: C(0xffb36a), sun: C(0xffbf78), expo: 0.99 }, // golden hour
  { e: 0.16, zen: C(0x2b60b2), mid: C(0x7aa9de), hor: C(0xd9dcd4), sun: C(0xffdbb0), expo: 0.90 },
  { e: 0.45, zen: C(0x2461b9), mid: C(0x6aa2e0), hor: C(0xbad6f0), sun: C(0xfff1dc), expo: 0.80 },
  { e: 1.0, zen: C(0x1f58b0), mid: C(0x649cdc), hor: C(0xb2d0ee), sun: C(0xfff4e6), expo: 0.76 },
];

/** Five smooth weather profiles. */
export const WEATHER_STATES = {
  clear:    { overcast: 0.0,  rain: 0.0,  storm: 0.0, fog: 0.0 },
  overcast: { overcast: 0.82, rain: 0.0,  storm: 0.0, fog: 0.16 },
  rain:     { overcast: 0.88, rain: 0.58, storm: 0.0, fog: 0.28 },
  storm:    { overcast: 1.0,  rain: 1.0,  storm: 1.0, fog: 0.42 },
  fog:      { overcast: 0.65, rain: 0.0,  storm: 0.0, fog: 1.0 },
};
const WEATHER_POOL = ['clear', 'clear', 'clear', 'overcast', 'overcast', 'rain', 'fog', 'storm'];

const OVERCAST = { zen: C(0x525a66), mid: C(0x828a94), hor: C(0xa4acb6) };
const STORM_SKY = { zen: C(0x242a34), mid: C(0x3f4754), hor: C(0x5b6470) };
const FOG_SKY = { zen: C(0x8e9ca8), mid: C(0xb2bec8), hor: C(0xc8d2da) };
const GROUND = C(0x2e3326);

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAG = /* glsl */ `
uniform sampler2D uCloud;
uniform float uDrift; uniform float uCover; uniform float uGold;
uniform vec3 uZen; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uGround;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uGlow; uniform float uFlash;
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
  // A scattering halo surrounding a sharp, anti-aliased solar disc.
  float rim = pow(s, 8.0);
  float disc = smoothstep(0.99968, 0.99976, s);
  vec3 glow = uSunCol * (rim * 0.35 + pow(s, 100.0) * 0.85 + pow(s, 800.0) * 2.5);
  if (h > 0.0) {
    // Perspective projected cloud planes. Sample the same map a short
    // distance sunward to shade cloud banks and brighten their edges.
    vec2 uv = d.xz * (0.19 / (h + 0.09)) + vec2(uDrift, uDrift * 0.28);
    float density = texture2D(uCloud, uv).r;
    density += (texture2D(uCloud, uv * 3.8 - uDrift * 0.85).r - 0.5) * 0.36;
    float edge = density - texture2D(uCloud, uv + uSunDir.xz * 0.022).r;
    float cloud = smoothstep(0.51 - uCover * 0.24, 0.68 - uCover * 0.23, density);
    cloud *= smoothstep(0.0, 0.13, h);
    vec3 bank = mix(uMid, uHor, 0.25 + 0.50 * uGold) * (1.4 - 0.6 * density + edge * 2.0);
    bank += uSunCol * uGlow * (0.36 + rim) * max(0.0, edge + 0.2);
    col = mix(col, bank, cloud * 0.92);
    glow += vec3(10.0, 8.0, 4.0) * disc;
    col += glow * uGlow * (1.0 - cloud * 0.9);
  }
  // Storm lightning sky flash
  col += vec3(0.72, 0.84, 1.05) * uFlash * (0.45 + 0.55 * smoothstep(0.0, 0.55, h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Instanced tapered rain streak shader (camera-wrapped volume, zero CPU per-frame cost). */
const RAIN_VERT = /* glsl */ `
attribute vec3 aOffset;
attribute float aSpeed;
uniform vec3 uCam;
uniform float uTime;
uniform float uWind;
varying float vUvY;
void main(){
  vUvY = uv.y;
  vec3 p = aOffset;
  float fall = uTime * (22.0 + aSpeed * 9.0);
  p.y = mod(p.y - fall, 28.0);
  p.x += uTime * (2.0 + uWind * 2.4);
  vec3 base = uCam + vec3(-26.0, -10.0, -26.0);
  vec3 w;
  w.x = base.x + mod(p.x - base.x, 52.0);
  w.z = base.z + mod(p.z - base.z, 52.0);
  w.y = base.y + p.y;
  // Billboard horizontally around camera & slant with wind
  vec2 toCam = normalize(uCam.xz - w.xz + vec2(0.0001));
  vec3 right = vec3(-toCam.y, 0.0, toCam.x);
  float slant = 0.12 + uWind * 0.14;
  vec3 local = right * (position.x * 0.022) + vec3(-slant, 1.0, -slant * 0.35) * (position.y * (0.72 + aSpeed * 0.45));
  gl_Position = projectionMatrix * viewMatrix * vec4(w + local, 1.0);
}`;
const RAIN_FRAG = /* glsl */ `
uniform float uOpacity;
varying float vUvY;
void main(){
  float taper = smoothstep(0.0, 0.25, vUvY) * smoothstep(1.0, 0.35, vUvY);
  gl_FragColor = vec4(0.8, 0.86, 0.96, 0.44 * uOpacity * taper);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lerpColor = (out, a, b, t) => out.copy(a).lerp(b, t);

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

const MAX_RAIN = 1400;
const MAX_SPLASH = 110;

/**
 * Day/night cycle (golden hour, blue hour, night), 5 smooth weather states
 * (clear, overcast, light rain, storm with lightning & delayed thunder, fog),
 * instanced rain streaks & ground splashes, PMREM IBL, clouds, stars, and wetness.
 */
export class Environment {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.time = 9.0; // hours
    this.nightF = 0;
    this.lampF = 0;
    this.dayF = 1;
    this.goldF = 0;
    this.blueF = 0;

    // Weather state & smooth transition weights
    this.weatherState = 'clear';
    this.overcastF = 0;
    this.rainF = 0;
    this.stormF = 0;
    this.fogF = 0;
    this.wetF = 0; // lags rain so roads dry slowly after rain stops
    this.rainTarget = 0;
    this.weatherTimer = rand(60, 140);

    // Storm lightning & delayed thunder
    this.lightningF = 0;
    this.lightningTimer = rand(5, 14);
    this.thunderQueue = []; // { delay, dist }

    this.sunElev = 1;
    this.envTime = -99;
    this.envCover = -1;
    this.envReal = 0;
    this.envRT = null;
    this.envSize = 0;
    this._clockMinute = -1;
    this._clockText = '';
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.lightDir = new THREE.Vector3(0, 1, 0);
    this.lightColor = new THREE.Color();
    this.lightIntensity = 0;

    this.hemi = new THREE.HemisphereLight(0xbcd6ff, 0x59604a, 1.0);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.position.set(80, 120, 40);
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog(0xbddcf5, 60, 220);

    // Sky dome
    this.cloudField = cloudField();
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uCloud: { value: this.cloudField }, uDrift: { value: 0 }, uCover: { value: 0 }, uGold: { value: 0 },
        uZen: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
        uGround: { value: GROUND.clone() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color() }, uGlow: { value: 1 }, uFlash: { value: 0 },
      },
    });
    this.skyGeo = new THREE.SphereGeometry(450, 24, 14);
    this.sky = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // PMREM environment scene
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.envScene.add(this.envSky);
    this.pmrem = null;

    // Stars
    const N = 560;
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

    // Moon
    const glow = game.assets.tex.glow;
    this.moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xdfe8ff, fog: false, depthWrite: false, transparent: true }));
    this.moonSprite.scale.set(46, 46, 1);
    this.moonSprite.renderOrder = -9;
    this.scene.add(this.moonSprite);

    // Instanced camera-wrapped rain streaks (1 draw call)
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const rainGeo = new THREE.InstancedBufferGeometry();
    rainGeo.index = baseQuad.index;
    rainGeo.attributes.position = baseQuad.attributes.position;
    rainGeo.attributes.uv = baseQuad.attributes.uv;
    const offsets = new Float32Array(MAX_RAIN * 3);
    const speeds = new Float32Array(MAX_RAIN);
    for (let i = 0; i < MAX_RAIN; i++) {
      offsets[i * 3] = Math.random() * 52;
      offsets[i * 3 + 1] = Math.random() * 28;
      offsets[i * 3 + 2] = Math.random() * 52;
      speeds[i] = Math.random();
    }
    rainGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    rainGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));
    rainGeo.instanceCount = MAX_RAIN;
    this.rainGeo = rainGeo;
    this.rainMat = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uWind: { value: 0.5 }, uOpacity: { value: 0 } },
    });
    this.rain = new THREE.Mesh(rainGeo, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 5;
    this.scene.add(this.rain);

    // Pooled instanced rain ground splashes (1 draw call, active on Medium/High during rain)
    this.splashMat = new THREE.MeshBasicMaterial({
      map: game.assets.tex.splash, transparent: true, opacity: 0.65, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.splashMesh = new THREE.InstancedMesh(game.assets.geo.plane, this.splashMat, MAX_SPLASH);
    this.splashMesh.frustumCulled = false;
    this.splashMesh.visible = false;
    this.splashMesh.renderOrder = 3;
    this.splashes = Array.from({ length: MAX_SPLASH }, () => ({ x: 0, y: 0, z: 0, life: 0, maxLife: 0.24 }));
    this.splashNext = 0;
    this.splashSpawnAcc = 0;
    this.scene.add(this.splashMesh);

    this.rainClock = 0;
    this.exposure = 1;
  }

  get hourOfDay() { return this.time % 24; }
  get isNight() { return this.nightF > 0.55; }
  get clockString() {
    const minute = Math.floor(this.hourOfDay * 60);
    if (minute !== this._clockMinute) {
      this._clockMinute = minute;
      const h = Math.floor(minute / 60), m = minute % 60;
      this._clockText = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
    }
    return this._clockText;
  }

  setTime(h, instant = false) {
    this.time = ((h % 24) + 24) % 24;
    this.envTime = -99; // force IBL refresh
    if (instant) {
      const a = ((this.time - 6) / 12) * Math.PI;
      const sky = sampleSky(Math.sin(a), _sky);
      this.exposure = sky.expo;
    }
  }

  /** Set weather state directly: 'clear' | 'overcast' | 'rain' | 'storm' | 'fog' | 'auto'. */
  setWeather(state, instant = false) {
    if (state === 'auto') {
      settings.set('weather', 'auto');
      return;
    }
    if (!WEATHER_STATES[state]) return;
    this.weatherState = state;
    settings.set('weather', state);
    if (instant) {
      const tgt = WEATHER_STATES[state];
      this.overcastF = tgt.overcast;
      this.rainF = tgt.rain;
      this.stormF = tgt.storm;
      this.fogF = tgt.fog;
      this.wetF = tgt.rain > 0 ? Math.max(0.75, tgt.rain) : 0;
      this.envTime = -99;
    }
  }

  captureWeather() {
    return { state: this.weatherState, seconds: this.weatherTimer, wet: this.wetF };
  }

  restoreWeather(weather) {
    const mode = settings.get('weather');
    const state = mode === 'auto' ? weather.state : mode;
    if (!Object.hasOwn(WEATHER_STATES, state)) return;
    this.weatherState = state;
    const profile = WEATHER_STATES[state];
    this.rainF = profile.rain;
    this.stormF = profile.storm;
    this.fogF = profile.fog;
    this.overcastF = profile.overcast;
    this.wetF = mode === 'auto' && Number.isFinite(weather.wet) ? clamp(weather.wet, 0, 1) : profile.rain;
    if (Number.isFinite(weather.seconds)) this.weatherTimer = clamp(weather.seconds, 1, 165);
    this.lightningF = 0;
    this.thunderQueue.length = 0;
  }

  /** True under awnings, storefront overhangs, or bus shelters so pavement stays drier. */
  isShelteredAt(x, z) {
    const lay = this.game.layout;
    if (!lay?.buildings) return false;
    for (const b of lay.buildings) {
      if (!b.storefront && b.kind !== 'shelter') continue;
      if (Math.abs(x - b.x) < b.w * 0.54 && z > b.z + b.d * 0.5 - 0.5 && z < b.z + b.d * 0.5 + 2.6) {
        return true;
      }
    }
    return false;
  }

  /** Deterministic puddle depth [0..1] along roads that swells during rain, pools toward drains, and drains gradually. */
  puddleDepthAt(x, z) {
    if (this.wetF <= 0.08 || this.isShelteredAt(x, z)) return 0;
    const basin = 0.5 + 0.5 * Math.sin(x * 0.095 + Math.cos(z * 0.072) * 1.8) * Math.cos(z * 0.11 - Math.sin(x * 0.068) * 1.4);
    const drainProximity = Math.max(
      smoothstep(3.2, 0.2, Math.abs(z - 216.6)),
      smoothstep(3.2, 0.2, Math.abs(z - 203.4)),
    );
    const mask = smoothstep(0.58, 0.90, basin + drainProximity * 0.22);
    return clamp(mask * this.wetF, 0, 1);
  }

  /** Shared local wetness [0..1] used identically by tire grip, wet tire audio, and spray FX. */
  localWetnessAt(x, z) {
    if (this.wetF <= 0.01) return 0;
    if (this.isShelteredAt(x, z)) return this.wetF * 0.25;
    return clamp(this.wetF * 0.85 + this.puddleDepthAt(x, z) * 0.35, 0, 1);
  }

  triggerLightning() {
    this.lightningF = 1.0;
    const dist = rand(180, 950); // metres away -> sound delay dist / 343 s
    const bearing = rand(0, Math.PI * 2);
    const camera = this.game.camera.position;
    const position = new THREE.Vector3(camera.x + Math.sin(bearing) * dist, 70, camera.z + Math.cos(bearing) * dist);
    this.thunderQueue.push({ delay: clamp(dist / 343, 0.35, 2.8), dist, position });
  }

  applyQuality() {
    if (!settings.get('ibl')) this._disposeEnvCapture();
    const q = settings.get('quality');
    this.rainGeo.instanceCount = q === 'high' ? MAX_RAIN : q === 'medium' ? 900 : 420;
  }

  _disposeEnvCapture() {
    this.scene.environment = null;
    this.envRT?.dispose();
    this.pmrem?.dispose();
    this.envRT = null;
    this.pmrem = null;
    this.envSize = 0;
    this.envTime = -99;
  }

  _refreshEnv(force = false) {
    const g = this.game;
    if (!settings.get('ibl') || !g.renderer) return;
    const high = settings.get('quality') === 'high';
    const step = this.goldF > 0.25 || this.blueF > 0.25 ? 0.08 : high ? 0.12 : 0.3;
    const capture = high ? HIGH_SKY_CAPTURE : MEDIUM_SKY_CAPTURE;
    const stale = Math.abs(this.overcastF - this.envCover) > 0.12 || this.envSize !== capture.size || this.envTime < -50 || Math.abs(this.time - this.envTime) > step;
    const nowMs = performance.now();
    if (!force && (!stale || (this.envRT && nowMs - this.envReal < 2500))) return;
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(g.renderer);
    const rt = this.pmrem.fromScene(this.envScene, 0, 1, 1000, capture);
    this.scene.environment = rt.texture;
    this.envRT?.dispose();
    this.envRT = rt;
    this.envSize = capture.size;
    this.envTime = this.time;
    this.envCover = this.overcastF;
    this.envReal = nowMs;
  }

  _updateSplashes(dt, cp) {
    const q = settings.get('quality');
    const limit = q === 'high' ? MAX_SPLASH : q === 'medium' ? 60 : 0;
    if (limit === 0 || this.rainF < 0.08) {
      this.splashMesh.visible = false;
      return;
    }
    this.splashMesh.visible = true;
    this.splashSpawnAcc += dt * (40 + this.rainF * 180) * (limit / MAX_SPLASH);
    const lay = this.game.layout;
    while (this.splashSpawnAcc >= 1) {
      this.splashSpawnAcc -= 1;
      const sx = cp.x + (Math.random() - 0.5) * 34;
      const sz = cp.z + (Math.random() - 0.5) * 34;
      if (lay.insideBuilding(sx, sz, 0.5)) continue;
      const sp = this.splashes[this.splashNext];
      this.splashNext = (this.splashNext + 1) % limit;
      sp.x = sx;
      sp.z = sz;
      const ground = lay.groundY(sx, sz);
      sp.y = (ground < 0 ? 0.09 : ground) + 0.03;
      sp.maxLife = 0.18 + Math.random() * 0.12;
      sp.life = sp.maxLife;
    }
    this.splashMesh.count = limit;
    for (let i = 0; i < limit; i++) {
      const sp = this.splashes[i];
      if (sp.life <= 0) {
        this.splashMesh.setMatrixAt(i, _zero);
        continue;
      }
      sp.life -= dt;
      if (sp.life <= 0) {
        this.splashMesh.setMatrixAt(i, _zero);
        continue;
      }
      const prog = 1 - sp.life / sp.maxLife;
      const rad = 0.08 + prog * 0.34;
      _p.set(sp.x, sp.y, sp.z);
      _q.setFromEuler(_e.set(0, 0, 0));
      _s.set(rad, 1, rad);
      _m.compose(_p, _q, _s);
      this.splashMesh.setMatrixAt(i, _m);
    }
    this.splashMesh.instanceMatrix.needsUpdate = true;
    this.splashMat.opacity = 0.25 + this.rainF * 0.45;
  }

  update(dt, camera, focus) {
    const game = this.game;
    // 1. Advance clock
    if (game.state !== 'menu') this.time = (this.time + dt * (24 / (settings.get('dayLength') * 60))) % 24;

    // 2. Smooth 5-state weather transitions
    const wmode = settings.get('weather');
    if (WEATHER_STATES[wmode]) {
      this.weatherState = wmode;
    } else {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        this.weatherState = pick(WEATHER_POOL);
        this.weatherTimer = this.weatherState === 'storm' ? rand(40, 85) : rand(65, 165);
      }
    }
    const tgt = WEATHER_STATES[this.weatherState] || WEATHER_STATES.clear;
    this.overcastF = damp(this.overcastF, tgt.overcast, 0.32, dt);
    this.rainF = damp(this.rainF, tgt.rain, 0.35, dt);
    this.stormF = damp(this.stormF, tgt.storm, 0.3, dt);
    this.fogF = damp(this.fogF, tgt.fog, 0.28, dt);
    this.rainTarget = tgt.rain;

    // Roads get wet quickly during rain and dry slowly when rain stops
    const wetTarget = this.rainF > 0.05 ? clamp(this.rainF * 1.35, 0, 1) : 0;
    this.wetF = damp(this.wetF, wetTarget, wetTarget > this.wetF ? 0.38 : 0.06, dt);
    const rain = this.rainF, ov = this.overcastF, storm = this.stormF, fog = this.fogF;

    // 3. Storm lightning & delayed thunder queue
    if (storm > 0.45) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.triggerLightning();
        this.lightningTimer = rand(5.5, 15.0);
      }
    }
    if (this.lightningF > 0.002) {
      this.lightningF = Math.max(0, this.lightningF - dt * 4.5);
      // Secondary micro-flicker pulse
      if (this.lightningF > 0.42 && this.lightningF < 0.56) this.lightningF += dt * 2.2;
    } else this.lightningF = 0;

    for (let i = this.thunderQueue.length - 1; i >= 0; i--) {
      this.thunderQueue[i].delay -= dt;
      if (this.thunderQueue[i].delay <= 0) {
        const th = this.thunderQueue.splice(i, 1)[0];
        game.audio?.thunder?.(th.dist, th.position);
      }
    }

    // 4. Sun elevation, golden hour, blue hour, night & dusk lamp curve
    const a = ((this.time - 6) / 12) * Math.PI;
    const e = Math.sin(a);
    this.sunElev = e;
    const sunDir = this.sunDir.set(Math.cos(a) * 0.92, e, 0.38).normalize();
    const sky = sampleSky(e, _sky);
    const dayW = smoothstep(0.05, 0.4, e);
    const nightW = 1 - smoothstep(-0.18, 0.02, e);
    this.dayF = dayW;
    this.nightF = nightW;
    this.goldF = Math.exp(-Math.pow((e - 0.04) / 0.13, 2)) * (1 - ov * 0.75);
    this.blueF = Math.exp(-Math.pow((e + 0.065) / 0.085, 2)) * (1 - storm * 0.5);
    // Gradual dusk activation for windows, streetlights, neon, and headlights
    const dusk = 1 - smoothstep(-0.14, 0.14, e);
    this.lampF = clamp(Math.max(dusk, storm * 0.68 * (1 - dayW * 0.45), rain * 0.35 * (1 - dayW * 0.5)), 0, 1);

    // 5. Weather sky blending (overcast -> storm -> fog) with realistic dark rainy nights
    const dayLum = lerp(0.055, 1.0, smoothstep(-0.14, 0.25, e));
    const zen = _c1.copy(sky.zen).lerp(_c3.copy(OVERCAST.zen).multiplyScalar(dayLum), ov * 0.82);
    const mid = _c2.copy(sky.mid).lerp(_c3.copy(OVERCAST.mid).multiplyScalar(dayLum), ov * 0.82);
    const hor = _c4.copy(sky.hor).lerp(_c3.copy(OVERCAST.hor).multiplyScalar(dayLum), ov * 0.82);
    if (storm > 0.02) {
      zen.lerp(_c3.copy(STORM_SKY.zen).multiplyScalar(dayLum), storm * 0.78);
      mid.lerp(_c3.copy(STORM_SKY.mid).multiplyScalar(dayLum), storm * 0.75);
      hor.lerp(_c3.copy(STORM_SKY.hor).multiplyScalar(dayLum), storm * 0.72);
    }
    if (fog > 0.02) {
      const fogLum = lerp(0.065, 1.0, smoothstep(-0.14, 0.22, e));
      zen.lerp(_c3.copy(FOG_SKY.zen).multiplyScalar(fogLum), fog * 0.72);
      mid.lerp(_c3.copy(FOG_SKY.mid).multiplyScalar(fogLum), fog * 0.78);
      hor.lerp(_c3.copy(FOG_SKY.hor).multiplyScalar(fogLum), fog * 0.88);
    }

    const U = this.skyMat.uniforms;
    U.uZen.value.copy(zen); U.uMid.value.copy(mid); U.uHor.value.copy(hor);
    U.uGround.value.copy(GROUND).multiplyScalar(0.12 + 0.88 * clamp(dayW + 0.1, 0, 1));
    U.uSunDir.value.copy(sunDir);
    U.uSunCol.value.copy(sky.sun);
    U.uGlow.value = e > -0.05 ? clamp(1 - ov * 0.92 - fog * 0.85, 0, 1) : 0;
    U.uFlash.value = this.lightningF;

    // Fog synced to horizon + thick mist compression in fog/storm
    this.scene.fog.color.copy(hor);
    if (this.lightningF > 0.01) this.scene.fog.color.lerp(_c3.setHex(0xbcd6ff), this.lightningF * 0.45);
    if (game.renderer) game.renderer.setClearColor(this.scene.fog.color);
    const farScale = lerp(1.0, 0.56, rain) * lerp(1.0, 0.42, fog);
    const far = settings.get('drawDistance') * farScale * 1.05;
    this.scene.fog.far = Math.max(58, far);
    this.scene.fog.near = this.scene.fog.far * lerp(0.3, 0.04, Math.max(rain, fog));

    // Exposure adaptation (smooth balance between bright exteriors and indoor café/rooms)
    const indoorBoost = game.excursions?.indoor ? 1.16 : 1;
    const expoTgt = sky.expo * lerp(1, 1.15, ov) * lerp(1, 1.08, storm) * (1 + this.lightningF * 0.35) * indoorBoost;
    this.exposure = damp(this.exposure, expoTgt, 3.2, dt);
    if (game.renderer) game.renderer.toneMappingExposure = this.exposure;

    // 6. Sun / moon / lightning directional lighting
    let ldir, lint;
    const lcol = this.lightColor;
    if (e > 0) {
      ldir = this.lightDir.copy(sunDir);
      lint = 3.4 * smoothstep(0, 0.17, e) * (1 - ov * 0.65) * (1 - fog * 0.45);
      lcol.copy(sky.sun);
    } else {
      ldir = this.lightDir.set(-sunDir.x, Math.max(0.35, -sunDir.y), -sunDir.z).normalize();
      lint = 0.55 * smoothstep(0, -0.25, e) * (1 - ov * 0.45);
      lcol.setHex(0x8aa2e8);
    }
    if (this.lightningF > 0.05) {
      lint += this.lightningF * 3.8;
      lcol.lerp(_c3.setHex(0xd4e6ff), clamp(this.lightningF, 0, 1));
    }
    this.lightIntensity = lint;

    // Ambient hemisphere + sky IBL intensity
    const ibl = !!this.scene.environment;
    const hemiDay = clamp(dayW + smoothstep(-0.1, 0.1, e) * 0.5, 0, 1);
    this.hemi.intensity = (ibl ? lerp(0.36, 0.38, hemiDay) : lerp(0.82, 1.15, hemiDay)) * lerp(1, 0.88, storm) + this.lightningF * 1.4;
    this.hemi.color.copy(zen).lerp(_c3.setHex(0xffffff), 0.35 * hemiDay + 0.14 * this.blueF);
    this.hemi.groundColor.copy(GROUND).multiplyScalar(0.55 + 0.65 * hemiDay);
    this.scene.environmentIntensity = lerp(0.65, 1.0, hemiDay) * lerp(1, 0.85, storm) + this.wetF * 0.28;
    this.scene.environmentRotation?.set(0, 0, 0);

    game.shadowRig.update(ldir, lint, lcol, focus, camera);

    // 7. Sky objects (stars, moon, clouds)
    const cp = camera.position;
    this.sky.position.copy(cp);
    this.stars.position.copy(cp);
    this.starMat.opacity = clamp(nightW * (1 - ov) * (1 - fog * 0.8), 0, 1);
    this.moonSprite.position.set(cp.x - sunDir.x * 400, cp.y - sunDir.y * 400, cp.z - sunDir.z * 400);
    this.moonSprite.material.opacity = clamp(smoothstep(0.05, -0.15, e), 0, 1) * (1 - ov * 0.85) * (1 - fog * 0.75);
    U.uDrift.value = (U.uDrift.value + dt * 0.003 * (1 + storm * 2.2)) % 500;
    U.uCover.value = ov;
    U.uGold.value = this.goldF;

    // 8. Instanced rain streaks & ground splashes
    this.rain.visible = rain > 0.03;
    if (this.rain.visible) {
      this.rainClock += dt;
      this.rainMat.uniforms.uTime.value = this.rainClock;
      this.rainMat.uniforms.uCam.value.copy(cp);
      this.rainMat.uniforms.uWind.value = 0.45 + storm * 1.35;
      this.rainMat.uniforms.uOpacity.value = clamp(rain * (0.65 + 0.5 * settings.preset.particles), 0, 1);
    }
    this._updateSplashes(dt, cp);

    // 9. Night emissives & wet-road light pooling boost
    const M = game.assets.mat;
    M.building.emissiveIntensity = clamp(this.lampF * 1.35, 0, 1.35);
    // Streetlight pools spread & brighten over wet rain-slicked asphalt!
    M.glow.opacity = clamp(this.lampF * (0.48 + this.wetF * 0.34), 0, 0.85);
    M.lampHead.color.copy(M.lampHead.userData.base).multiplyScalar(0.35 + 1.65 * this.lampF);
    M.beam.opacity = clamp(this.lampF * (0.48 + this.wetF * 0.22 + fog * 0.20), 0, 0.85);
    if (M.headCone) {
      const darkF = 1 - dayW * 0.85;
      M.headCone.uniforms.uOpacity.value = clamp(this.lampF * darkF * (0.34 + rain * 0.16 + fog * 0.22), 0, 0.56);
    }

    this._refreshEnv();
  }

  dispose() {
    this._disposeEnvCapture();
    this.scene.remove(this.hemi, this.sun, this.sun.target, this.sky, this.stars, this.moonSprite, this.rain, this.splashMesh);
    this.cloudField.dispose();
    this.envSky.removeFromParent();
    this.skyGeo.dispose();
    this.skyMat.dispose();
    this.stars.geometry.dispose();
    this.starMat.dispose();
    this.moonSprite.material.dispose();
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.splashMesh.dispose();
    this.splashMat.dispose();
  }
}
