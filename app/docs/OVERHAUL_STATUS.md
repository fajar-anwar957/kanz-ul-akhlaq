# Kanz kids app — overhaul status

Checked 11 Dec 2026 against the Vite dev server on port 5180. `npx tsc --noEmit` is clean (exit 0) after the fixes below.

## Features implemented

- Neighbourhood hub at `/` with seven places (mosque, home, school, park, kitchen, city, yard). City and yard stay locked until the day’s mission count reaches their `unlockAt`.
- 3D hub: procedural buildings, road, trees, lamps, and a hero plus Billu. Selecting a place opens a card and routes to `/world/:placeId`.
- Place explore scenes. Mosque, home, school, kitchen, and city load GLBs (`/worlds/...`) and fall back to procedural meshes. Park and yard are procedural. Each place has tappable spots and activity links (wudu, salah, stories, games, room, garden, prayers).
- World HUD: child, level, XP, coins, hearts, gems, trophies, shortcuts to shop, quests, room, badges, settings, and parent gate.
- One daily-reward dialog on the hub. It opens only when `lastDaily` is not today. It is not mounted twice.
- Rest of the kids loop: onboarding, missions, games, Billu, room/shop/garden, stories, prayers, night, friends, badges, parent PIN lock, English / Urdu / Roman.
- Dev tools: `/dev/lab` (character clips, scale, FPS), `/dev/mascot`, `/dev/shots`.
- Models are served from `app/public/models`, with the repo `public/models` and `public/worlds` folders as a dev fallback.

## Files modified (summary)

`app/` is not in git yet. `git status --short app/` lists the whole tree as untracked (about 241 files). Top-level pieces: `src/`, `public/`, `scripts/`, `docs/`, `checkpoints/`, `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`.

This QC pass edited:

- `src/screens/home/Home.tsx` — poke label uses the active hero (“Tap Mariyam & Billu”), buddy art is the SVG.
- `src/design/WorldHUD.tsx`, `src/design/SpeechBubble.tsx`, `src/screens/world/Location.tsx`, `src/story/MotionStoryPlayer.tsx`, `src/screens/friends/Friends.tsx` — portraits load the SVG illustrations instead of the broken PNGs.
- `src/index.css` — poke chip sits above the buddy and greeting so the label is not covered; profile pill sizes to its XP text; avatars crop the SVG toward the face.
- `src/three/CharacterRoot.tsx` — shape-only GLBs (Mariyam has positions and no material) get computed normals and a warm lit surface instead of the default grey mannequin.
- `docs/OVERHAUL_STATUS.md` — this note.

Grep of `Home.tsx`, `Location.tsx`, `WorldHUD.tsx`, `NeighbourhoodScene.tsx`, and `PlaceExplore.tsx` did not find a second daily modal, a missing import, or broken JSX. Spot ids in `mapPlaces.ts` match the 3D hotspot maps.

## Tests performed

Vite was already listening on 5180 (node pid 89237). It was not restarted.

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` in `app/` | exit 0, before and after the edits |
| `GET /` | 200 |
| `GET /dev/lab` | 200 |
| `GET /world/mosque` | 200 |
| `GET /models/bilal.glb` | 200 (3.9 MB) |
| `GET /models/billu.glb`, `/models/yusuf.glb`, `/models/mariyam_shape.glb` | 200 |
| `GET /worlds/mosque/exterior.glb` and `interior.glb` | 200 |
| `GET /worlds/home/exterior.glb`, `living_room.glb`, `/worlds/school/exterior.glb`, `/worlds/kitchen/interior.glb`, `/worlds/city/exterior.glb` | 200 |
| Modules: `main.tsx`, `App.tsx`, `Home.tsx`, `Location.tsx`, `WorldHUD.tsx`, `NeighbourhoodScene.tsx`, `PlaceExplore.tsx`, `Mascot3D.tsx`, `CharacterRoot.tsx` | 200, no Vite transform error |

Browser (existing profile “fatima”, hero Mariyam):

- Hub paints the neighbourhood, place pins, and HUD. Portrait circles show the drawn character, not a purple disc. Poke label is fully readable.
- `/world/mosque` shows the exterior, hotspot buttons, and the activity list. Exterior, interior, Bilal, and Dada GLBs returned 200.
- `/dev/lab` preloaded 17/17 models, reported Bilal clips Idle / Talking / Walk / Wave, and sat around 60 FPS.

## Performance notes

Hub navigation timing in the in-app browser (first load of `/`):

- HTML TTFB about 43 ms (curl to `/` was 27 ms).
- DOMContentLoaded about 1.05 s. Load event about 1.06 s.
- First paint about 1.10 s. First contentful paint about 1.55 s.
- A later reload reported DOMContentLoaded at 304 ms. A 12 s first-paint sample on that reload is not a real hub cost; the tab was not painting. Ignore it.
- Hub fetched about 166 resources. Largest: `billu.glb` 7.3 MB (~335 ms), `mariyam_shape.glb` 3.7 MB (~280 ms).
- Character lab, after Bilal was on screen: about 60 FPS.

## Remaining limitations

- Mariyam’s hub mesh is `mariyam_shape.glb`: one untextured, unrigged position cloud. She is now a warm solid figure with normals, not a textured clothed character. Yusuf and Bilal GLBs do have textures.
- Billu’s fur albedo is nearly white (JPEG average about 220, 219, 217), so he still reads as a pale cat at hub scale.
- `public/portraits/*.png` are ~700-byte rasters (flat purple or similar). The UI now uses the matching SVGs. Anything still pointing at the PNGs will look blank.
- `GET /agent-api/health` returns 500 while nothing is listening on port 8000. `ping()` treats that as offline. The hub does not depend on it.
- Daily reward was not re-opened in the browser: this profile’s `lastDaily` is already today, so the dialog stays closed. There is only one copy of the markup.
- The poke chip floats over the plaza road so it is not covered by the greeting and buddy bubbles.
- The whole `app/` directory is untracked. Nothing from this overhaul is committed.

## How to run and open /dev/lab

```bash
cd app
npm run dev
```

Dev server: `http://localhost:5180/` (Vite `--host --port 5180`, `strictPort`).

- Hub: http://localhost:5180/
- Mosque: http://localhost:5180/world/mosque
- Character lab: http://localhost:5180/dev/lab
- Shot lab: http://localhost:5180/dev/shots
- Mascot stage: http://localhost:5180/dev/mascot

`predev` copies models and regenerates static assets before Vite starts. If 5180 is already taken, the existing server is the app.
