# Harbour development notes

## Scene editor and mission preview

Run `npm run dev` and open the local address with `?studio` appended. Select an object on the plan to frame it in the scene. Drag to move it, or click an empty location to place the selected template. Use the controls for grid snapping, rotation, duplication, undo and road or sidewalk overlays. White dots mark entrances. An invalid draft leaves the last valid scene intact. **Clear patch** unloads the props, labels and static colliders. **Lantern Hill** reloads the bundled village.

**Review & export** downloads a JSON array. Import the file with the file picker to check it again. The editor writes no project files. The bundled props live in [lantern.json](src/world/lantern.json), with bridge, hill and GPS geometry in [Village.js](src/world/Village.js) and [Harbor.js](src/world/Harbor.js). Clearing the props leaves the terrain and road survey in place.

Each object has a unique `id`, a `type` from [Templates.js](src/world/Templates.js), metre coordinates `x` and `z`, a `turn` from 0 to 3 in quarter turns, a label and an optional numeric RGB tint. Keep the IDs used by Harbour interactions when editing the built-in patch. A stop template provides a shelter, signage, a collider and an interaction. Scheduled buses use the separate transit route data.

Choose a route and stage and select **Play stage**. In the new tab, press **Play** to start. The temporary session has its own in-memory save. The preview lists target zones and timing, and checks road access or water at the objective. Inspect unusual terrain manually. **End preview** leaves the temporary session. Direct examples include `?preview=boat&stage=1`, `?preview=bus&stage=2` and `?preview=package&stage=0`. These tools are only imported by the development server.

## Art and simulation

The original editable Blender scenes are in `art/bay-*.blend` and `art/pier-portraits.blend`. To regenerate them and the GLBs from the project root, use Blender 4.3 with `blender --background --factory-startup --python-exit-code 1 --python tools/build_harbor_fleet.py`. This overwrites the four generated scenes and exports. Keep any manual edits separately. The named pilot, cockpit, steering, gear, control surfaces and rotor nodes are used at runtime. The portraits have Blink, Speak, Smile and Surprise shapes.

The test course uses 120 Hz suspension steps on a dedicated height field. It does not change the city Rapier bodies. The B1 activity temporarily disables the owned car's street collider. A parked record restores that same car in the bay. The Director samples nearby actors and particles with a lower touch budget. It pauses simulation, uses saved visual transforms, and restores the live scene on exit. Fast-moving or distant actors can be absent from a sample.

## Verification

- `npm test` runs the Node suite. `npm run build` creates the production bundle.
- After `npm ci`, install the Playwright browser with `npx playwright install chromium`. Run `npm run check:play` for four fresh Chromium profiles. The checks use the menu, driving, touch, café, save and Continue controls. Each report under `release/` includes actions, errors, screenshots, renderer and fuel readings. The stored fraction must match exactly. A small idle allowance applies after Continue.
- For the physical session, connect one authorized Android phone with Chrome, USB debugging and ADB available. Set `ANDROID_SERIAL` if several devices are connected. Run `npm run check:android` and keep the phone unlocked in landscape. The runner uses a temporary localhost port, an ADB reverse tunnel, and a fresh Chrome tab. It sends Home and brings Chrome back during the 30-minute run. The test drives through a storm, samples crowds, invokes a vehicle impact, cycles through the café and rentals, then saves and reloads. It records frame times, JS heap when exposed, GPU resource counts, spatial audio voices, input timing and quality settings. Compare the first and last five minutes and inspect the samples for drift. Missing ADB or hardware records **untested**. This covers Chrome. Native APK behaviour needs a separate device check.

## Streaming comparison

A local Chromium SwiftShader check used 15 camera positions at 280 × 160, including an intersection turn, a rising pass over the harbour, Lantern Hill and the return to the waterfront. Both runs used the same expanded scene. Only the city streaming code changed from the previous main commit, `a2abcf5`. A synchronous pixel read forced each draw to finish.

| Measurement | Previous | Current |
| --- | ---: | ---: |
| Peak new detail selections per frame on touch | 4 | 2 |
| Peak reported JS heap, decimal MB | 199 | 188 |
| Peak registered geometries | 366 | 362 |
| Peak textures | 95 | 95 |
| First frame, ms | 3,374 | 3,462 |
| Worst frame after the first, ms | 998 | 1,015 |

The sample shows a lower peak upload budget. It did not demonstrate lower worst-case latency. Rendering through SwiftShader and forcing readback makes these timings unsuitable for estimating hardware frame rates. Physical Android and gamepad results remain unverified.
