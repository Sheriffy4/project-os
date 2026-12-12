# Decisions log

Rules:

- Record every permission explicitly: date, operation, file(s), scope, status.
- A pending row is **not** permission.
- A chat message is not permission until it is written here.
- The absence of a row means the operation is not granted.

## 2026-11-15 — v129 clean base (conditional)

```text
GRANTED: создать vaultboy_clean_v200.blend из vaultboy_clay_v129.blend;
         append Actions Idle, Death из v111; создать НОВЫЕ Actions Attack_A/B/C.
NOT GRANTED: всё остальное (Mask, Fist, правка вершин/Basis/весов/костей).
PINNED: Object_3 co=39b372ed basis=aa42d08f; Pistol co=6b2f0402; ARM rest=6eef0744.
```

Base choice is conditional: the operator must confirm the v129 grip on
`art-lab/renders/v200/v129/v129-attack-handL-6x512.png`. If rejected, fallback
to v111 + Mask + Fist. The clean copy is reversible; v129 is not modified.

## Completed

| Date | Operation | File(s) | Status |
|---|---|---|---|
| 2026-11-15 | Read-only version scan and fingerprint | v111, v129, v149 | granted |
| 2026-11-15 | v129 Attack hand close-ups, 6×512 | v129 | granted |
| 2026-11-15 | Create skill, AGENTS.md, scripts, decisions log | `.opencode/skills/blender-clay-pose/`, `AGENTS.md` | granted |
| 2026-11-15 | Build `vaultboy_clean_v200.blend` from v129 + Idle/Death from v111 | v129, v111 | **completed; invalidated by T1/T2/T8 — not for production** |
| 2026-11-15 | v129 as production base | v129 | **rejected**: rest belt UV seam + flat Grip hand |
| 2026-11-15 | v202 T1–T8 read-only diagnosis | v111, v129, v149, v200 | **completed** |
| 2026-11-15 | v111 + v149 look (T8) | v111 + v149 | **clean belt/open hand; diagnostically supported, not granted** |
| 2026-11-15 | Apply v149 look: material, lights, cameras, render settings | v149 → clean copy | **completed** |
| 2026-11-15 | Create `Attack_A/B/C` with constant right arm | clean copy | **completed** |
| 2026-11-15 | Render A/B/C and Idle/Death ±Pistol, 6×512 each | clean copy | **completed** |
| 2026-11-15 | Final choice: arm variant A/B/C and Pistol in Idle/Death | — | **pending (operator)**; arm choice pending until close-ups are confirmed |
| 2026-11-15 | `Attack_v2` acceptance: `hand.R -> thigh.R >= 0.40 m` | — | **removed**; diagnostic only |
| 2026-11-16 | v111 + Fist + Mask test; build `vaultboy_clean_v201.blend` | v111, v149, v200 | **GRANTED** (operator: "v111 + Fist + Mask, делай") |
| 2026-11-16 | v201 build + Attack/Idle/Death test renders | v201 | **completed**; guard passed before/after |
| 2026-11-16 | Mask + Fist fallback | v111 + v149 | **granted and completed for v201**; arm/look choice still pending |
| 2026-11-16 | C: new left hand mesh + 15 finger bones (4×3 + thumb×3), auto weights, rest flip around the wrist, pistol vertex offset | v201/v149/v111 → v203–v210 | **GRANTED** (operator selected "C: finger rig", then "делай", "продолжай", "делай уже") |
| 2026-11-16 | v203–v209 finger-rig iterations (v111 hand, UV fix, hand roll fix, palm flip, pistol placement) | new copies only | **completed; v210 selected** |
| 2026-11-16 | v210 final hand test: real fist with pistol, open original hand in Idle/Death | v210 | **completed**; guard_v210 passed; operator approval pending |
| 2026-11-16 | Any further edit of vertices, weights, bones, rest pose, shape keys or existing Actions | all | **forbidden without a new row** |

## v202 diagnosis (read-only)

| Test | Result |
|---|---|
| T1 v200 REST | belt gap yes; left hand flat mitten yes |
| T2 v111 REST | belt clean; hand open/clean |
| T2 v129 REST | belt gap yes; hand flat mitten |
| T2 v149 REST | belt clean; hand fist/grip (`FistHide=0`, Fist hidden) |
| T3 | pose differences none; image diff max 1/255 (sampling noise) |
| T4 | Attack_A/Idle: 120 fcurves, all 20 bones keyed; no non-zero pose without fcurves; no non-zero scale |
| T5 | Object_3 belt zone only hand.L (65/0 edges, ratio 1.0); Object_4 max 1.0884, p99 1.0646, >1.5 = 0 in all files |
| T6 | Object_3 keys: Grip (v200/v129), Grip+FistHide (v149), none (v111); Object_4 no keys; Armature+Subsurf CATMULL_CLARK 1/1; weights mixed spine/thigh/hips; gap in rest |
| T7 v111 Attack_A | belt clean; hand open/clean |
| T8 UV | Object_3 `5cb01ba0` all; Object_4 v111 `3644dc56` (7512), v129/v200 `2c9853c9` (8298), v149 `00b73a4a` (7680); v111+v149 look belt clean, hand open/clean |

Conclusion: v129 base rejected (rest belt UV seam + flat Grip hand); v200
inherits it. v111 is clean for belt/open hand; v149 look on v111 is clean;
v111 + Mask + Fist is diagnostically supported but **not granted**. Arm choice
and look choice remain **pending**. No scene/mesh/look changes were made;
sources were not saved.

## v201 — v111 + Fist + Mask (test)

```text
Base:      vaultboy_anim_v111.blend
Look:      v149 Clay Vault Boy / lights / cameras / render settings
Fist:      v149 Fist 66824dd5
Pistol:    v149 Pistol 5bdccf23
Action:    Attack_A from v200 (left aim, right arm A)
Mask:      Object_3 HandMask, group hand.L, invert=True, above Armature
```

Pinned v201:

```text
Object_3: co=39b372ed  basis=None  UV=5cb01ba0
          mods=[HandMask MASK, Арматура ARMATURE, subsurf SUBSURF]
Object_4: co=4f9f5c77  basis=None  UV=3644dc56 (clean belt)
Pistol:   co=5bdccf23
Fist:     co=66824dd5
ARM:      ValeraRig rest=6eef0744
Golden:   art-lab/blender/golden_v201.json
```

Test renders:

- `art-lab/renders/v201b/Attack/sheet.png` — 6 frames, Fist + Mask + Pistol.
- `art-lab/renders/v201b/Idle/sheet.png` — 6 frames, open hand, Fist/Mask off.
- `art-lab/renders/v201b/Death/sheet.png` — 6 frames, open hand, Fist/Mask off.
- `art-lab/renders/v201b/closeup-sheet.png` — Attack hand f001/f006, Attack belt, Idle open hand.

Facts: body/belt intact in all clips; open hand hidden in Attack; Fist covers the wrist; Idle/Death open hand clean; right arm A at the waist; `hand.R→thigh.R` 0.4095–0.411 in Attack. The Fist remains a mitten at close-up; the arm A/B/C and look choices are still pending. The v201 is the current test copy; v200 is diagnostic only.

## v203–v210 — finger-rig hand (C, current candidate)

```text
Base:      vaultboy_clean_v201.blend (v111 body/belt, v149 look/Pistol, Attack_A)
Hand:      new Hand.L from the v111 open hand; 887 verts, 1456 faces
Bones:     15 finger bones under hand.L (index/middle/ring/pinky/thumb × 3)
Weights:   35 groups, automatic weights
Fix:       Hand.L mesh + 15 bones rotated 180° around the wrist; palm faces the pistol
Pistol:    vertices shifted (+0.02, 0, -0.09) to sit in the palm; binding hand.L kept
Fist:      four fingers 70° per segment, thumb -60°
Action:    Attack_A_handfix (hand.L Y roll = 0)
Mask:      Object_3 HandMask, group hand.L, invert=True; Attack only
Idle/Death: Mask off, Hand.L hidden, original v111 open hand
```

Pinned v210:

```text
Object_3: co=39b372ed  basis=None  UV=5cb01ba0
          mods=[HandMask MASK, Арматура ARMATURE, subsurf SUBSURF]
Object_4: co=4f9f5c77  basis=None  UV=3644dc56
Hand.L:   co=3305345f  basis=None  UV=a2f3353f  verts=887  faces=1456
Pistol:   co=442af271  (shifted into the palm)
ARM:      ValeraRig rest=db081844  bones=35 (20 base + 15 fingers)
Golden:   art-lab/blender/golden_v210.json
Fingerprint: art-lab/renders/v210/fingerprint-v210.txt
```

Renders:

- `art-lab/renders/v210/hand-sheet.png` — f001/f006 with and without pistol.
- `art-lab/renders/v210/compare-sheet.png` — v149 Grip vs v201 Fist vs v210.
- `art-lab/renders/v210/Attack/sheet.png` — 6 frames, new fist + pistol.
- `art-lab/renders/v210/Idle/sheet.png` — 6 frames, original open hand.
- `art-lab/renders/v210/Death/sheet.png` — 6 frames, original open hand.

Facts: v149 Grip is rejected (pointed claw; does not wrap the grip). v201 Fist
is rejected (separate mitten, bony knuckles; the "gangsta" angle was the
`hand.L` Y = −89.95° roll in `Attack_A`, now zeroed). v210 uses a real hand with
fingers: the fist wraps the grip, the slide is above the hand, the magazine
base is visible below; no claw and no bone knuckles. The pistol remains bound
to `hand.L`. The right arm is `Attack_A` (A); the body/belt are intact. The
wrist gap is visible from the character's left in a close-up but not from the
game camera. Operator approval of the hand is still pending; the full 12 fps
sprite set is not started.

## Pinned values (clean v200 — diagnostic only)

```text
Object_3: co=39b372ed  basis=aa42d08f  keys=[Grip]  basis!=co hand.L=552
Pistol:   co=6b2f0402
ARM:      ValeraRig rest=6eef0744
Object_4 UV: 2c9853c9 (v129 seam; v200 inherits it)
Original Attack action hash: eb6492ac
Golden:   art-lab/blender/golden.json
```

v200 is **not production**: it inherits the v129 Object_4 UV seam and the
flat Grip hand. Keep it only as a diagnostic reference.

## Request template

```text
Date:
Operation:
File(s):
Scope:
Risk:
Backup / copy:
Hash guard before:
Hash guard after:
Decision: granted / denied / pending
```


## 2026-11-19 — blender-surface-pose skill + Laplacian deform prototype (diagnostic)

```text
Date: 2026-11-19
Operation: Create skill blender-surface-pose; build surface ID map + id render;
           Laplacian mesh editing prototype on Hand.L (rotate one patch, pin rest).
File(s): .opencode/skills/blender-surface-pose/ (new);
         art-lab/blender/sp_phase1_map.py, sp_phase2_deform.py (new);
         art-lab/blender/vaultboy_hand_v210_sp_phase1.blend (copy);
         art-lab/blender/vaultboy_hand_v210_sp_phase2.blend (copy).
Scope: diagnostic only; test copies of vaultboy_hand_v210.blend; original NOT modified.
Risk: vertex edit (Hand.L co) on a TEST COPY only; UV unchanged; vertex count unchanged.
Backup / copy: copies created before any edit; fingerprint before/after saved.
Hash guard before: Hand.L co=3305345f (phase2 before)
Hash guard after:  Hand.L co=2059a3b9 (phase2 after); UV a2f3353f unchanged; verts=887.
Decision: granted by operator ("да, так и сделай") for skill creation + prototype on copies.
         NOT granted for production edits; operator approval required before use on base.
```


## 2026-11-21 — v211 final fist approved (operator: "отлично и так! молодец")

```text
Base:      vaultboy_hand_v203.blend (open left hand, palm down)
Step 1:    hand mesh + 15 finger bones rotated -90 deg around the wrist axis
           (NOT +90, NOT 180): palm forward, thumb on top, wrist 89.9 deg.
           Pistol untouched: center delta 0.000004 m, handedness unchanged.
Step 2:    pistol parallel transfer by VERTICES in rest space:
           dy -0.03 + dz +0.08; grip in the palm, slide above the hand.
Step 3:    fingers 40 deg per segment; stylized fist around the grip.
Step 4:    thumb.L.01 Damped Track to the back-top of the grip.
Binding:   Pistol 744/744 verts weight 1.0 in hand.L; parent=None, loc=0;
           Armature modifier. The pistol follows hand.L rigidly.
Thumb:     thumb.L.02/.03 have 0 weighted vertices; the thumb is a single-
           segment stub. Weight fix (A) and rig reposition (C) NOT taken;
           stylized stub (B) accepted by the operator.
Wrist:     3.3 mm seam between Hand.L and Object_3; accepted/ignored.
Files:     vaultboy_hand_v211_step5_fist.blend (test copy);
           renders/hand_fix_final/fist_{front,side,threeq}_grid.png + fist_game.png;
           renders/hand_fix_contract/l1_v203.json, l1_step1b.json, l1_step2_pistol.json;
           playbook .opencode/skills/blender-clay-pose/references/hand-grip-playbook.md
Status:    approved by operator as-is on the test copy.
           Production integration (bake finger/thumb pose into Attack action,
           per-clip state, 6-frame render) NOT started.
```

## 2026-12-06 — new plasticine pistol for v211 (granted)

```text
Date: 2026-12-06
Operation: Generate a new plasticine pistol (Qwen-Image + FLUX → Hunyuan3D);
           insert it into the approved v211 fist on a NEW .blend copy;
           replace the Pistol object and bind the new mesh to hand.L;
           restore clay materials and render close-ups.
File(s): v211 step5 fist; new pistol asset; new copy v212.
Scope: new pistol only. NOT granted: editing the hand mesh, weights, bones or
       rest pose; changing the approved v211 fist; saving over v211/v111/v149.
Status: GRANTED by operator ("... вставь его в руку и тогда посмотрим").
```

## 2026-12-06 — v212/v213 plasticine pistol (result)

```text
Pipeline:  Qwen-Image-2.1 concept (selected) + FLUX.3 alternate
           → Hunyuan3D-2.1 shape/texture
           → v212 insertion (flat clay materials)
           → v213 corrected baked texture.
Base:      v211 step5 fist; NEW copies v212/v213. v211 not saved.
Hand:      co hash 1a07d1e1 before/after; no hand mesh/weights/bones/pose edits.
Pistol:    old Pistol hidden, its binding untouched; new Pistol_v212
           119,960 verts / 40,000 faces, vertex group hand.L=1.0, Armature
           modifier; follows hand.L rigidly.
Grip:      center residual 7.4e-05 m; barrel dot 1.0; rigid drift 0.0.
Hand-inside new pistol: 27 verts <5 mm, 57 near <2 cm (above the 0 gate;
           visually hidden at game scale).
Materials: v212 flat clay (body/grip/cell); v213 one packed
           PistolClay_v213 material from the corrected 2048² baked texture.
Renders:   renders/v213/pipeline-sheet.png, v212-vs-v213.png,
           asset-3q.png, in-hand-front-right.png, game.png.
Known:     compact gun; 27 hand↔pistol intersections; game camera end-on
           because the approved v211 pose holds the gun at the camera; the
           3.3 mm wrist seam is hidden in front/game but visible from the side;
           Hunyuan3D shape is scan-like, not retopo'd.
Status:    test candidate; operator verdict pending. Production integration
           (Attack bake, 6×512 clay, 12 fps sprites) NOT started.
```

## 2026-12-06 — multivarka Valera head: smile control (GRANTED)

```text
Date:      2026-12-06
Project:   multivarka / art-lab/hunyuan3d / anim/grin_final_smile
Operation: Add a smile control to the merged v3.1 rigged head:
           shape key `Smile` (morph target) + `Smile` clip; edit only the
           data needed for the smile; no topology change.
           If morph export fails, stop and report; do not silently replace
           the rig with bones.
File(s):   source read-only:
             anim/grin_final/work/grin_final_anim.blend
             anim/grin_final/work/grin_final_rig.blend
             anim/grin_final/valera_grin_final_anim.glb
           new outputs:
             anim/grin_final_smile/* (copies only)
Scope:     test/production candidate for the Valera head experiment.
Risk:      new shape key; no vertex/topology/weight/bone edit intended.
Backup:    copy of grin_final_anim.blend created before any edit.
Pinned:    source files untouched; source hashes recorded before/after.
Decision:  granted by operator: "делать smile-контроль" (2026-12-06).
Status:    granted; completed 2026-12-06 — shape key `Smile` + `Smile` clip,
           GLB 8.07 МБ, Godot 8 bones/4 clips + morph PASS.
           See anim/grin_final_smile/REPORT.md.
```

## 2026-12-07 — multivarka Valera head: LOD1/LOD2 (GRANTED)

```text
Date:      2026-12-07
Project:   multivarka / art-lab/hunyuan3d / lod/valera_head
Operation: Build LOD1 (~10–14k tris, 1024 textures) and LOD2 (~5–7k tris,
           512 textures) from the animated head; decimate skin, transfer
           weights (max 4 influences), preserve 8 bones/3 clips and the
           smile morph where possible; re-UV/re-bake; export and verify.
File(s):   source read-only:
             anim/grin_final_smile/valera_grin_final_smile.glb
             anim/grin_final/valera_grin_final_anim.glb
             anim/grin_final_smile/work/grin_final_smile.blend
           new outputs:
             art-lab/hunyuan3d/lod/valera_head/*
Scope:     LOD candidates for the Valera head experiment.
Risk:      decimation, weight transfer and shape-key transfer on copies.
Backup:    source hashes recorded before/after; no hero file overwritten.
Decision:  granted by operator: "запускай оба сразу" (2026-12-07).
Status:    granted; completed 2026-12-07 — LOD1 11,226 tris/1024, LOD2
           5,612 tris/512, 8 bones/3 clips/Smile morph, Godot PASS.
           See lod/valera_head/REPORT.md.
```

## 2026-12-07 — wrist cuff + normal-size pistol (granted)

```text
Date: 2026-12-07
Operation: Add a separate wrist cuff to cover the v211 wrist seam/hole; redo
           the pistol at normal proportions without barrel stretch; new
           copies v214-v217; no hand/sleeve/weight/rest edits.
File(s): v213; v216 cuff; v217 normal pistol.
Scope: wrist cover + pistol size/proportion only.
Status: GRANTED by operator ("... район запястья ... дыра ... пистолет
        переделать ...").
```

## 2026-12-07 — v216 cuff + v217 normal pistol (result)

```text
Wrist:     v216 flattened ellipsoid cuff, 482 verts, vertex group forearm.L=1.0,
           Armature; covers the v211 seam. front-left and wrist close-up show
           no hole; hand/sleeve geometry untouched.
Pistol:    v217 re-imported the Hunyuan3D gun; body scale 0.19/0.12/0.14,
           then local grip shrink 0.476/1.184/1.066 to the old fist; no
           barrel stretch.
Metrics:   gun bbox 0.432 x 0.089 x 0.198 m; grip center residual 0.000246 m;
           hand hash 1a07d1e1; gun bound hand.L=1.0; old Pistol and
           Pistol_v212 hidden; rigid drift 0.0.
Hand-inside: 20 verts <5 mm, 49 near <2 cm (above the 0 gate; visually hidden).
Files:     vaultboy_hand_v216_cuff_ellipsoid.blend,
           vaultboy_hand_v217_pistol_normal.blend.
Renders:   renders/v216/front-left.png, wrist-closeup.png;
           renders/v217/asset-side.png, asset-3q.png, front-left.png,
           front-right.png, game.png.
Cards:     idea_319952aa7f4f4836 (pistol v213->v217);
           idea_3a5a97e9e1924176 (Valera crowbar + trash-lid shield).
Status:    test candidate; operator verdict pending. Production integration
           (Attack bake, 6x512 clay, 12 fps sprites) NOT started.
```

## 2026-12-07 — v218 fire test + Godot (granted / result)

```text
Date: 2026-12-07
Operation: Test the approved v217 pistol in motion: 6-frame fire sequence
           from Attack_A_handfix (frames 1,4,6,7,9,12), muzzle flash/tracer,
           256x320 sprite sheet at 12 fps; add a --vaultboy/--pistol test mode
           to the Godot card demo without changing the default demo.
Base:      v217 pistol + v216 wrist cuff; NEW copy v218_fire_test.blend.
Hand:      no hand/sleeve/weight/rest edits; Hand.L hash 1a07d1e1.
Fire:      existing recoil at frames 6-7; green muzzle flash + tracer at
           frames 6-7; sprite sheet 6 frames 256x320 at 12 fps; GIF.
Godot:     ClayBattle.gd --vaultboy / --pistol; hero_pistol_attack.png 6
           frames at 12 fps; "ВЫСТРЕЛ" card uses it; screenshot
           captures/clay_attack.png shows the flash/tracer.
Default:   normal demo path unchanged; new flags are opt-in.
Cards:     idea_72927cb5bdb743d6 (fire/movement); pistol
           idea_319952aa7f4f4836 accepted; tech demo updated.
Status:    motion/game test in progress; operator: "с пистолетом ок".
Remaining: 3D hit/death sprite sheets, walk cycle, separate VFX/SFX,
           energy cell ammo/reload; production integration not started.
```
