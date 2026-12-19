export const WEAPONS = {
  fist: {
    id: 'fist', name: 'Fists', type: 'melee', damage: 14, rate: 0.42, range: 1.9, price: 0, icon: '✊', model: 'fist',
    desc: 'Bare knuckles. Always available.',
  },
  bat: {
    id: 'bat', name: 'Baseball Bat', type: 'melee', damage: 38, rate: 0.7, range: 2.5, price: 250, icon: '🏏', model: 'bat',
    desc: 'Heavy melee swing with extra reach.',
  },
  pistol: {
    id: 'pistol', name: 'Pistol', type: 'ranged', damage: 24, rate: 0.26, mag: 12, spread: 0.012, range: 110, auto: false, reload: 1.3,
    pellets: 1, price: 600, packSize: 24, packPrice: 70, icon: '🔫', model: 'pistol', recoil: 0.5, desc: 'Accurate semi-automatic sidearm.',
  },
  smg: {
    id: 'smg', name: 'SMG', type: 'ranged', damage: 13, rate: 0.075, mag: 30, spread: 0.035, range: 90, auto: true, reload: 1.8,
    pellets: 1, price: 2800, packSize: 60, packPrice: 160, icon: '🔫', model: 'smg', recoil: 0.3, desc: 'Fast fully-automatic fire.',
  },
  shotgun: {
    id: 'shotgun', name: 'Shotgun', type: 'ranged', damage: 11, rate: 0.85, mag: 6, spread: 0.075, range: 40, auto: false, reload: 2.2,
    pellets: 8, price: 3200, packSize: 18, packPrice: 130, icon: '🔫', model: 'shotgun', recoil: 1.0, desc: 'Devastating at close range.',
  },
  minigun: {
    id: 'minigun', name: 'Heavy MG', type: 'ranged', damage: 18, rate: 0.055, mag: 100, spread: 0.028, range: 120, auto: true, reload: 2.8,
    pellets: 1, price: 5400, packSize: 120, packPrice: 260, icon: '🔫', model: 'minigun', recoil: 0.45, desc: 'Belt-fed rotary machine gun with shredding fire rate.',
  },
  bazooka: {
    id: 'bazooka', name: 'Bazooka', type: 'ranged', damage: 155, rate: 1.35, mag: 1, spread: 0.008, range: 150, auto: false, reload: 2.3,
    pellets: 1, projectile: 'rocket', blastRadius: 6.8, price: 8500, packSize: 4, packPrice: 450, icon: '🚀', model: 'bazooka', recoil: 1.4, desc: 'Shoulder-fired anti-armor rocket launcher.',
  },
  plasma: {
    id: 'plasma', name: 'Plasma Rifle', type: 'ranged', damage: 46, rate: 0.16, mag: 24, spread: 0.006, range: 145, auto: true, reload: 1.9,
    pellets: 1, energy: true, price: 11000, packSize: 48, packPrice: 340, icon: '⚡', model: 'plasma', recoil: 0.22, desc: 'Experimental coastal energy rifle that melts armor.',
  },
};

export const WEAPON_ORDER = ['fist', 'bat', 'pistol', 'smg', 'shotgun', 'minigun', 'bazooka', 'plasma'];
