# Roadmap: что забрать из engine 21 / 22 в CLAY

Дата: 2026-11-24. Основание: аудит `artifacts/engine21-engine22-review.md` и сравнение `artifacts/megaton-engines-compare.png`.

## Уже есть в CLAY (не переносить повторно)

| Пункт | Статус | Где |
|---|---|---|
| Naga-проверка WGSL | done | `scripts/wgsl-check.mjs`, `npm run wgsl:check` |
| Area lights/MIS | done | `path-shader.ts`, `webgpu-renderer.ts`, `webgpu:path` 22/22 |
| SDF-валидация картриджа | done | `src/engine/validate.ts`, `npm test` 112/112 |
| OBJ + binary PLY + topology/capping/islands | done | `mesh-export.ts`, `mesh:check:ply` 34/34 |
| DoF (realtime + path aperture/focus) | частично | realtime post, `pathMode` aperture/focus |
| Raster + path tracing | частично | WebGL2/WebGPU realtime + `pathMode`, но без единого Studio-переключателя |

## P0 — качество path tracing из Argus 22

### 1. À-Trous wavelet denoise

- Заменить/дополнить текущий 5×5 bilateral в path-post на 3–4 прохода À-Trous с albedo demodulation/remodulation, luminance variance stopping и objectId/depth stopping.
- Нужен G-buffer path pass: albedo, normal, depth/id, moments; сейчас post читает только цвет+depth.
- Критерий: A/B TV при 4–8 spp ниже текущего bilateral, без потери мелких деталей; hidden-light direct/bounced не меняется; `webgpu:path` 22/22.
- Риск: дополнительная память и проходы G-buffer; ограничить 640 px internal width и включать только в still/quality профиле.

### 2. SSS / glass / volumes / DoF

- SSS: заменить/дополнить reddish-terminator + thickness approximation на subsurface wrap/scatter; опционально random-walk в still-профиле (дорого).
- Glass: Fresnel + IOR + Beer-Lambert transmission для SDF-материалов; нужен флаг `transmission/ior` в Prim v2 (свободных слотов нет — потребуется ABI/упаковка).
- Volumes/fog: homogenous medium с distance sampling и HG phase; в CLAY уже есть `look.fog`, но не физический volume.
- DoF: thin-lens с focus distance уже есть; добавить bokeh-сэмплы/качественный still.
- Критерий: отдельные тестовые сцены glass/prism, volume/fog, SSS-сфера; сравнение с Argus-эталонами; без регрессии realtime.

## P1 — картриджи и ассеты из Argus 22

### 3. Fragment/import картриджей

- Добавить `#c=<base64url>` ссылки и drag-and-drop JSON в Studio, как в Argus.
- Уже есть `load`/`loadUrl`; нужен UI/импорт и защита от больших файлов.
- Критерий: картридж открывается по ссылке без сервера; валидатор/ошибки; экспорт обратно.

### 4. Custom mesh assets

- Сейчас CLAY импортирует OBJ/PLY **в SDF-части**, но не рендерит треугольные меши.
- Добавить каталог custom OBJ/GLB с одним/несколькими материалами, BVH/растеризацию и смешивание с SDF-сценой.
- Критерий: загруженный меш рендерится в realtime и PT, не ломает SDF-бюджет; экспорт/сохранение.

### 5. Bake/player (2.5D)

- Перенести идею Argus: фон + актёр + atlas + multiply shadow + manifest + Canvas 2D player.
- В CLAY уже есть статический `scene.bake` (SDF 3D), но нет 2.5D player/атласа.
- Критерий: один актёр, фиксированная камера, 12 fps, клипы/события/хотспоты, standalone HTML/Canvas.

## P2 — экспорт/инструменты из Plastisand 21

### 6. Godot export

- Сейчас есть HTML-экспорт и OBJ/PLY; Godot-экспорт (сцена/меши/материалы или `.gd`-описание) отсутствует.
- Критерий: экспорт картриджа в Godot-совместимый пакет/скрипт; документация ограничений (SDF→mesh).

### 7. Raster/PT parity

- Единый Studio-переключатель `raster | path`, общий HUD (spp/ms/bounces), сравнение кадров.
- Критерий: один и тот же картридж рендерится в обоих режимах; нет падения при отсутствии WebGPU (raster fallback).

## Порядок и зависимости

1. **P0.1 À-Trous** — самый заметный визуальный выигрыш, но нужен G-buffer.
2. **P1.3 fragment/import** — дешёвый UX-выигрыш, не трогает рендер.
3. **P2.7 raster/PT parity** — объединяет уже существующие режимы.
4. **P0.2 SSS/glass/volumes** — требует расширения Prim v2/материалов; делать после стабилизации G-buffer.
5. **P1.4 custom meshes** — крупная архитектурная работа; отдельный BVH + материалы.
6. **P1.5 bake/player** — продуктовый слой, после P0/P1.
7. **P2.6 Godot export** — формат/пайплайн, можно параллельно с P1.4.

## Ограничения

- Не копировать 16-примитивный лимит Plastisand, 72-КБ/64-объектный лимит Argus и фиксированные камеры.
- Не менять ABI Prim v2 без отдельной карточки и миграции.
- Любой перенос — с тестом/скриншотом; не ломать `npm test` 112/112, `webgpu:path` 22/22, `mesh:check:ply` 34/34.
- Шейдерные изменения — только с Naga и браузерным прогоном (Tint).

## Проверки для приёмки

- `npm test`, `npx tsc --noEmit`, `npm run build`.
- `npm run wgsl:check`, `webgpu:path`, `webgpu:hidden`, `webgpu:post`, `mesh:check:ply`.
- Новые сцены/картриджи: glass/prism, volume/fog, SSS, custom mesh, fragment link, player.
