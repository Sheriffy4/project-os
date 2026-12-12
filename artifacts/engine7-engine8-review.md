# Engine 7 / Engine 8: разбор и план переноса в CLAY

Дата: 2026-11-23. Проверялись копии:

- `D:\clay\webgpu-path-tracing-engine (7)` — **Argus**.
- `D:\clay\webgpu-path-tracing-engine (8)` — **Plastisand Studio**.

Исходные каталоги не изменялись. Для проверки делались временные копии в
`D:\project-os\tmp_engine7_review` и `tmp_engine8_review`; после прогонов они
удалены. Артефакты рендера сохранены в `D:\project-os\artifacts\engine8-render-check`.

## Короткий вывод

- **v7 — это triangle/BVH path tracer.** Сильный транспорт света: NEE, MIS,
  эмиссивные треугольники, текстуры, Russian roulette, FP32-накопление.
  Но он работает по треугольной сцене Three.js, а не по нашим SDF-примитивам.
- **v8 — это SDF path tracer.** Один SDF-сцене соответствуют два режима:
  path tracing (1–6 отскоков, накопление до 256 spp) и быстрый raymarch-превью.
  Есть NEE по солнцу, небо, Russian roulette, двусторонний denoise, ACES/AgX,
  рендер полосами и чтение кадра с GPU. Архитектурно это ближе всего к CLAY.
- **Ни в v7, ни в v8 нет Surface Nets / OBJ-экспорта.** Godot-экспорт в v8 —
  это генератор процедурной `.gd`-сцены, а не меш.
- **Ни в v7, ни в v8 нет Karis bloom и god rays.** В v8 `post.bloom` есть
  только в схеме картриджа и помечен `schema-only`; в рендере его нет.
  Karis bloom + god rays есть только в `clay_patched.html`.
- Поэтому план такой: **PT/GI — из v8, MIS/эмиттеры — из v7 при необходимости,
  Surface Nets + Karis bloom + god rays — из `clay_patched.html`.**

## Что реально проверено

### v7 (Argus)

| Проверка | Результат |
|---|---|
| `npm install` | OK |
| `npx tsx scripts/verify-engine.ts` | PASS: 7 рецептов/BVH, от 36 до 86 844 треугольников; schema rejection; 4 standalone brief example |
| `npm run lint` | PASS |
| `next typegen` + `tsc --noEmit` | PASS |
| `npm run build` | PASS |
| Browser suite | **Не перезапускался.** В поставке есть `artifacts/renderer-tests/REVIEW.md` с 6/6 passed и метриками; PNG-файлов в этой копии нет, только JSON/логи |

Из `REVIEW.md` (чужие измерения, не мои):

- hidden-light test: direct-only ROI = `0`, five bounces = `0.0046995898345752055`;
- Clay offline: `224×164`, `128 spp`, mean `127.227/255`, max `193.887/255`;
- нет non-finite HDR, счётчик сэмплов совпадает с SPP;
- orientation: red x=0.351, green x=0.642, blue y=0.228.

Это правдоподобные и полезные проверки, но визуально я их в этой копии не
перепроверял.

### v8 (Plastisand)

| Проверка | Результат |
|---|---|
| `npm install` | OK |
| `npx tsx scripts/verify-engine.ts` | **9 проверок PASS, последняя FAIL:** нет `public/images/*` (6 файлов) |
| `npm run lint` | PASS |
| `next typegen` + `tsc --noEmit` | PASS |
| `npm run build` | PASS без `DATABASE_URL` |
| `npm run start` + `/render-test` | OK, страница работает без БД |
| `scripts/render-check.ts` | **2/2 PASS**, SwiftShader, 320×180, 4 spp |

Фактические цифры `render-check`:

- `closeup-path`: 320×180, 4/4 path, **5981 ms/step**, mean 145.5, σ 34.7,
  noise 7.32, 29.8 s; проверки «не чёрный / не выбит / есть контраст /
  не перевёрнут / не зеркален» — PASS.
- `diorama-path`: 320×180, 4/4 path, **3622 ms/step**, mean 87.4, σ 24.3,
  noise 5.56, 24.1 s; те же проверки — PASS.

PNG-кадры: `artifacts/engine8-render-check/closeup-path.png`,
`artifacts/engine8-render-check/diorama-path.png`.

Оговорки:

- Это **SwiftShader**, не аппаратный GPU. Цифры ms/step нельзя переносить на
  RTX/Intel.
- `verify-engine.ts` в поставке **не проходит целиком**: `public/` отсутствует,
  а скрипт требует 6 файлов `/images/*`. Рантайм при этом корректно показывает
  fallback, то есть проверка строже документированного поведения.
- `GET /api/health` без БД отдаёт `500 {"ok":false}`. Страница `/render-test`
  при этом работает; это не блокер, но README обещает более мягкое поведение.
- v8 — это **две встроенные SDF-сцены** (`closeup`, `diorama`), а не общий
  редактор сцены. Картридж может выбрать preset, но не собрать произвольную
  геометрию.

## Что внутри v7 (Argus)

PT работает на **треугольниках**:

- сцена собирается в Three.js, затем `packScene()` строит BVH;
- лимит `MAX_TRIANGLES = 220_000`, глубина BVH < 62;
- compute-шейдер `path_main`, workgroup 8×8;
- NEE с выбором эмиссивных треугольников по CDF;
- MIS (power heuristic) между BSDF-сэмплом и светом;
- environment/sun sampling, Russian roulette после 2-го отскока;
- текстуры материалов через atlas 64×64, без `float32-filterable`;
- FP32 radiance accumulation в storage buffer, alpha = номер сэмпла;
- readback отдаёт и `pixels`, и `linear` — удобно для тестов;
- `cycleMs` измеряется через `queue.onSubmittedWorkDone()`;
- камера/бюджет/размер сбрасывают накопление.

Ограничения (из `REVIEW.md` и кода):

- нет PT SSS, transmission, volumetrics, normal mapping, DoF, fog, denoise;
- низкий SPP действительно шумный, это не замаскировано;
- нужна треугольная PBR-сцена; наши SDF-примитивы напрямую не подходят;
- `/clay` — отдельный WebGL2 raymarcher, не PT.

**Что брать:** MIS/emitter CDF и методику проверки (hidden-light, linear
readback, alpha=spp, сброс на камеру/бюджет). **Что не брать:** BVH как основу
для CLAY — он требует предварительного меша и теряет SDF-редактируемость.

## Что внутри v8 (Plastisand)

Один WGSL-модуль, два entry point:

- `fsScene` — быстрый raymarch: ≤24 первичных лучей/px, direct sun + ambient/AO;
- `fsPath` — прогрессивный PT: 1 путь/px за кадр, 1–6 отскоков, до 256 spp;
- NEE по диску солнца (soft shadows), небо на ушедших лучах;
- смесь Oren–Nayar + GGX + wax coat, Russian roulette;
- clamp throughput для firefly (небольшой bias);
- SSS — приближение: красный terminator + толщинная транслюценция, не
  random-walk;
- тонкая линза/Vogel bokeh, фокус;
- накопление в ping-pong `rgba16float`, `mix(prev, cur, 1/(n+1))`;
- alpha хранит расстояние первого попадания — по нему работает denoise;
- post: 5×5 edge-stopping bilateral, затухает к 48 spp, затем ACES или AgX,
  vignette/grain;
- рендер **полосами**: `drawTile()` + `queue.onSubmittedWorkDone()`, число
  полос адаптируется под ~60 ms на GPU;
- `capture()` пересобирает composite в offscreen-текстуру и читает RGBA8;
- Naga-проверка WGSL, запрет reserved words, проверка камеры/бюджета/кадров.

Чего нет:

- эмиссивных area lights и PT-эмиттеров (только солнце + небо);
- bloom и god rays — **нет**; `post.bloom` в схеме помечен `schema-only`;
- mesh export — нет; `src/lib/godot.ts` генерирует `.gd`-сцену;
- произвольной геометрии — только два preset;
- ассетов `public/images/*` в поставке нет, поэтому `verify-engine` падает на
  последней проверке.

**Что брать:** весь SDF-PT как основу, accumulation, strip-rendering,
denoise, ACES/AgX, capture и проверки. **Что не брать:** hardcoded `map()` и
две сцены; вместо них — наш `map()` и `Prim v2`.

## Матрица

| Возможность | v7 Argus | v8 Plastisand | `clay_patched.html` | наш CLAY |
|---|---|---|---|---|
| Геометрия | triangle BVH, Three.js | SDF, 2 preset | SDF, hardcoded diorama | SDF `Prim v2`, картриджи |
| PT | да, compute | да, fragment | да, compute | **нет** |
| Отскоки | 1–8 | 1–6 | 1–3 | — |
| NEE | солнце + эмиттеры + MIS | солнце | солнце/эмиссия | — |
| Эмиттеры | да, CDF | нет | да, простые | `glow` есть, PT-сэмплинга нет |
| Накопление | FP32 storage, до 1024 spp | `rgba16float` ping-pong, до 256 spp | SPP-буфер | TAA, не PT |
| Denoise | нет | bilateral + depth | bilateral в composite | нет (PT) |
| Bloom | нет | **нет** (`schema-only`) | Karis 5×5 | 12-tap LDR bloom |
| God rays | нет | **нет** | да, 32-tap radial | нет |
| Tonemap | ACES | ACES + AgX | ACES-подобный | свой grade/tonemap |
| Mesh export | нет | нет (Godot `.gd`) | **Surface Nets OBJ** | нет |
| Fallback | WebGL2 raster | нет WebGPU → fallback | CPU raymarch | WebGL2 + native |
| Сцена | JSON cartridge | JSON cartridge, preset-only | hardcoded JS | JSON cartridge + Studio |
| API/БД | да | да | нет | да |
| TDR-защита | GPU tests, budgets | **полосы + onSubmittedWorkDone** | падало на Intel | device-lost обработка |

## План переноса в CLAY

### P0. Surface Nets → OBJ

Почему первым: не трогает рендерер, даёт быстрый полезный результат и
замыкает цикл с уже существующим `tools/obj-to-clay.mjs`.

Источник: `clay_patched.html`, строки 1894–2039 (поле, flood-fill, Surface
Nets, вершины/нормали/цвета, `.obj`).

Что делать:

- новый `src/engine/mesh-export.ts`:
  - `evaluateSdf(prims, objs, p, target)` — повторяет `map(full)` для op
    0/1/2/3/4 (body/sub/seam/chamfer/engrave), включая `lump`;
  - `surfaceNets(field, n, origin, step, { floodFill })`;
  - `buildObj(vertices, normals, colors, faces, name)`;
  - `exportPly(...)` опционально — Blender лучше принимает цвета в PLY.
- использовать `compileSceneFlat()` (`game-runtime.ts:357`) или живой
  `renderer.primData`/`objData` для текущей позы;
- для UI — `window.clay.exportObj({ object, res, floodFill })` рядом с
  `snapshot`/`exportRaw` (`ClayStage.tsx:65–129`);
- кнопка `OBJ` в тулбаре Studio (`StudioEditor.tsx:588–596`);
- CLI `tools/clay-to-obj.mjs <cartridge.json> <out.obj> --scene --object --res --no-flood`;
- тест `test/mesh-export.test.mjs` + `scripts/mesh-export-check.mjs`.

Технические детали:

- сетка `n = res + 1`, `step = span / (res - 1)`, padding 0.06;
- bbox только по целевым объектам, plane/sub исключать из bbox;
- flood-fill оставляет largest negative component;
- нормали — центральные разности поля, не аналитика;
- цвет — ближайший non-sub prim, `v x y z r g b`;
- грани — квады или треугольники; для Godot/Blender безопаснее треугольники;
- `res` 48/64/96, для больших сцен — adaptive voxel size и лимит памяти;
- OBJ с vertex colors читает наш `obj-to-clay.mjs` (он парсит `parts[4..6]`);
  Blender OBJ-импорт цвет может игнорировать — поэтому опциональный PLY.

Гейты:

- SDF в вершинах `|d| < 0.5 * step`;
- bbox в пределах padding;
- нет NaN/Inf, нормали единичные;
- flood-fill оставил один компонент;
- OBJ парсится нашим importer’ом и даёт непустой `sculpt`;
- время 64³ на типичной сцене — в разумном бюджете (замерить и записать).

Риск: средний (ops/pattern parity, производительность на 4096 примитивов).
Сложность: **M**.

### P1. PT/GI vertical slice

Источник: v8 `src/lib/pathtracer-wgsl.ts` + `renderer.ts` +
`render-budget.ts`. Не v7: BVH несовместим с SDF.

Что делать:

- новый `fsPath` в `webgpu-shader.ts`, использующий наш `map(full)`:
  - после попадания вызывать `map(pos, true, ...)`, затем `patternMix(...)`,
    `gAlb`, `gGloss`, `gEmis`;
  - NEE по солнцу (light 0) + небо; эмиссию `gEmis` добавлять на попадании;
  - 1–2 отскока для интерактива, 4–6 для still;
  - cosine + GGX mixture, Russian roulette после 1–2 отскоков;
  - `sky(rd)` как HDR-источник, а не LDR-цвет;
  - alpha = первое расстояние (для denoise/god rays), sky = sentinel.
- в `webgpu-renderer.ts`:
  - отдельный `pathPipeline` и два `rgba16float` accumulation texture;
  - `renderPathSample(params, sampleIndex)` с полосами-сциссорами;
  - `queue.onSubmittedWorkDone()` между полосами, адаптивное число полос;
  - сброс на смену камеры/сцены/параметров;
  - `path` только в still/quality mode, не в игровом тике.
- бюджет:
  - internal resolution 480–640 px по ширине;
  - 32–64 spp интерактивно, 128–256 offline;
  - bounces 1–2 интерактивно, 4 still;
  - hard cap по времени/лучам, device-lost → fallback.
- из v7 взять только:
  - hidden-light тест (direct vs 5 bounces);
  - linear readback + alpha=spp для проверки;
  - сброс на камеру/бюджет.

Гейты:

- direct-only ROI < multi-bounce ROI (как в v7; число зафиксировать);
- нет non-finite, alpha/SPP согласованы;
- accumulation реально растёт, reset работает;
- кадр не чёрный/не перевёрнут/не зеркален;
- 4 spp на 320×180 проходят frame checks;
- на Intel UHD полный кадр не вешает устройство: полосы, лимит, fallback.

Риск: высокий (TDR, parity материалов, производительность secondary rays).
Сложность: **L**.

### P2. Denoise + composite

Источник: v8 `filmicEdgeStopping` (`wgsl.ts:509–536`), ACES/AgX
(`487–507`), post (`548–586`).

Что делать:

- отдельный HDR post для path-режима, не смешивать с текущим LDR `fsPost`;
- 5×5 bilateral с depth-stop из alpha, сила `1 - spp/48`;
- ACES fitted (RRT/ODT) или AgX;
- exposure, vignette, grain — после tonemap;
- не тонировать дважды: текущий `fs` уже tone-mapped, path — нет.

Гейты:

- denoise снижает noise на 4–8 spp, не съедает края (A/B по глубине);
- нет non-finite/пересвета;
- exposure/tonemap сравнимы с realtime-эталоном.

Риск: средний (HDR-пайплайн, двойной tonemap). Сложность: **M**.

### P3. Karis bloom + god rays

Источник: **только** `clay_patched.html`:
`RAYS_WGSL` 1028–1071, `BLOOM_WGSL` 1072–1101,
`COMPOSITE_WGSL` 1103–1183.

Что делать:

- bloom: threshold по HDR (например 1.0), 5×5 Karis weight
  `1/(1+max(r,g,b))`, Gaussian `exp(-(x²+y²)*0.30)`, multi-pass
  downsample/upsample (MVP: один 5×5, later 3 mip);
- god rays: sun UV из камеры, 32-tap radial march к солнцу, sky-mask по alpha
  (sky sentinel), decay 0.955, falloff; композит с depth weight;
- порядок: denoise → bloom → god rays → tonemap → vignette/grain;
- для realtime-режима либо отдельный HDR target, либо отложить: текущий
  `fsPost` работает в LDR и уже tone-mapped.

Гейты:

- bloom не размывает весь кадр, energy сохраняется;
- god rays исчезают при перекрытии солнца;
- нет flicker на статичной камере;
- стоимость на 640×360 укладывается в бюджет still-режима.

Риск: средний (лишние проходы, sun UV/occlusion). Сложность: **M**.

### P4. UI/телеметрия

- HUD: `path · N/64 spp · B отскоков · X ms/sample`, честный режим
  `preview/path`, без «path traced» на preview;
- SPP-бар и сброс;
- GPU timestamps — опционально, только если адаптер поддерживает;
- кнопки `PNG` и `OBJ` рядом;
- `window.clay.pathMode(...)`, `pathStats()`, `resetPath()`.

## Точная карта интеграции

| Файл | Что добавить |
|---|---|
| `src/engine/webgpu-shader.ts` | `fsPath`, path-uniform block, HDR sky/emissive helpers; переиспользовать `map(full)`/`patternMix` |
| `src/engine/webgpu-renderer.ts` | path pipeline, ping-pong `rgba16float`, tile/scissor loop, reset, stats, capture |
| `src/engine/game-runtime.ts` | `compileSceneFlat` metadata (id/start/count); `path` draw param; freeze animation |
| `src/engine/mesh-export.ts` | новый: SDF eval, Surface Nets, OBJ/PLY |
| `src/engine/math.ts` | переиспользовать `sdPrim`/`sdPart`; при необходимости fbm |
| `src/components/ClayStage.tsx` | `exportObj`, `pathMode`, `pathStats` в `ClayApi` |
| `src/components/StudioEditor.tsx` | кнопка `OBJ`, опции res/object/flood; индикатор path |
| `tools/clay-to-obj.mjs` | новый CLI |
| `scripts/mesh-export-check.mjs` | новый чек |
| `scripts/path-check.mjs` | новый чек (frame gates + hidden-light) |
| `package.json` | `mesh:export`, `path:check` |
| `OVERVIEW.md`, `README.md`, `PLAN.md` | обновить в той же задаче |

## Что не переносить

- triangle BVH v7 как основной рендер CLAY: он требует меша и ломает SDF;
- hardcoded сцены v8 и `mapDiorama`;
- full-res live PT на 1280×720 (Intel UHD в `clay_patched` уже падал с
  `DXGI_ERROR_DEVICE_HUNG`);
- CPU path tracing как основной fallback;
- Godot `.gd`-экспорт v8 вместо меша — это другой продукт;
- `post.bloom` из схемы v8 без реализации (иначе снова «schema-only»).

## Предлагаемый порядок

1. **P0 OBJ** — отдельный, низкий риск, сразу полезен.
2. **P1 PT still** — 320–640 px, 1–2 bounce, accumulation, frame gates.
3. **P2 denoise/composite** — HDR post, ACES/AgX.
4. **P3 bloom/god rays** — после того как PT стабилен.
5. **P4 UI/API/доки** — по мере готовности.

## Статус реализации (2026-11-23)

Все три направления реализованы в CLAY:

- **P0 Surface Nets → OBJ**: `src/engine/mesh-export.ts`, `tools/clay-to-obj.mjs`,
  `window.clay.exportObj`, кнопки OBJ, `mesh:check` 20/20.
- **P1 PT/GI + accumulation**: `src/engine/path-shader.ts`,
  `webgpu-renderer.ts`, `pathMode/pathStats/resetPath`; `webgpu:path` 22/22,
  8 spp за ~2.5 с на Intel UHD, полосы 4–8.
- **P2 denoise/composite**: bilateral + ACES/AgX в HDR path post; denoise A/B
  TV 5.62 → 2.16.
- **P3 Karis bloom + god rays**: Karis-weighted bloom и 32-tap god rays;
  sun UV проверен (`[0.5, 0.09]`).

Проверки: `npm test` 105/105, `npm run build`, `webgpu:check` 23/23,
`webgpu:post` 38/38, `webgpu:path` 22/22, `mesh:check` 20/20.

## Открытые вопросы

1. Начинаем с **OBJ** или сразу с **PT vertical slice**? Рекомендую OBJ.
2. PT v1: только солнце+небо+`glow`, или сразу эмиссивные area lights?
   Рекомендую солнце+небо+`glow`, MIS/эмиттеры — позже.
3. Разрешать PT только в Studio/ still, или и в игровом режиме? Рекомендую
   только still, с заморозкой камеры.
4. OBJ: только вершины с цветом, или ещё PLY для Blender? Рекомендую OBJ +
   опциональный PLY.
