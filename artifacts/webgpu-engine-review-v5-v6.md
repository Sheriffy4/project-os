# WebGPU engines review — v5 / v6

Date: 2026-11-23
Scope: read-only review. No source files were changed. `node_modules`, `.next`,
generated lockfiles and `AGENTS.md` created during verification were removed
after the checks.

## v5 — Argus Studio / WebGL2 Clay Engine

- Docs are now honest: `/` is a Three.js PBR rasterizer; `/clay` is a
  stochastic SDF raymarcher with direct light + ambient, GLSL/WebGL2 runtime,
  WGSL kept as reference. It explicitly says this is not path tracing.
- `src/engine/engine-renderer.ts` always uses WebGL2 and reports
  `WebGL 2 (GLSL)`. The previous fake WebGPU badge is gone.
- Y-axis fix is present in `clay-glsl-shaders.ts:466-468`:
  `vec2 p = (screenUV * 2.0 - 1.0) * vec2(aspect * tanHalfFov, tanHalfFov);`
- `/clay` has a DB-offline fallback scene and an explicit notice.
- `npm run typecheck` — PASS.
- `npm run lint` — PASS.
- `npm run build` — FAIL without `DATABASE_URL`:
  `Failed to collect configuration for /api/agent-tasks` → `DATABASE_URL is required`.
  This contradicts the README claim that `/` and `/clay` can work without DB;
  production build needs a DB, even for offline demo mode.
- `scripts/verify.mjs` expects 12 assets under `public/studio/assets`, but
  only 2 exist (`ATTRIBUTION.txt`, `scan/boulder.gltf`). The main `/` live
  Three.js viewport cannot load HDRI/textures; the guard will fail.
- `/clay` dev run without DB: fallback scene loaded, header says
  `WebGL 2 (GLSL)`, SPP reached `128/128`. The canvas capture was almost
  black (mean channel ~8/255, max 18/255). Needs a visual check of fallback
  lighting/camera or readback; do not assume the render is correct because
  SPP advanced.

## v6 — Plastisand Studio / WebGPU SDF Preview

- Docs are now honest: WebGPU/WGSL SDF raymarch preview, not GI path tracing;
  no secondary radiance bounces; 1–24 actual primary rays/px.
- WGSL reserved keyword fixed (`patch` removed; verify script asserts it).
- Camera basis fixed and asserted:
  `cross(fw, up)` + `vec2f(screenUv.x, -screenUv.y)`.
- `npx tsx scripts/verify-engine.ts` — PASS, all checks:
  - scene/post parse and validate in Naga;
  - closeup/diorama basis upright and not mirrored;
  - ray budget never overclaims;
  - cartridge capabilities classified and unknown rejected;
  - shared instruction contains a valid standalone cartridge.
- `npm run typecheck` — PASS.
- `npm run lint` — PASS.
- `npm run build` — PASS.
- `npm run start` without Postgres: landing page loads; seed skips with
  `ECONNREFUSED 127.0.0.1:5432`; HUD reports `WEBGPU LIVE`, 3 ms, canvas
  820×512. This is the first version where the actual WebGPU path works.
- Remaining issues:
  - README says an `.env` file is included; no `.env` exists in the checkout.
  - `RenderCanvas` fallback still points to `/images/scene-desert.jpg`; the
    file/public dir is absent, so a 404 fallback is broken on non-WebGPU
    browsers.
  - Landing copy still has stale claims: HUD says `path traced · 3 ms` and a
    tag says `1–64 spp`, while the engine/README say 1–24 primary rays and
    no GI path tracing.
  - Pixel-level screenshot was not obtainable through the browser tool
    (WebGPU canvas readback); the live HUD and Naga/basis checks are the
    evidence for this pass. Add a Playwright/readback pixel test.

## Verdict

- v5 is an honest, cleaned-up WebGL2 raymarcher and studio; still blocked by
  missing assets and DB-dependent build, and the offline fallback frame needs
  visual verification.
- v6 is a real WebGPU raymarcher with working build, Naga validation, camera
  basis tests and verified landing render. It is the stronger engine base.
- Neither is a true path tracer; both now document that correctly, except for
  one stale HUD label in v6.
