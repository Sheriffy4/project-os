# Project rules

## Project OS documentation

- `OVERVIEW.md` in a project vault is the main project card: what it is, why it
  exists, current capabilities, quick start, API/CLI, structure, pipeline,
  limitations, checks and links.
- Any change to functionality, API, CLI commands, pipeline, structure or
  limitations must update `OVERVIEW.md` in the same task. Add the changed file
  and a verification command to the task proof.
- Do not invent capabilities. If something is not implemented or not verified,
  write `нужно уточнить` or list it under limitations.
- `AGENTS.md` is the rulebook; `README.md` is the short intro; `PLAN.md` is the
  implementation plan. Keep them consistent with `OVERVIEW.md`.

## Blender

- Before any Blender work, load the skill `blender-clay-pose` and read
  `.opencode/skills/blender-clay-pose/references/vaultboy-project.md`.
- Work on copies. Never save over `vaultboy_final_v149.blend`,
  `vaultboy_anim_v111.blend`, or `vaultboy_clay_v129.blend`.
- Stop and ask before: editing vertices, topology, weights, bones, or rest
  pose; deleting/renaming shape keys, modifiers, or Actions; separating the
  hand; changing `Fist`/`Pistol` binding; adding a Mask, shape key, or rig;
  saving over a base `.blend`.
- Never write to `key_blocks[0]` or `reference_key`. The first key is the
  Basis. A deform key must be at least the second key, added with
  `shape_key_add(from_mix=False)` after a Basis exists.
- After creating a shape key, verify `Basis hash == v.co hash`. If not, stop
  and revert.
- For v129 the grip is in the Basis: do not require `Basis == v.co`; require
  the pinned `aa42d08f` (`Object_3 co=39b372ed`, `Pistol 6b2f0402`,
  `ARM rest=6eef0744`).
- Run `.opencode/skills/blender-clay-pose/scripts/fingerprint.py` before and
  after every session; save stdout and compare. Scan all meshes, not one
  vertex group. The fingerprint includes UV layers, materials, lights,
  cameras, and render settings; compare those separately from geometry.
- Hash UV layers too. `Object_4` had identical `co` in v111/v129 but different
  UVs; the v129 belt gap was a UV seam. If a rest close-up shows a gap and
  edge stretch is <1.5, check UV/material before weights/pose.
- Before transferring Actions, check whether the curves are animated or
  constant; a matching rest hash alone is not enough.
- Per-clip state order: Action → shape key / `hide_render` values →
  `scene.frame_set`.
- Render 6 frames per clip at >=512 px from the game camera, plus close-ups.
  Neutral labels only. The operator approves the final render.
- Record every granted permission in `decisions.md` (date, operation, file).
  A pending row is not permission.
- In `references/vaultboy-project.md`, every fact must name the file/version
  where it was verified.

## Verification-first (Blender)

- Before any multi-step Blender edit, write a 5-line spec: goal, base, steps,
  numeric pass gates, stop conditions.
- Read the build script of the current version, `decisions.md`, and the
  known-good baseline before changing anything.
- Render the full body first and name the character/style; judge against the
  intended style, not generic anatomy.
- Measure orientation/pose (normals, vectors, distances, penetration) before
  claiming "mirrored", "correct", or "reads well".
- Each step must pass its numeric gate before the next step. On failure,
  revert to the last known-good blend; do not patch forward.
- Derive from the neutral pose by invariants; do not compute deltas from a
  flawed state. If a proposed pose is anatomically impossible (wrist axial
  rotation > ~90°, palm/back flipped, thumb under the grip), stop and
  re-derive instead of adding another "don't" rule.
- Do not clear materials, vertex groups, or IDs needed for verification.
  Use a material override or a duplicate for inspection renders.
- After any action/visibility/frame change, recompute the evaluated bbox and
  verify the object is in frame.
- Report fact (metric), gate (pass/fail), render path, next action. No
  adjectives without a passed gate.
- If new data contradicts a conclusion, say "previous conclusion refuted",
  explain why, and revise.
- Hand/grip rules and the v203→v211 post-mortem:
  `.opencode/skills/blender-clay-pose/references/hand-grip-playbook.md`.

## Local 3D skills

- `blender-sculpt-retopo-bake` — organic sculpt, retopo, UV, high→low
  tangent normal bake, `Smooth by Angle`, glTF tangents and Godot import
  checks. Use it before claiming a scan is "engine-ready".
- `forma` — local archive at `local/tools/forma` (0.4.5, GPL-3.0-or-later).
  CAD/static mesh: booleans, bevel, shell, decimate, watertight checks, GLB/
  OBJ/STL/STEP/3MF, 4-view previews, CLI/MCP. Not an organic sculpt, retopo or
  normal-bake tool.
- `hunyuan3d` (global) — image→shape→texture; its `asset-prep.md` now requires
  the normal-map/tangent pass for engine assets.

## External Blender skills

- `blender-director`, `character-artist`, `rigging`, `animation`,
  `stop-motion-craft-style`, `genre-card-party-idle`, `godot-export`,
  `qa-review` are MIT-licensed from
  https://github.com/arjun988/blender-skills (v1.3.0).
- They are written for Blender MCP. This project uses Blender CLI/Python.
  Do not call MCP tools; use their planning and checklists, and let the rules
  above override anything that would edit the scene without permission.
