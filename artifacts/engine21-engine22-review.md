# Engine 21 / Engine 22: Megaton и совместимость картриджей

Дата: 2026-11-24. Проверялись `D:\clay\webgpu-path-tracing-engine (21)` (Plastisand) и `(22)` (Argus runtime 1.2). Исходные каталоги не изменялись; для прогонов сделаны временные копии `tmp_engine21_review` / `tmp_engine22_review` (удалены после проверок).

## Короткий вывод

- **Прямого импорта картриджей CLAY нет ни в одном движке.** Форматы разные: CLAY `{id, version, engine, scenes}`, Plastisand `plastisand.cartridge/v1`, Argus `argus.cartridge`.
- **(21) Plastisand** — SDF-лаборатория: 16 SDF-примитивов, фиксированные пресеты/камеры, path tracer с area lights/MIS, mesh export, dashboard/bake/player, БД. Встроенная диорама Megaton — маленький блок-аут; 16 пользовательских примитивов можно добавить, но плотность CLAY не помещается.
- **(22) Argus** — mesh-first path tracer/Studio: до 64 объектов, 32 материалов, 72 КБ JSON, custom OBJ/GLB, PT/raster, SSS/glass/volumes/DoF, À-Trous denoise, bake/player. Встроенный Megaton уже есть; адаптированный 63-объектный картридж валидируется и рендерится через fragment link.
- **По качеству PT** (22) сильнее: denoise, SSS, glass, volumes, DoF, 6 bounces, 16 spp. **По плотности и композиции Megaton** наш CLAY-вариант остаётся ближе к эталону; (21) — самый разреженный.
- CLAY незаменим как **игровой/картриджный движок**: 4096 SDF-частей, 64 объекта × 64 части, file-based картриджи, правила/nav/HUD/Studio. Ни (21), ни (22) этого не дают.

## Проверки

| Проверка | (21) Plastisand | (22) Argus |
|---|---|---|
| `verify-engine` | PASS | PASS |
| `npm run lint` | PASS | PASS |
| `next typegen` + `tsc --noEmit` | PASS | PASS |
| `npm run build` | PASS | PASS |
| Offline/page | `/render-test` без БД; `/api/health` 200 `degraded` | `/` Studio без БД; `/api/health` 200 `database disabled` |
| Path render | diorama 8 spp, 864×486, 40.6 s/step end-to-end (render-check); 16-prim extension 960×540, 459 ms/sample GPU | Megaton 16 spp, actual 674×356, 277 ms/cycle, 6 bounces, À-Trous 3× |
| Megaton | встроенный `diorama` preset + 16-prim cartridge | встроенный `megaton` fixture + адаптированный 63-object cartridge |

## Картриджи

### Прямая совместимость

**(22) Argus** на `parseRecipe` для CLAY `wasteland.json`:

```
format: Допустимо: argus.cartridge
environment/camera/sun/materials/objects: отсутствуют
JSON: Неизвестное поле: id, engine, start, save, scenes
```

`boardgame.json` и `megaton.json` дополнительно падают на лимите **72 КБ**.

**(21) Plastisand** на `validateCartridge` для CLAY:

```
format должен быть "plastisand.cartridge/v1".
meta.name — обязателен.
scene.preset: closeup | diorama | empty.
scene.camera.position/target/projection...
scene.environment...
materials должен быть массивом.
```

`POST /api/cartridges/validate` в (21) дополнительно требует **вход**, даже без БД; офлайн-валидация возможна только через модуль/`verify-engine`.

### Что можно сделать вместо импорта

- **(21):** 16 SDF-примитивов или один импортированный OBJ/GLB (25 МБ / 300k tris, один материал). Наш Megaton — 1488 частей; в 16 примитивов помещается только блок-аут. Камера/пресет из JSON не применяются (warning: `camera.orthographic` работает только для встроенных пресетов).
- **(22):** 64 объекта, 32 материала, 72 КБ; custom OBJ/GLB/GLTF (150k tris, один материал). Наши картриджи превышают и лимит объектов, и 72 КБ; части SDF не являются объектами Argus. Можно экспортировать CLAY-сцену в OBJ и загрузить как один custom mesh, но потеряются цвета/материалы/правила/HUD.
- Вывод: **прямое «применить картридж CLAY» невозможно**. Нужна пересборка сцены под схему движка или one-way экспорт статического меша.

### Проверенные адаптации

- **(21) `engine21-megaton.json`:** `plastisand.cartridge/v1`, 16 SDF-примитивов, 4 067 байт, `validateCartridge` PASS (warnings: камера preset-only, материалы усредняются). Рендер: `?scene=diorama&mode=path&spp=8&bounces=3&w=960&extras=...` → 960×540, 8/8 spp, 3 bounces, 459 ms/sample.
- **(22) `engine22-megaton.json`:** `argus.cartridge`, 63 объекта, 17 474 байт, `parseRecipe` PASS; открыт в Studio через `#c=<base64url>`, отрендерен 16/16 spp, 6 bounces, ACES, À-Trous 3×, 277 ms/cycle на 674×356. Это доказывает работу импорта/ссылок картриджей (22) без БД.

## Megaton

| | CLAY | Plastisand 21 | Argus 22 |
|---|---|---|---|
| Сцена | 58 объектов, 1488 authored parts, ~1500 prims, SDF | встроенный SDF-диорама-пресет + 16 prims | 37 встроенных объектов → 63 в адаптации, triangle meshes |
| Камера | своя, 3/4 сверху | фиксированная ортографическая | своя, широкая 3/4 |
| Детали | MEGATON/BARTER, машина, ферма, персонажи, облака, Pip-Boy | башня, лачуга, машина, люди, огород, бочки; без вывесок/облаков | лачуги, вода-башня, машина, шины, люди, мезы, валуны; без вывесок/облаков/HUD |
| Свет | WebGL2 warm key + cool fill | PT, area lights/MIS, overcast | PT, 6 bounces, warm sun/cool sky, SSS/dust/DoF, denoise |
| Кадр | 1408×768, WebGL2 q0.25 | 960×540, 8 spp, 3 bounces | 1566×827 CSS (674×356 PT), 16 spp |

Наш CLAY-вариант визуально ближе всего к эталону по плотности и композиции. (22) даёт лучший path-traced свет и материалы, но сцена разрежена и не имеет вывесок/HUD. (21) — самый простой блок-аут.

## Честный функциональный итог

- **(21) Plastisand** — не замена CLAY: это SDF-рендер-лаб с 16 примитивами и фиксированными пресетами, сильным PT (area lights/MIS, 0–8 bounces, 1024 spp), HDR post, mesh export OBJ/PLY, Naga-проверками, dashboard/bake/player. Картриджи — серверные/БД-зависимые, с валидацией и Godot-экспортом, но без игровых правил/HUD. Для Megaton подходит только как быстрый блок-аут.
- **(22) Argus** — самый сильный **рендер/студия** из трёх: mesh BVH PT, 64 объекта/32 материала/72 КБ, custom OBJ/GLB, raster+PT, SSS/glass/volumes/DoF, À-Trous denoise, Karis bloom/god rays, bake/player, fragment-ссылки картриджей. Но это не игровой движок: нет правил/nav/инвентаря/HUD, нет SDF-сцены общего вида, картриджи несовместимы с CLAY и ограничены 72 КБ.
- **CLAY** остаётся единственным, кто держит **плотную SDF-сцену как картридж с игровым слоем**: 4096 частей, 64 объекта, сцены/правила/HUD, file-based JSON, Studio. Его PT/post/asset pipeline слабее (22), а SDF-бюджет и отсутствие mesh-рендера — цена за уникальный clay-воркфлоу.

**Что забрать:** из (22) — À-Trous denoise, SSS/glass/volumes/DoF, raster+PT режимы, fragment/import картриджей и custom mesh assets, bake/player; из (21) — Naga-проверку, area lights/MIS, SDF-валидацию, OBJ/PLY+Godot export. **Что не переносить:** 16-примитивный лимит, 72-КБ лимит, фиксированные камеры и отказ от SDF-плотности.

## Артефакты

- `artifacts/engine21-render-check/diorama-path.png` — встроенная диорама 21, 864×486, 8 spp.
- `artifacts/engine21-megaton.png` — 16-prim расширение, 960×540, 8 spp.
- `artifacts/engine21-megaton.json` — валидный 16-prim картридж (+ `engine21-megaton-extras.json`).
- `artifacts/engine22-megaton.png` — встроенный Megaton, 8/32 spp.
- `artifacts/engine22-megaton-wide.png` — адаптированный 63-object Megaton, 16 spp.
- `artifacts/engine22-megaton.json` — валидный Argus-картридж (17 474 байта).
- `artifacts/megaton-engines-compare.png` — 2×2 сравнение Reference / CLAY / Plastisand 21 / Argus 22.

## Stress: Argus 22 с >4096 частей

Отдельный эксперимент: в копии Argus 22 подняты `MAX_OBJECTS = 8192` и `MAX_RECIPE_BYTES = 8 MB`, добавлена страница `/stress` без Studio-списка объектов. Сцена: базовые 63 объекта + 3000 boxes + 1000 obsidian-камней + 100 бочек/ящиков/шин + 20 spheres = **4200 объектов**, 28 материалов, JSON **1 375 215 байт**. `parseRecipe` PASS.

Результат: 12/16 spp, 6 bounces, ACES, À-Trous 3×, 4 strips, **без console/WebGPU-ошибок**; 1600×900 canvas. Визуально — «конфетти» из мусора: лимит перестаёт быть проблемой, но сцена не становится ближе к эталону, а превращается в шум. Базовые 63 объекта выглядят чище. PT BVH остаётся ограничен 500k треугольников; 4200 простых box/obsidian влезли, но 4200 высокополигональных мешей — нет. Studio-редактор с 4200 объектами не тестировался; 1.37 МБ JSON и список объектов — отдельная UX-проблема.

Вывод: **лимит 4096/64 — не главный барьер**. Для плотной сцены нужны SDF-части, осмысленная композиция и авторский контроль, а не просто больше объектов. CLAY с 1488 authored parts остаётся ближе к эталону.

Артефакты: `artifacts/engine22-stress.png`, `artifacts/engine22-stress-full.png`, `artifacts/engine22-stress.json`, `artifacts/megaton-stress-compare.png`.
