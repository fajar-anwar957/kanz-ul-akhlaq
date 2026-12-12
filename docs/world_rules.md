# World rules

Short rules for places, doors and standing spots.

## Doors
- Touching a door must **never** move Yusuf by itself.
- Near a door, show **`Go to <place>? (E)`**.
- Travel only on **E** or tapping that prompt.
- After travel, place Yusuf **1.5 m inside**, facing **away from the door** (into the place).

## Real worlds vs placeholders
- If a place has a real 3D world (GLB), do **not** also draw old placeholder shapes (coloured boxes, red/teal door frames, plain walls).
- Keep only **invisible colliders** and **zone triggers** for those doorways.

## Shared spawn
- One shared free-floor function for Yusuf, NPCs and props (`findFreeStand` / `WorldManager.findClearStand`).
- Stand on free floor only, **never inside furniture**.
- Keep stands at least **0.8 m** apart.

## Source of truth
- Place folders and spots live in `public/worlds/places.json` + `world_overrides.json`.
- `npm run build` regenerates `world_index.json` — do not hand-edit the generated file.
