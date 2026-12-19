import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { settings } from '../core/Settings.js';

const SEDAN_URL = 'assets/models/coastal-sedan.glb';

let loadPromise = null;
let templateScene = null;
let failed = false;

/**
 * Asynchronously loads and caches the original coastal sports sedan GLB.
 * Returns null gracefully if running in Node tests or if loading fails,
 * ensuring the procedural Coachwork fallback always works.
 */
export function loadSedanTemplate() {
  if (templateScene) return Promise.resolve(templateScene);
  if (failed || typeof window === 'undefined' || typeof fetch === 'undefined') return Promise.resolve(null);
  if (!loadPromise) {
    const loader = new GLTFLoader();
    loadPromise = loader.loadAsync(SEDAN_URL)
      .then((gltf) => {
        templateScene = gltf.scene;
        return templateScene;
      })
      .catch((err) => {
        failed = true;
        console.warn('Coastal sedan GLB unavailable, keeping fallback model:', err?.message || err);
        return null;
      });
  }
  return loadPromise;
}

export function isSedanTemplateReady() {
  return !!templateScene;
}

/**
 * Creates a cloned, repaintable instance of the coastal sedan GLB with
 * named moving parts (doors, hood, trunk, steering wheel, wipers, lights, wheels).
 */
export function createSedanInstance(colorHex = 0xc0392b, assets = null, highQuality = false) {
  if (!templateScene) return null;
  const root = templateScene.clone(true);
  root.name = 'CoastalSedanInstance';

  // Build dedicated repaintable body paint material + light materials
  const bodyMat = highQuality
    ? new THREE.MeshPhysicalMaterial({
        color: colorHex,
        metalness: 0.35,
        roughness: 0.24,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
      })
    : new THREE.MeshStandardMaterial({
        color: colorHex,
        metalness: 0.32,
        roughness: 0.3,
      });

  const headOn = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  const headOff = new THREE.MeshBasicMaterial({ color: 0xd4e8f7 });
  const tailDim = new THREE.MeshBasicMaterial({ color: 0x991616 });
  const tailBrake = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2424).multiplyScalar(2.4) });
  const tailOff = new THREE.MeshBasicMaterial({ color: 0xad1729 });
  const revOn = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
  const indOn = new THREE.MeshBasicMaterial({ color: 0xffa818 });
  const glassNormal = assets?.mat?.carGlass || new THREE.MeshStandardMaterial({
    color: 0x1e3342, roughness: 0.08, metalness: 0.12, transparent: true, opacity: 0.44,
  });
  const glassCracked = assets?.mat?.carGlassCracked || glassNormal;

  const paintMeshes = [];
  const glassMeshes = [];
  const headMeshes = [];
  const brakeMeshes = [];
  const revMeshes = [];
  const indLMeshes = [];
  const indRMeshes = [];
  const parts = {
    doorFL: null, doorFR: null, doorRL: null, doorRR: null,
    hood: null, trunk: null, steeringWheel: null,
    wiperL: null, wiperR: null,
    wheels: { fl: null, fr: null, rl: null, rr: null },
  };

  root.traverse((obj) => {
    if (obj.name === 'Door_FL') parts.doorFL = obj;
    else if (obj.name === 'Door_FR') parts.doorFR = obj;
    else if (obj.name === 'Door_RL') parts.doorRL = obj;
    else if (obj.name === 'Door_RR') parts.doorRR = obj;
    else if (obj.name === 'Hood') parts.hood = obj;
    else if (obj.name === 'Trunk') parts.trunk = obj;
    else if (obj.name === 'SteeringWheel') parts.steeringWheel = obj;
    else if (obj.name === 'Wiper_L') parts.wiperL = obj;
    else if (obj.name === 'Wiper_R') parts.wiperR = obj;
    else if (obj.name === 'Wheel_FL') parts.wheels.fl = obj;
    else if (obj.name === 'Wheel_FR') parts.wheels.fr = obj;
    else if (obj.name === 'Wheel_RL') parts.wheels.rl = obj;
    else if (obj.name === 'Wheel_RR') parts.wheels.rr = obj;

    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const matName = obj.material?.name || '';
    if (matName === 'Body_Paint') {
      obj.material = bodyMat;
      paintMeshes.push(obj);
    } else if (matName === 'Cabin_Glass') {
      obj.material = glassNormal;
      glassMeshes.push(obj);
    } else if (matName === 'Headlight_Lens') {
      obj.material = headOff;
      headMeshes.push(obj);
    } else if (matName === 'BrakeLight_Lens') {
      obj.material = tailOff;
      brakeMeshes.push(obj);
    } else if (matName === 'Reverse_Lens') {
      obj.material = revOn;
      obj.visible = false;
      revMeshes.push(obj);
    } else if (matName === 'Indicator_Lens') {
      obj.material = indOn;
      obj.visible = false;
      if (obj.name.endsWith('L')) indLMeshes.push(obj);
      else indRMeshes.push(obj);
    }
  });

  // Hide GLB built-in wheels inside tilt because Vehicle.js mounts independently-suspended wheels on group
  for (const w of Object.values(parts.wheels)) {
    if (w) w.visible = false;
  }

  let baseColor = new THREE.Color(colorHex);
  const inst = {
    root,
    bodyMat,
    parts,
    paintMeshes,
    glassMeshes,
    setPaint(hex) {
      baseColor.setHex(hex);
      bodyMat.color.copy(baseColor);
    },
    setDamageTint(healthPct, wrecked) {
      if (wrecked) {
        bodyMat.color.setRGB(0.12, 0.11, 0.10);
      } else {
        const k = 0.52 + 0.48 * healthPct;
        bodyMat.color.setRGB(baseColor.r * k, baseColor.g * k * 0.98, baseColor.b * k * 0.96);
      }
      const cracked = wrecked || healthPct < 0.58;
      for (const gm of glassMeshes) gm.material = cracked ? glassCracked : glassNormal;
    },
    setLights({ lit, braking, reverse, indL, indR, brokenHeadL = false, brokenHeadR = false, brokenTailL = false, brokenTailR = false }) {
      for (const hm of headMeshes) {
        const broken = (hm.name.endsWith('_L') && brokenHeadL) || (hm.name.endsWith('_R') && brokenHeadR);
        hm.material = lit && !broken ? headOn : headOff;
      }
      for (const bm of brakeMeshes) {
        const broken = (bm.name.endsWith('_L') && brokenTailL) || (bm.name.endsWith('_R') && brokenTailR);
        bm.material = broken ? tailOff : braking ? tailBrake : lit ? tailDim : tailOff;
      }
      for (const rm of revMeshes) rm.visible = !!reverse;
      for (const il of indLMeshes) il.visible = !!indL;
      for (const ir of indRMeshes) ir.visible = !!indR;
    },
    applyQuality(game) {
      const high = settings.get('quality') === 'high';
      if (!!bodyMat.isMeshPhysicalMaterial === high) return;
      // Update roughness/clearcoat cleanly without rebuilding the entire clone
      if (bodyMat.clearcoat != null) bodyMat.clearcoat = high ? 0.85 : 0;
      bodyMat.roughness = high ? 0.24 : 0.34;
      bodyMat.needsUpdate = true;
      game?.shadowRig?.registerMaterial?.(bodyMat);
    },
    dispose(game) {
      game?.shadowRig?.unregisterMaterial?.(bodyMat);
      bodyMat.dispose();
      headOn.dispose(); headOff.dispose();
      tailDim.dispose(); tailBrake.dispose(); tailOff.dispose();
      revOn.dispose(); indOn.dispose();
      root.removeFromParent();
    },
  };
  return inst;
}
