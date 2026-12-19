import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';
import { settings } from '../core/Settings.js';

/**
 * First-person cockpit dashboard, animated steering wheel, working gauges
 * (tachometer RPM, speed, gear, fuel, coolant temperature), rain-cleared
 * windshield droplets + wipers, and live rear-view mirror on High quality.
 */
export class CockpitRig {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group();
    this.root.name = 'CockpitRig';
    this.root.visible = false;
    this.vehicle = null;

    // 1. Dashboard & A-pillar framing
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.78, metalness: 0.08 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x262b34, roughness: 0.55, metalness: 0.25 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcbd3dc, roughness: 0.2, metalness: 0.85 });

    const dashTop = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.26, 0.52), dashMat);
    dashTop.position.set(0, 0.78, 0.58);
    const hoodBinnacle = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.15, 0.26), trimMat);
    hoodBinnacle.position.set(0.36, 0.93, 0.56);
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.64, 0.08), trimMat);
    pillarL.position.set(0.68, 1.15, 0.74);
    pillarL.rotation.set(-0.56, 0, 0.13);
    const pillarR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.64, 0.08), trimMat);
    pillarR.position.set(-0.68, 1.15, 0.74);
    pillarR.rotation.set(-0.56, 0, -0.13);
    const header = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.07, 0.12), trimMat);
    header.position.set(0, 1.40, 0.52);
    this.root.add(dashTop, hoodBinnacle, pillarL, pillarR, header);

    // 2. Live canvas instrument cluster (RPM, speed, gear, fuel, temp, warning lamps)
    this.dashCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (this.dashCanvas) {
      this.dashCanvas.width = 512;
      this.dashCanvas.height = 160;
      this.dashCtx = this.dashCanvas.getContext('2d');
      this.dashTex = new THREE.CanvasTexture(this.dashCanvas);
      this.dashTex.colorSpace = THREE.SRGBColorSpace;
      const clusterMat = new THREE.MeshBasicMaterial({ map: this.dashTex });
      this.clusterMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.13), clusterMat);
      this.clusterMesh.position.set(0.36, 0.92, 0.45);
      this.clusterMesh.rotation.set(-0.18, Math.PI, 0);
      this.root.add(this.clusterMesh);
    }

    // 3. Steering wheel assembly
    this.wheelPivot = new THREE.Group();
    this.wheelPivot.position.set(0.36, 0.85, 0.34);
    this.wheelPivot.rotation.set(-0.34, 0, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.021, 10, 24), dashMat);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.04, 12), trimMat);
    hub.rotation.x = Math.PI / 2;
    const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.026, 0.022), chromeMat);
    const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.15, 0.022), chromeMat);
    spokeV.position.set(0, -0.075, 0);
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.046, 0.046), new THREE.MeshBasicMaterial({ color: 0xffb703 }));
    topBand.position.set(0, 0.165, 0);
    this.wheelPivot.add(rim, hub, spokeH, spokeV, topBand);
    this.root.add(this.wheelPivot);

    // 4. Windshield rain droplets overlay + working 3D wipers clearing arcs!
    this.wiperPhase = 0;
    this.wiperAngle = 0;
    this.wiperL = this._makeWiper(0.48, 0.94, 0.78, dashMat);
    this.wiperR = this._makeWiper(-0.04, 0.94, 0.78, dashMat);
    this.root.add(this.wiperL, this.wiperR);

    this.rainCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.drops = [];
    if (this.rainCanvas) {
      this.rainCanvas.width = 512;
      this.rainCanvas.height = 256;
      this.rainCtx = this.rainCanvas.getContext('2d');
      this.rainTex = new THREE.CanvasTexture(this.rainCanvas);
      this.rainMat = new THREE.MeshBasicMaterial({
        map: this.rainTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.85,
      });
      this.windshieldOverlay = new THREE.Mesh(new THREE.PlaneGeometry(1.34, 0.62), this.rainMat);
      this.windshieldOverlay.position.set(0, 1.15, 0.71);
      this.windshieldOverlay.rotation.set(-0.62, Math.PI, 0);
      this.windshieldOverlay.renderOrder = 10;
      this.windshieldOverlay.visible = false;
      this.root.add(this.windshieldOverlay);
      for (let i = 0; i < 84; i++) {
        this.drops.push({
          x: Math.random() * 512,
          y: Math.random() * 256,
          r: 1.8 + Math.random() * 3.4,
          vy: 14 + Math.random() * 34,
          alpha: 0,
        });
      }
    }

    // 5. Rear-view mirror (live render target on High, reflective tint on Low/Medium)
    this.mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.085, 0.025), trimMat);
    this.mirrorFrame.position.set(0, 1.32, 0.56);
    this.root.add(this.mirrorFrame);

    this.mirrorRT = null;
    this.mirrorCam = new THREE.PerspectiveCamera(58, 256 / 80, 0.3, 140);
    this.mirrorStaticMat = new THREE.MeshStandardMaterial({ color: 0x3b4d5e, metalness: 0.9, roughness: 0.12 });
    this.mirrorLiveMat = null;
    this.mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.255, 0.068), this.mirrorStaticMat);
    this.mirrorGlass.position.set(0, 1.32, 0.546);
    this.mirrorGlass.rotation.y = Math.PI;
    this.root.add(this.mirrorGlass);

    this._dashAcc = 0;
    this._rainAcc = 0;
    this._mirrorAcc = 0;
    this._lastWiperX = 0;
    this._gaugeRpm = 0;
    this._gaugeSpd = 0;
    this._materials = [dashMat, trimMat, chromeMat, this.mirrorStaticMat, topBand.material];
  }

  _makeWiper(x, y, z, mat) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.set(-0.62, 0, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.018, 0.016), mat);
    arm.position.set(-0.24, 0, 0);
    g.add(arm);
    return g;
  }

  attach(vehicle) {
    if (this.vehicle === vehicle) return;
    this.detach();
    if (!vehicle || vehicle.typeId === 'motorcycle') return;
    this.vehicle = vehicle;
    vehicle.tilt.add(this.root);
    // Adapt rig offset to taller/shorter cabins (pickup, bus, sports, sedan)
    const id = vehicle.typeId;
    const yOff = id === 'bus' ? 0.85 : id === 'ambulance' || id === 'firetruck' || id === 'towtruck' || id === 'swat' ? 0.55
      : id === 'pickup' ? 0.24 : id === 'summit' ? 0.16 : id === 'sports' ? -0.14 : 0;
    const zOff = id === 'bus' ? 2.4 : id === 'ambulance' || id === 'firetruck' || id === 'towtruck' || id === 'swat' ? 1.1
      : id === 'pickup' ? 0.52 : 0;
    this.root.position.set(0, yOff, zOff);
  }

  detach() {
    this.root.removeFromParent();
    this.root.visible = false;
    this.vehicle = null;
  }

  setVisible(flag) {
    this.root.visible = !!flag && !!this.vehicle;
  }

  /** Computes world-space cockpit camera eye position & look target. */
  getEyePosition(outPos) {
    const v = this.vehicle;
    if (!v) return outPos;
    const id = v.typeId;
    const x = id === 'bus' ? 0.52 : 0.36;
    const y = (id === 'bus' ? 2.02 : id === 'ambulance' || id === 'firetruck' || id === 'towtruck' || id === 'swat' ? 1.72
      : id === 'pickup' ? 1.42 : id === 'summit' ? 1.34 : id === 'sports' ? 1.04 : 1.18) + (v.suspY || 0) * 0.45;
    const z = id === 'bus' ? 2.42 : id === 'ambulance' || id === 'firetruck' || id === 'towtruck' || id === 'swat' ? 1.14
      : id === 'pickup' ? 0.56 : 0.04;
    outPos.set(x, y, z);
    v.tilt.localToWorld(outPos);
    return outPos;
  }

  update(dt) {
    const v = this.vehicle;
    if (!v || !this.root.visible) return;
    const g = this.game;

    // 1. Steering wheel turn
    this.wheelPivot.rotation.z = -v.steerVis * 2.55;

    // 2. Wipers respond to rain / wet spray
    const rain = g.env?.rainF || 0;
    const storm = g.env?.stormF || 0;
    const wetSpray = (g.env?.wetF || 0) > 0.35 && Math.abs(v.speed) > 10 ? 0.22 : 0;
    const wiperNeed = Math.max(rain, wetSpray);
    if (wiperNeed > 0.08) {
      const rate = 2.6 + rain * 2.4 + storm * 2.6;
      this.wiperPhase += dt * rate;
      const sweep = (1 - Math.cos(this.wiperPhase)) * 0.5; // 0..1..0
      this.wiperAngle = sweep * 1.48;
    } else {
      this.wiperAngle = damp(this.wiperAngle, 0, 6, dt);
    }
    this.wiperL.rotation.z = -this.wiperAngle;
    this.wiperR.rotation.z = -this.wiperAngle;

    // 3. Dynamic instrument cluster canvas (30 Hz)
    this._dashAcc += dt;
    if (this.dashCtx && this._dashAcc >= 1 / 30) {
      this._dashAcc = 0;
      this._drawCluster(v, g);
    }

    // 4. Windshield rain droplets & wiper cleared arcs (24 Hz)
    if (this.rainCtx && this.windshieldOverlay) {
      const showRain = rain > 0.04 || wetSpray > 0.05;
      this.windshieldOverlay.visible = showRain;
      if (showRain) {
        this._rainAcc += dt;
        if (this._rainAcc >= 1 / 24) {
          this._drawRain(this._rainAcc, rain + wetSpray * 0.5, Math.abs(v.speed));
          this._rainAcc = 0;
        }
      }
    }

    // 5. Rear-view mirror (High quality WebGL only, 15 Hz)
    const wantLiveMirror = !!g.renderer && settings.get('quality') === 'high';
    if (wantLiveMirror) {
      if (!this.mirrorRT) {
        this.mirrorRT = new THREE.WebGLRenderTarget(256, 80, { depthBuffer: true, stencilBuffer: false });
        this.mirrorLiveMat = new THREE.MeshBasicMaterial({ map: this.mirrorRT.texture });
        this.mirrorGlass.material = this.mirrorLiveMat;
      }
      this._mirrorAcc += dt;
      if (this._mirrorAcc >= 1 / 15) {
        this._mirrorAcc = 0;
        const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
        const gy = g.layout.groundY(v.x, v.z);
        this.mirrorCam.position.set(v.x - sy * 0.4, gy + 1.38, v.z - cy * 0.4);
        this.mirrorCam.lookAt(v.x - sy * 36, gy + 1.15, v.z - cy * 36);
        const prevTarget = g.renderer.getRenderTarget();
        this.root.visible = false;
        g.renderer.setRenderTarget(this.mirrorRT);
        g.renderer.render(g.scene, this.mirrorCam);
        g.renderer.setRenderTarget(prevTarget);
        this.root.visible = true;
      }
    } else if (this.mirrorGlass.material !== this.mirrorStaticMat) {
      this.mirrorGlass.material = this.mirrorStaticMat;
      if (this.mirrorRT) {
        this.mirrorRT.dispose();
        this.mirrorLiveMat?.dispose();
        this.mirrorRT = null;
        this.mirrorLiveMat = null;
      }
    }
  }

  _drawCluster(v, g) {
    const ctx = this.dashCtx;
    const W = 512, H = 160;
    ctx.fillStyle = '#090c12';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    // Smooth dial values
    this._gaugeRpm += ((v.rpmNorm || 0) - this._gaugeRpm) * 0.35;
    const maxKmh = Math.ceil((v.type.maxSpeed * 3.6 * 1.1) / 20) * 20;
    this._gaugeSpd += (clamp(v.speedKmh / maxKmh, 0, 1) - this._gaugeSpd) * 0.3;

    const drawDial = (cx, cy, r, frac, label, valueText, accent, redFrom = 0.85) => {
      const start = Math.PI * 0.78, sweep = Math.PI * 1.44;
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, start + sweep);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 10;
      ctx.stroke();

      // Redline arc
      if (redFrom < 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, start + sweep * redFrom, start + sweep);
        ctx.strokeStyle = 'rgba(230,57,70,0.45)';
        ctx.lineWidth = 10;
        ctx.stroke();
      }

      // Active arc
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, start + sweep * clamp(frac, 0, 1));
      ctx.strokeStyle = frac >= redFrom ? '#ff4d5a' : accent;
      ctx.lineWidth = 10;
      ctx.stroke();

      // Needle
      const ang = start + sweep * clamp(frac, 0, 1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * (r - 10), cy + Math.sin(ang) * (r - 10));
      ctx.strokeStyle = '#ff6b4a';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#edf2f7';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(valueText, cx, cy + 12);
      ctx.fillStyle = '#8fa3b8';
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.fillText(label, cx, cy + 32);
    };

    // Left dial: Tachometer (RPM)
    drawDial(108, 86, 56, this._gaugeRpm, 'RPM x1000', ((v.rpm || 800) / 1000).toFixed(1), '#4fd1ff', 0.85);
    // Right dial: Speedometer
    drawDial(404, 86, 56, this._gaugeSpd, 'KM/H', String(Math.round(v.speedKmh)), '#ffb703', 0.92);

    // Center telemetry panel: Gear, Fuel, Engine Temp, Warning Lamps
    ctx.fillStyle = '#121822';
    ctx.fillRect(194, 16, 124, 128);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeRect(194, 16, 124, 128);

    const gear = Math.round(v.speedKmh) === 0 && !v.controls.throttle && v.gear !== 'R' ? 'N' : String(v.gear);
    ctx.fillStyle = '#ffb703';
    ctx.font = '700 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(gear, 256, 66);

    // Fuel bar
    const fuel = clamp(v.fuelPct ?? 1, 0, 1);
    ctx.fillStyle = '#9aa8b8';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('FUEL', 204, 92);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(242, 83, 66, 9);
    ctx.fillStyle = fuel < 0.16 ? '#ff4d5a' : '#ffd166';
    ctx.fillRect(242, 83, 66 * fuel, 9);

    // Engine temp bar
    const tempNorm = clamp(((v.engineTemp ?? 85) - 40) / 85, 0, 1);
    ctx.fillStyle = '#9aa8b8';
    ctx.fillText('TEMP', 204, 114);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(242, 105, 66, 9);
    ctx.fillStyle = v.overheating ? '#ff4d5a' : '#5ad694';
    ctx.fillRect(242, 105, 66 * tempNorm, 9);

    // Indicator dots (Lights, Overheat, Low Fuel)
    ctx.fillStyle = v.lightsOn ? '#5ce1ff' : 'rgba(255,255,255,0.15)';
    ctx.fillRect(208, 126, 22, 8);
    ctx.fillStyle = fuel < 0.16 ? '#ffb703' : 'rgba(255,255,255,0.12)';
    ctx.fillRect(244, 126, 22, 8);
    ctx.fillStyle = v.overheating || v.healthPct < 0.35 ? '#ff4d5a' : 'rgba(255,255,255,0.12)';
    ctx.fillRect(280, 126, 22, 8);

    this.dashTex.needsUpdate = true;
  }

  _drawRain(dt, intensity, speed) {
    const ctx = this.rainCtx;
    const W = 512, H = 256;
    ctx.clearRect(0, 0, W, H);

    // Two wiper blade pivot centers in canvas coordinates (bottom edge)
    const pivots = [[150, 250], [360, 250]];
    const bladeAng = Math.PI * 0.92 - this.wiperAngle * 0.85; // sweeps from left to right across the arc

    for (const d of this.drops) {
      d.alpha = Math.min(0.85, d.alpha + dt * intensity * (0.8 + Math.random() * 1.4));
      // Droplets streak upward slightly at high speed, or slide down when stopped
      const slide = speed > 10 ? -speed * 1.4 : d.vy * 0.35;
      d.y += slide * dt;
      if (d.y < 0) { d.y = H - 2; d.x = Math.random() * W; }
      if (d.y > H) { d.y = 2; d.x = Math.random() * W; }

      // Clear droplets inside the swept wiper blade arcs!
      for (const [px, py] of pivots) {
        const dx = d.x - px, dy = py - d.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 34 && dist < 215) {
          const ang = Math.atan2(dy, dx);
          if (Math.abs(ang - bladeAng) < 0.19) {
            d.alpha = 0.02;
          }
        }
      }

      if (d.alpha > 0.04) {
        ctx.fillStyle = `rgba(215, 236, 255, ${(d.alpha * 0.65).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r, d.r * (1.2 + clamp(speed / 28, 0, 1.4)), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.rainTex.needsUpdate = true;
  }

  dispose() {
    this.detach();
    this.dashTex?.dispose();
    this.rainTex?.dispose();
    this.rainMat?.dispose();
    this.mirrorRT?.dispose();
    this.mirrorLiveMat?.dispose();
    for (const m of this._materials) m.dispose();
  }
}
