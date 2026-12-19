import { settings } from '../core/Settings.js';
import { clamp } from '../utils/math.js';
import { loopVoice, synthesizeEngineLayers } from './Synthesis.js';

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

const DISTRICTS = {
  solara: { level: 0.10, frequency: 380, traffic: 0.6, wind: 0.09 },
  heights: { level: 0.14, frequency: 320, traffic: 1.25, wind: 0.04 },
  port: { level: 0.19, frequency: 100, traffic: 0.8, wind: 0.065 },
  aviation: { level: 0.16, frequency: 195, traffic: 0.45, wind: 0.10 },
  downtown: { level: 0.12, frequency: 270, traffic: 1, wind: 0.025 },
  residential: { level: 0.05, frequency: 185, traffic: 0.6, wind: 0.026 },
  industrial: { level: 0.18, frequency: 135, traffic: 0.85, wind: 0.032 },
  harbor: { level: 0.09, frequency: 345, traffic: 0.45, wind: 0.075 },
  highway: { level: 0.11, frequency: 460, traffic: 1.35, wind: 0.045 },
};

const ENGINES = {
  sedan: { factor: 0.92, color: 1080, volume: 0.29, idleHz: 34, spanHz: 94, grit: 0.22, exhaustHz: 118 },
  sports: { factor: 1.24, color: 1720, volume: 0.34, idleHz: 44, spanHz: 118, grit: 0.44, exhaustHz: 162 },
  spider: { factor: 1.18, color: 1620, volume: 0.33, idleHz: 42, spanHz: 112, grit: 0.38, exhaustHz: 152 },
  volta: { factor: 1.12, color: 1480, volume: 0.31, idleHz: 40, spanHz: 106, grit: 0.3, exhaustHz: 142 },
  summit: { factor: 0.8, color: 860, volume: 0.33, idleHz: 31, spanHz: 78, grit: 0.28, exhaustHz: 98 },
  police: { factor: 1.08, color: 1140, volume: 0.35, idleHz: 36, spanHz: 102, grit: 0.35, exhaustHz: 128 },
  pickup: { factor: 0.72, color: 720, volume: 0.35, idleHz: 29, spanHz: 74, grit: 0.32, exhaustHz: 92 },
  motorcycle: { factor: 1.62, color: 2450, volume: 0.29, idleHz: 52, spanHz: 148, grit: 0.5, exhaustHz: 215 },
  bus: { factor: 0.58, color: 540, volume: 0.36, idleHz: 26, spanHz: 56, grit: 0.26, exhaustHz: 76 },
  ambulance: { factor: 0.68, color: 660, volume: 0.34, idleHz: 28, spanHz: 66, grit: 0.28, exhaustHz: 86 },
  firetruck: { factor: 0.6, color: 580, volume: 0.37, idleHz: 26, spanHz: 60, grit: 0.34, exhaustHz: 80 },
  towtruck: { factor: 0.62, color: 610, volume: 0.36, idleHz: 27, spanHz: 62, grit: 0.32, exhaustHz: 82 },
  swat: { factor: 0.66, color: 640, volume: 0.37, idleHz: 28, spanHz: 65, grit: 0.36, exhaustHz: 84 },
  tank: { factor: 0.45, color: 440, volume: 0.39, idleHz: 23, spanHz: 48, grit: 0.46, exhaustHz: 64 },
};

function positionAudio(node, position, t) {
  if (!node.positionX) {
    node.setPosition(position.x, position.y, position.z);
    return;
  }
  node.positionX.setValueAtTime(position.x, t);
  node.positionY.setValueAtTime(position.y, t);
  node.positionZ.setValueAtTime(position.z, t);
}

const STATIONS = [
  { name: 'Lite FM — Neon Drive', bpm: 108, root: 57, prog: [0, -4, 3, -2], scale: [0, 3, 7, 12], wave: 'sawtooth', kick: [1, 0, 0, 0, 1, 0, 0, 0], hat: [0, 0, 1, 0, 0, 0, 1, 0], arp: true },
  { name: 'Beach Radio — Chill Tide', bpm: 78, root: 60, prog: [0, 5, 7, 5], scale: [0, 4, 7, 11], wave: 'triangle', kick: [1, 0, 0, 0, 0, 0, 1, 0], hat: [0, 0, 0, 1, 0, 0, 0, 1], arp: false },
  { name: 'Street Beats 92.1', bpm: 92, root: 52, prog: [0, 0, 5, 3], scale: [0, 3, 7, 10], wave: 'square', kick: [1, 0, 0, 1, 0, 0, 1, 0], hat: [1, 1, 1, 1, 1, 1, 1, 1], arp: true, snare: [0, 0, 0, 0, 1, 0, 0, 0] },
];

/** All sound is synthesised with the Web Audio API – no audio files needed. */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.engine = null;
    this.horn = null;
    this.radioOn = false;
    this.station = 0;
    this._step = 0;
    this._nextTime = 0;
    this._radioTimer = null;
    this.ambT = 0;
    this.nextAmbientMix = 0;
    this.nextListenerUpdate = 0;
    this.spatialVoices = [];
    this.cabin = false;
    this.cockpit = false;
    this.paused = false;
    this.ducking = false;
    this.siren = null;
    this.rotor = null;
    this._passByCd = 0;
    this.lastAudioShiftCount = 0;
    settings.on('change', (k) => {
      if (['master', 'sfx', 'music', 'ambient'].includes(k)) this._applyVolumes();
    });
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.sfx = ctx.createGain();
    this.music = ctx.createGain();
    this.musicDuck = ctx.createGain();
    this.musicDuck.gain.value = 1;
    this.amb = ctx.createGain();
    this.ui = ctx.createGain();
    this.worldFilter = ctx.createBiquadFilter();
    this.worldFilter.type = 'lowpass';
    this.worldFilter.Q.value = 0.2;
    this.radioFilter = ctx.createBiquadFilter();
    this.radioFilter.type = 'lowpass';
    this.radioFilter.Q.value = 0.2;
    this.worldGain = ctx.createGain();
    this.comp = ctx.createDynamicsCompressor();
    this.sfx.connect(this.worldFilter);
    this.amb.connect(this.worldFilter);
    this.music.connect(this.musicDuck);
    this.musicDuck.connect(this.radioFilter);
    this.radioFilter.connect(this.worldGain);
    this.worldFilter.connect(this.worldGain);
    this.worldGain.connect(this.master);
    this.ui.connect(this.master);
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);
    this._applyVolumes();
    this._applyWorldMix(true);
    // shared noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.rain = loopVoice(ctx, buf, this.amb, 'bandpass', 4200, 0.6);
    this.city = loopVoice(ctx, buf, this.amb, 'lowpass', 220, 0.6, 0.08);
    this.city.source.playbackRate.value = 0.5;
    this.traffic = loopVoice(ctx, buf, this.amb, 'bandpass', 480, 0.8);
    this.traffic.source.playbackRate.value = 0.8;
    this.wind = loopVoice(ctx, buf, this.amb, 'bandpass', 720, 0.6);
    this.wind.source.playbackRate.value = 0.66;
  }

  _applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.get('master'), t, 0.05);
    this.sfx.gain.setTargetAtTime(settings.get('sfx'), t, 0.05);
    this.ui.gain.setTargetAtTime(settings.get('sfx'), t, 0.05);
    this.music.gain.setTargetAtTime(settings.get('music') * 0.7, t, 0.05);
    this.amb.gain.setTargetAtTime(settings.get('ambient'), t, 0.05);
  }

  get ok() {
    return !!this.ctx && this.ctx.state === 'running';
  }
  get stationCount() { return STATIONS.length; }
  get stationName() { return STATIONS[this.station].name; }
  suspend() { this.setWorldMix(this.cabin, true); }
  resume() {
    this.setWorldMix(this.cabin, false);
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setWorldMix(inCabin, paused, cockpit = false, room = null, windowOpen = 0) {
    const win = Math.max(0, Math.min(1, windowOpen || 0));
    if (this.cabin === inCabin && this.paused === paused && this.cockpit === cockpit && this.room === room && this.windowOpen === win) return;
    this.cabin = inCabin;
    this.cockpit = cockpit;
    this.paused = paused;
    this.room = room;
    this.windowOpen = win;
    if (this.ctx) this._applyWorldMix();
  }

  setSpeechVolume(v) {
    this.speechVol = Math.max(0, Math.min(1.5, Number(v) || 0));
    if (this.ctx && this.musicDuck) {
      this.musicDuck.gain.setTargetAtTime(this.ducking ? 0.3 : 1, this.ctx.currentTime, 0.08);
    }
  }

  /** Smoothly ducks radio/music under dialogue, phone calls and police dispatch. */
  setDucking(active) {
    if (this.ducking === !!active) return;
    this.ducking = !!active;
    if (!this.ctx || !this.musicDuck) return;
    const t = this.ctx.currentTime;
    this.musicDuck.gain.setTargetAtTime(this.ducking ? 0.3 : 1, t, this.ducking ? 0.08 : 0.26);
  }

  _applyWorldMix(immediate = false) {
    let worldHz = this.paused ? 690 : this.cockpit ? 1350 : this.cabin ? 1950 : 19000;
    if (!this.paused) {
      if (this.room === 'underwater') worldHz = 420;
      else if (this.room === 'cafe') worldHz = 1150;
      else if (this.room === 'garage') worldHz = 2800;
      else if (this.cabin && this.windowOpen > 0) {
        worldHz = worldHz + (11000 - worldHz) * this.windowOpen;
      }
    }
    const musicHz = this.paused ? 760 : this.cockpit ? 4600 : this.cabin ? 5300 : 8500;
    const gain = this.paused ? 0.45 : 1;
    const t = this.ctx.currentTime;
    if (immediate) {
      this.worldFilter.frequency.value = worldHz;
      this.radioFilter.frequency.value = musicHz;
      this.worldGain.gain.value = gain;
    } else {
      this.worldFilter.frequency.setTargetAtTime(worldHz, t, 0.16);
      this.radioFilter.frequency.setTargetAtTime(musicHz, t, 0.16);
      this.worldGain.gain.setTargetAtTime(gain, t, 0.18);
    }
  }

  updateListener(position, yaw) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    if (t < this.nextListenerUpdate) return;
    this.nextListenerUpdate = t + 1 / 30;
    const listener = this.ctx.listener;
    positionAudio(listener, position, t);
    const x = Math.sin(yaw), z = Math.cos(yaw);
    if (listener.forwardX) {
      listener.forwardX.setValueAtTime(x, t);
      listener.forwardZ.setValueAtTime(z, t);
    } else listener.setOrientation(x, 0, z, 0, 1, 0);
  }

  _newPanner(refDistance) {
    const panner = this.ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = 300;
    panner.rolloffFactor = 1;
    return panner;
  }

  _spatial(position, duration, bus = this.sfx, refDistance = 8) {
    if (!position || !this.ok) return null;
    const t = this.ctx.currentTime;
    let voice;
    for (const candidate of this.spatialVoices) {
      if (candidate.until <= t) { voice = candidate; break; }
    }
    if (!voice) {
      if (this.spatialVoices.length >= 12) return null;
      voice = { panner: this._newPanner(8), bus: null, until: 0 };
      this.spatialVoices.push(voice);
    }
    if (voice.bus !== bus) {
      if (voice.bus) voice.panner.disconnect();
      voice.panner.connect(bus);
      voice.bus = bus;
    }
    voice.panner.refDistance = refDistance;
    positionAudio(voice.panner, position, t);
    voice.until = t + duration + 0.07;
    return voice.panner;
  }

  // ---- primitives -------------------------------------------------------------------------
  _noise(dur, { type = 'lowpass', f0 = 1000, f1 = null, q = 1, gain = 0.3, attack = 0.002, dest = null, delay = 0 } = {}) {
    if (!this.ok) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + Math.max(0, delay);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(f0, t); f.Q.value = q;
    if (f1 != null) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0001, gain), t + Math.min(attack, dur / 2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest || this.sfx);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
    src.start(t, Math.random() * this.noiseBuf.duration);
    src.stop(t + dur + 0.05);
  }

  clubBeat(tick,volume) {
    if(!this.ok || volume<=0) return;
    const note=[110,146.83,130.81,98][(tick>>3)%4], dest=this.music;
    if(tick%2===0)this._tone(138,.18,{f1:42,gain:.39*volume,dest});
    else this._tone(note*.5,.195,{type:'triangle',gain:.25*volume,dest});
    if(tick%4===2)this._noise(.075,{type:'bandpass',f0:1800,q:.58,gain:.2*volume,dest});
    if(tick%8===0 || tick%8===5)for(const step of [2,2.5,3])
      this._tone(note*step,.37,{type:'triangle',gain:.063*volume,dest});
    this._tone(note*[4,6,5,4,8,6,4,3][tick%8],.11,{gain:.045*volume,dest});
  }

  _tone(freq, dur, { type = 'sine', gain = 0.2, f1 = null, attack = 0.005, dest = null, delay = 0 } = {}) {
    if (!this.ok) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + Math.max(0, delay);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (f1 != null) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0001, gain), t + Math.min(attack, dur / 2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx);
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  _att(dist, max = 140) {
    return Math.pow(clamp(1 - dist / max, 0, 1), 1.6);
  }

  // ---- UI -----------------------------------------------------------------------------------
  click() { this._tone(740, 0.06, { type: 'triangle', gain: 0.12, dest: this.ui }); }
  hover() { this._tone(520, 0.03, { type: 'sine', gain: 0.04, dest: this.ui }); }
  error() { this._tone(160, 0.2, { type: 'sawtooth', gain: 0.12, f1: 110, dest: this.ui }); }
  cash() {
    this._tone(988, 0.1, { type: 'square', gain: 0.07, dest: this.ui });
    this._tone(1319, 0.22, { type: 'square', gain: 0.07, delay: 0.08, dest: this.ui });
  }
  pickup() {
    this._tone(660, 0.08, { type: 'triangle', gain: 0.14 });
    this._tone(990, 0.14, { type: 'triangle', gain: 0.14, delay: 0.07 });
  }
  missionComplete() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.3, { type: 'triangle', gain: 0.18, delay: i * 0.12 }));
  }
  missionFail() {
    [392, 330, 262, 196].forEach((f, i) => this._tone(f, 0.35, { type: 'sawtooth', gain: 0.12, delay: i * 0.16 }));
  }
  checkpoint() {
    this._tone(880, 0.12, { type: 'sine', gain: 0.18 });
    this._tone(1320, 0.18, { type: 'sine', gain: 0.18, delay: 0.08 });
  }
  wantedUp() {
    for (let i = 0; i < 3; i++) this._tone(1200, 0.08, { type: 'square', gain: 0.1, delay: i * 0.12 });
  }
  wantedDown() {
    [880, 660, 520].forEach((f, i) => this._tone(f, 0.12, { type: 'triangle', gain: 0.12, delay: i * 0.1 }));
  }

  // ---- gameplay sfx -----------------------------------------------------------------------------
  footstep(v = 1, surface = 'concrete', position = null) {
    const dest = this._spatial(position, 0.11);
    if (surface === 'water') {
      this._noise(0.11, { type: 'bandpass', f0: 1400 + Math.random() * 500, f1: 600, q: 0.7, gain: 0.08 * v, dest });
    } else if (surface === 'grass') {
      this._noise(0.075, { type: 'bandpass', f0: 520 + Math.random() * 180, q: 0.6, gain: 0.032 * v, dest });
    } else if (surface === 'sand') {
      this._noise(0.09, { type: 'bandpass', f0: 1650 + Math.random() * 350, q: 0.5, gain: 0.04 * v, dest });
    } else if (surface === 'wood') {
      this._tone(135 + Math.random() * 25, 0.055, { type: 'triangle', gain: 0.045 * v, f1: 75, dest });
      this._noise(0.045, { type: 'bandpass', f0: 750 + Math.random() * 200, q: 1.0, gain: 0.025 * v, dest });
    } else if (surface === 'asphalt') {
      this._noise(0.053, { type: 'bandpass', f0: 760 + Math.random() * 260, q: 0.9, gain: 0.047 * v, dest });
    } else {
      this._noise(0.05, { type: 'bandpass', f0: 950 + Math.random() * 320, q: 0.9, gain: 0.038 * v, dest });
    }
  }
  jump() { this._noise(0.08, { type: 'bandpass', f0: 700, q: 0.6, gain: 0.04 }); }
  hurt() {
    this._tone(210, 0.14, { type: 'sawtooth', gain: 0.1, f1: 130 });
  }
  thud(position = null) {
    const dest = this._spatial(position, 0.18);
    this._tone(90, 0.18, { type: 'sine', gain: 0.4, f1: 40, dest });
    this._noise(0.1, { type: 'lowpass', f0: 500, gain: 0.2, dest });
  }
  doorClose() {
    this._noise(0.09, { type: 'lowpass', f0: 900, f1: 200, gain: 0.25 });
    this._tone(110, 0.1, { type: 'sine', gain: 0.2, f1: 60 });
  }
  punch() {
    this._noise(0.09, { type: 'lowpass', f0: 700, f1: 150, gain: 0.35 });
    this._tone(120, 0.1, { type: 'sine', gain: 0.25, f1: 60 });
  }
  swing() { this._noise(0.12, { type: 'bandpass', f0: 1500, f1: 500, q: 1.2, gain: 0.08 }); }
  empty() { this._tone(1700, 0.03, { type: 'square', gain: 0.05 }); }
  reload() {
    this._noise(0.05, { type: 'highpass', f0: 2500, gain: 0.1 });
    this._tone(420, 0.06, { type: 'square', gain: 0.05, delay: 0.55 });
    this._noise(0.05, { type: 'highpass', f0: 3000, gain: 0.12, delay: 0.9 });
  }
  gunshot(kind = 'pistol', dist = 0, position = null) {
    if (dist >= 160) return;
    const dest = this._spatial(position, 0.35);
    const a = dest ? this._att(dist, 220) : this._att(dist, 160);
    if (a <= 0.01) return;
    if (kind === 'shotgun') {
      this._noise(0.35, { type: 'lowpass', f0: 4500, f1: 200, gain: 0.8 * a, dest });
      this._tone(95, 0.25, { type: 'sine', gain: 0.6 * a, f1: 35, dest });
    } else if (kind === 'minigun') {
      this._noise(0.11, { type: 'bandpass', f0: 3600, f1: 480, q: 0.75, gain: 0.56 * a, dest });
      this._tone(128, 0.09, { type: 'sawtooth', gain: 0.36 * a, f1: 48, dest });
    } else if (kind === 'bazooka') {
      this._noise(0.48, { type: 'bandpass', f0: 1400, f1: 260, q: 0.65, gain: 0.75 * a, attack: 0.02, dest });
      this._tone(110, 0.28, { type: 'triangle', gain: 0.55 * a, f1: 42, dest });
    } else if (kind === 'plasma') {
      this._tone(1180, 0.16, { type: 'sawtooth', gain: 0.28 * a, f1: 220, dest });
      this._tone(640, 0.14, { type: 'sine', gain: 0.24 * a, f1: 140, delay: 0.015, dest });
      this._noise(0.08, { type: 'highpass', f0: 3800, gain: 0.18 * a, dest });
    } else if (kind === 'rifle') {
      this._noise(0.17, { type: 'bandpass', f0: 4500, f1: 650, q: 0.85, gain: 0.64 * a, dest });
      this._tone(180, 0.14, { type: 'sine', gain: 0.46 * a, f1: 42, dest });
    } else if (kind === 'smg') {
      this._noise(0.12, { type: 'bandpass', f0: 3200, f1: 800, q: 0.7, gain: 0.45 * a, dest });
      this._tone(150, 0.08, { type: 'sine', gain: 0.3 * a, f1: 60, dest });
    } else {
      this._noise(0.2, { type: 'bandpass', f0: 2800, f1: 500, q: 0.7, gain: 0.55 * a, dest });
      this._tone(130, 0.12, { type: 'sine', gain: 0.4 * a, f1: 50, dest });
    }
  }
  explosion(dist = 0, position = null) {
    if (dist >= 260) return;
    const dest = this._spatial(position, 1.4);
    const a = this._att(dist, 260);
    if (a <= 0.01) return;
    this._noise(1.4, { type: 'lowpass', f0: 2200, f1: 60, gain: 1.0 * a, attack: 0.01, dest });
    this._tone(70, 1.0, { type: 'sine', gain: 0.8 * a, f1: 25, dest });
  }
  crash(k = 0.5, dist = 0, material = 'metal', position = null) {
    if (dist >= 120) return;
    const a = this._att(dist, 120) * (0.4 + k);
    if (a <= 0.01) return;
    const dest = this._spatial(position, 0.6);
    const soft = material === 'sand' || material === 'grass' || material === 'water';
    this._noise(0.2 + k * 0.25, { type: 'lowpass', f0: soft ? 840 : 1450, f1: 130, gain: 0.64 * a, dest });
    this._tone(material === 'wood' ? 120 : 78, 0.18, { type: 'sine', gain: 0.43 * a, f1: 40, dest });
    if (material === 'metal') this._noise(0.28, { type: 'bandpass', f0: 5100, f1: 2300, q: 3.4, gain: 0.2 * a, delay: 0.035, dest });
    else if (material === 'glass') this._noise(0.21, { type: 'highpass', f0: 4100, f1: 6500, q: 1.1, gain: 0.19 * a, delay: 0.015, dest });
    else if (material === 'water') this._noise(0.26, { type: 'bandpass', f0: 1860, f1: 680, q: 0.65, gain: 0.23 * a, dest });
    else if (!soft) this._noise(0.13, { type: 'bandpass', f0: 1000, f1: 420, q: 0.86, gain: 0.21 * a, dest });
  }
  hitMarker() { this._tone(1500, 0.05, { type: 'square', gain: 0.05 }); }

  // ---- engine ------------------------------------------------------------------------------------
  startEngine(type = 'sedan', factor = null) {
    if (!this.ctx) return;
    this.stopEngine(true);
    const ctx = this.ctx;
    const profile = ENGINES[type] || ENGINES.sedan;
    const pitch = factor ?? (typeof type === 'number' ? type : profile.factor);
    this.engineSamples ??= synthesizeEngineLayers(ctx);
    const layers = this.engineSamples.map(({ buffer, hz }) => {
      const voice = loopVoice(ctx, buffer, this.sfx, 'lowpass', profile.color * 0.52);
      voice.source.playbackRate.value = (profile.idleHz || 42) * pitch / hz;
      return { ...voice, hz };
    });
    const tire = loopVoice(ctx, this.noiseBuf, this.sfx, 'bandpass', 2500, 2.1);
    const wetTire = loopVoice(ctx, this.noiseBuf, this.sfx, 'bandpass', 1150, 0.75);
    const roofRain = loopVoice(ctx, this.noiseBuf, this.amb, 'bandpass', 2400, 0.9);
    // Brief starter crank sound when ignition engages
    this._tone((profile.idleHz || 36) * 2.1, 0.16, { type: 'sawtooth', f1: (profile.idleHz || 36) * 3.1, gain: 0.055 });
    this._noise(0.14, { type: 'bandpass', f0: 360, f1: 520, q: 1.4, gain: 0.04 });
    this.engine = {
      layers, tire, wetTire, roofRain, profile, pitch,
      gear: null, shiftCount: null, shiftUntil: 0, prevThrottle: 0, nextUpdate: 0,
    };
    this.updateEngine(0, 0, false);
    if (this.radioOn) this._startRadioLoop();
  }
  updateEngine(speedFrac, throttle, handbrake, gear = null, slip = 0, surface = 'asphalt', telemetry = null) {
    const e = this.engine;
    if (!e || !this.ok) return;
    const t = this.ctx.currentTime;
    if (t < e.nextUpdate) return;
    e.nextUpdate = t + 1 / 30;
    const speed = clamp(speedFrac, 0, 1.15);
    const gearPosition = clamp(speed, 0, 1) * 5;
    gear ??= Math.min(5, 1 + Math.floor(gearPosition));

    // Trigger gear-shift audio at the EXACT moment the drivetrain shifts and RPM drops
    const hasShiftCounter = telemetry && typeof telemetry.shiftCount === 'number';
    const shifted = hasShiftCounter
      ? (e.shiftCount !== null && telemetry.shiftCount !== e.shiftCount)
      : (e.gear != null && e.gear !== gear);
    if (shifted) {
      e.shiftUntil = t + 0.19;
      this.lastAudioShiftCount = hasShiftCounter ? telemetry.shiftCount : this.lastAudioShiftCount + 1;
      const down = (telemetry?.shiftDir ?? 1) < 0;
      this._noise(down ? 0.09 : 0.11, {
        type: 'bandpass',
        f0: down ? 680 : 520,
        f1: down ? 390 : 240,
        q: 1.7,
        gain: 0.055 + throttle * 0.045,
      });
      this._tone(down ? 132 : 98, 0.075, { type: 'triangle', f1: down ? 96 : 58, gain: 0.045 });
    }
    if (hasShiftCounter) e.shiftCount = telemetry.shiftCount;
    e.gear = gear;

    // Coast overrun exhaust burble when lifting off throttle at mid-high RPM
    const load = telemetry ? clamp(telemetry.load ?? throttle, 0, 1) : throttle;
    const rpm = telemetry && typeof telemetry.rpmNorm === 'number'
      ? clamp(telemetry.rpmNorm, 0, 1.05)
      : clamp(0.09 + (gear === 'R' ? clamp(speed * 4, 0, 1) : clamp(gearPosition - gear + 1, 0, 1)) * 0.75 + throttle * 0.16, 0, 1);

    if (e.prevThrottle > 0.65 && throttle < 0.08 && rpm > 0.48 && (e.profile.grit || 0) >= 0.28) {
      this._noise(0.14, { type: 'lowpass', f0: (e.profile.exhaustHz || 130) * 2.2, f1: 95, gain: 0.055 * (e.profile.grit || 0.3) });
    }
    e.prevThrottle = throttle;

    const shift = telemetry?.shifting ? 0.65 : clamp((e.shiftUntil - t) / 0.19, 0, 1);
    const idleHz = e.profile.idleHz || 36;
    const spanHz = e.profile.spanHz || 88;
    const tunnelRes = telemetry?.sheltered ? 1.18 : 1;
    const sputter = telemetry?.outOfFuel ? (0.65 + 0.35 * Math.sin(t * 26)) : 1;
    const frequency = (idleHz + rpm * spanHz + speed * 12) * e.pitch * sputter;
    const color = e.profile.color * (0.36 + load * 0.62 + rpm * 0.68) * (telemetry?.cockpit ? 0.74 : 1) * tunnelRes;
    const level = e.profile.volume * (0.42 + load * 0.52 + rpm * 0.18) * (1 - shift * 0.44) * sputter;

    for (let i = 0; i < e.layers.length; i++) {
      const layer = e.layers[i];
      const blend = Math.sqrt(Math.max(0, 1 - Math.abs(rpm * 2 - i)));
      layer.source.playbackRate.setTargetAtTime(Math.max(0.2, frequency / layer.hz), t, 0.045);
      layer.filter.frequency.setTargetAtTime(clamp(color, 180, 9500), t, 0.065);
      layer.gain.gain.setTargetAtTime(level * blend, t, 0.055);
    }

    // Dry / loose surface tire skid + rolling noise
    const grit = surface === 'sand' || surface === 'grass';
    const wetSurf = surface === 'water';
    const wetness = clamp(telemetry?.wetness ?? (wetSurf ? 1 : 0), 0, 1);
    const skid = clamp(Math.max(slip, handbrake ? 0.82 : 0) - 0.14, 0, 1) * Math.min(1, speed * 4);
    e.tire.filter.frequency.setTargetAtTime(wetSurf ? 1400 : grit ? 890 : 1530 + speed * 2300, t, 0.1);
    e.tire.gain.gain.setTargetAtTime(skid * (wetSurf ? 0.19 : grit ? 0.34 : 0.28), t, 0.07);

    // Wet tire road hiss scales continuously with local pavement wetness and speed
    const wetSpeed = clamp(speed * 1.4, 0, 1);
    const wetLevel = (surface === 'asphalt' || surface === 'concrete' || wetSurf)
      ? wetness * wetSpeed * (0.09 + 0.14 * wetSpeed) * (telemetry?.cockpit ? 0.72 : 1)
      : 0;
    e.wetTire.filter.frequency.setTargetAtTime(860 + wetSpeed * 1850 + wetness * 380, t, 0.09);
    e.wetTire.gain.gain.setTargetAtTime(wetLevel, t, 0.09);

    // Rain patter on the roof when inside an enclosed cabin
    const rainRoof = clamp(telemetry?.rain ?? 0, 0, 1) * (telemetry?.cockpit ? 0.15 : 0.055);
    e.roofRain.filter.frequency.setTargetAtTime(telemetry?.cockpit ? 1950 : 2600, t, 0.15);
    e.roofRain.gain.gain.setTargetAtTime(rainRoof, t, 0.2);
  }
  stopEngine(silent = false) {
    const e = this.engine;
    if (e) {
      const t = this.ctx.currentTime;
      for (const voice of e.layers) {
        voice.gain.gain.setTargetAtTime(0, t, 0.09);
        voice.source.stop(t + 0.5);
      }
      e.tire.gain.gain.setTargetAtTime(0, t, 0.07);
      e.tire.source.stop(t + 0.42);
      e.wetTire?.gain.gain.setTargetAtTime(0, t, 0.07);
      e.wetTire?.source.stop(t + 0.42);
      e.roofRain?.gain.gain.setTargetAtTime(0, t, 0.1);
      e.roofRain?.source.stop(t + 0.45);
      this.engine = null;
    }
    if (!silent) this._stopRadioLoop();
  }

  /** Subtle Doppler pass-by whoosh for fast passing traffic, rate-limited to avoid clipping. */
  passingTraffic(relSpeed, dist, position = null, wet = 0) {
    if (!this.ok || dist > 18 || relSpeed < 9) return;
    const t = this.ctx.currentTime;
    if (t < this._passByCd) return;
    this._passByCd = t + 0.65;
    const dest = this._spatial(position, 0.48, this.amb, 6) || this.amb;
    const att = this._att(dist, 22) * clamp((relSpeed - 8) / 22, 0.2, 1);
    const fStart = 520 + relSpeed * 26 + wet * 420;
    const fEnd = Math.max(140, fStart * 0.52);
    this._noise(0.45, { type: 'bandpass', f0: fStart, f1: fEnd, q: 1.1, gain: 0.12 * att, attack: 0.12, dest });
  }

  hornStart(mul = 1) {
    if (!this.ok || this.horn) return;
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const a = ctx.createOscillator(), b = ctx.createOscillator();
    a.type = b.type = 'square';
    a.frequency.value = 370 * mul; b.frequency.value = 466 * mul;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
    a.connect(f); b.connect(f); f.connect(g); g.connect(this.sfx);
    a.onended = () => a.disconnect();
    b.onended = () => { b.disconnect(); f.disconnect(); g.disconnect(); };
    a.start(); b.start();
    g.gain.setTargetAtTime(0.13, ctx.currentTime, 0.01);
    this.horn = { a, b, g };
  }
  hornStop() {
    const h = this.horn;
    if (!h) return;
    const t = this.ctx.currentTime;
    h.g.gain.setTargetAtTime(0.0001, t, 0.03);
    h.a.stop(t + 0.15); h.b.stop(t + 0.15);
    this.horn = null;
  }
  honkAt(dist, mul = 1, position = null) {
    const a = this._att(dist, 80);
    if (a < 0.02) return;
    const dest = this._spatial(position, 0.35);
    this._tone(370 * mul, 0.35, { type: 'triangle', gain: 0.125 * a, dest });
    this._tone(466 * mul, 0.35, { type: 'square', gain: 0.09 * a, dest });
  }

  // ---- ambience ---------------------------------------------------------------------------------------
  /** Called every frame with environment state. */
  updateAmbient(dt, { rain, storm = 0, night, trafficNear, speed = 0, wanted = 0, district = 'downtown' }) {
    if (!this.ok) return;
    const name = typeof district === 'string' ? district : district?.id;
    const profile = DISTRICTS[name] || DISTRICTS.downtown;
    const t = this.ctx.currentTime;
    if (t >= this.nextAmbientMix) {
      this.nextAmbientMix = t + 0.12;
      const travel = clamp(speed, 0, 1);
      const day = 1 - night;
      const surf = name === 'harbor' ? 0.65 + Math.sin(t * 1.3) * 0.21 + Math.sin(t * 0.57) * 0.14 : 1;
      this.rain.gain.gain.setTargetAtTime(rain * (0.21 + storm * 0.16), t, 0.45);
      this.traffic.gain.gain.setTargetAtTime(trafficNear * profile.traffic * (0.095 + day * 0.1), t, 0.35);
      this.city.filter.frequency.setTargetAtTime(profile.frequency * (0.75 + day * 0.25), t, 0.65);
      this.city.gain.gain.setTargetAtTime(profile.level * (0.71 + day * 0.45), t, 0.75);
      this.wind.filter.frequency.setTargetAtTime(590 + travel * 650 + storm * 310, t, 0.24);
      this.wind.gain.gain.setTargetAtTime(profile.wind * surf + storm * 0.08 + travel * travel * 0.35, t, 0.3);
    }
    this.ambT -= dt;
    if (this.ambT > 0) return;
    this.ambT = 2.2 + Math.random() * 3.2;
    if (rain > 0.32) return;
    if (name === 'industrial') {
      this._noise(0.32, { type: 'bandpass', f0: 310, f1: 95, q: 1.4, gain: 0.06, dest: this.amb });
      this._tone(122, 0.42, { type: 'triangle', f1: 87, gain: 0.022, dest: this.amb });
    } else if (name === 'harbor' && night < 0.55) {
      for (let i = 0; i < 2; i++) this._tone(1460 + 240 * i, 0.22, { type: 'triangle', f1: 860, gain: 0.033, delay: i * 0.29, dest: this.amb });
    } else if (name === 'residential' && night >= 0.48) {
      for (let i = 0; i < 4; i++) this._tone(4000, 0.045, { type: 'sine', gain: 0.014, delay: i * 0.09, dest: this.amb });
    } else if (night < 0.48 && (name === 'residential' || name === 'downtown')) {
      const f = 2250 + Math.random() * 1500;
      for (let i = 0; i < 3; i++) this._tone(f, 0.085, { type: 'sine', f1: f * (0.8 + Math.random() * 0.6), gain: 0.026, delay: i * 0.12, dest: this.amb });
    } else if (night > 0.52 && wanted === 0 && name === 'downtown' && Math.random() < 0.2) {
      this.distantSiren();
    }
  }

  /** Synthesized distant rolling thunder delayed after lightning. */
  thunder(dist = 400, position = null) {
    if (!this.ok) return;
    const att = clamp(1 - dist / 1200, 0.22, 1);
    const dest = this._spatial(position, 2.4, this.amb, 120) || this.amb;
    if (att > 0.55) {
      this._noise(0.32, { type: 'bandpass', f0: 520, f1: 120, q: 0.7, gain: 0.34 * att, dest });
    }
    this._noise(2.4, { type: 'lowpass', f0: 145, f1: 52, gain: 0.42 * att, dest });
    this._noise(1.8, { type: 'lowpass', f0: 180, f1: 60, gain: 0.28 * att, delay: 0.55, dest });
    this._tone(58, 1.4, { type: 'sine', f1: 34, gain: 0.18 * att, dest });
  }

  /** Faint far-off city police siren wail for night atmosphere. */
  distantSiren() {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'triangle';
    f.type = 'lowpass'; f.frequency.value = 1100;
    o.frequency.setValueAtTime(520, t);
    o.frequency.linearRampToValueAtTime(840, t + 0.9);
    o.frequency.linearRampToValueAtTime(520, t + 1.8);
    o.frequency.linearRampToValueAtTime(820, t + 2.7);
    o.frequency.linearRampToValueAtTime(500, t + 3.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.022, t + 0.8);
    g.gain.linearRampToValueAtTime(0.0001, t + 3.7);
    o.connect(f); f.connect(g); g.connect(this.amb);
    o.onended = () => { o.disconnect(); f.disconnect(); g.disconnect(); };
    o.start(t); o.stop(t + 3.8);
  }

  /** dist < 0 => no siren. */
  updateSiren(dist, position = null, dt = 0, source = null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (dist < 0 || dist > (this.siren ? 230 : 220)) {
      if (this.siren) {
        const s = this.siren;
        s.g.gain.setTargetAtTime(0, t, 0.17);
        s.o.stop(t + 0.65);
        s.lfo.stop(t + 0.65);
        this.siren = null;
      }
      return;
    }
    if (!this.ok) return;
    if (!this.siren) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 1000;
      const lfo = ctx.createOscillator(), sweep = ctx.createGain();
      lfo.type = 'triangle'; lfo.frequency.value = 0.78;
      sweep.gain.value = 315;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
      const g = ctx.createGain(); g.gain.value = 0;
      const panner = this._newPanner(24);
      lfo.connect(sweep); sweep.connect(o.frequency);
      o.connect(f); f.connect(g);
      panner.connect(this.sfx);
      g.connect(position ? panner : this.sfx);
      o.onended = () => { o.disconnect(); f.disconnect(); g.disconnect(); panner.disconnect(); };
      lfo.onended = () => { lfo.disconnect(); sweep.disconnect(); };
      o.start(); lfo.start();
      this.siren = { o, g, lfo, sweep, panner, positioned: !!position, previousDistance: dist, source, approach: 0, lastTime: t - 1 };
    }
    const s = this.siren;
    if (t - s.lastTime < 1 / 30) return;
    const approach = s.source === source ? clamp((s.previousDistance - dist) / Math.max(t - s.lastTime, dt), -52, 52) : 0;
    s.approach += (approach - s.approach) * 0.3;
    s.source = source;
    s.previousDistance = dist;
    s.lastTime = t;
    const doppler = 343 / (343 - s.approach);
    if (s.positioned !== !!position) {
      s.g.disconnect();
      s.g.connect(position ? s.panner : this.sfx);
      s.positioned = !!position;
    }
    if (position) positionAudio(s.panner, position, t);
    s.o.frequency.setTargetAtTime(1000 * doppler, t, 0.055);
    s.sweep.gain.setTargetAtTime(315 * doppler, t, 0.055);
    s.g.gain.setTargetAtTime(0.16 * this._att(dist, 230), t, 0.075);
  }

  /** Chopping rotor loop for the pursuit helicopter. Pass a negative distance to silence it. */
  updateRotor(dist, position = null, dt = 0, boost = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (dist < 0 || dist > 280) {
      if (this.rotor) {
        const r = this.rotor;
        r.g.gain.setTargetAtTime(0, t, 0.2);
        r.o.stop(t + 0.8);
        r.lfo.stop(t + 0.8);
        this.rotor = null;
      }
      return;
    }
    if (!this.ok) return;
    if (!this.rotor) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 52;
      const lfo = ctx.createOscillator(), chop = ctx.createGain();
      lfo.type = 'square'; lfo.frequency.value = 12.5;
      chop.gain.value = 0.5;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 340; f.Q.value = 2.5;
      const g = ctx.createGain(); g.gain.value = 0;
      const amp = ctx.createGain(); amp.gain.value = 0.5;
      const panner = this._newPanner(40);
      lfo.connect(chop); chop.connect(amp.gain);
      o.connect(f); f.connect(amp); amp.connect(g);
      panner.connect(this.sfx);
      g.connect(position ? panner : this.sfx);
      o.onended = () => { o.disconnect(); f.disconnect(); amp.disconnect(); g.disconnect(); panner.disconnect(); };
      lfo.onended = () => { lfo.disconnect(); chop.disconnect(); };
      o.start(); lfo.start();
      this.rotor = { o, g, lfo, panner, positioned: !!position };
    }
    const r = this.rotor;
    if (position) positionAudio(r.panner, position, t);
    r.lfo.frequency.setTargetAtTime(12.5 + boost * 4, t, 0.2);
    r.g.gain.setTargetAtTime(0.34 * this._att(dist, 280), t, 0.12);
  }

  // ---- radio ----------------------------------------------------------------------------------------------
  toggleRadio() {
    this.radioOn = !this.radioOn;
    if (this.radioOn && this.engine) this._startRadioLoop();
    else this._stopRadioLoop();
    return this.radioOn ? STATIONS[this.station].name : null;
  }
  nextStation() {
    this.station = (this.station + 1) % STATIONS.length;
    this._step = 0;
    this.radioOn = true;
    if (this.engine) this._startRadioLoop();
    return STATIONS[this.station].name;
  }
  _startRadioLoop() {
    if (!this.ok || this._radioTimer) return;
    this._nextTime = this.ctx.currentTime + 0.1;
    this._radioTimer = setInterval(() => this._scheduleRadio(), 90);
  }
  _stopRadioLoop() {
    if (this._radioTimer) clearInterval(this._radioTimer);
    this._radioTimer = null;
  }
  _scheduleRadio() {
    if (!this.ok) return;
    const st = STATIONS[this.station];
    const step = 60 / st.bpm / 2; // 8th notes
    const overdue = this.ctx.currentTime - this._nextTime;
    if (overdue > step) {
      const skipped = Math.floor(overdue / step) + 1;
      this._nextTime += skipped * step;
      this._step += skipped;
    }
    while (this._nextTime < this.ctx.currentTime + 0.35) {
      const i = this._step;
      const bar = Math.floor(i / 8) % st.prog.length;
      const pos = i % 8;
      const root = st.root + st.prog[bar];
      const d = this._nextTime - this.ctx.currentTime;
      if (st.kick[pos]) this._tone(120, 0.18, { type: 'sine', gain: 0.5, f1: 38, dest: this.music, delay: d });
      if (st.snare && st.snare[pos]) this._noise(0.14, { type: 'bandpass', f0: 1800, q: 0.6, gain: 0.3, dest: this.music, delay: d });
      if (st.hat[pos]) this._noise(0.04, { type: 'highpass', f0: 7000, gain: 0.1, dest: this.music, delay: d });
      if (pos % 2 === 0 || st.wave === 'square') this._tone(NOTE(root - 12), step * 1.6, { type: st.wave === 'triangle' ? 'sine' : 'sawtooth', gain: 0.2, dest: this.music, delay: d });
      if (st.arp) {
        const n = st.scale[(i * 3) % st.scale.length];
        this._tone(NOTE(root + 12 + n), step * 0.8, { type: 'square', gain: 0.06, dest: this.music, delay: d });
      } else if (pos === 0) {
        for (const n of st.scale) this._tone(NOTE(root + n), step * 7, { type: 'triangle', gain: 0.07, attack: 0.15, dest: this.music, delay: d });
      }
      this._nextTime += step;
      this._step++;
    }
  }
}
