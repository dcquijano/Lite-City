import { settings } from '../core/Settings.js';
import { clamp } from '../utils/math.js';

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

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
    this.siren = null;
    settings.on('change', (k) => {
      if (['master', 'sfx', 'music', 'ambient'].includes(k)) this._applyVolumes();
    });
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.sfx = ctx.createGain();
    this.music = ctx.createGain();
    this.amb = ctx.createGain();
    this.comp = ctx.createDynamicsCompressor();
    this.sfx.connect(this.master);
    this.music.connect(this.master);
    this.amb.connect(this.master);
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);
    this._applyVolumes();
    // shared noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    // looping ambience: rain + city rumble
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    const rn = ctx.createBufferSource();
    rn.buffer = buf; rn.loop = true;
    const rf = ctx.createBiquadFilter();
    rf.type = 'bandpass'; rf.frequency.value = 4200; rf.Q.value = 0.6;
    rn.connect(rf); rf.connect(this.rainGain); this.rainGain.connect(this.amb);
    rn.start();
    this.cityGain = ctx.createGain();
    this.cityGain.gain.value = 0.12;
    const cn = ctx.createBufferSource();
    cn.buffer = buf; cn.loop = true; cn.playbackRate.value = 0.5;
    const cf = ctx.createBiquadFilter();
    cf.type = 'lowpass'; cf.frequency.value = 220;
    cn.connect(cf); cf.connect(this.cityGain); this.cityGain.connect(this.amb);
    cn.start();
    this.trafficGain = ctx.createGain();
    this.trafficGain.gain.value = 0;
    const tn = ctx.createBufferSource();
    tn.buffer = buf; tn.loop = true; tn.playbackRate.value = 0.8;
    const tf = ctx.createBiquadFilter();
    tf.type = 'lowpass'; tf.frequency.value = 480;
    tn.connect(tf); tf.connect(this.trafficGain); this.trafficGain.connect(this.amb);
    tn.start();
  }

  _applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.get('master'), t, 0.05);
    this.sfx.gain.setTargetAtTime(settings.get('sfx'), t, 0.05);
    this.music.gain.setTargetAtTime(settings.get('music') * 0.7, t, 0.05);
    this.amb.gain.setTargetAtTime(settings.get('ambient'), t, 0.05);
  }

  get ok() {
    return !!this.ctx && this.ctx.state === 'running';
  }
  get stationCount() { return STATIONS.length; }
  get stationName() { return STATIONS[this.station].name; }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  // ---- primitives -------------------------------------------------------------------------
  _noise(dur, { type = 'lowpass', f0 = 1000, f1 = null, q = 1, gain = 0.3, attack = 0.002, dest = null, delay = 0 } = {}) {
    if (!this.ok) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(f0, t); f.Q.value = q;
    if (f1 != null) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest || this.sfx);
    src.start(t, Math.random() * Math.max(0, 1.9 - dur), dur + 0.05);
  }

  _tone(freq, dur, { type = 'sine', gain = 0.2, f1 = null, attack = 0.005, dest = null, delay = 0 } = {}) {
    if (!this.ok) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (f1 != null) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  _att(dist, max = 140) {
    return Math.pow(clamp(1 - dist / max, 0, 1), 1.6);
  }

  // ---- UI -----------------------------------------------------------------------------------
  click() { this._tone(740, 0.06, { type: 'triangle', gain: 0.12 }); }
  hover() { this._tone(520, 0.03, { type: 'sine', gain: 0.04 }); }
  error() { this._tone(160, 0.2, { type: 'sawtooth', gain: 0.12, f1: 110 }); }
  cash() {
    this._tone(988, 0.1, { type: 'square', gain: 0.07 });
    this._tone(1319, 0.22, { type: 'square', gain: 0.07, delay: 0.08 });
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
  footstep(v = 1, surface = 'concrete') {
    if (surface === 'water') {
      this._noise(0.11, { type: 'bandpass', f0: 1400 + Math.random() * 500, f1: 600, q: 0.7, gain: 0.08 * v });
    } else if (surface === 'grass') {
      this._noise(0.075, { type: 'bandpass', f0: 520 + Math.random() * 180, q: 0.6, gain: 0.032 * v });
    } else if (surface === 'sand') {
      this._noise(0.09, { type: 'bandpass', f0: 1650 + Math.random() * 350, q: 0.5, gain: 0.04 * v });
    } else if (surface === 'wood') {
      this._tone(135 + Math.random() * 25, 0.055, { type: 'triangle', gain: 0.045 * v, f1: 75 });
      this._noise(0.045, { type: 'bandpass', f0: 750 + Math.random() * 200, q: 1.0, gain: 0.025 * v });
    } else {
      // concrete / asphalt
      this._noise(0.05, { type: 'bandpass', f0: 950 + Math.random() * 320, q: 0.9, gain: 0.038 * v });
    }
  }
  jump() { this._noise(0.08, { type: 'bandpass', f0: 700, q: 0.6, gain: 0.04 }); }
  hurt() {
    this._tone(210, 0.14, { type: 'sawtooth', gain: 0.1, f1: 130 });
  }
  thud() {
    this._tone(90, 0.18, { type: 'sine', gain: 0.4, f1: 40 });
    this._noise(0.1, { type: 'lowpass', f0: 500, gain: 0.2 });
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
  gunshot(kind = 'pistol', dist = 0) {
    const a = this._att(dist, 160);
    if (a <= 0.01) return;
    if (kind === 'shotgun') {
      this._noise(0.35, { type: 'lowpass', f0: 4500, f1: 200, gain: 0.8 * a });
      this._tone(95, 0.25, { type: 'sine', gain: 0.6 * a, f1: 35 });
    } else if (kind === 'smg') {
      this._noise(0.12, { type: 'bandpass', f0: 3200, f1: 800, q: 0.7, gain: 0.45 * a });
      this._tone(150, 0.08, { type: 'sine', gain: 0.3 * a, f1: 60 });
    } else {
      this._noise(0.2, { type: 'bandpass', f0: 2800, f1: 500, q: 0.7, gain: 0.55 * a });
      this._tone(130, 0.12, { type: 'sine', gain: 0.4 * a, f1: 50 });
    }
  }
  explosion(dist = 0) {
    const a = this._att(dist, 260);
    if (a <= 0.01) return;
    this._noise(1.4, { type: 'lowpass', f0: 2200, f1: 60, gain: 1.0 * a, attack: 0.01 });
    this._tone(70, 1.0, { type: 'sine', gain: 0.8 * a, f1: 25 });
  }
  crash(k = 0.5, dist = 0) {
    const a = this._att(dist, 120) * (0.4 + k);
    if (a <= 0.01) return;
    this._noise(0.25 + k * 0.3, { type: 'lowpass', f0: 1800, f1: 120, gain: 0.7 * a });
    this._tone(80, 0.2, { type: 'sine', gain: 0.5 * a, f1: 40 });
    if (k > 0.35) this._noise(0.3, { type: 'bandpass', f0: 5200, q: 3, gain: 0.15 * a, delay: 0.03 });
  }
  hitMarker() { this._tone(1500, 0.05, { type: 'square', gain: 0.05 }); }

  // ---- engine ------------------------------------------------------------------------------------
  startEngine(factor = 1) {
    if (!this.ok) return;
    this.stopEngine(true);
    const ctx = this.ctx;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square';
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const g2 = ctx.createGain();
    g2.gain.value = 0.5;
    o1.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.sfx);
    o1.start(); o2.start();
    g.gain.setTargetAtTime(0.1, ctx.currentTime, 0.2);
    this.engine = { o1, o2, f, g, factor };
    // radio comes on with the engine
    if (this.radioOn) this._startRadioLoop();
  }
  updateEngine(speedFrac, throttle, handbrake) {
    const e = this.engine;
    if (!e || !this.ok) return;
    const t = this.ctx.currentTime;
    const gearsF = Math.min(speedFrac, 1) * 5;
    const gear = Math.min(4, Math.floor(gearsF));
    const rpm = gearsF - gear;
    const base = (38 + rpm * 62 + gear * 8) * e.factor + (throttle ? 10 : 0);
    e.o1.frequency.setTargetAtTime(base, t, 0.05);
    e.o2.frequency.setTargetAtTime(base * 0.5, t, 0.05);
    e.f.frequency.setTargetAtTime(300 + throttle * 900 + rpm * 500, t, 0.08);
    e.g.gain.setTargetAtTime(0.06 + throttle * 0.07 + speedFrac * 0.03, t, 0.08);
    void handbrake;
  }
  stopEngine(silent = false) {
    const e = this.engine;
    if (!e) return;
    const t = this.ctx.currentTime;
    e.g.gain.setTargetAtTime(0.0001, t, 0.08);
    e.o1.stop(t + 0.4); e.o2.stop(t + 0.4);
    this.engine = null;
    if (!silent) this._stopRadioLoop();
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
  honkAt(dist, mul = 1) {
    const a = this._att(dist, 80);
    if (a < 0.02) return;
    this._tone(370 * mul, 0.35, { type: 'square', gain: 0.08 * a });
    this._tone(466 * mul, 0.35, { type: 'square', gain: 0.08 * a });
  }

  // ---- ambience ---------------------------------------------------------------------------------------
  /** Called every frame with environment state. */
  updateAmbient(dt, { rain, storm = 0, night, trafficNear, speed, wanted = 0 }) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(rain * (0.2 + storm * 0.14), t, 0.5);
    this.trafficGain.gain.setTargetAtTime(clamp(trafficNear, 0, 1) * 0.18, t, 0.3);
    this.cityGain.gain.setTargetAtTime(0.09 + 0.06 * (1 - night), t, 1);
    this.ambT -= dt;
    if (this.ambT <= 0) {
      this.ambT = 0.8 + Math.random() * 2.8;
      if (rain < 0.3) {
        if (night < 0.5) {
          // birdsong / waterfront gulls
          const f = 2200 + Math.random() * 1800;
          for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
            this._tone(f, 0.08, { type: 'sine', gain: 0.025, f1: f * (0.8 + Math.random() * 0.6), delay: i * 0.11, dest: this.amb });
          }
        } else {
          for (let i = 0; i < 4; i++) this._tone(4300, 0.05, { type: 'sine', gain: 0.012, delay: i * 0.09, dest: this.amb });
          // Occasional distant ambient city siren across town at night (when not actively chased)
          if (wanted === 0 && Math.random() < 0.16) this.distantSiren();
        }
      }
    }
    void speed;
  }

  /** Synthesized distant rolling thunder delayed after lightning. */
  thunder(dist = 400) {
    if (!this.ok) return;
    const att = clamp(1 - dist / 1200, 0.22, 1);
    // Sharp initial crack (stronger when close)
    if (att > 0.55) {
      this._noise(0.32, { type: 'bandpass', f0: 520, f1: 120, q: 0.7, gain: 0.34 * att, dest: this.amb });
    }
    // Deep rolling sub-bass rumble layers
    this._noise(2.4, { type: 'lowpass', f0: 145, f1: 52, gain: 0.42 * att, dest: this.amb });
    this._noise(1.8, { type: 'lowpass', f0: 180, f1: 60, gain: 0.28 * att, delay: 0.55, dest: this.amb });
    this._tone(58, 1.4, { type: 'sine', f1: 34, gain: 0.18 * att, dest: this.amb });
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
    o.start(t); o.stop(t + 3.8);
  }

  /** dist < 0 => no siren. */
  updateSiren(dist) {
    if (!this.ok) return;
    const ctx = this.ctx;
    if (dist < 0 || dist > 220) {
      if (this.siren) {
        this.siren.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2);
        const s = this.siren;
        s.o.stop(ctx.currentTime + 0.8);
        this.siren = null;
      }
      return;
    }
    if (!this.siren) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      o.connect(f); f.connect(g); g.connect(this.sfx);
      o.start();
      this.siren = { o, g };
    }
    const t = ctx.currentTime;
    const wail = 780 + 420 * (0.5 + 0.5 * Math.sin(t * 5.2));
    this.siren.o.frequency.setTargetAtTime(wail, t, 0.03);
    this.siren.g.gain.setTargetAtTime(0.05 * this._att(dist, 220), t, 0.1);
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
