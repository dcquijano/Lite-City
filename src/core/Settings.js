import { Emitter } from './Emitter.js';

const KEY = 'litecity.settings.v1';

export const PRESETS = {
  low: { drawDistance: 140, resScale: 0.7, shadows: 0, postfx: false, ibl: false, maxPeds: 0.7, maxTraffic: 20, particles: 0.4, props: false },
  medium: { drawDistance: 220, resScale: 0.9, shadows: 1024, postfx: false, ibl: true, maxPeds: 1, maxTraffic: 28, particles: 0.7, props: true },
  high: { drawDistance: 340, resScale: 1, shadows: 2048, postfx: true, ibl: true, maxPeds: 1, maxTraffic: 34, particles: 1, props: true },
};

const DEFAULTS = {
  quality: 'medium', // low | medium | high | custom
  autoQuality: false, // true when the tier was chosen by the benchmark
  drawDistance: 220,
  resScale: 0.9,
  shadows: 1024, // 0 = blob shadows, 1024 = single shadow map, 2048 = cascaded shadow maps
  postfx: false, // bloom + colour grading (High)
  ibl: true, // image-based lighting from the procedural sky
  antialias: true, // MSAA (applies after restart)
  pedDensity: 1, // scaled by the graphics preset
  trafficDensity: 1, // multiplier for the preset’s moving traffic target
  fpsLimit: 0, // 0 == display refresh rate
  showFps: false,
  devOverlay: false,
  handlingMode: 'realistic', // realistic | arcade
  reducedMotion: false,
  master: 0.8,
  sfx: 0.9,
  music: 0.45,
  ambient: 0.7,
  sensitivity: 1,
  flightAssist: true,
  padSensitivity: 1,
  touchSensitivity: 1,
  touchScale: 1,
  toggleAim: false,
  invertY: false,
  fov: 62,
  uiScale: 1,
  subtitleSize: 16,
  colorblind: false,
  bindings: {},
  dayLength: 14, // real minutes per in-game day
  weather: 'auto', // auto | clear | rain
};

class SettingsStore extends Emitter {
  constructor() {
    super();
    this.data = { ...DEFAULTS };
    this.fresh = true; // true on the very first launch => run the Auto benchmark
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        Object.assign(this.data, JSON.parse(raw));
        this.fresh = false;
      }
    } catch (e) {
      console.warn('Settings load failed', e);
    }
  }
  get(k) {
    return this.data[k];
  }
  set(k, v) {
    if (this.data[k] === v) return;
    this.data[k] = v;
    this.save();
    this.emit('change', k, v);
  }
  applyPreset(name, auto = false) {
    const p = PRESETS[name];
    if (!p) return;
    Object.assign(this.data, {
      quality: name, autoQuality: auto, drawDistance: p.drawDistance, resScale: p.resScale, shadows: p.shadows, postfx: p.postfx, ibl: p.ibl,
    });
    this.save();
    this.emit('change', 'quality', name);
  }
  get preset() {
    return PRESETS[this.data.quality] || PRESETS.medium;
  }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch (e) {
      /* storage unavailable */
    }
  }
}

export const settings = new SettingsStore();
