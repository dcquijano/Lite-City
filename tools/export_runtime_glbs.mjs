/**
 * Builds and exports optimized binary glTF (.glb) runtime models using Three.js GLTFExporter.
 * Keeps exact dimensions, named moving parts and pivots aligned with the Blender scripts in tools/.
 *
 * Run: node tools/export_runtime_glbs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// Minimal FileReader polyfill for Node binary GLB export in GLTFExporter
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = 'data:application/octet-stream;base64,' + Buffer.from(buf).toString('base64');
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
  };
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'public', 'assets', 'models');
fs.mkdirSync(OUT_DIR, { recursive: true });

function box(name, w, h, d, x, y, z, mat, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.name = name;
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

function cyl(name, rt, rb, h, segs, x, y, z, mat, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  m.name = name;
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

/**
 * 1. Coastal Sports Sedan — matches VEHICLE_TYPES.sedan (1.84m x 4.55m, wheels r=0.34, x=+-0.84, zf=1.42, zr=-1.40)
 */
function buildCoastalSedan() {
  const root = new THREE.Group();
  root.name = 'CoastalSedan';

  const matPaint = new THREE.MeshStandardMaterial({ name: 'Body_Paint', color: 0xffffff, metalness: 0.38, roughness: 0.24 });
  const matTrim = new THREE.MeshStandardMaterial({ name: 'Body_Trim', color: 0x191d24, metalness: 0.22, roughness: 0.62 });
  const matChrome = new THREE.MeshStandardMaterial({ name: 'Body_Chrome', color: 0xd0d6de, metalness: 0.88, roughness: 0.18 });
  const matGlass = new THREE.MeshStandardMaterial({ name: 'Cabin_Glass', color: 0x1e3342, metalness: 0.12, roughness: 0.08, transparent: true, opacity: 0.44 });
  const matUpholstery = new THREE.MeshStandardMaterial({ name: 'Cabin_Upholstery', color: 0x2a2725, metalness: 0.0, roughness: 0.84 });
  const matDash = new THREE.MeshStandardMaterial({ name: 'Cabin_Dash', color: 0x1b1e23, metalness: 0.08, roughness: 0.72 });
  const matRubber = new THREE.MeshStandardMaterial({ name: 'Tire_Rubber', color: 0x15171b, metalness: 0.0, roughness: 0.9 });
  const matRim = new THREE.MeshStandardMaterial({ name: 'Alloy_Rim', color: 0xc8d0da, metalness: 0.86, roughness: 0.2 });
  const matCaliper = new THREE.MeshStandardMaterial({ name: 'Brake_Caliper', color: 0xc0392b, metalness: 0.4, roughness: 0.4 });
  const matHead = new THREE.MeshStandardMaterial({ name: 'Headlight_Lens', color: 0xfff6dc, emissive: 0x332f22, roughness: 0.15 });
  const matBrake = new THREE.MeshStandardMaterial({ name: 'BrakeLight_Lens', color: 0xcc1818, emissive: 0x220404, roughness: 0.2 });
  const matRev = new THREE.MeshStandardMaterial({ name: 'Reverse_Lens', color: 0xeaf4ff, roughness: 0.2 });
  const matInd = new THREE.MeshStandardMaterial({ name: 'Indicator_Lens', color: 0xffa818, roughness: 0.2 });

  // Sculpted lower body tub + fenders + rockers + greenhouse pillars + roof
  const body = new THREE.Group();
  body.name = 'Body_Shell';
  body.add(
    box('Chassis_Lower', 1.80, 0.34, 4.44, 0, 0.42, 0.0, matPaint),
    box('Front_Fender_L', 0.22, 0.36, 1.38, 0.80, 0.70, 1.54, matPaint),
    box('Front_Fender_R', 0.22, 0.36, 1.38, -0.80, 0.70, 1.54, matPaint),
    box('Rear_Quarter_L', 0.24, 0.40, 1.34, 0.79, 0.73, -1.52, matPaint),
    box('Rear_Quarter_R', 0.24, 0.40, 1.34, -0.79, 0.73, -1.52, matPaint),
    box('Roof_Panel', 1.36, 0.07, 1.62, 0, 1.37, -0.14, matPaint),
    // Pillars (A, B, C)
    box('Pillar_AL', 0.07, 0.56, 0.08, 0.67, 1.13, 0.72, matPaint, -0.58, 0, 0.14),
    box('Pillar_AR', 0.07, 0.56, 0.08, -0.67, 1.13, 0.72, matPaint, -0.58, 0, -0.14),
    box('Pillar_BL', 0.06, 0.50, 0.09, 0.69, 1.13, -0.16, matTrim, 0, 0, 0.12),
    box('Pillar_BR', 0.06, 0.50, 0.09, -0.69, 1.13, -0.16, matTrim, 0, 0, -0.12),
    box('Pillar_CL', 0.08, 0.56, 0.14, 0.67, 1.13, -1.04, matPaint, 0.56, 0, 0.14),
    box('Pillar_CR', 0.08, 0.56, 0.14, -0.67, 1.13, -1.04, matPaint, 0.56, 0, -0.14),
    // Bumpers, grille, diffuser, exhausts
    box('Front_Bumper', 1.84, 0.28, 0.22, 0, 0.36, 2.20, matPaint),
    box('Front_Splitter', 1.82, 0.06, 0.24, 0, 0.22, 2.24, matTrim),
    box('Front_Grille', 1.06, 0.22, 0.08, 0, 0.56, 2.26, matTrim),
    box('Grille_Bar', 1.08, 0.035, 0.09, 0, 0.60, 2.27, matChrome),
    box('Rear_Bumper', 1.84, 0.30, 0.22, 0, 0.38, -2.19, matPaint),
    box('Rear_Diffuser', 1.56, 0.14, 0.16, 0, 0.25, -2.23, matTrim),
    cyl('Exhaust_L', 0.048, 0.048, 0.22, 10, 0.52, 0.27, -2.26, matChrome, Math.PI / 2, 0, 0),
    cyl('Exhaust_R', 0.048, 0.048, 0.22, 10, -0.52, 0.27, -2.26, matChrome, Math.PI / 2, 0, 0),
    // Side rockers
    box('Rocker_L', 0.08, 0.14, 2.04, 0.89, 0.26, 0.0, matTrim),
    box('Rocker_R', 0.08, 0.14, 2.04, -0.89, 0.26, 0.0, matTrim),
  );
  root.add(body);

  // Cabin glass (windshield, rear window, quarter glass)
  const glass = new THREE.Group();
  glass.name = 'Cabin_Glass_Group';
  glass.add(
    box('Windshield', 1.38, 0.66, 0.04, 0, 1.13, 0.72, matGlass, -0.68, 0, 0),
    box('Rear_Glass', 1.36, 0.64, 0.04, 0, 1.14, -1.06, matGlass, 0.66, 0, 0),
  );
  root.add(glass);

  // Simple detailed cabin interior (floor, seats, console, dashboard, headrest)
  const cabin = new THREE.Group();
  cabin.name = 'Cabin_Interior';
  cabin.add(
    box('Cabin_Floor', 1.48, 0.06, 2.1, 0, 0.32, -0.05, matDash),
    box('Center_Console', 0.28, 0.34, 1.42, 0, 0.52, 0.06, matDash),
    box('Dashboard', 1.48, 0.28, 0.48, 0, 0.80, 0.56, matDash),
    box('Instrument_Hood', 0.44, 0.14, 0.22, 0.38, 0.94, 0.54, matDash),
    box('Seat_FL_Base', 0.48, 0.14, 0.50, 0.38, 0.46, -0.04, matUpholstery),
    box('Seat_FL_Back', 0.46, 0.56, 0.12, 0.38, 0.78, -0.26, matUpholstery, -0.18, 0, 0),
    box('Seat_FL_Head', 0.22, 0.16, 0.10, 0.38, 1.12, -0.32, matUpholstery),
    box('Seat_FR_Base', 0.48, 0.14, 0.50, -0.38, 0.46, -0.04, matUpholstery),
    box('Seat_FR_Back', 0.46, 0.56, 0.12, -0.38, 0.78, -0.26, matUpholstery, -0.18, 0, 0),
    box('Seat_FR_Head', 0.22, 0.16, 0.10, -0.38, 1.12, -0.32, matUpholstery),
    box('Seat_Rear_Base', 1.38, 0.16, 0.50, 0, 0.48, -0.78, matUpholstery),
    box('Seat_Rear_Back', 1.36, 0.52, 0.14, 0, 0.78, -1.02, matUpholstery, -0.16, 0, 0),
  );
  root.add(cabin);

  // Named hinged doors with pivots at the front hinge edge so rotation.y swings outward cleanly
  const makeDoor = (name, side, hingeZ, len, front) => {
    const piv = new THREE.Group();
    piv.name = name;
    piv.position.set(side * 0.88, 0.62, hingeZ);
    const panel = box(name + '_Panel', 0.08, 0.52, len, 0, 0, -len / 2, matPaint);
    const trim = box(name + '_Inner', 0.04, 0.44, len - 0.08, -side * 0.04, 0, -len / 2, matUpholstery);
    const handle = box(name + '_Handle', 0.04, 0.04, 0.14, side * 0.05, 0.14, -len * 0.78, matChrome);
    const win = box(name + '_Glass', 0.03, 0.40, len - 0.12, -side * 0.06, 0.44, -len / 2, matGlass, 0, 0, side * 0.22);
    piv.add(panel, trim, handle, win);
    if (front) {
      const mirror = box(name + '_Mirror', 0.16, 0.09, 0.10, side * 0.11, 0.30, -0.18, matPaint);
      piv.add(mirror);
    }
    return piv;
  };
  root.add(
    makeDoor('Door_FL', 1, 0.76, 1.02, true),
    makeDoor('Door_FR', -1, 0.76, 1.02, true),
    makeDoor('Door_RL', 1, -0.28, 0.90, false),
    makeDoor('Door_RR', -1, -0.28, 0.90, false),
  );

  // Hood (hinged at rear cowl)
  const hood = new THREE.Group();
  hood.name = 'Hood';
  hood.position.set(0, 0.89, 0.86);
  hood.add(box('Hood_Panel', 1.46, 0.07, 1.32, 0, -0.04, 0.64, matPaint, 0.08, 0, 0));
  root.add(hood);

  // Trunk (hinged at rear glass base)
  const trunk = new THREE.Group();
  trunk.name = 'Trunk';
  trunk.position.set(0, 0.94, -1.42);
  trunk.add(box('Trunk_Panel', 1.44, 0.07, 0.76, 0, -0.04, -0.38, matPaint, -0.07, 0, 0));
  root.add(trunk);

  // Steering Wheel (pivots around its column axis)
  const steer = new THREE.Group();
  steer.name = 'SteeringWheel';
  steer.position.set(0.38, 0.83, 0.34);
  steer.rotation.set(-0.34, 0, 0);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.02, 8, 20), matTrim);
  rim.name = 'SteeringWheel_Rim';
  const hub = cyl('SteeringWheel_Hub', 0.055, 0.055, 0.04, 10, 0, 0, 0, matTrim, Math.PI / 2, 0, 0);
  const spoke = box('SteeringWheel_Spoke', 0.30, 0.028, 0.022, 0, -0.01, 0, matChrome);
  steer.add(rim, hub, spoke);
  root.add(steer);

  // Windshield Wipers (pivoted at cowl base)
  const makeWiper = (name, x) => {
    const w = new THREE.Group();
    w.name = name;
    w.position.set(x, 0.93, 0.80);
    w.rotation.set(-0.66, 0, 0);
    w.add(
      box(name + '_Arm', 0.46, 0.022, 0.022, -0.23, 0.01, 0, matTrim),
      box(name + '_Blade', 0.44, 0.018, 0.028, -0.24, 0.01, -0.012, matRubber),
    );
    return w;
  };
  root.add(makeWiper('Wiper_L', 0.46), makeWiper('Wiper_R', -0.06));

  // Lights
  const head = new THREE.Group(); head.name = 'Headlights';
  head.add(
    box('Headlight_L', 0.36, 0.13, 0.05, 0.65, 0.67, 2.25, matHead),
    box('Headlight_R', 0.36, 0.13, 0.05, -0.65, 0.67, 2.25, matHead),
  );
  const brake = new THREE.Group(); brake.name = 'BrakeLights';
  brake.add(
    box('BrakeLight_L', 0.40, 0.13, 0.05, 0.64, 0.72, -2.25, matBrake),
    box('BrakeLight_R', 0.40, 0.13, 0.05, -0.64, 0.72, -2.25, matBrake),
    box('BrakeLight_Center', 0.38, 0.04, 0.04, 0, 1.32, -1.04, matBrake),
  );
  const rev = new THREE.Group(); rev.name = 'ReverseLights';
  rev.add(
    box('Reverse_L', 0.13, 0.09, 0.05, 0.38, 0.72, -2.25, matRev),
    box('Reverse_R', 0.13, 0.09, 0.05, -0.38, 0.72, -2.25, matRev),
  );
  const indL = new THREE.Group(); indL.name = 'Indicator_L';
  indL.add(
    box('Ind_FL', 0.10, 0.11, 0.05, 0.84, 0.67, 2.22, matInd),
    box('Ind_RL', 0.10, 0.11, 0.05, 0.84, 0.72, -2.22, matInd),
  );
  const indR = new THREE.Group(); indR.name = 'Indicator_R';
  indR.add(
    box('Ind_FR', 0.10, 0.11, 0.05, -0.84, 0.67, 2.22, matInd),
    box('Ind_RR', 0.10, 0.11, 0.05, -0.84, 0.72, -2.22, matInd),
  );
  root.add(head, brake, rev, indL, indR);

  // Four Wheels at exact VEHICLE_TYPES.sedan axle coordinates (r=0.34, w=0.24, x=+-0.84, zf=1.42, zr=-1.40)
  for (const [name, x, z] of [
    ['Wheel_FL', 0.84, 1.42],
    ['Wheel_FR', -0.84, 1.42],
    ['Wheel_RL', 0.84, -1.40],
    ['Wheel_RR', -0.84, -1.40],
  ]) {
    const wp = new THREE.Group();
    wp.name = name;
    wp.position.set(x, 0.34, z);
    const tire = cyl(name + '_Tire', 0.34, 0.34, 0.24, 18, 0, 0, 0, matRubber, 0, 0, Math.PI / 2);
    const rimMesh = cyl(name + '_Rim', 0.21, 0.21, 0.25, 10, 0, 0, 0, matRim, 0, 0, Math.PI / 2);
    const cal = box(name + '_Caliper', 0.08, 0.14, 0.10, Math.sign(x) * -0.02, 0.05, -0.10, matCaliper);
    wp.add(tire, rimMesh, cal);
    root.add(wp);
  }

  return root;
}

/**
 * 2. Coastal Speedboat — original hull, teak deck, console, helm wheel, seats, windshield, outboard & propeller
 */
function buildCoastalSpeedboat() {
  const root = new THREE.Group();
  root.name = 'CoastalSpeedboat';

  const matHull = new THREE.MeshStandardMaterial({ name: 'Hull_White', color: 0xf0f4f7, metalness: 0.12, roughness: 0.24 });
  const matStripe = new THREE.MeshStandardMaterial({ name: 'Hull_Teal', color: 0x168f9c, metalness: 0.22, roughness: 0.28 });
  const matDeck = new THREE.MeshStandardMaterial({ name: 'Deck_Teak', color: 0xa27447, metalness: 0.0, roughness: 0.72 });
  const matSeat = new THREE.MeshStandardMaterial({ name: 'Seat_Cream', color: 0xece3d0, metalness: 0.0, roughness: 0.65 });
  const matGlass = new THREE.MeshStandardMaterial({ name: 'Windshield', color: 0x1e4a63, metalness: 0.15, roughness: 0.08, transparent: true, opacity: 0.45 });
  const matMetal = new THREE.MeshStandardMaterial({ name: 'Outboard_Metal', color: 0x242a34, metalness: 0.78, roughness: 0.3 });
  const matChrome = new THREE.MeshStandardMaterial({ name: 'Rail_Chrome', color: 0xdbe2ea, metalness: 0.9, roughness: 0.18 });

  root.add(
    box('Hull_Mid', 2.16, 0.56, 3.8, 0, 0.18, -0.45, matHull),
    box('Hull_Bow', 1.48, 0.50, 1.75, 0, 0.24, 2.0, matHull, -0.08, 0, 0),
    box('Hull_Nose', 0.78, 0.36, 0.9, 0, 0.34, 2.95, matHull, -0.14, 0, 0),
    box('Hull_Stripe', 2.22, 0.14, 4.4, 0, 0.46, -0.1, matStripe),
    box('Deck_Floor', 1.78, 0.08, 2.95, 0, 0.36, -0.45, matDeck),
    box('Gunwale_L', 0.18, 0.24, 3.4, 0.99, 0.56, -0.4, matHull),
    box('Gunwale_R', 0.18, 0.24, 3.4, -0.99, 0.56, -0.4, matHull),
    box('Console', 0.74, 0.62, 0.66, 0.34, 0.72, 0.46, matHull),
    box('Windshield', 1.84, 0.46, 0.06, 0, 0.96, 0.92, matGlass, -0.52, 0, 0),
    box('Seat_Helm', 0.58, 0.44, 0.54, 0.36, 0.62, -0.26, matSeat),
    box('Seat_Co', 0.58, 0.44, 0.54, -0.36, 0.62, -0.26, matSeat),
    box('Seat_Bench', 1.66, 0.38, 0.56, 0, 0.58, -1.48, matSeat),
    box('Outboard_Cowl', 0.42, 0.72, 0.52, 0, 0.48, -2.56, matMetal),
    box('Outboard_Leg', 0.18, 0.76, 0.24, 0, -0.10, -2.58, matMetal),
    cyl('Bow_Rail_L', 0.022, 0.022, 1.5, 8, 0.68, 0.66, 2.0, matChrome, Math.PI / 2, 0, 0),
    cyl('Bow_Rail_R', 0.022, 0.022, 1.5, 8, -0.68, 0.66, 2.0, matChrome, Math.PI / 2, 0, 0),
  );

  const helm = new THREE.Group();
  helm.name = 'SteeringWheel';
  helm.position.set(0.34, 0.88, 0.12);
  helm.rotation.set(-0.36, 0, 0);
  helm.add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 8, 18), matMetal));
  root.add(helm);

  const prop = new THREE.Group();
  prop.name = 'Propeller';
  prop.position.set(0, -0.28, -2.80);
  for (let i = 0; i < 3; i++) {
    const blade = box(`Prop_Blade_${i}`, 0.04, 0.34, 0.08, 0, 0, 0, matChrome, 0, 0, (i * Math.PI * 2) / 3);
    prop.add(blade);
  }
  root.add(prop);
  return root;
}

/**
 * 3. Enterable Waterfront Café — modular façade, recessed entrance, working hinged door,
 *    espresso counter, kitchen back-bar, tables, chairs, menu boards, street stalls & awning.
 */
function buildWaterfrontCafe() {
  const root = new THREE.Group();
  root.name = 'WaterfrontCafe';

  const matStucco = new THREE.MeshStandardMaterial({ name: 'Cafe_Stucco', color: 0xf4ead5, roughness: 0.82 });
  const matTrim = new THREE.MeshStandardMaterial({ name: 'Cafe_Trim', color: 0x264b5d, roughness: 0.55 });
  const matWood = new THREE.MeshStandardMaterial({ name: 'Cafe_Wood', color: 0x7a4e2d, roughness: 0.62 });
  const matTile = new THREE.MeshStandardMaterial({ name: 'Cafe_Tile', color: 0xcbbca4, roughness: 0.48 });
  const matAwning = new THREE.MeshStandardMaterial({ name: 'Cafe_Awning', color: 0x1e8e8e, roughness: 0.72 });
  const matStripe = new THREE.MeshStandardMaterial({ name: 'Cafe_Stripe', color: 0xf9f1df, roughness: 0.72 });
  const matGlass = new THREE.MeshStandardMaterial({ name: 'Cafe_Glass', color: 0x9cd2ea, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.34 });
  const matBoard = new THREE.MeshStandardMaterial({ name: 'Menu_Board', color: 0x1d2228, roughness: 0.88 });
  const matMetal = new THREE.MeshStandardMaterial({ name: 'Espresso_Steel', color: 0xc2cbd4, metalness: 0.85, roughness: 0.24 });
  const matGlow = new THREE.MeshStandardMaterial({ name: 'Lamp_Glow', color: 0xffe4a8, emissive: 0xffc864, emissiveIntensity: 1.4, roughness: 0.2 });

  // Shell: 11.0m wide x 9.0m deep x 4.0m tall; front facade at z = +4.5 with open doorway at x in [-0.9, +0.9]
  root.add(
    box('Floor', 11.0, 0.12, 9.0, 0, 0.06, 0, matTile),
    box('Ceiling', 11.4, 0.26, 9.4, 0, 4.02, 0, matStucco),
    box('Fascia', 11.5, 0.45, 0.3, 0, 3.85, 4.55, matTrim),
    box('Wall_Back', 11.0, 3.9, 0.24, 0, 2.0, -4.4, matStucco),
    box('Wall_Left', 0.24, 3.9, 9.0, -5.4, 2.0, 0, matStucco),
    box('Wall_Right', 0.24, 3.9, 9.0, 5.4, 2.0, 0, matStucco),
    // Front wall segments with wide harbor windows & recessed entry
    box('Front_Base_L', 4.4, 0.85, 0.22, -3.2, 0.48, 4.4, matStucco),
    box('Front_Base_R', 4.4, 0.85, 0.22, 3.2, 0.48, 4.4, matStucco),
    box('Front_Header', 11.0, 0.85, 0.24, 0, 3.50, 4.4, matStucco),
    box('Window_L', 4.0, 2.25, 0.06, -3.2, 2.0, 4.4, matGlass),
    box('Window_R', 4.0, 2.25, 0.06, 3.2, 2.0, 4.4, matGlass),
    box('Recess_L', 0.22, 3.1, 0.8, -1.0, 1.6, 4.05, matTrim),
    box('Recess_R', 0.22, 3.1, 0.8, 1.0, 1.6, 4.05, matTrim),
    // Striped coastal awning (extends out to z = +6.3 for rain shelter!)
    box('Awning_Main', 11.2, 0.12, 2.1, 0, 3.22, 5.45, matAwning, 0.18, 0, 0),
    box('Awning_Trim', 11.2, 0.14, 0.12, 0, 3.04, 6.48, matStripe),
    // Counter, espresso machine, kitchen back-bar & menu boards
    box('Counter_Main', 5.6, 1.04, 0.92, 0, 0.58, -1.65, matWood),
    box('Counter_Top', 5.8, 0.08, 1.04, 0, 1.12, -1.65, matTile),
    box('Espresso_Machine', 0.82, 0.54, 0.48, -1.2, 1.42, -1.65, matMetal),
    box('Pastry_Case', 1.4, 0.52, 0.56, 1.2, 1.40, -1.65, matGlass),
    box('Kitchen_BackBar', 6.4, 0.96, 0.72, 0, 0.54, -3.9, matTrim),
    box('Menu_Board_L', 2.0, 1.05, 0.08, -1.3, 2.55, -4.22, matBoard),
    box('Menu_Board_R', 2.0, 1.05, 0.08, 1.3, 2.55, -4.22, matBoard),
    // Warm pendant lamps
    cyl('Lamp_L', 0.18, 0.24, 0.22, 10, -2.8, 3.05, 1.2, matGlow),
    cyl('Lamp_C', 0.18, 0.24, 0.22, 10, 0.0, 3.05, -1.5, matGlow),
    cyl('Lamp_R', 0.18, 0.24, 0.22, 10, 2.8, 3.05, 1.2, matGlow),
    // Street stalls outside on left & right of awning
    box('Stall_L', 1.8, 0.92, 0.82, -3.6, 0.52, 5.45, matWood),
    box('Stall_R', 1.8, 0.92, 0.82, 3.6, 0.52, 5.45, matWood),
  );

  // Working hinged café door pivoted at left jamb (-0.86, 0.12, 3.75)
  const door = new THREE.Group();
  door.name = 'Cafe_Door';
  door.position.set(-0.86, 0.12, 3.75);
  door.add(
    box('Door_Frame', 1.66, 2.45, 0.08, 0.83, 1.22, 0, matWood),
    box('Door_Pane', 1.26, 1.45, 0.09, 0.83, 1.56, 0, matGlass),
    box('Door_Handle', 0.06, 0.32, 0.14, 1.52, 1.12, 0, matMetal),
  );
  root.add(door);

  // Dining tables & chairs inside (left & right seating zones)
  for (const [idx, tx, tz] of [[0, -3.2, 1.35], [1, 3.2, 1.35], [2, -3.2, -0.95], [3, 3.2, -0.95]]) {
    root.add(
      box(`Table_Top_${idx}`, 1.25, 0.08, 1.05, tx, 0.78, tz, matWood),
      cyl(`Table_Leg_${idx}`, 0.06, 0.12, 0.74, 8, tx, 0.40, tz, matTrim),
      box(`Chair_${idx}_A`, 0.46, 0.46, 0.46, tx - 0.85, 0.28, tz, matAwning),
      box(`Chair_${idx}_B`, 0.46, 0.46, 0.46, tx + 0.85, 0.28, tz, matAwning),
    );
  }
  return root;
}

async function exportGLB(sceneObj, filename) {
  const exporter = new GLTFExporter();
  const outPath = path.join(OUT_DIR, filename);
  return new Promise((resolve, reject) => {
    exporter.parse(
      sceneObj,
      (glb) => {
        const buf = Buffer.from(glb);
        fs.writeFileSync(outPath, buf);
        console.log(`Exported ${filename} (${(buf.byteLength / 1024).toFixed(1)} KB)`);
        resolve(outPath);
      },
      reject,
      { binary: true },
    );
  });
}

await exportGLB(buildCoastalSedan(), 'coastal-sedan.glb');
await exportGLB(buildCoastalSpeedboat(), 'coastal-speedboat.glb');
await exportGLB(buildWaterfrontCafe(), 'waterfront-cafe.glb');
