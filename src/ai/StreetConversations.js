import { dist2, pick, rand } from '../utils/math.js';

const TALK_RANGE = 3;
const TURN = 2.6; // one animated speaking turn
const LINES = {
  harbor: ['You can see the whole waterfront from the pier.', 'I never get tired of that Ferris wheel.'],
  solara: ['Heading to Happiness? Follow the music.', 'I came for the beach and stayed for the dancing.'],
  port: ['Those cranes look tiny from the marina.', 'The market gets busy when the buses arrive.'],
  downtown: ['I walk to work. It’s quicker than finding a space.', 'I missed my stop again. These blocks all look alike.'],
  residential: ['I grew up two streets over.', 'It gets quiet here after sunset.'],
  industrial: ['Just finished my shift. Time for the beach.', 'Watch those trucks around the corners.'],
  heights: ['I come up here for the view.', 'Have you seen the coast from up here at night?'],
  rain: ['I left my umbrella on the bus again.', 'Think this rain will let up soon?'],
  night: ['I love the way the city lights hit the water.', 'Evening! Just getting in a few more steps.'],
  general: ['Hey, good to see you!', 'How’s your day going?', 'I’m taking the long way home today.'],
};

function available(p) {
  return p.active && p.alive && p.role === 'civ' && p.ring && !p.awaitingMedic &&
    !p.armsUp && !p.cross && !(p.hitT > 0) && (p.state === 'walk' || p.state === 'idle');
}

export class StreetConversations {
  constructor(game, pool) {
    this.game = game;
    this.pool = pool;
    this.nextMeeting = this.subtitleT = 0;
  }

  safe(p) {
    const { layout, vehicles } = this.game;
    if (layout.onRoad(p.x, p.z) || layout.inWater(p.x, p.z)) return false;
    for (const v of vehicles.list) {
      if (!v.active || dist2(v.x, v.z, p.x, p.z) > 10 ** 2) continue;
      if (v.distTo(p.x, p.z) < (Math.abs(v.speed) > 2 ? 2.4 : 1)) return false;
    }
    return true;
  }

  playerReady() {
    const { player, police, combat, life, canControl } = this.game;
    return canControl !== false && player.alive && !player.inVehicle && !player.swimming &&
      player.grounded !== false && !player.aiming && !(player.hitT > 0) && !police?.wanted &&
      !life?.dancing && !combat?.reloading && !(combat?.attackT >= 0) && !(combat?.recoil > 0);
  }

  talkTarget() {
    if (this.subtitleT > 0 || !this.playerReady()) return null;
    const { player, physics } = this.game;
    let best = null, range = TALK_RANGE ** 2;
    for (const p of this.pool) {
      if (!available(p) || p.conversation?.withPlayer) continue;
      const d = dist2(player.x, player.z, p.x, p.z);
      if (d > range || !this.safe(p)) continue;
      if (physics.lineOfSight && !physics.lineOfSight(player.x, 1.45, player.z, p.x, 1.45, p.z)) continue;
      best = p;
      range = d;
    }
    return best;
  }

  talk(p) {
    if (!p || p !== this.talkTarget()) return false;
    this.end(p);
    this.start(p, null, 4.2);
    this.subtitleT = 4.2;
    const { env, layout, hud } = this.game;
    const district = layout.districtAt(p.x, p.z)?.id;
    const lines = env.rainF > .45 ? LINES.rain : env.isNight ? LINES.night : LINES[district] || LINES.general;
    this.lastLine = pick(lines.filter(line => line !== this.lastLine));
    hud.subtitle('Local  ·  ' + this.lastLine, 3900);
    return true;
  }

  start(a, b, duration) {
    const chat = { a, b, duration, withPlayer: !b };
    for (const p of [a, b]) {
      if (!p) continue;
      p.conversation = chat;
      p.state = 'idle';
      p.stateT = duration;
      p.speed = 0;
      p.gesture = !b ? 'greet' : p === a ? 'chat' : null;
    }
  }

  end(p) {
    const chat = p.conversation;
    if (!chat) return;
    for (const person of [chat.a, chat.b]) {
      // A pooled actor may already have respawned or joined a new conversation.
      if (person?.conversation !== chat) continue;
      person.conversation = null;
      person.talkCooldown = 12;
      person.gesture = null;
      if (person.active && person.alive && person.state === 'idle') person.state = 'walk';
    }
  }

  faceSpeaker(p, dt) {
    const chat = p.conversation;
    const other = chat.withPlayer ? this.game.player : p === chat.a ? chat.b : chat.a;
    const interrupted = chat.withPlayer ? !this.playerReady() :
      other.conversation !== chat || !available(other) || other.state !== 'idle';
    if (interrupted || p.stateT <= 0 || !available(p) || !this.safe(p) ||
        dist2(p.x, p.z, other.x, other.z) > 3.5 ** 2) {
      this.end(p);
      return;
    }
    p.faceTo(other.x, other.z, 6, dt);
    const elapsed = chat.duration - p.stateT;
    if (chat.withPlayer) p.gesture = elapsed < 2 ? 'greet' : 'chat';
    else {
      const speaker = Math.floor(elapsed / TURN) % 2 === 0 ? chat.a : chat.b;
      p.gesture = p === speaker ? 'chat' : null;
    }
  }

  // Find people who actually pass each other on a straight stretch of
  // sidewalk. Leave the corners clear for queues and crossing pedestrians.
  meet(initial = false) {
    this.nextMeeting = rand(1.2, 2.2);
    const { player, env, cam, layout } = this.game;
    if (env.rainF > .55 || this.game.police?.wanted) return;
    const yaw = initial ? player.inVehicle?.yaw ?? player.yaw : cam.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const nearby = [];
    let pairs = 0;
    for (const p of this.pool) {
      if (!available(p)) continue;
      if (p.conversation) {
        if (p === p.conversation.a && !p.conversation.withPlayer) pairs++;
        continue;
      }
      if (p.talkCooldown > 0 || p.walkPace > 3.6 || dist2(p.x, p.z, player.x, player.z) > 38 ** 2) continue;
      const r = p.ring;
      const point = layout.ringPoint(r, p.s);
      const clearance = point.dx ? Math.min(p.x-r.x0, r.x1-p.x) : Math.min(p.z-r.z0, r.z1-p.z);
      if (clearance > 2.5 && this.safe(p)) nearby.push(p);
    }
    if (pairs >= 2) return;
    let best = Infinity, a, b;
    for (const p of nearby) {
      for (const q of nearby) {
        if (p === q || p.ring !== q.ring) continue;
        const d = dist2(p.x, p.z, q.x, q.z);
        if (d < 1.45 ** 2 || d > (initial ? 3.5 : 2.55) ** 2) continue;
        const dx = p.x - player.x, dz = p.z - player.z;
        const score = Math.hypot(dx, dz) - .65 * (dx*fx + dz*fz) + d;
        if (score < best) { best = score; a = p; b = q; }
      }
    }
    if (a) this.start(a, b, TURN * (Math.random() < .7 ? 2 : 3));
  }
}
