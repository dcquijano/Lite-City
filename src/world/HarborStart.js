import { Vehicle } from '../vehicles/Vehicle.js';

export const HARBOR = { x: 43.5, z: 205.35, yaw: -Math.PI / 2 };
export const START_HOURS = { day: 10, sunset: 17.58, night: 21 };

/** The title shot and new game use the same car, street and weather.
 * The preview is outside the traffic and ownership pools and has no active collider.
 */
export class HarborStart {
  constructor(game) {
    this.game = game;
    this.period = 'sunset';
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const record = game.economy.vehicles[0];
    this.car = new Vehicle(game, record.type, record.color, 'preview');
    this.car.place(HARBOR.x, HARBOR.z, HARBOR.yaw);
    this.car.body.setEnabled(false);
    this.car.driver = 'npc';
    this.car.braking = true;
    this.car.group.visible = false;
  }

  get hour() { return START_HOURS[this.period]; }

  select(period) {
    if (!Object.hasOwn(START_HOURS, period)) return;
    this.period = period;
    this.game.env.setTime(this.hour, true);
  }

  show() {
    const g = this.game;
    g.player.teleport(HARBOR.x, HARBOR.z, HARBOR.yaw);
    g.player.setVisible(false);
    g.player.body.setEnabled(false);
    g.markers.group.visible = false;
    this.car.group.visible = true;
    this.select(this.period);
  }

  hide() {
    this.car.group.visible = false;
    this.game.markers.group.visible = true;
    this.game.player.body.setEnabled(true);
  }

  frame(dt) {
    const { camera, vehicles, time } = this.game;
    const t = this.reducedMotion.matches ? 0 : time;
    const angle = 0.52 + Math.sin(t * 0.17) * 0.078;
    const portrait = camera.aspect < 1;
    const distance = (portrait ? 6.6 : 6.1) + Math.sin(t * 0.24) * 0.20;
    const x = HARBOR.x + Math.cos(angle) * distance, z = HARBOR.z - Math.sin(angle) * distance;
    const y = 1.23 + Math.sin(t * 0.14) * 0.12;
    camera.position.set(x, y, z);
    const heading = angle + (portrait ? 0.03 : 0.24);
    camera.lookAt(x - Math.cos(heading), y + (portrait ? -0.29 : 0.009), z + Math.sin(heading));
    camera.fov = portrait ? 63 : 46;
    camera.updateProjectionMatrix();
    this.car.update(dt, camera.position);
    // Keep passing traffic out of the very near field of the title camera.
    for (const v of vehicles.list) {
      if (v.active && Math.hypot(v.x - HARBOR.x, v.z - HARBOR.z) < 10) v.group.visible = false;
    }
  }
}
