import { quotes } from '../vehicles/Condition.js';
import { VEHICLE_TYPES } from '../vehicles/VehicleTypes.js';
import { PAINT_SWATCHES, supportsSpoiler } from '../vehicles/Customization.js';
import { CLOTHING } from './Economy.js';
import { WEAPONS } from '../combat/Weapons.js';
import { fmtMoney } from '../utils/math.js';

const ok = (msg) => ({ ok: true, msg });
const fail = (msg) => ({ ok: false, msg });

export const TIRE_REPAIR_COST = 35;
export const repairCost = (v) => {
  const dmg = Math.max(0, 1 - v.healthPct);
  const flats = v.flat || 0;
  if (dmg < 0.01 && flats === 0) return 0;
  const body = dmg >= 0.01 ? Math.round((dmg * (v.type.price || 4000) * 0.12) / 10) * 10 : 0;
  return Math.max(40, body + flats * TIRE_REPAIR_COST);
};

function repairItems(game, near) {
  const v = near;
  if (!v) {
    return [{ id: 'rep_none', name: 'Vehicle Repair', desc: 'No vehicle nearby. Park one close to this shop.', price: 0, label: '—', disabled: true }];
  }
  const dmg = 1 - v.healthPct;
  const flats = v.flat || 0;
  const parts = quotes(v);
  const needsRepair = dmg >= 0.01 || flats > 0 || parts.length > 0;
  const cost = Math.max(repairCost(v), ...parts.map(p=>p.cost));
  const flatNote = flats > 0 ? ` · ${flats} flat tire${flats === 1 ? '' : 's'}` : '';
  return [{
    id: 'rep_' + v.id,
    preview: { vehicle: v.typeId, color: v.color },
    name: `Repair ${v.type.name}`,
    desc: !needsRepair ? 'In perfect condition.' : `Condition: ${Math.round(v.healthPct * 100)}%${flatNote} — restore hull and replace tires.`,
    price: !needsRepair ? 0 : cost,
    label: !needsRepair ? 'OK' : 'Repair',
    disabled: !needsRepair || v.wrecked,
    run: () => {
      if (!game.economy.spend(cost)) return fail('Not enough cash');
      v.repair();
      return ok(`${v.type.name} repaired`);
    },
  }, ...parts.map(({label,cost,fix},i)=>({
    id:'part_'+v.id+'_'+i,name:label,price:cost,label:'Repair',
    desc:'Repair only this item. Other damage stays.',disabled:v.wrecked,
    run:()=>{
      if(!game.economy.spend(cost))return fail('Not enough cash');
      fix();
      return ok(label+' repaired');
    }
  }))];
}

function nearestVehicleTo(game, pos) {
  const p = game.player;
  if (p.inVehicle) return p.inVehicle;
  return game.vehicles.nearestVehicle(pos.x, pos.z, 40, (v) => !v.wrecked && v.driver === null);
}

function customizeItems(game, near) {
  const v = near;
  if (!v) {
    return [{ id: 'cust_none', name: 'Custom Shop', desc: 'Park or drive a vehicle near Dockside Garage to customize it.', price: 0, label: '—', disabled: true }];
  }
  const eco = game.economy;
  const u = v.upgrades || { engine: 0, brakes: 0, tires: 0, spoiler: 'none', rims: 'stock' };
  const preview = { vehicle: v.typeId, color: v.color, spoiler: u.spoiler, rims: u.rims };
  const items = [
    {
      id: 'cust_paint',
      preview,
      name: `Repaint ${v.type.name}`,
      desc: 'Apply a fresh coat of paint from the Dockside palette.',
      price: 250,
      swatches: PAINT_SWATCHES,
      label: 'Paint',
      run: (idx = 0) => {
        const chosen = PAINT_SWATCHES[idx] ?? PAINT_SWATCHES[0];
        if (chosen === v.color) return fail('Already painted this color');
        if (!eco.spend(250)) return fail('Not enough cash');
        v.setPaint(chosen);
        return ok(`${v.type.name} repainted`);
      },
    },
    {
      id: 'cust_engine',
      preview,
      name: u.engine === 0 ? 'Engine Tune · Stage 1' : u.engine === 1 ? 'Engine Tune · Stage 2' : 'Engine Tune · Maxed',
      desc: u.engine >= 2 ? 'Maximum +20% top speed and +24% acceleration installed.'
        : `Upgrade to Stage ${u.engine + 1} (+${(u.engine + 1) * 10}% top speed & +${(u.engine + 1) * 12}% acceleration).`,
      price: u.engine === 0 ? 900 : u.engine === 1 ? 1800 : 0,
      label: u.engine >= 2 ? 'Maxed' : `Install`,
      disabled: u.engine >= 2,
      run: () => {
        const cost = u.engine === 0 ? 900 : 1800;
        if (!eco.spend(cost)) return fail('Not enough cash');
        v.applyUpgrades({ ...u, engine: u.engine + 1 });
        return ok(`Engine Stage ${v.upgrades.engine} installed`);
      },
    },
    {
      id: 'cust_brakes',
      preview,
      name: 'Sport Brakes & Suspension',
      desc: u.brakes >= 1 ? 'Installed — +18% braking force and +10% cornering grip.' : 'Shorter stopping distance (+18% brakes) and tighter corner grip (+10%).',
      price: u.brakes >= 1 ? 0 : 750,
      label: u.brakes >= 1 ? 'Installed' : 'Install',
      disabled: u.brakes >= 1,
      run: () => {
        if (!eco.spend(750)) return fail('Not enough cash');
        v.applyUpgrades({ ...u, brakes: 1 });
        return ok('Sport brakes installed');
      },
    },
    {
      id: 'cust_tires',
      preview,
      name: 'Armored Run-Flat Tires',
      desc: u.tires >= 1 ? 'Installed — immune to police spike strips.' : 'Reinforced tires that cannot be shredded by police spike strips.',
      price: u.tires >= 1 ? 0 : 1100,
      label: u.tires >= 1 ? 'Installed' : 'Install',
      disabled: u.tires >= 1,
      run: () => {
        if (!eco.spend(1100)) return fail('Not enough cash');
        v.applyUpgrades({ ...u, tires: 1 });
        return ok('Armored run-flat tires fitted');
      },
    },
  ];
  if (supportsSpoiler(v.type)) {
    const nextSpoiler = u.spoiler === 'none' ? 'street' : u.spoiler === 'street' ? 'gt' : 'none';
    const cost = nextSpoiler === 'street' ? 450 : nextSpoiler === 'gt' ? 850 : 0;
    const labelMap = { street: 'Fit Street Wing', gt: 'Fit GT Wing', none: 'Remove Wing' };
    items.push({
      id: 'cust_spoiler',
      preview: { ...preview, spoiler: nextSpoiler },
      name: `Rear Spoiler (${u.spoiler.toUpperCase()})`,
      desc: nextSpoiler === 'none' ? 'GT wing fitted — remove to return to stock deck.' : `Cycle rear wing style (Current: ${u.spoiler}).`,
      price: cost,
      label: labelMap[nextSpoiler],
      run: () => {
        if (cost > 0 && !eco.spend(cost)) return fail('Not enough cash');
        v.applyUpgrades({ ...u, spoiler: nextSpoiler });
        return ok(nextSpoiler === 'none' ? 'Spoiler removed' : `${nextSpoiler.toUpperCase()} spoiler fitted`);
      },
    });
  }
  if (!v.type.tracked) {
    const order = ['stock', 'chrome', 'gold', 'dark'];
    const nextRim = order[(order.indexOf(u.rims) + 1) % order.length];
    const cost = nextRim === 'stock' ? 0 : nextRim === 'gold' ? 450 : 350;
    items.push({
      id: 'cust_rims',
      preview: { ...preview, rims: nextRim },
      name: `Wheel Rims (${u.rims.toUpperCase()})`,
      desc: `Switch wheel rim finish to ${nextRim} (Current: ${u.rims}).`,
      price: cost,
      label: nextRim === 'stock' ? 'Stock Rims' : `Fit ${nextRim}`,
      run: () => {
        if (cost > 0 && !eco.spend(cost)) return fail('Not enough cash');
        v.applyUpgrades({ ...u, rims: nextRim });
        return ok(`${nextRim} rims fitted`);
      },
    });
  }
  return items;
}

function garageShop(game) {
  const eco = game.economy;
  const S = game.layout.specials.garage;
  const showroom = Object.values(VEHICLE_TYPES).filter((t) => t.price > 0).map((t) => ({
    id: 'buy_' + t.id,
    preview: { vehicle: t.id },
    name: t.name,
    desc: `${t.desc}  Top speed ${Math.round(t.maxSpeed * 3.6)} km/h · Durability ${t.hp}`,
    price: t.price,
    swatches: t.colors.slice(0, 6),
    label: 'Buy',
    run: (idx = 0) => {
      if (!eco.spend(t.price)) return fail('Not enough cash');
      const rec = eco.addVehicle(t.id, t.colors[idx] ?? t.colors[0]);
      const v = game.vehicles.spawnOwned(rec);
      rec.health = v.health;
      return ok(`${t.name} delivered to the garage yard`);
    },
  }));
  const mine = eco.vehicles.map((r) => {
    const t = VEHICLE_TYPES[r.type];
    const live = r.live && r.live.active && !r.live.wrecked ? r.live : null;
    const pct = live ? Math.round(live.healthPct * 100) : r.destroyed ? 0 : Math.round((Math.min(r.health, t.hp) / t.hp) * 100);
    const dist = live ? Math.hypot(live.x - S.marker.x, live.z - S.marker.z) : 9999;
    const sellPrice = Math.floor(t.price * 0.5);
    const actions = [];
    if (r.destroyed) {
      actions.push({
        label: `Recover ${fmtMoney(500)}`,
        price: 500,
        run: () => {
          if (!eco.spend(500)) return fail('Not enough cash');
          r.destroyed = false; r.health = t.hp; r.x = null;
          game.vehicles.spawnOwned(r);
          return ok(`${t.name} recovered`);
        },
      });
    } else {
      if (live && dist > 60) {
        actions.push({
          label: `Deliver ${fmtMoney(150)}`,
          price: 150,
          run: () => {
            if (live.driver) return fail('Vehicle is in use');
            if (!eco.spend(150)) return fail('Not enough cash');
            const s = game.vehicles.freeGarageSlot();
            live.place(s.x, s.z, s.yaw);
            return ok('Vehicle delivered to the garage');
          },
        });
      }
      if (live && (pct < 100 || (live.flat || 0) > 0)) {
        const cost = repairCost(live);
        actions.push({
          label: `Repair ${fmtMoney(cost)}`,
          price: cost,
          disabled: dist > 60,
          run: () => {
            if (!eco.spend(cost)) return fail('Not enough cash');
            live.repair(); r.health = live.health;
            return ok('Repaired');
          },
        });
      }
      if (eco.vehicles.length > 1) {
        actions.push({
          label: `Sell ${fmtMoney(sellPrice)}`,
          run: () => {
            if (live && live.driver) return fail('Vehicle is in use');
            if (r.live) { game.vehicles.remove(r.live); r.live = null; }
            eco.vehicles.splice(eco.vehicles.indexOf(r), 1);
            eco.add(sellPrice, 'sale');
            return ok(`${t.name} sold for ${fmtMoney(sellPrice)}`);
          },
        });
      }
    }
    return {
      id: 'own_' + r.uid, name: t.name, swatch: r.color,
      preview: { vehicle: t.id, color: r.color, spoiler: r.upgrades?.spoiler || 'none', rims: r.upgrades?.rims || 'stock' },
      desc: r.destroyed ? 'Destroyed — recover it from the impound.' : `Condition ${pct}%${live ? (dist > 60 ? ' · parked away from garage' : ' · in garage area') : ''}`,
      price: 0, actions, noPrice: true,
    };
  });
  const near = nearestVehicleTo(game, S.marker);
  return {
    id: 'garage', title: 'Dockside Garage', subtitle: 'Buy, store, customize, repair and sell vehicles',
    tabs: [
      { id: 'showroom', name: 'Showroom', items: showroom },
      { id: 'mine', name: 'My Vehicles', items: mine.length ? mine : [{ id: 'none', name: 'No vehicles', desc: 'Buy one from the showroom.', noPrice: true, price: 0, label: '—', disabled: true }] },
      { id: 'custom', name: 'Customize', items: customizeItems(game, near) },
      { id: 'repair', name: 'Repair Bay', items: repairItems(game, near) },
    ],
  };
}

function hospitalShop(game) {
  const p = game.player, eco = game.economy;
  const need = Math.ceil(100 - p.health);
  const cost = need <= 0 ? 0 : 40 + need * 3;
  return {
    id: 'hospital', title: 'St. Marina Hospital', subtitle: 'Patch yourself up',
    tabs: [{
      id: 'care', name: 'Treatment', items: [
        {
          id: 'heal', name: 'Full Treatment', desc: need <= 0 ? 'You are in perfect health.' : `Restore health to 100% (+${need} HP).`,
          price: cost, label: need <= 0 ? 'Healthy' : 'Treat', disabled: need <= 0,
          run: () => {
            if (!eco.spend(cost)) return fail('Not enough cash');
            p.health = 100;
            return ok('Fully healed');
          },
        },
        {
          id: 'adr', name: 'Adrenaline Shot', desc: 'Refill stamina and run 18% faster for 45 seconds.', price: 60, label: 'Buy',
          run: () => {
            if (!eco.spend(60)) return fail('Not enough cash');
            p.stamina = 100; p.energyBuff = 45;
            return ok('Adrenaline rush!');
          },
        },
      ],
    }],
  };
}

function gasShop(game) {
  const p = game.player, eco = game.economy;
  const near = nearestVehicleTo(game, game.layout.specials.gas.marker);
  const fuelNeed = near ? Math.max(0, 1 - (near.fuelPct ?? 1)) : 0;
  const fuelCost = near && fuelNeed > 0.02 ? Math.max(15, Math.round(fuelNeed * 95)) : 0;
  const fuelItems = near ? [{
    id: 'fuel_' + near.id,
    preview: { vehicle: near.typeId, color: near.color },
    name: `Refuel ${near.type.name}`,
    desc: fuelNeed <= 0.02 ? 'Tank is full.' : `Tank at ${Math.round((near.fuelPct ?? 1) * 100)}% — fill to 100% and cool engine.`,
    price: fuelCost,
    label: fuelNeed <= 0.02 ? 'Full' : 'Refuel',
    disabled: fuelNeed <= 0.02 || near.wrecked,
    run: () => {
      if (!eco.spend(fuelCost)) return fail('Not enough cash');
      near.refuel?.();
      if (near.drivetrain) { near.drivetrain.engineTemp = Math.min(near.drivetrain.engineTemp, 86); near.drivetrain.overheating = false; }
      return ok(`${near.type.name} refueled`);
    },
  }] : [{ id: 'fuel_none', name: 'Fuel Pump', desc: 'Park a vehicle near the pumps to refuel.', price: 0, label: '—', disabled: true }];
  return {
    id: 'gas', title: 'Roadside Market & Service', subtitle: 'Fuel, snacks, drinks and quick repairs',
    tabs: [
      { id: 'fuel', name: 'Fuel', items: fuelItems },
      {
        id: 'snacks', name: 'Snacks', items: [
          {
            id: 'burger', name: 'Cheeseburger', desc: 'Restores 25 health.', price: 25, label: 'Eat',
            run: () => {
              if (p.health >= 100) return fail('Already at full health');
              if (!eco.spend(25)) return fail('Not enough cash');
              p.heal(25);
              return ok('+25 health');
            },
          },
          {
            id: 'energy', name: 'Energy Drink', desc: 'Refills stamina and speeds you up for 30s.', price: 20, label: 'Drink',
            run: () => {
              if (!eco.spend(20)) return fail('Not enough cash');
              p.stamina = 100; p.energyBuff = 30;
              return ok('Feeling energised!');
            },
          },
        ],
      },
      { id: 'repair', name: 'Repair Service', items: repairItems(game, near) },
    ],
  };
}

function clothesShop(game) {
  const eco = game.economy;
  const tabs = [['shirt', 'Tops'], ['pants', 'Pants'], ['hat', 'Hats'], ['shoes', 'Shoes']].map(([slot, name]) => ({
    id: slot, name,
    items: CLOTHING.filter((c) => c.slot === slot).map((c) => {
      const owned = eco.owns(c.id), eq = eco.equipped[slot] === c.id;
      return {
        id: c.id, name: c.name, swatch: c.color || 0x888888, price: owned ? 0 : c.price, noPrice: owned,
        preview: { outfit: eco.outfitFor({ ...eco.equipped, [c.slot]: c.id }) },
        desc: eq ? 'Currently worn' : owned ? 'Owned' : 'Not owned',
        label: eq ? 'Worn' : owned ? 'Wear' : 'Buy', disabled: eq,
        run: () => {
          if (!owned) {
            if (!eco.buyClothing(c.id)) return fail('Not enough cash');
          }
          eco.equip(c.id);
          return ok(owned ? `Wearing ${c.name}` : `Bought and wearing ${c.name}`);
        },
      };
    }),
  }));
  return { id: 'clothes', title: 'Urban Threads', subtitle: 'Customise your look', tabs };
}

function ammoShop(game) {
  const eco = game.economy, p = game.player;
  const guns = Object.values(WEAPONS).filter((w) => w.price > 0).map((w) => {
    const owned = !!eco.weapons[w.id]?.owned;
    return {
      id: 'w_' + w.id, name: w.name, desc: owned ? 'Owned' : w.desc, price: owned ? 0 : w.price, noPrice: owned,
      preview: { weapon: w.id },
      label: owned ? 'Owned' : 'Buy', disabled: owned,
      run: () => {
        if (!eco.spend(w.price)) return fail('Not enough cash');
        eco.weapons[w.id] = { owned: true, mag: w.mag || 0, reserve: w.packSize || 0 };
        game.combat.refreshWeaponState();
        return ok(`${w.name} purchased`);
      },
    };
  });
  const ammo = Object.values(WEAPONS).filter((w) => w.type === 'ranged').map((w) => {
    const st = eco.weapons[w.id];
    const owned = !!st?.owned;
    const full = owned && st.reserve >= 300;
    return {
      id: 'a_' + w.id, name: `${w.name} Ammo ×${w.packSize}`, desc: owned ? `You carry ${st.mag}/${st.reserve}` : 'Requires the weapon', price: w.packPrice,
      label: owned ? (full ? 'Full' : 'Buy') : 'Locked', disabled: !owned || full,
      run: () => {
        if (!eco.spend(w.packPrice)) return fail('Not enough cash');
        st.reserve += w.packSize;
        game.combat.refreshWeaponState();
        return ok(`+${w.packSize} ${w.name} rounds`);
      },
    };
  });
  const armor = [{
    id: 'armor', name: 'Body Armor', desc: `Absorbs 70% of damage until depleted. Current: ${Math.round(p.armor)}/100`, price: 250,
    label: p.armor >= 100 ? 'Full' : 'Buy', disabled: p.armor >= 100,
    run: () => {
      if (!eco.spend(250)) return fail('Not enough cash');
      p.armor = 100;
      return ok('Armor equipped');
    },
  }];
  return {
    id: 'ammo', title: 'Gun & Ammo', subtitle: 'Weapons, ammunition and protection',
    tabs: [{ id: 'weapons', name: 'Weapons', items: guns }, { id: 'ammo', name: 'Ammunition', items: ammo }, { id: 'armor', name: 'Armor', items: armor }],
  };
}

export const SHOP_BUILDERS = { garage: garageShop, hospital: hospitalShop, gas: gasShop, clothes: clothesShop, ammo: ammoShop };

export function getShop(game, id) {
  return SHOP_BUILDERS[id](game);
}

export const SHOP_META = {
  garage: { label: 'Garage', color: '#f2b200', icon: 'G' },
  hospital: { label: 'Hospital', color: '#ff4d4d', icon: '+' },
  gas: { label: 'Gas Station', color: '#ff8a3c', icon: '⛽' },
  clothes: { label: 'Clothing Store', color: '#ff5fb0', icon: 'C' },
  ammo: { label: 'Gun & Ammo', color: '#9bd13a', icon: 'A' },
};
