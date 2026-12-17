# Credits & Licenses

All gameplay code, 3D geometry, city layouts, textures, shaders, UI graphics, and synthesized Web Audio sound effects in **LITE CITY** are original creations. No Rockstar Games or GTA assets, logos, fonts, maps, or phrases are used.

## Libraries & Tools

- **Three.js** (`^0.187.0`) — MIT License (including official addons under `three/addons/`: `GLTFLoader`, `CSM`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`)
- **Blender 4.5 LTS** — authoring and glTF export for the original coastal patrol helicopter and rotor animation.
- **Rapier3D** (`@dimforge/rapier3d-compat` `^0.21.0`) — Apache-2.0 License
- **Vite** (`^8.0.0`) — MIT License

## Assets & Typography

- **3D Models & Materials** — The helicopter comes from `art/coast-patrol.blend`. The game generates the remaining models at runtime.
- **Textures:** Procedurally synthesized via HTML5 Canvas (`Assets.js` — noise, façade diffuse/emissive/roughness maps, road markings, park/sand variation, radial blobs, rain/sky shaders).
- **Audio:** Synthesized offline via Web Audio API (`AudioManager.js`, procedural engine/SFX/ambience/radio).
- **Fonts & Icons:** System UI / condensed font stacks (`Bahnschrift`, `Segoe UI Semibold`, `Roboto Condensed`, `Arial Narrow`, `Segoe UI`, `Helvetica Neue`, Arial, `system-ui`, `sans-serif`) and original inline SVG vector icons (`src/ui/icons.js`).
