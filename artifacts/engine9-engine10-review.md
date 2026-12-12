# Engine 9 / Engine 10: разбор и что из этого нужно CLAY

Дата: 2026-11-23. Проверялись `D:\clay\webgpu-path-tracing-engine (9)` и
`(10)`. Исходные каталоги не изменялись; для проверки сделана временная копия
`D:\project-os\tmp_engine10_review` (удалена после прогонов).

## Короткий вывод

- **v9 — это не новый рендерер.** Это Argus 1.1, по составу и README совпадающий
  с прежним v7: triangle/BVH path tracer, Three.js raster, `/clay` WebGL2.
  Новых технологий для CLAY здесь нет.
- **v10 — реальный шаг вперёд от v8**: 32-битное накопление до 1024 spp,
  0–8 отскоков, эмиссивные сферы как area lights с CDF + MIS, отдельная
  HDR-post цепочка с 4-уровневым bloom и god rays, GPU-поле + Surface Nets
  в OBJ **и PLY** с топологическими метриками.
- Для CLAY v10 полезен не как замена движка, а как **источник четырёх
  технологий**: area lights/MIS, 32f/1024 spp, mip-chain post, качественный
  mesh export с PLY и watertight-проверками.

## Проверка v10

Временная копия, без БД, `public/` отсутствует (это ожидаемо и теперь notice).

| Проверка | Результат |
|---|---|
| `npx tsx scripts/verify-engine.ts` | PASS: Naga scene 1211 строк, post 275; камеры; budgets 1024 spp/8 bounces; Surface Nets sphere/torus/OBJ/PLY; cartridge mapping |
| `npm run lint` | PASS |
| `next typegen` + `tsc --noEmit` | PASS |
| `npm run build` | PASS |
| `render-check` core, 4 spp | 4/4 PASS |
| `render-check` effects | sunset plain, bloom+godrays, night lamp, studio cartridge — PASS |
| `render-check` hidden | direct ROI = `0`; 5 bounces ROI = `1.543e-3` |
| `render-check` mesh | scene OBJ closed (non-manifold 81), survivor watertight, shack PLY watertight |

Числа:

- closeup-path 320×180, 4 spp: 13.5 s/step, mean 146.1, σ 34.9.
- diorama-path: 8.7 s/step, mean 88.8, σ 24.6.
- sunset-bloom-godrays: mean 154.2 vs sunset-plain 127.8 — bloom/rays заметно
  добавляют энергию.
- hidden-light: direct 0, bounced 1.543e-3 (24 spp, 5 bounces; 22.1 s/step на
  SwiftShader).
- Mesh: survivor 7802 verts/15600 tris, 1 shell, watertight, volume 0.0507;
  shack PLY 33620 verts/67236 tris, watertight; scene OBJ 5490/11096, closed,
  8 shells, non-manifold 81.

Артефакты: `artifacts/engine10-render-check/*.png`,
`artifacts/engine10-mesh/*`.

Оговорка: всё считалось на SwiftShader, не на аппаратном GPU. `night-lamp`
и `studio-cartridge` пришлось запускать с меньшим SPP/отдельно: длинная
компиляция/накопление упирается в таймаут страницы. Это тестовая среда, не
заявление о реальном fps.

## Что нового в v10 относительно v8

### 1. Area lights и MIS

`src/lib/pathtracer-wgsl.ts`:

- эмиссивные **сферы** выбираются по CDF с весом
  `emission * radius² * peak(color)`;
- NEE: конус, охватывающий сферу, `ptLightCone`, `ptConeDir`, `ptLightPdf`;
- MIS по power heuristic между light sampling и BSDF sampling;
- emissive hit тоже получает MIS-вес против light strategy;
- другие эмиссивные формы не сэмплируются (шумнее) — честно указано.

Это заметно сильнее нашей текущей схемы: у нас NEE по directional/point-светам
и `glow` добавляется на попадании, без CDF/area sampling.

### 2. 32f-накопление, 1024 spp, 8 отскоков

`renderer.ts`: `ACCUM_FORMAT = "rgba32float"`, до 1024 spp, `clampBounces 0..8`.
У нас `rgba16float`, 256 spp, 1–6. Для still-карточек v10-подход точнее:
16f на 1024 spp даёт заметную ошибку среднего.

### 3. HDR post

`src/lib/post-wgsl.ts`:

- `fsResolve`: 5×5 bilateral по depth/luma;
- `fsBloomPrefilter`: threshold + knee + Karis;
- `fsBloomDown` / `fsBloomUp`: 4 уровня, tent upsample, additive;
- `fsGodRays`: 32 taps, sky mask, orthographic и perspective режимы,
  depth-weighted composite;
- ACES/AgX, vignette/grain.

У нас: один 5×5 Karis-pass и 32-tap god rays в одном шейдере. Mip-chain bloom
даёт более чистые крупные ореолы; ortho-формула god rays важна для наших
ortho-камер.

### 4. Mesh export

`src/lib/mesh/mesh-export.ts` + `surface-nets.ts`:

- GPU `fsField` рисует N³-поле как атлас срезов (r32float + albedo);
- Surface Nets на CPU;
- **PLY** (binary) и OBJ с vertex colors;
- crop-box, замыкание внешней границы, island modes
  `all/largest/drop-small`;
- `meshStats`: components, boundaryEdges, nonManifoldEdges, closed,
  watertight, volume, bounds;
- аналитические тесты сферы (χ=2, volume error 0.5%) и тора (χ=0).

У нас CPU-экспорт всех ops, OBJ, flood-fill, но нет PLY, topology stats,
capping и island modes.

### 5. Scene extras

До 16 пользовательских SDF-примитивов, per-prim material/emission/blend,
управляемые sun/sky/post. Это не заменяет наши картриджи на 4096 примитивов,
но даёт хороший компактный контракт для area lights.

## Чего в v10 нет

- Нет triangle/BVH path tracing, textures, mesh import, random-walk SSS,
  caustics, volumes/refraction.
- Только две встроенные сцены + `empty`; нет общего редактора сцены/картриджей
  уровня CLAY.
- Нет WebGL2 GPU fallback; без WebGPU остаётся только raster/заглушка.
- Mesh export one-way; импорта нет.
- Эмиссивные area lights — только сферы.

## Что стоит перенести в CLAY

### P0 — mesh export: PLY + topology + capping

Низкий риск, сразу практическая польза для Blender/Godot.

- добавить `toPly` (binary PLY) рядом с OBJ;
- `meshStats`: boundary/non-manifold edges, closed, watertight, volume,
  components;
- замыкать внешнюю границу поля (v10 `surfaceNets` capping), чтобы object
  export был watertight;
- island modes: `all`, `largest`, `drop-small`;
- тесты: сфера -> χ=2, объём ±3%, тор -> χ=0, watertight; наши текущие тесты
  проверяют OBJ, но не топологию.

### P1 — area lights + MIS в PT

Самый большой визуальный выигрыш для ламп/светящегося пластилина.

- компактный emitter list (sphere/emissive parts) + CDF;
- cone sampling сферы, `ptLightPdf`, power-heuristic MIS;
- emissive hit MIS;
- начать только со сфер; другие формы — BSDF-only, как в v10.

### P2 — 32f accumulation / 1024 spp / 8 bounces

Для still-карточек и тестов. Не включать по умолчанию в интерактиве:
`rgba32float` память и стоимость выше. Можно добавить `quality: "still"`
профиль с 32f и 256–1024 spp.

### P3 — mip-chain post

- 4-уровневый Karis bloom (prefilter/down/up);
- ortho god rays с depth weight;
- отдельный resolve-pass (denoise) перед bloom, как в v10.

### P2/P3 — verification

- Naga-проверка WGSL (v10 использует `naga-wasm`; у нас её нет);
- hidden-light тест: direct 0 vs bounced >0 на linear HDR readback;
- `captureHdr` / линейный readback для тестов;
- аналитические mesh-тесты.

## Что не переносить

- 16-примитивный лимит и preset-only сцену; наши картриджи сильнее.
- one-way mesh export без импорта; у нас уже есть `mesh:import`.
- отказ от WebGL2/native fallback.
- triangle BVH из v9 как основной путь CLAY: он не работает с нашими SDF.

## Итог

v9 можно игнорировать как дубль Argus 1.1. v10 — полезный reference:
**area lights/MIS, 32f/1024 spp, mip-chain post, PLY/topology mesh export**.
Наш CLAY уже имеет PT, post и OBJ; следующий правильный шаг — не менять
архитектуру, а забрать эти четыре технологии и закрыть тестами hidden-light,
Naga и watertight-mesh.

## Статус порта (2026-11-23)

Все пять пунктов перенесены в `D:\clay\clay-style-game-interface (1)`:

| Пункт | Статус | Проверка |
|---|---|---|
| P0 mesh: PLY, topology, capping, islands | done | `mesh:check` 28/28, `mesh:check:ply` 34/34, `npm test` 111/111 |
| P1 area lights + MIS | done | `webgpu:path` 22/22, hidden-light areaLights 1 |
| P2 32f / 1024 spp / 0–8 bounces | done | `still-probe-report.json`, 16f vs 32f mean 0.4% |
| P3 mip-chain post | done | `webgpu:path` 22/22, `webgpu:post` 38/38, MAD 2.26/255 |
| P4 Naga + hidden-light + captureHdr | done | `wgsl:check`, `webgpu:hidden` 25/25 |

Ключевые числа: hidden-light direct `3.39e-6`, 5 bounces `7.19e-4`
(ratio 212×), 24 spp, 32f; Naga `PATH_WGSL` 1689 строк, `PATH_POST_WGSL`
283 строки, 8/8 entry points. Артефакты: `artifacts/engine10-port/`.
v10 остаётся reference: triangle BVH, textures, volumes и mesh import в CLAY
не переносились.

Карточки: `idea_fb8f36d6476f40cb`, `idea_69d8dc741ca34c3f`,
`idea_edfd9f84245b4ba5`, `idea_da930a206bdd488d`, `idea_45275fa4e57c4277`.
