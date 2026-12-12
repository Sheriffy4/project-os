# Single-file CLAY (`clay_patched.html`) vs our CLAY

Source: `\\192.168.18.125\d$\shupikov\game\clay_patched.html` (139 KB, one HTML
file, read-only review). Local copy for testing was removed afterwards.

## What it is

A **fixed WebGPU diorama demo**, not a general engine:

- one HTML file, inline CSS/JS/WGSL, zero external assets;
- one hardcoded wasteland scene: survivor, radscorpion, Joshua trees, overpass,
  wreck, rocks, debris, card, pebbles (15 objects / 395 primitives);
- compute pipelines: `bake_detail`, `march/trace`, `god_rays`, `Karis bloom`,
  `composite`; storage buffers for primitives/objects and ping-pong accumulation;
- optional Monte-Carlo path tracing: 1–3 bounces, GI strength, SSS, emissive
  sampling, aperture/focus, accumulation, camera-frozen tracing;
- GPU SDF grid + **Surface Nets → .obj** export (48³–96³, selected object or
  all, optional flood-fill, vertex colours, normals from grid gradient);
- CPU fallback SDF raymarcher at 176×110 when WebGPU is unavailable;
- UI: SPP bar, pipeline node timings, selection/tooltips, palette, sun, wax,
  dents, mottle, haze, grain, 12 fps boil/drift, PNG capture, scene JSON export.

## What happened in the test

- Chromium/Intel UHD: after closing other WebGPU tabs, adapter appeared as
  `intel · gen-11`, realtime canvas 848×477, WebGPU UI live.
- Realtime GPU-readback frame saved: `artifacts/clay-singlefile-realtime.png`
  (warm clay diorama, survivor + giant radscorpion, shadows/haze; good
  showcase quality, not a reference-matched battle screen).
- Enabling **Monte-Carlo path tracing** caused
  `DXGI_ERROR_DEVICE_HUNG (0x887A0006)`; the page correctly fell back to the
  CPU raymarcher (176×110), but the WebGPU device was lost.
- Conclusion: the path tracer is impressive but **not safe as a live 1280×720
  mode on integrated GPUs**. It belongs in a still/offline quality mode with a
  hard ray/time budget and TDR guard.

## Compared with our CLAY

| Capability | Single-file demo | Our CLAY |
|---|---|---|
| Form | one HTML/IIFE, hardcoded scene | engine + cartridges + Studio + API |
| Scene source | hardcoded JS `buildScene()` | JSON cartridge, macros, scatter, 32 presets |
| Limits | 15 objects / 395 prims shown, 64/512 caps | 64 objects / 4096 prims, 3200 stress tests |
| Main renderer | WebGPU compute | WebGL2 primary, WebGPU opt-in, native/Rust |
| Path tracing / GI | yes, 1–3 bounces, accumulation | no GI; direct + ambient/reflection |
| Denoise | accumulation + Karis bloom/rays | TAA/bilateral, 12-tap bloom, DOF, chroma/grain |
| Mesh export | Surface Nets OBJ from GPU/CPU grid | no OBJ/mesh export |
| Fallback | CPU raymarcher 176×110 | WebGL2 and native |
| Scene editing | fixed objects, only look/selection | add/edit objects, AI agent, cartridges |
| Persistence/API | no DB/API; JSON metadata export only | cartridges, API, save/load, tests |
| Tests | no automated suite | 100/100 TS, 71/71 Rust, golden/preset/bake |

## What is worth porting

### P0 — SDF → OBJ (Surface Nets)

Highest value, lowest conceptual risk. Reuse our compiled `Prim`/`Obj` arrays
and SDF; generate a grid (48³–96³), run Surface Nets, flood-fill, emit normals
and vertex colours. Add Studio/CLI export and a Blender/Godot smoke test.
This turns our SDF-only engine into a blockout source for the existing 3D
pipeline without changing the runtime renderer.

### P1 — optional still path tracer

Use only for card art / character stills, not gameplay:

- low internal resolution (e.g. 320–640 px wide), accumulate 32–128 spp;
- 1–2 bounces, emissive sampling, freeze camera, reset on move;
- hard time/ray budget, device-lost fallback, no live 1280×720 PT on Intel;
- denoise/accumulate and save PNG through existing snapshot.

Do not copy the single-file's full 848×477 live PT as-is: it hung our Intel UHD.

### P2 — post and telemetry

- Karis bloom + god rays from the already tone-mapped frame; our post has bloom
  but no god rays/Karis weighting.
- Pipeline node timings, SPP progress, GPU timestamps (where supported) and a
  clear realtime/path-trace/preview mode label.
- PNG capture is already in our Studio; no need to copy.

### P3 — small extras

- Catmull-Rom spline tubes expanded to cone-capsule chains (organic tentacles,
  vines, cables) if our `chain` macro is not enough.
- CPU low-res fallback for machines without WebGL2/WebGPU; our WebGL2/native
  paths are generally better, so this is low priority.
- Selection outline/info and 12 fps boil/drift are already conceptually close
  to our Studio/animation features.

## What not to port

- The monolithic HTML/IIFE and hardcoded 15-object scene.
- The lack of cartridge/schema/API/DB: our engine is stronger here.
- WebGPU-only render path with CPU fallback instead of WebGL2.
- Full-resolution live path tracing; keep it as an optional still/offline mode.
- Fixed 3-bounce limit and 64/512 scene caps; our engine already exceeds them.

## Bottom line

The single-file is a **rendering showcase**: real compute WebGPU, path tracing,
Karis bloom/god rays and a genuinely useful Surface Nets OBJ exporter. Our CLAY
is the **engine/product**: cartridges, authoring, WebGL2/WebGPU/native, tests
and much larger scenes. Port the **OBJ exporter first**, then an optional
bounded still path tracer and the post/telemetry polish.
