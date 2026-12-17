import * as THREE from 'three';
import { CharacterModel } from '../player/CharacterModel.js';
import { VEHICLE_TYPES } from '../vehicles/VehicleTypes.js';
import { Vehicle } from '../vehicles/Vehicle.js';

export const HARBOR = { x: -160.5, z: 205.35, yaw: -Math.PI / 2 };
export const START_CARS = ['sedan', 'spider', 'volta', 'summit', 'sports'];
export const START_HOURS = { day: 10, sunset: 17.58, night: 21 };

/** The title shot and new game use the same car, street and weather.
 * The preview is outside the traffic and ownership pools and has no active collider.
 */
export class HarborStart {
  constructor(game) {
    this.game = game;
    this.period = 'sunset';
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.carIndex = 2;
    this.changeCar(0);
    this.driver = 'kai';
    this.focusTime = 0;
    this.fill = new THREE.DirectionalLight(0xffe6c7, 1.15);
    this.fill.position.set(3, 4, -4);
    game.scene.add(this.fill);
    this.actor = new CharacterModel(game.assets, game.economy.previewDriver(this.driver));
    this.actor.group.position.set(HARBOR.x + 2.88, 0.05, HARBOR.z + 0.36);
    this.actor.group.rotation.y = 2.24;
    game.scene.add(this.actor.group);
    this.car.group.visible = false;
  }

  changeCar(delta) {
    this.carIndex = (this.carIndex + delta + START_CARS.length) % START_CARS.length;
    const spec = VEHICLE_TYPES[START_CARS[this.carIndex]];
    this.car?.dispose();
    this.car = new Vehicle(this.game, spec.id, spec.colors[0], 'preview');
    this.car.place(HARBOR.x, HARBOR.z, HARBOR.yaw);
    this.car.body.setEnabled(false);
    this.car.driver = 'preview';
    this.car.braking = true;
    this.focusTime = 0;
    document.getElementById('starter-model').textContent = spec.name;
  }

  get hour() { return START_HOURS[this.period]; }

  selectDriver(driver) {
    if (driver !== 'kai' && driver !== 'mira') return;
    this.driver = driver;
    this.focusTime = 4.6;
    this.actor.setOutfit(this.game.economy.previewDriver(driver));
  }

  select(period) {
    if (!Object.hasOwn(START_HOURS, period)) return;
    this.period = period;
    this.game.env.setTime(this.hour, true);
    this.game.ambient.patrol.replay();
  }

  show() {
    const g = this.game;
    g.player.teleport(HARBOR.x, HARBOR.z, HARBOR.yaw);
    g.player.setVisible(false);
    g.player.body.setEnabled(false);
    g.markers.group.visible = false;
    this.fill.visible = this.actor.group.visible = this.car.group.visible = true;
    this.select(this.period);
  }

  hide() {
    this.focusTime = 0;
    this.fill.visible = this.actor.group.visible = false;
    this.car.group.visible = false;
    this.game.markers.group.visible = true;
    this.game.player.body.setEnabled(true);
  }

  frame(dt) {
    const { camera, vehicles, time } = this.game;
    const t = this.reducedMotion.matches ? 0 : time;
    const angle = 0.52 + Math.sin(t * 0.17) * 0.078;
    const portrait = camera.aspect < 1;
    const distance = (portrait ? 7.3 : 6.75) + Math.sin(t * 0.24) * 0.20;
    const x = HARBOR.x + Math.cos(angle) * distance, z = HARBOR.z - Math.sin(angle) * distance;
    const y = 1.09 + Math.sin(t * 0.14) * 0.12;
    camera.position.set(x, y, z);
    const heading = angle + (portrait ? 0.03 : 0.24);
    camera.lookAt(x - Math.cos(heading), y + (portrait ? -0.29 : 0.033), z + Math.sin(heading));
    camera.fov = portrait ? 63 : 46;
    // A short portrait from the same 3D scene when the player changes driver.
    this.focusTime = Math.max(0, this.focusTime - dt);
    if (this.focusTime && !portrait && !this.reducedMotion.matches) {
      const f = THREE.MathUtils.smoothstep(Math.min(this.focusTime, 4.6 - this.focusTime), 0, 0.87);
      const pos = this.actor.group.position;
      const target = new THREE.Vector3(x - Math.cos(heading), y + 0.033, z + Math.sin(heading));
      camera.position.lerp(new THREE.Vector3(pos.x + 1.01, 1.624, pos.z - 0.91), f);
      target.lerp(new THREE.Vector3(pos.x + 0.085, this.driver === 'mira' ? 1.444 : 1.51, pos.z + 0.08), f);
      camera.lookAt(target);
      camera.fov -= 8 * f;
    }
    camera.updateProjectionMatrix();
    this.car.update(dt, camera.position);
    this.actor.update(this.reducedMotion.matches ? 0 : dt, { lookYaw: 0.14 + 0.21 * Math.sin(t * 0.59), lookPitch: 0.045 });
    // Place the weight on one leg and relax the elbows after sampling idle.
    const bones = this.actor.bones;
    bones[0].rotation.z = -0.035;
    bones[2].rotation.y = 0.12;
    bones[5].rotation.set(0.17, 0.08, 0.13);
    bones[6].rotation.x = -0.34;
    bones[7].rotation.set(0.12, -0.44, -0.25);
    bones[8].rotation.set(-0.51, 0.07, 0.48);
    bones[9].rotation.set(-0.115, 0.18, 0.1);
    bones[11].rotation.set(0.047, -0.17, -0.064);
    bones[10].rotation.x = 0.15;
    // Keep passing traffic out of the very near field of the title camera.
    for (const v of vehicles.list) {
      if (v.active && Math.hypot(v.x - HARBOR.x, v.z - HARBOR.z) < 10) v.group.visible = false;
    }
  }
}
