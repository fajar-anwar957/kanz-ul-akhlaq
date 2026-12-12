# Neighbourhood and character pipeline

Short plan for the kids PWA in `app/` (React, React Three Fiber, Zustand, port 5180). The root Vite game in `src/` (port 5173) stays the mature GLB, grounding, and NPC runtime. `agent/` is not part of this work. Coins, gems, and visit rewards keep going through the existing Zustand rewards store (`app/src/state/rewards.ts`). No fake reward counters.

## Decision

Build the neighbourhood in the kids app as an R3F scene, `NeighbourhoodWorld`, and replace the Home hub (`world_hub.jpg` plus pins) with it in a later phase. Do not turn the PWA into a skin over the root game, and do not leave locations as SVG cards.

Each place the child can enter (mosque with a gold dome, home, school, park, kitchen cutaway, yard, modern city) is a real 3D environment inside the PWA:

- Default: a storybook location scene in `app/`, bright and readable, with the same characters as the hub.
- Where the root game already has a richer authored world (`public/worlds/` — mosque, home, kitchen, school, city, and related rooms), the location may offer a deep link into that world on port 5173. That handoff is optional and same-tab. The PWA must still show a 3D place if the root game is not running.
- SVG files in `app/public/scenes/` can stay as posters while a scene loads. They are not the place itself.

Home keeps the current HUD, pins, and rewards flow until `NeighbourhoodWorld` can host those interactions. Swapping the hub image before the scene can be walked is how the app would break.

## Why this split

| Surface | Role |
| --- | --- |
| `app/` port 5180 | The product the child sees. R3F hub, location scenes, HUD, rewards. |
| `src/` port 5173 | Reference runtime: GLTF loading with meshopt, height fit, in-place clips, NPC animation. Port ideas, do not fork a second character stack. |
| `public/models/*.glb` | Source of truth for meshes. `app/scripts/copy-models.mjs` plus `copy-character-glbs.mjs` publish them to `app/public/models`. Dev server also serves a root GLB when the app copy is missing. |

Shared character code lives in `app/src/three/` and is what both the portrait stages and the future neighbourhood should mount:

1. `AssetCache.ts` — one Promise per GLB URL, meshopt decoder, progressive preload.
2. `AnimationController.ts` — one mixer per model. Idle, Walk, Talking, Wave, and moods Happy, Sad, Surprised, Excited, Naughty map onto clips that are actually in the file. Crossfade. No second mixer. No invented Mixamo FBX merge when `public/models/anims/*.fbx` is missing or the tracks do not match the skeleton.
3. `CharacterRoot.tsx` — `CharacterRoot` > `ModelOffset` > cloned GLB. Uniform scale to the registry height. Bounding box shifts the model so the feet sit on local y = 0. A second pass after the first animated frame corrects skinned bounds. Shadows on, frustum culling off for skinned meshes.
4. `characterRegistry.ts` — every cast GLB, URL, target height, and the clip names we have evidence for. The lab prints the names found in the file; that list wins over the notes.

## Clip evidence (do not guess past this)

Documented in build notes or `src/game/characterModels.ts`:

- Bilal: Idle, Walk, Talking, Wave.
- Yusuf: Idle, Walk, Run, Sit. Portrait wave and nod are procedural when those clips are absent.
- Billu: Idle, Walk, Trot, Run, Sit, Meow. Talking maps to Meow.
- Family rigs (Dada Jan, Dadi Jan, Ahmad, and the textured Ammi, Abbu, Hamza fits): Idle, Walk, Wave, Picking, Carrying, Kneeling, Jump.
- Mariyam’s shape GLB is not rigged. She stays on a gentle procedural motion.
- Shamma: Idle, Catwalk Walking, Standing Arguing, Waving Gesture.
- Aunty Amina: Idle, Walking, Talking, Waving.
- Uncle Saeed: prefixed clips (`uncle_saeed_breathing_idle`, walking, waving, jump, kneel, carrying, picking). The mixer matches the action word inside the name.
- Doggi: Idle, Walk, Trot, Run, Sit, Bark. Talking uses Bark.
- Thief: Idle, LookAround, Running, SadIdle, SneakWalk.
- Cow, chicken, and Mariyam’s shape have no animation clips. They still sit on the ground as static meshes.

Extra FBX clips remain optional and are rejected unless `clipFits` finds matching tracks. That is the current behaviour in `anims.ts`.

## Grounding limits

`Box3.setFromObject` on a skinned mesh follows bone bounds, which can sit a little below or above the visible sole. `CharacterRoot` measures the bind pose, scales, drops `min.y` to 0, then measures again after the mixer has posed the skeleton and shifts `ModelOffset` by that error. Hip root motion is frozen to the first frame so clips do not walk the mesh off the origin. This is the same idea as `fitCharacterHeight` and `stripRootMotion` in the root game. It is not a hand-authored foot socket, so a character can still hover or sink by about a bone-radius. The lab shows scale, the correction, and grounded Y so that error is visible.

## Phase order

1. This plan and the decision above.
2. Character cache, mixer, root, registry. Portrait stages (`Mascot3D`, `Billu3D`) use them and keep slap, cap, kurta tint, and Billu’s meow.
3. Character lab at `/dev/lab` and `/dev/mascot`.
4. Next: `NeighbourhoodWorld` on Home, then one 3D location route at a time, still calling `useRewards` for spot rewards. Root-world deep links only after a location is already 3D in the PWA.

## How to run the lab

```bash
cd app
npm install
npm run dev
```

Open `http://localhost:5180/dev/lab` (same screen as `/dev/mascot`). Orbit the grid, switch GLBs, and press Idle, Walk, Talking, Wave. Expression buttons enable only when a mapped clip exists. `/dev/shots` is unchanged.
