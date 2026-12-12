Mesh UI + animated 2.5D atlas (завершение custom mesh и bake/player).

Mesh UI:
- Studio `Mesh OBJ` import (2 МБ), автоматически включает path mode, статус triangles/BVH, `Mesh ×` clear; path chip `MESH · name · N triangles`.
- ClayApi типы loadMeshAsset/clearMeshAsset/pathMeshAsset, pathStats.mesh/meshTriangles. 22/22 browser smoke; screenshot artifacts/mesh-ui-check/.

Animated atlas:
- bake-player v2: actor.frames {src, frameW, frameH, count, fps}; v1 static совместим;
- bake script captures 8 tick frames, composes horizontal PNG atlas via Canvas 2D; player animates at 12 fps, ?preview/reduced-motion = frame 0;
- wasteland выживший 2016×252 (8 frames), 13 hotspots click; boardgame vault-boy 1600×200; 147/147 tests.

Ограничения: mesh path-only, один mesh/материал, без raster/UI cartridge persistence; atlas без shadow/relighting/cutout, один актёр, фон в кадре.
