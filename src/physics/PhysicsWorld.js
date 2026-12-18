import RAPIER from '@dimforge/rapier3d-compat';

export const G_STATIC = 0x0001;
export const G_VEHICLE = 0x0002;
export const G_CHAR = 0x0004;
export const G_PROP = 0x0008; // trees, lamps, poles: solid, but ignored by the camera ray
const groups = (member, filter) => ((member << 16) | filter) >>> 0;
export const CG_STATIC = groups(G_STATIC, 0xffff);
export const CG_PROP = groups(G_PROP, 0xffff);
export const CG_VEHICLE = groups(G_VEHICLE, 0xffff);
export const CG_CHAR = groups(G_CHAR, G_STATIC | G_VEHICLE | G_PROP);
export const RAY_STATIC = groups(0xffff, G_STATIC | G_PROP);
export const RAY_CAM = groups(0xffff, G_STATIC);
export const RAY_SOLID = groups(0xffff, G_STATIC | G_VEHICLE | G_PROP);

const FIXED_DT = 1 / 60;

/**
 * Thin wrapper over a Rapier world: fixed-step accumulator, static collider
 * helpers, ray casting and a kinematic character controller factory.
 */
export class PhysicsWorld {
  static async create() {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  constructor() {
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -24, z: 0 });
    this.world.timestep = FIXED_DT;
    this.acc = 0;
    this.owners = new Map(); // collider handle -> entity
    this.staticCount = 0;
    this._ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  }

  /** Fixed-step advance. `pre` runs before every physics step (vehicle forces). */
  update(dt, pre, post) {
    this.acc += Math.min(dt, 0.1);
    let steps = 0;
    while (this.acc >= FIXED_DT && steps < 4) {
      if (pre) pre(FIXED_DT);
      this.world.step();
      if (post) post(FIXED_DT);
      this.acc -= FIXED_DT;
      steps++;
    }
    if (steps === 4) this.acc = 0;
  }

  addStaticBox(x, y, z, hx, hy, hz, owner = null, prop = false) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    const col = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setCollisionGroups(prop ? CG_PROP : CG_STATIC).setFriction(0.2), body);
    if (owner) this.owners.set(col.handle, owner);
    this.staticCount++;
    return col;
  }

  /** A fixed box turned about the Y axis, for barricades that sit across a road. */
  addStaticBoxR(x, y, z, hx, hy, hz, yaw = 0, owner = null) {
    const half = yaw / 2;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z)
      .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }));
    const col = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setCollisionGroups(CG_STATIC).setFriction(0.2), body);
    if (owner) this.owners.set(col.handle, owner);
    this.staticCount++;
    return col;
  }

  /** Removes a collider made by `addStaticBox` or `addStaticBoxR` together with its body. */
  removeStaticBox(col) {
    if (!col) return;
    this.owners.delete(col.handle);
    this.world.removeRigidBody(col.parent());
    this.staticCount--;
  }

  addTerrain(builders) {
    const vertices=[], indices=[];
    for (const {pos,idx} of builders) {
      const base=vertices.length/3;
      for (const v of pos) vertices.push(v);
      for (const i of idx) indices.push(base+i);
    }
    const flags=RAPIER.TriMeshFlags;
    const shape=RAPIER.ColliderDesc.trimesh(new Float32Array(vertices),new Uint32Array(indices),
      flags.FIX_INTERNAL_EDGES | flags.DELETE_DEGENERATE_TRIANGLES);
    this.terrain=this.world.createCollider(shape.setCollisionGroups(CG_STATIC).setFriction(.2));
    this.staticCount++;
  }

  addStaticCylinder(x, y, z, hh, r) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    this.staticCount++;
    return this.world.createCollider(RAPIER.ColliderDesc.cylinder(hh, r).setCollisionGroups(CG_STATIC), body);
  }

  createCharacter(x, y, z, radius = 0.35, halfHeight = 0.5) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(CG_CHAR), body);
    const ctl = this.world.createCharacterController(0.03);
    ctl.setUp({ x: 0, y: 1, z: 0 });
    ctl.enableAutostep(0.45, 0.12, false);
    ctl.enableSnapToGround(0.25);
    ctl.setSlideEnabled(true);
    ctl.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    return { body, collider, ctl };
  }

  /** Dynamic body shell for a vehicle. Y translation and X/Z rotation are locked. */
  createVehicleBody(x, z, yaw, halfExtents, mass, kinematic = false) {
    const q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    let desc = kinematic ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic();
    desc = desc.setTranslation(x, 0, z).setRotation(q).enabledRotations(false, true, false).enabledTranslations(true, false, true)
      .setLinearDamping(0.2).setAngularDamping(0.8).setCanSleep(true);
    const body = this.world.createRigidBody(desc);
    const [hx, hy, hz] = halfExtents;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, 0.3 + hy, 0).setMass(mass)
        .setFriction(0.0).setRestitution(0.15).setCollisionGroups(CG_VEHICLE), body);
    return { body, collider };
  }

  remove(body) {
    this.world.removeRigidBody(body);
  }

  setRay(ox, oy, oz, dx, dy, dz) {
    const r = this._ray;
    r.origin.x = ox; r.origin.y = oy; r.origin.z = oz;
    r.dir.x = dx; r.dir.y = dy; r.dir.z = dz;
    return r;
  }

  /** Ray cast. Returns {t, collider, owner, nx, ny, nz} or null. */
  raycast(ox, oy, oz, dx, dy, dz, maxDist, filterGroups = RAY_SOLID, excludeCollider = null) {
    const r = this.setRay(ox, oy, oz, dx, dy, dz);
    const hit = this.world.castRayAndGetNormal(r, maxDist, true, undefined, filterGroups, excludeCollider);
    if (!hit) return null;
    const t = hit.timeOfImpact ?? hit.toi;
    return {
      t, collider: hit.collider, owner: this.owners.get(hit.collider.handle) || null,
      nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z,
    };
  }

  /** True if the line between two points is free of static geometry. */
  lineOfSight(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return true;
    const ray = this.setRay(ax, ay, az, dx / len, dy / len, dz / len);
    return !this.world.castRay(ray, len, true, undefined, RAY_CAM);
  }

  dispose() {
    this.world.free();
  }
}

export { RAPIER };
