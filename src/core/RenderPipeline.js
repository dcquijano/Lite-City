import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { settings } from './Settings.js';
import { clamp, smoothstep } from '../utils/math.js';

/** Colour grading + vignette, applied in linear HDR space before tone mapping. */
const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uSat: { value: 1 },
    uContrast: { value: 1 },
    uVig: { value: 0.35 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec3 uTint; uniform float uSat; uniform float uContrast; uniform float uVig;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb * uTint;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.18) * uContrast + 0.18;
      vec2 q = vUv - 0.5;
      float v = smoothstep(0.95, 0.22, length(q * vec2(1.0, 0.92)) * 1.28);
      col *= mix(1.0, v, uVig);
      gl_FragColor = vec4(max(col, 0.0), c.a);
    }`,
};

/**
 * Final frame composition. Low/Medium render straight to the canvas
 * (hardware MSAA from the context); High routes through an HDR MSAA
 * EffectComposer: scene -> bloom -> colour grade/vignette -> tone map + sRGB.
 */
export class RenderPipeline {
  constructor(game) {
    this.game = game;
    this.composer = null;
    this.bloom = null;
    this.grade = null;
  }

  get active() {
    return !!this.composer;
  }

  /** Build or tear down the composer to match settings; keep sizes in sync. */
  apply() {
    const want = !!settings.get('postfx');
    if (want && !this.composer) this._build();
    else if (!want && this.composer) this._dispose();
    else if (this.composer) this.resize();
    document.getElementById('hud')?.classList.toggle('fx', !!this.composer);
  }

  _build() {
    const g = this.game, r = g.renderer;
    const composer = new EffectComposer(r);
    if (settings.get('antialias')) {
      composer.renderTarget1.samples = 4;
      composer.renderTarget2.samples = 4;
    }
    composer.addPass(new RenderPass(g.scene, g.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.4, 1.12);
    composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    composer.addPass(this.grade);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.resize();
  }

  _dispose() {
    this.composer.dispose();
    this.composer = null;
    this.bloom = null;
    this.grade = null;
  }

  resize() {
    if (!this.composer) return;
    const r = this.game.renderer;
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(window.innerWidth, window.innerHeight);
  }

  /** Time-of-day driven grade and bloom strength. */
  updateGrade() {
    if (!this.composer) return;
    const env = this.game.env;
    const e = env.sunElev;
    const gold = Math.exp(-Math.pow((e - 0.04) / 0.16, 2)); // golden / blue hour weight
    const night = env.nightF;
    const rain = env.rainF;
    const tint = this.grade.uniforms.uTint.value;
    // warm at golden hour, cool at night, slightly desaturated in rain
    tint.set(1 + 0.07 * gold - 0.10 * night, 1 - 0.01 * gold - 0.02 * night, 1 - 0.09 * gold + 0.12 * night);
    this.grade.uniforms.uSat.value = (1.06 + 0.08 * gold - 0.18 * night) * (1 - 0.22 * rain);
    this.grade.uniforms.uContrast.value = 1.05 + 0.04 * (1 - night);
    this.grade.uniforms.uVig.value = 0.3 + 0.25 * night;
    this.bloom.strength = 0.12 + 0.16 * env.lampF + 0.08 * gold;
    void smoothstep; void clamp;
  }

  render(dt) {
    const g = this.game;
    if (this.composer) {
      this.updateGrade();
      this.composer.render(dt);
    } else g.renderer.render(g.scene, g.camera);
  }
}
