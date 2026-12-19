import { conditionOf } from '../vehicles/Condition.js';
import { Emitter } from '../core/Emitter.js';
import { DEFAULT_OUTFIT } from '../player/CharacterModel.js';
import { ARMY_OUTFIT, SWAT_OUTFIT } from '../player/CharacterRig.js';

export const CLOTHING = [
  // tops
  { id: 'top_white', slot: 'shirt', name: 'White Tee', price: 0, color: 0xf2f2f2 },
  { id: 'top_red', slot: 'shirt', name: 'Red Tee', price: 80, color: 0xd32f2f },
  { id: 'top_blue', slot: 'shirt', name: 'Navy Polo', price: 95, color: 0x1f3f8f },
  { id: 'top_black', slot: 'shirt', name: 'Black Hoodie', price: 140, color: 0x1d1d22 },
  { id: 'top_green', slot: 'shirt', name: 'Olive Jacket', price: 120, color: 0x4a6b2f },
  { id: 'top_yellow', slot: 'shirt', name: 'Sunny Shirt', price: 85, color: 0xf2c230 },
  { id: 'top_orange', slot: 'shirt', name: 'Beach Shirt', price: 150, color: 0xff7a2f },
  { id: 'top_purple', slot: 'shirt', name: 'Violet Sweater', price: 130, color: 0x7b3fa8 },
  { id: 'top_swat', slot: 'shirt', name: 'SWAT Vest', price: 280, color: SWAT_OUTFIT.shirt, style: 'swat' },
  { id: 'top_army', slot: 'shirt', name: 'Army Vest', price: 280, color: ARMY_OUTFIT.shirt, style: 'army' },
  // pants
  { id: 'pants_jeans', slot: 'pants', name: 'Blue Jeans', price: 0, color: 0x2f4d80 },
  { id: 'pants_black', slot: 'pants', name: 'Black Slacks', price: 90, color: 0x1b1b1f },
  { id: 'pants_khaki', slot: 'pants', name: 'Khaki Chinos', price: 90, color: 0xb59f6a },
  { id: 'pants_white', slot: 'pants', name: 'White Linen', price: 110, color: 0xe6e3d8 },
  { id: 'pants_camo', slot: 'pants', name: 'Cargo Camo', price: 160, color: ARMY_OUTFIT.pants, style: 'army' },
  { id: 'pants_swat', slot: 'pants', name: 'SWAT Cargo Pants', price: 160, color: SWAT_OUTFIT.pants, style: 'swat' },
  // hats
  { id: 'hat_none', slot: 'hat', name: 'No Hat', price: 0, style: 'none', color: 0 },
  { id: 'hat_cap_red', slot: 'hat', name: 'Red Cap', price: 60, style: 'cap', color: 0xcc2222 },
  { id: 'hat_cap_blue', slot: 'hat', name: 'Blue Cap', price: 60, style: 'cap', color: 0x2255cc },
  { id: 'hat_cap_black', slot: 'hat', name: 'Black Cap', price: 70, style: 'cap', color: 0x151515 },
  { id: 'hat_beanie_gray', slot: 'hat', name: 'Grey Beanie', price: 70, style: 'beanie', color: 0x777b82 },
  { id: 'hat_beanie_orange', slot: 'hat', name: 'Orange Beanie', price: 75, style: 'beanie', color: 0xf07820 },
  { id: 'hat_helmet', slot: 'hat', name: 'Hard Hat', price: 90, style: 'helmet', color: 0xf2c200 },
  { id: 'hat_swat', slot: 'hat', name: 'SWAT Helmet', price: 150, style: SWAT_OUTFIT.hat, color: SWAT_OUTFIT.hatColor },
  { id: 'hat_army', slot: 'hat', name: 'Army Helmet', price: 150, style: ARMY_OUTFIT.hat, color: ARMY_OUTFIT.hatColor },
  // shoes
  { id: 'shoes_black', slot: 'shoes', name: 'Black Boots', price: 0, color: 0x1c1c1c },
  { id: 'shoes_white', slot: 'shoes', name: 'White Sneakers', price: 80, color: 0xf0f0f0 },
  { id: 'shoes_red', slot: 'shoes', name: 'Red Kicks', price: 100, color: 0xc0202a },
  { id: 'shoes_brown', slot: 'shoes', name: 'Leather Shoes', price: 90, color: 0x6b4a2e },
  { id: 'shoes_army', slot: 'shoes', name: 'Army Boots', price: 110, color: ARMY_OUTFIT.shoes },
];

const DEFAULT_EQUIP = { shirt: 'top_white', pants: 'pants_jeans', hat: 'hat_none', shoes: 'shoes_black' };

const DRIVERS = {
  kai: { skin: 0xb97d59, hair: 0x281c1b, hairStyle: 'quiff', build: [1, 1] },
  mira: { skin: 0xcf906b, hair: 0x40241d, hairStyle: 'ponytail', build: [0.93, 0.956] },
};
const starter = (driver) => ({ ...DEFAULT_EQUIP, shirt: driver === 'mira' ? 'top_red' : 'top_green',
  pants: driver === 'mira' ? 'pants_black' : 'pants_jeans', shoes: 'shoes_white' });

/** Player wallet, inventory & customisation state. */
export class Economy extends Emitter {
  constructor() {
    super();
    this.reset();
  }

  reset(driver = 'kai') {
    this.driver = Object.hasOwn(DRIVERS, driver) ? driver : 'kai';
    this.cash = 1500;
    this.vehicles = [{ uid: 1, type: 'sedan', color: 0xc0392b, health: 100, x: null, z: null, yaw: 0, destroyed: false, fuel: 1 }];
    this.nextUid = 2;
    this.equipped = starter(this.driver);
    this.ownedClothes = new Set([...Object.values(DEFAULT_EQUIP), ...Object.values(this.equipped)]);
    this.weapons = {
      fist: { owned: true, mag: 0, reserve: 0 },
      pistol: { owned: true, mag: 12, reserve: 36 },
    };
    this.equippedWeapon = 'pistol';
    this.stats = { kills: 0, copsKilled: 0, crimes: 0, playTime: 0, earned: 0, spent: 0, distance: 0, missionsDone: 0 };
    this.emit('change');
  }

  add(n, reason = '') {
    this.cash += n;
    this.stats.earned += n > 0 ? n : 0;
    this.emit('cash', n, reason);
    this.emit('change');
  }

  canAfford(n) {
    return this.cash >= n;
  }

  spend(n) {
    if (this.cash < n) return false;
    this.cash -= n;
    this.stats.spent += n;
    this.emit('cash', -n);
    this.emit('change');
    return true;
  }

  get outfit() {
    return this.outfitFor(this.equipped);
  }

  previewDriver(driver) {
    return this.outfitFor(starter(driver), driver);
  }

  outfitFor(equipped, driver = this.driver) {
    const f = (id) => CLOTHING.find((c) => c.id === id);
    const s = f(equipped.shirt), p = f(equipped.pants), h = f(equipped.hat), sh = f(equipped.shoes);
    const styleMap = {
      top_black: 'hoodie', top_green: 'jacket', top_orange: 'tank', top_blue: 'blazer', top_purple: 'hoodie',
    };
    return {
      ...DEFAULT_OUTFIT, ...DRIVERS[driver], driver,
      shirt: s.color, pants: p.color, shoes: sh.color, hat: h.style || 'none', hatColor: h.color || 0,
      style: s.style || styleMap[s.id] || 'tee',
      backpack: s.style === 'swat' || s.style === 'army',
      cargo: p.style || false, boots: sh.id === 'shoes_black' || sh.id === 'shoes_army',
    };
  }

  owns(id) {
    return this.ownedClothes.has(id);
  }

  buyClothing(id) {
    const it = CLOTHING.find((c) => c.id === id);
    if (!it || this.owns(id)) return false;
    if (!this.spend(it.price)) return false;
    this.ownedClothes.add(id);
    return true;
  }

  equip(id) {
    const it = CLOTHING.find((c) => c.id === id);
    if (!it || !this.owns(id)) return false;
    this.equipped[it.slot] = id;
    this.emit('outfit');
    this.emit('change');
    return true;
  }

  addVehicle(type, color) {
    const rec = { uid: this.nextUid++, type, color, health: 999, x: null, z: null, yaw: 0, destroyed: false, fuel: 1 };
    this.vehicles.push(rec);
    return rec;
  }

  toJSON() {
    return {
      driver: this.driver, cash: this.cash,
      vehicles: this.vehicles.map((v) => ({
        uid: v.uid, type: v.type, color: v.color, health: v.health, x: v.x, z: v.z, yaw: v.yaw, destroyed: v.destroyed,
        ...(v.underground===true?{underground:true}:{}),
        ...(v.condition ? {condition:conditionOf(v.condition)} : {}),
        ...(typeof v.fuel === 'number' && Number.isFinite(v.fuel) ? { fuel: Math.max(0, Math.min(1, v.fuel)) } : {}),
        ...(v.upgrades ? { upgrades: v.upgrades } : {}),
      })),
      nextUid: this.nextUid,
      ownedClothes: [...this.ownedClothes],
      equipped: this.equipped,
      weapons: this.weapons,
      equippedWeapon: this.equippedWeapon,
      stats: this.stats,
    };
  }

  fromJSON(d) {
    this.driver = Object.hasOwn(DRIVERS, d.driver) ? d.driver : 'kai';
    this.cash = d.cash ?? 0;
    this.vehicles = (d.vehicles || []).map((v) => ({
      ...v,
      ...(typeof v.fuel === 'number' && Number.isFinite(v.fuel) ? { fuel: Math.max(0, Math.min(1, v.fuel)) } : {}),
      live: null,
    }));
    this.nextUid = d.nextUid || this.vehicles.length + 1;
    this.ownedClothes = new Set(d.ownedClothes || Object.values(DEFAULT_EQUIP));
    this.equipped = { ...DEFAULT_EQUIP, ...(d.equipped || {}) };
    this.weapons = { fist: { owned: true, mag: 0, reserve: 0 }, ...(d.weapons || {}) };
    this.equippedWeapon = d.equippedWeapon || 'fist';
    this.stats = { ...this.stats, ...(d.stats || {}) };
    this.emit('outfit');
    this.emit('change');
  }
}
