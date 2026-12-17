# Lite City architecture

Lite City runs one local simulation. WebGL 2 and Canvas 2D render the same Three.js scene, vehicle poses and camera. Changing the graphics preset does not create another game or reset the save.

## From input to a frame

| Owner | Responsibility | Boundary |
| --- | --- | --- |
| `core/Game.js` | Session lifecycle, input sampling, pause and timing | Supplies elapsed time and invokes systems in order |
| `physics/PhysicsWorld.js` | Rapier contacts and fixed stepping | Calls pre-step and post-step hooks at 60 Hz |
| `vehicles/RoadDynamics.js` | Local speed, lateral slip, braking and steering | Pure calculation with a caller-owned result object |
| `ai/DrivingPolicy.js` | Route selection, turning, approach speed and following distance | Reads the road graph and traction model, without rendering or physics side effects |
| `world/CityLayout.js` | Seeded blocks, lanes, surface types and heights | The rendered curbs and driveways use the same footprints as the ground queries |
| `world/Environment.js` | Time, sky, rainfall, road moisture and visibility | Exposes normalized weather factors for traffic, handling and visual effects |
| `player/ThirdPersonCamera.js` | Look input, speed and slip response, wall avoidance | Observes the simulated pose and writes the camera |
| `core/RenderPipeline.js` or `core/software/CanvasPipeline.js` | Draw the completed frame | Both implement `apply`, `resize` and `render` |

The game samples controls before stepping physics. Each tick converts the driven car's world velocity into forward and lateral components. The driving model adjusts those components using the surface, retained moisture and brake demand. Rapier resolves collisions, then post-step code reads the resulting pose. Steering and stopping distances are tuned for short city blocks. This is a simplified tire model.

Traffic runs at the same fixed rate. A driver chooses an outgoing lane before arriving at a junction, signals, slows for turns and obeys lane obstructions. Blocked cars can be recycled after 16 seconds only when out of view and farther than 45 metres from the player. A stationary queue close to the player stays solid. Pedestrians use their own pace, allow space for slower walkers and move faster during rain.

## Rendering choices

- **WebGL 2** uses shared geometry and materials. Sedan, convertible, SUV and coupe cross sections in `vehicles/Coachwork.js` follow the axle and wheel dimensions in `VehicleTypes.js`. Changing quality replaces the paint material while retaining body damage.
- **Wet pavement** on High uses one mirrored camera over the road plane. The longer edge of its shared texture is 512 pixels. Captures update at most 20 times per second during steady camera sizing. The capture skips road surfaces, rain streaks, markers and shadow updates. A projection matrix stays paired with the captured texture. The target is released when the road dries or quality drops. Raised parking lots approximate the same plane.
- **Buildings** use atlas-aligned window lighting and a view-dependent rear wall to suggest interior depth. These windows are visual details. Buildings have no walkable rooms.
- **Software rendering** is loaded on demand if the canvas cannot supply WebGL 2. It clips triangles against the near plane, interpolates texture coordinates in perspective, tests reciprocal depth and draws sky into uncovered pixels. The pixel budget starts at 360,000 before resolution scaling. This path simplifies materials and distant objects and omits GPU post-processing, live planar reflections and the 3D shop preview. WebAssembly and Canvas 2D are still required.

## City expansion and characters

- The signed indices in `world/CityLayout.js` keep the first 36 blocks and legacy landmarks at fixed coordinates. The extension has a separate random seed. Rendering, traffic and minimap bounds all read the same grid.
- `world/Navigation.js` builds an undirected road graph plus the two runway connections. The GPS projects the player and destination onto road segments and uses Dijkstra’s algorithm between the segment endpoints. Green on-foot goals use a direct bearing.
- `missions/Coast.js` describes the routes. `CoastMission` owns stop timers, optional unordered groups, cargo damage subscriptions and cleanup. The circuit reuses the timed checkpoint runner. Vehicle travel checks occupancy before moving the driven car.
- `world/DistrictLandmarks.js` batches structural members, counter-rotates wheel cabins, and owns the aircraft and light-show sequences. The finale camera yields to player input and respects reduced motion.
- `world/AmbientLife.js` loads the coastal patrol asynchronously. A failed GLB request leaves the rest of the city running. `HarborPatrol.js` samples the exported rotor clip with a Three.js animation mixer and uses the same simulation time for the flight and lights. `PatrolRoute.js` aligns the nose with the route tangent and banks into turns. `PatrolLights.js` attaches the navigation lights, beacon and searchlight to four Blender empties. The beam and pool share an endpoint just above the water. The four light quads follow the aircraft's fog limit on both renderers.
- `player/CharacterRig.js` connects elliptical profiles with shared normals and two-joint blends. Separate ankles roll through strides. A shared eye bone blinks. The character shader separates skin, hair and fabric within the same mesh. The software renderer shades the deformed normals of nearby characters.

## Travel, races and social activities

- `world/CoastRoad.js` samples interpolated centerlines and indexes segments in 48 m cells. The asphalt, road markings, navigation graph, atlas and race gates use these points. `world/Waterways.js` supplies river and lake banks to the map, mesh and physics queries. Bridge decks take priority over water. Wave amplitude uses per-vertex depth.
- `ui/CityAtlas.js` draws terrain once. `Minimap.js` draws routes and separates overlapping pins at display time. Pointer hit testing maps each displaced pin to the underlying world coordinate.
- `missions/Rivals.js` advances two non-contact drivers by arc length with turn-dependent speeds. They use disabled physics bodies outside the traffic pool. Completion, timeout and abort release both meshes and drivers. `world/Transit.js` shares the six stop positions between the bus mission and street furniture.
- `social/CityLife.js` owns the companion, travel and activity state. `world/BeachClub.js` owns the venue, patrons and lights. The camera distance gates crowd updates. Dancing uses two skeletal animation clips and a local Web Audio rhythm. The companion changes parent when getting into a vehicle. A motorcycle has no passenger pose.

## Touch and mobile

- `ui/TouchControls.js` draws the floating joystick, look pad and action buttons. It does not read gameplay state. It calls `Input.virtualAction` and `Input.virtualKey`, which fill the same key and mouse sets as a keyboard, so rebinding, menus and every system behave identically. `Input.enableTouch` marks the session as touch. Look deltas then always apply and pointer lock is never requested.
- `Game` shows the overlay only while playing with no menu open, and swaps the on-foot and driving button sets with the vehicle state. Held buttons are released whenever the layout changes.
- The Android app is the same Vite bundle in a Capacitor WebView (`android/`). `MainActivity` locks landscape, enters immersive mode and maps the back button to the game's Escape handling. `ui/AndroidApp.js` exposes the same bridge as the Electron preload so **Settings → App** works on both. It reads the latest GitHub release and opens its APK in the browser.

## Session and save compatibility

`world/HarborStart.js` manages an isolated preview car with its physics body disabled. Starting a new game activates the player's chosen car at the harbor. The time picker affects the preview and new games. Continuing uses the saved clock.

The existing `litecity.save.v1` record has four optional additions. `life` holds happiness, relationship, date count and companion presence. Session-only buses and race opponents are excluded. `economy.driver` selects a character. Missing values select Kai while retaining equipped clothes. `drivingUid` refers to an available owned car. Missing or unavailable cars fall back to the saved player position. `weather` contains the weather state, time until the next transition and road moisture. A manual weather selection takes priority. Old records load without these fields. Saves remain scoped to one browser origin and are not synchronized between deployments.

## Verification

Run `npm ci`, `npm test` and `npm run build`. The test suite uses Node's built-in runner. It covers all nine vehicle types, 143 intersections, all six coastal missions, the bus shift, social saves, parkway crossings, race gates, cargo damage, routing, joint weights, character persistence, stationary queues, driveway heights, reverse camera thresholds, animation drift, weather restoration, reflection cleanup and software depth and clipping.

For a visual check use `npm run preview` with a disposable browser profile.

1. Select each harbor time, start a drive, brake, reverse and stop. Check that the camera holds direction near zero speed.
2. Use **F** to exit and re-enter, then open **M** and set a waypoint. Verify that pausing freezes the clock.
3. On WebGL 2, select **High** and **Storm**. Observe reflections through a turn. Switch to **Medium** and back and check that the car and lighting remain visible.
4. Save while driving an owned car, return to the title and select **Continue**. Check the position, clock and weather.
5. With WebGL 2 disabled in a test profile, confirm the city opens, driving works and unsupported graphics options are disabled.
