# Lite City

Explore Lite City on foot, by road, by sea or by air in this original, single-player 3D browser game. Lite City combines a procedural city with an animated Blender helicopter, Three.js rendering, Rapier physics and Web Audio.

## Lantern Hill and the harbour

Open **City Life** with **L**, the touch shortcut or **Esc → City Life**. Most trips require a clear wanted level and no active mission or service job.

- **Freight**. Pick **Notice GPS** and go to the Marina board on foot. Press **E** to collect an order. Drive south across the west waterfront bridge or walk down Marina Pier to the ferry sign. Use **E** at the destination. The boatyard repairs damaged rentals and moors them on the east dock. At the lookout, talk to Tomas and Lia. **E** skips their meeting.
- **Last Ferry**. Your first successful rescue by bus or boat determines the pier notice, café conversation and next freight job for that save slot. A failed rescue opens a relief job. Retry the rescue to help the crew. Mission replays keep the original decision.
- **B1 parking**. Choose West or East ramp GPS. Stop under the arch in an owned vehicle under 2.2 m and press **E**. Follow the underground route bar. Stop near the teal bay and use **F** to park. Walk to either ramp and use **E** to exit. Return on foot and press **F** near the bay to reclaim the same car. There is one reserved space per save.
- **Repairs**. The Dockside Garage offers individual lamp, tyre and paint repairs. Damage left untreated stays on the car when you save. Witnesses can report a vehicle description or a sound. During a search, the map shows the last known area.
- **Flight**. Select a plane or helicopter at Pacific Airfield. Hold **W** and **Space** to take off. Follow the heading to North Breakwater. Use **C** to descend and slow down over the strip. Raise the nose for another pass if needed. Land and stop for $420. **V** changes view, **R** resets the flight and **E** ends the rental.
- **Sedan test course**. Compare four-wheel suspension and a level chassis over a curb, slope, ramp and bridge. **Space** brakes, **F** resets and **E** returns. The experiment is separate from street driving.
- **Director replay**. On WebGL, pause and select **City Life → Director replay**. Drag to orbit, use the arrows to pan, scrub the timeline, select slow motion or download a PNG. **Return** or **Esc** resumes gameplay. The buffer holds up to 15 seconds on desktop and 6 seconds with touch controls. Indoor trips and the meeting are excluded.

On a standard controller use the left stick to move or steer, right stick to look, **X** to interact, **Y** to enter or leave a vehicle, **A/B** to rise or dive, and the triggers to accelerate or brake. **Start** pauses and the D-pad navigates menus. Settings include separate look sensitivity, touch button sizing, toggle aim, flight assistance, reduced motion, key bindings and subtitle size.

## Other activities

- Open **City Life** outside missions and police pursuits. Use **GPS** to find the house, market or café entrance, or **Visit** to enter directly. Owned properties pay 5% of their purchase price per completed mission.
- Take a jet ski or speedboat from the Marina. Press **F** to disembark or **E** to end the trip. The street simulation continues during trips.
- Start a **Firefighter** or **Paramedic** shift from City Life. Stop within 12 metres of the GPS destination for four seconds before 150 seconds elapse to earn $350. Leaving the truck cancels the call.
- In **Package Run**, use Interact after pickup to divert supplies to the clinic for one free ambulance treatment. Stay on the original route for a time bonus. Coastal jobs retain completed stages on retry. The final campaign mission unlocks replay selection.
- Stop the bus at a marked coastal stop to pick up a passenger. Wait for boarding before leaving. The passenger gets off at the next stop.

## Development and testing

See [Harbour development notes](HARBOR.md) for the scene editor, temporary mission previews, original Blender sources, release checks, and physical Android session runner.

## Quick start

Use Node.js 20.19+ on the 20.x line or 22.12+ on newer lines. Use a desktop browser with a keyboard and mouse. WebGL 2 provides full lighting. When WebGL 2 is unavailable, a Canvas 2D renderer draws the same world at reduced detail.

```bash
npm ci
npm run dev
```

Choose **Kai** or **Mira**, use the arrows to preview five starting cars, choose a time of day and select **New game**. The Volta R is the default car at Bayside Harbor. **Continue** loads your saved time and progress. Saves are local to the browser and site address. A new game replaces the current save after confirmation.

Select **Night** on the title screen to replay the helicopter flyby and see its beacon and searchlight. During play, watch from the end of the main pier. The helicopter circles the coast every 62 seconds. The flyby is hidden when your system requests reduced motion.

Try **Settings → Graphics → Weather → Storm**, then return to clear weather. Watch the road dry and compare braking on the same stretch of road. The **High** preset adds reflections of nearby buildings and traffic in wet asphalt.

Run `npm test` for automated checks and `npm run build` for the production bundle. Use `npm run preview` to serve it locally, or upload the contents of `dist/` to a static host. See [Architecture](ARCHITECTURE.md) for system boundaries, rendering tradeoffs and verification steps.

## Windows desktop app, self-updater and uninstall

Download the latest Windows installer (`Lite-City-Setup-x.y.z.exe`) from [GitHub Releases](https://github.com/dcquijano/Lite-City/releases).

* **Install** – Run the setup wizard to choose an install location and create Start Menu and Desktop shortcuts. Press **F11** or **Alt+Enter** in game to toggle fullscreen.
* **Self-update** – Installed builds automatically check GitHub Releases for newer versions on launch and expose **Check for updates**, download progress, release notes and **Restart & install** directly in the main menu and **Settings → App**. Updates use differential blockmaps and SHA-512 verification while preserving your saved progress.
* **Uninstall** – Remove Lite City from **Settings → App → Uninstall…**, the **Uninstall Lite City** Start Menu shortcut, or Windows **Settings → Installed apps**. Manual uninstall asks whether you want to keep or remove saved progress and local settings.

To run or package the desktop app from source on Windows:

```bash
npm ci
npm run electron:dev   # Vite dev server inside Electron
npm run dist:win       # Builds release/Lite-City-Setup-<version>.exe, .blockmap and latest.yml
```

Pushing a version tag (`git tag v1.1.0 && git push origin v1.1.0`) runs [`.github/workflows/release.yml`](.github/workflows/release.yml) to test and build the Windows installer and the Android APK, then publish both, plus the updater metadata, to a single GitHub Release.

## Android app

Download `Lite-City-x.y.z.apk` from [GitHub Releases](https://github.com/dcquijano/Lite-City/releases), allow **Install unknown apps** for your browser or file manager, and open the file. The game runs fullscreen in landscape and needs Android 8.0 or newer. A recent phone is recommended. The first launch benchmarks your device and picks a graphics tier, and you can change it under **Settings → Graphics**.

* **Move** – Touch and drag anywhere on the left half of the screen to get a floating joystick. Push it all the way out to sprint on foot.
* **Look** – Drag on the right half of the screen.
* **Actions** – Round buttons on the right: `FIRE`, `JUMP`, `USE` (E), `CAR` (F), `AIM`, `RELOAD`, `GUNS` and `DUCK` on foot; `GAS`, `BRAKE`, `DRIFT` (handbrake), `EXIT`, `USE`, `HORN` and `RADIO` while driving. `MAP`, `LIFE` and `PAUSE` sit along the top. The Android back button pauses and backs out of menus.
* **Update** – The game checks GitHub Releases on launch. **Settings → App** shows a newer APK and opens its download in your browser. Uninstall by touching and holding the app icon.

The touch controls also appear in any mobile browser, and on a desktop browser with `?touch=1` added to the address.

```bash
npm run android:sync                 # build the web bundle and copy it into android/
cd android && gradlew assembleRelease # needs JDK 17+ and the Android SDK; the APK lands in android/app/build/outputs/apk/release
node tools/generate_icon.mjs --android  # regenerate the launcher icons
```

Release builds are signed with the key in the `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` repository secrets. Without them the workflow falls back to a throwaway debug key, and phones will refuse to install that APK over one signed with a different key.

## SWAT, army and deep water

At four stars, SWAT officers with SMGs and armored trucks join the pursuit. Five stars brings more trucks. At six stars, army rifle squads and two tanks arrive with SWAT support. Watch the response name beside the stars. Break line of sight to lower your wanted level.

You can try both vehicles in the **Midtown Police Station** yard. Press **F** to enter. **H** or **HORN** toggles the SWAT truck's siren and lights. In the tank, turn the hull with **A/D**, look around to aim the turret, and use **left mouse** or **FIRE** for the cannon. It reloads automatically. **Urban Threads** sells matching vests, helmets, pants and boots. Uniforms are cosmetic.

Walk into the river, lagoons or sea to wade. At 1.3 m the player swims automatically and the HUD shows water depth. Hold **Shift** or push the touch stick fully to swim faster. The river reaches 9 m and the sea reaches 34 m. Deep water floods vehicles and releases the driver. Use bridges for a dry crossing.

## Diving and treasure

Hold **C** to dive, release to stay at your depth and hold **Space** to surface. On touch, use **DIVE** and **RISE**. Watch your depth, bottom depth and air in the HUD. Air lasts about 40 seconds. The player automatically ascends when it runs out.

Open **L → City life** and visit **Prism Reef** or **Sunken Court**. Both sites are part of the expanded southern ocean. Look for the orange buoy and dive about 30 metres below it to recover a gold relic worth $3,500. Each pays once per save. Watch for the animated manta over the reef.

## Cheat codes

Open **Esc → Stats**, press the backtick key during play, or **type any code directly on your keyboard during live gameplay** (for example `HESOYAM`, `CLEARWANTED`, or `SPORTS`). Enter a toggle again to turn it off. Toggle effects reset on load. Money, weapons, ammo and repairs use normal saving.

| Code | Effect |
| --- | --- |
| HESOYAM | Restore health and armor, repair your vehicle and add $250,000 |
| GODMODE | Toggle damage protection for yourself and your current vehicle, unlimited air and immunity to arrest. Vehicles still flood. |
| INFINITEAMMO | Toggle infinite ammunition and skip reloads |
| CLEARWANTED | Clear wanted stars and active pursuit |
| GUNS | Get all weapons and ammo |
| GILLS | Toggle unlimited air |
| SWAT | Set wanted level to four stars |
| ARMY | Set wanted level to six stars |
| TANK | Spawn an army tank nearby |
| SPORTS | Spawn a tuned sports car nearby (GT spoiler, gold rims, run-flat tires) |
| SUNNY | Switch to clear morning weather |
| STORM | Trigger a heavy coastal storm and lightning |
| NIGHT | Jump to night lighting |
| NOFLATS | Repair flat tires and fit spike-proof run-flat tires on your current vehicle |
| FASTCAR | Install max Stage 2 engine and sport brakes on your current vehicle |

## City life

Press **L** or open **Esc → City life**. Use **Invite Lia** to bring your wife along on foot or in a passenger seat. Choose **Visit** to travel to Happiness, the juice bar or the marina. Choose **GPS** to drive there yourself. At Happiness, press **G** on foot to dance. At the counter press **E** to order a mango cooler for $10 per person. Walk to the end of the marina pier and press **E** for sunset. Your happiness, relationship, dates and invitation are saved. **Return to car** takes you back to an available owned car.

**Drive bus** puts you behind the wheel for a free drive. When Coastliner 02 unlocks, press **E** at the depot in a bus to start the shift. Hold the bus still for two seconds at each of the six waterfront stops. When a race unlocks, drive to the start in a car. Two non-contact rivals follow each course. You earn a $1,500 bonus for first place or $500 for second. Wins and best times persist. Quick travel is available between missions with a clear wanted level.

| Event | Course | First base payout |
| --- | --- | --- |
| Coastliner 02 | Six stops from Happiness Beach to East Terminal | $1,800 |
| Pacific Sprint | Runway acceleration challenge | $950 |
| Solara Switchbacks | Western bends to the northern ridge | $1,900 |
| Crown to Coast | Eastern parkway to Port Cobre | $2,300 |

## Vista Parkway

The 2.97 km parkway skirts the forest, crosses the river and winds around the airfield and Mirror Lake. Seven links connect it with the original grid. Press **M** to explore the map. Select a pin to navigate to its exact location, including when nearby pins have been moved apart.

## The coastal expansion

Press **E** in your starting car to begin **Opening Night**. Follow the gold route, stop inside the blue ring, then use **F** to step out and walk to the green markers. The short finale shot ends when you move the mouse or press a key.

Only the first unfinished mission is visible. Follow the gold route and press **E** at its starting point. The next mission appears after completion. **Esc → Missions** shows the current objective. **M** opens the city map. Manual waypoints take priority over the automatic mission route.

| Mission | Objective | First base payout |
| --- | --- | --- |
| Opening Night | Deliver passes and start the Solara wheel show | $1,200 |
| Longshore Shift | Park at the docks and inspect both cranes on foot | $1,650 |
| Cold Chain | Keep a refrigerated shipment intact on the way to St. Marina | $2,350 |
| Clear for Takeoff | Check the runway lights and reach 85 km/h at the center | $2,400 |
| Crown Circuit | Complete a 16-gate race from the beach through the towers | $2,900 |
| Last Light | Sync three feeds in any order and return for the festival | $4,100 |

## Controls

| Key | Action |
| --- | --- |
| `W A S D` | Move on foot. In a vehicle, accelerate with `W`, steer with `A` and `D`, brake or reverse with `S`. |
| Mouse (or arrow keys) | Camera |
| `Shift` | Sprint (uses stamina) |
| `Space` | Jump · handbrake in a vehicle |
| `C` / `Alt` | Crouch / walk slowly |
| `L` | City life, spouse, visits, transit and races |
| `G` | Dance on foot or stop dancing |
| `F` | Enter / exit vehicle (hijack NPC cars) |
| `E` | Interact — shops and mission starts |
| `Left Mouse` / `Right Mouse` | Attack / aim |
| `R` | Reload |
| `Tab` (or `1`-`5`, mouse wheel) | Weapon selection |
| `H` | Horn or toggle emergency siren |
| `Q` | Radio on / next station / off |
| `M` | World map (click to set a waypoint) |
| `Esc` | Pause menu |
| `` ` `` or type code | Cheat codes — press `` ` `` or type any cheat code (`HESOYAM`, `GODMODE`, `CLEARWANTED`, etc.) directly during gameplay |

The browser releases the mouse when you press `Esc`, which opens the pause menu. Click the game (or press *Resume*)
to capture the mouse again. If pointer lock is unavailable the game falls back to free-look mouse movement and the
arrow keys always rotate the camera.

## What is in the game

* **City** – 12 × 10 block procedural city with an offshore fishing village (**Midtown** downtown, **Oakwood** residential,
  **Eastside Industrial**, **Bayside Harbor** waterfront, **Eastway** highway, **Solara Beach**, **Port Cobre**, **Crown Heights**, **Pacific Airfield**, **Vista Parkway** and **Lantern Hill**), encircled by distant coastal hills and
  background skyline. Features PBR asphalt roads with macro-variation, lane arrows, crosswalks, manholes, and 14 cm granite
  curbs; modular buildings (plinth bases, recessed normal-mapped windows with per-window randomized night lighting, belt
  courses, parapets, cornices, balconies, AC units, rooftop HVAC/water towers, storefronts with awnings and a shared sign
  atlas); instanced street furniture (hydrants, bins, benches, bus stops, signs, barriers, fences, dumpsters, containers,
  billboards, power lines) plus a small pool of real night streetlights; alpha-tested wind-swaying trees, palms, bushes,
  and near-player grass tufts; and a waterfront with boardwalk, twin piers, lighthouse, moored bobbing boats, wet sand,
  and dual-normal-map Fresnel/foam ocean water.
* **Player & NPCs** – 17-bone rigged `SkinnedMesh` characters (1 draw call each) with a `THREE.AnimationMixer`
  crossfade state machine (idle, walk, run, sprint, jump start/air/land, crouch, aim, shoot, reload, 3-hit melee combo,
  hit flinch, ragdoll death collapse, vehicle enter/drive/ride), head look-at, footsteps by surface (asphalt, concrete,
  grass, sand, wood, water), swimming, treading water, civilian, police, SWAT and army outfits, and 3-tier distance LOD.
* **Vehicles** – 11 vehicles (Reef Spider, Volta R, Summit LX, Coastliner 02, sedan, sports car, police cruiser, SWAT armored truck, army tank,
  pickup truck with rollbar, motorcycle with leaning rider) with reflective cabin glass, side mirrors, `LC 4820` license
  plates, 4-channel lights (headlights + real `SpotLight` pool on Medium/High, taillights/brake boost, reverse, blinking
  indicators), vertex-displacement crash dents, cracked windshields, suspension heave/roll/pitch weight transfer,
  speed-sensitive steering, handbrake drifting, and pooled tire smoke, skid marks, dust, water splashes, sparks, exhaust,
  bullet impact decals, brass shell casings, and muzzle flash lights.
* **Pedestrians** stroll, walk or jog at different speeds. At crossings they look both ways.
  People taking a break may stretch, wipe their brow or check the time. Friendly locals can wave as you pass.
  Pedestrians flee from gunfire, explosions and dangerous traffic. Some fight back.
* **Traffic** fills nearby streets and the road ahead. At 100% density the game targets 20 vehicles on Low,
  28 on Medium and 34 on High. The traffic slider ranges from 0% to 200%. Parked cars and police pursuits
  are separate from these targets.
  Traffic follows lanes, obeys traffic lights, yields to emergency sirens, overtakes stalled or slower vehicles when oncoming lanes are clear, can suffer roadside breakdowns with blinking hazard lights and hood steam, and sends drivers out to inspect minor accidents or flee heavy crashes. Everything is spawned/despawned around the player and pooled.
* **Combat** – fists, bat, pistol, SMG and shotgun with ammo, reloading, spread, recoil and hit-scan damage.
* **Wanted system** – Six stars. Witnessed crimes escalate from patrol cars to police roadblocks and spike strips (3 stars),
  SWAT trucks and a pursuit helicopter with a night searchlight (4 stars), coordinated flanking pursuits (5 stars), and army
  checkpoints, tanks and a military gunship helicopter (6 stars). Breaking line of sight sends units to sweep your last known
  location while the stars cool down. Getting arrested surrenders you into custody and respawns you at the police station with a fee.
* **Missions** – Sixteen missions including the three rival races, the bus route, the six coastal missions and Package Run (delivery), Downtown Taxi, Midnight Circuit (street race), Grand Collection (vehicle
  collection), Hot Pursuit (police escape), Beach Dash (checkpoint sprint) plus 12 hidden packages (exploration
  challenge). Each has markers, objectives, timers, rewards, fail conditions and *Retry / Restart / Abort*.
* **Economy** – cash, mission rewards, vehicles (buy, customize with live 3D previews of paint, custom rims, rear spoilers, engine, brakes and run-flat tires, repair body and flat tires, sell, recover), healing, armor, weapons, ammunition and
  clothing customisation. Progress is saved across 3 slots in `localStorage` with automatic rolling backups and JSON export/import (autosave every 45 s, on shops/missions, and manually from
  the pause menu).
* **Environment & Ambient Life** – smooth day/night cycle with golden hour, blue hour, and night colour grading; procedural sky gradient dome, dynamic sun & moon, stars, clouds, horizon-matched fog, PMREM sky image-based lighting (`IBL`); 5 smooth weather states (**Clear**, **Overcast**, **Light Rain**, **Storm** with sky/world lightning flashes & distance-delayed thunder, and **Fog**); instanced wind-slanted rain streaks and ground rain splashes; wet PBR road & sidewalk shaders with darkened albedo, lowered roughness, and noise-masked rippling puddles; night emissive neon storefront & landmark accents, volumetric additive streetlight cones, wet-road light pooling, lit windows, and vehicle headlights; plus ambient flocking birds, wind-rippling landmark flags, rising downtown/industrial steam vents, and distant night sirens.

## Performance design

* Procedural city merged into one geometry per city block (frustum + distance culled); trees are instanced per block,
  streetlights/traffic-light lamps/glow pools are instanced globally.
* Shared materials, tiny power-of-two canvas textures with mip-maps (no big texture downloads), vertex-coloured low-poly
  characters and vehicles (≈6 draw calls each), cached ref-counted vehicle geometry that is disposed when unused.
* **Colour & shading** – linear lighting with `SRGBColorSpace` output, `ACESFilmicToneMapping` with time-of-day exposure adaptation, PBR `MeshStandardMaterial` surfaces, and clearcoat `MeshPhysicalMaterial` car paint on High.
* **Tiered shadows & post-FX** – contact blob shadows (`Low`), texel-snapped `1024×1024` directional shadow map (`Medium`), and 3-cascade `CSM` (`High`). Post-processing (`UnrealBloomPass`, time-of-day colour grading, vignette, `OutputPass`, and optional 4× MSAA) runs only on `High`.
* **Quality tiers & Auto benchmark** – on first WebGL launch (`settings.fresh`), a ~3 s frame-time benchmark picks `Low`, `Medium`, or `High` automatically (or re-run via *Auto* in Settings). A frame-time EMA dynamic-resolution governor adjusts internal render scale (`55%–100%`) when frame time drifts past the tier target.

| Tier | Res scale | Draw dist | Shadows | IBL | Post-FX | Pedestrians / Traffic at 100% | Particles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Low** | 70% | 140 m | Off (contact blobs) | Off | Off | 34 / 20 | 40% |
| **Medium** | 90% | 220 m | `1024` shadow map | On | Off | 48 / 28 | 70% |
| **High** | 100% | 340 m | 3-cascade `CSM` | On | Bloom, grade and wet-road reflections | 60 / 34 | 100% |

## Project structure

```
src/
  main.js              entry point
  core/                Game loop, input, settings, assets (procedural textures/materials), particles
  core/software/       CPU rasterizer, sky and shared-scene rendering when WebGL 2 is unavailable
  physics/             Rapier world wrapper (fixed step, rays, character controller)
  world/               city layout + builder, landmarks, environment, markers, pickups
  player/              character model/animation, on-foot controller, third-person camera
  social/              companion, dates, happiness and quick travel
  vehicles/            vehicle types, coachwork, road dynamics and vehicle ownership transitions
  ai/                  pedestrians (sidewalk rings, crossing, reactions) and lane traffic
  combat/              weapons + melee/hit-scan combat
  police/              wanted level, police cars, foot officers
  missions/            mission definitions and runtime
  economy/             wallet, inventory, shops, clothing, save system
  audio/               Web Audio synth: sfx, engine, ambience, radio
  ui/                  HUD, minimap/world map, menus, shop UI
  utils/               math, geometry builder, pools, dispose helpers
styles/                main.css, menu.css, hud.css
art/                   editable Blender source
public/assets/         game-ready models and optional textures and sounds
```

### Editing the helicopter

The browser loads `public/assets/models/coast-patrol.glb` directly. Playing, testing and building the game do not require Blender. To change the model or rotor animation, edit `art/coast-patrol.blend` in Blender 4.5 LTS. Keep the three meshes and the four light mounts named as in the source. Save the scene and export from the repository root with Blender on your PATH.

```bash
blender --background art/coast-patrol.blend --python-exit-code 1 --python tools/export_patrol.py
npm test
```

The reef manta uses animated shape keys. Edit `art/reef-manta.blend` and export to `public/assets/models/reef-manta.glb` with morph animation enabled. To regenerate both files from the procedural source, run `blender --background --factory-startup --python-exit-code 1 --python tools/build_manta.py` from the repository root.

Commit both the Blender scene and the exported GLB when you change the aircraft.

## Debugging

The running game is exposed as `window.__game` (e.g. `__game.player`, `__game.police.setWanted(3)`,
`__game.economy.add(5000)`, `__game.env.setTime(18.5, true)`, `__game.env.setWeather('storm', true)`, `__game.env.triggerLightning()`). The FPS / frame-time readout (`FPS · ms · %`) can be toggled in *Settings → Graphics*.

## Legal

All assets, names and code are original. This project is not affiliated with or derived from Rockstar Games or any of its
properties.
