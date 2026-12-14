import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { settings } from './Settings.js';
import { clamp } from '../utils/math.js';
import { WetReflections } from './WetReflections.js';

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
      float v = 1.0 - smoothstep(0.22, 0.95, length(q * vec2(1.0, 0.92)) * 1.28);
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
    this.reflections = new WetReflections(game);
    game.renderer.info.autoReset = false;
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
    this.composerRatio = r.getPixelRatio();
    this.composerWidth = window.innerWidth;
    this.composerHeight = window.innerHeight;
  }

  _dispose() {
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.composer = null;
    this.bloom = null;
    this.grade = null;
  }

  resize() {
    if (!this.composer) return;
    const r = this.game.renderer;
    const ratio = r.getPixelRatio();
    const { innerWidth: width, innerHeight: height } = window;
    if (this.composerRatio !== ratio) {
      this.composerRatio = ratio;
      this.composer.setPixelRatio(ratio);
    }
    if (this.composerWidth !== width || this.composerHeight !== height) {
      this.composerWidth = width;
      this.composerHeight = height;
      this.composer.setSize(width, height);
    }
  }

  /** Time-of-day and weather driven colour grading, vignette, and bloom strength. */
  updateGrade() {
    if (!this.composer) return;
    const env = this.game.env;
    const gold = env.goldF || 0;
    const blue = env.blueF || 0;
    const night = env.nightF || 0;
    const ov = env.overcastF || 0;
    const rain = env.rainF || 0;
    const storm = env.stormF || 0;
    const fog = env.fogF || 0;
    const flash = env.lightningF || 0;

    const tint = this.grade.uniforms.uTint.value;
    // Golden hour warmth, blue hour indigo, night cool cast, stormy slate, and lightning lift
    const r = 1 + 0.10 * gold - 0.08 * blue - 0.09 * night - 0.04 * storm + 0.06 * flash;
    const g = 1 + 0.01 * gold - 0.02 * blue - 0.02 * night - 0.02 * storm + 0.08 * flash;
    const b = 1 - 0.11 * gold + 0.13 * blue + 0.11 * night + 0.05 * storm + 0.03 * fog + 0.12 * flash;
    tint.set(r, g, b);

    const sat = (1.06 + 0.11 * gold - 0.06 * blue - 0.17 * night) * (1 - 0.12 * ov - 0.16 * rain - 0.14 * fog);
    this.grade.uniforms.uSat.value = clamp(sat, 0.58, 1.24);
    this.grade.uniforms.uContrast.value = 1.05 + 0.04 * (1 - night) + 0.03 * blue - 0.08 * fog + 0.04 * storm;
    this.grade.uniforms.uVig.value = clamp(0.28 + 0.24 * night + 0.10 * storm + 0.06 * blue - 0.18 * flash, 0.15, 0.62);
    this.bloom.strength = 0.12 + 0.20 * env.lampF + 0.10 * gold + 0.05 * blue + 0.22 * flash;
  }

  render(dt) {
    const g = this.game;
    g.renderer.info.reset();
    this.reflections.update(settings.get('quality') === 'high');
    if (this.composer) {
      this.updateGrade();
      this.composer.render(dt);
    } else g.renderer.render(g.scene, g.camera);
  }
}
