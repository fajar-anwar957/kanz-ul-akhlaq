# Recovered old map + animation assets

## Critical finding: no `kids/` folder in git history

Commands run:

```
git log --all --diff-filter=D --name-only --pretty=format:"%h %s" -- kids | head -100
# → empty (exit 0)

git log --all --full-history --diff-filter=A --summary -- "kids/*"
# → empty

git rev-list --all | while read c; do git ls-tree -r --name-only "$c" | grep -m1 -E "^kids/" && echo FOUND $c && break; done
# → no match ("DONE kids path scan")
```

There is also no `.history/`, no `*.bak`/`*.orig` map backups, and `git stash list` is empty.
Cursor User/History exists but only ~6 shallow entries (not a kids map dump).

**What exists instead**
| Path | Role |
|------|------|
| `src/game/cityMap.ts` + `public/worlds/map/*` | Old **3D city map Home** (root Vite game) |
| `app/` | Current React kids PWA — Home is **not** a map; mostly **untracked in git** (only 2 files tracked: SPEC/PROMPTS historically) |
| `agent/kids/` | Python agent backend only |

Recovered files therefore come from **root game commits** (git) plus **`app/` working-tree copies** (not in git history).

---

## 3. Map dashboard identification

| Field | Value |
|-------|--------|
| **Best commit (mature map Home)** | `4b9813e` |
| **Date** | 2026-12-08 06:32:45 +0500 |
| **Message** | Camera, world, characters, story opening, UI, parent page, activities |
| **First introduced** | `4bbcee9` (2026-12-06) — Merge Areeba's action agent… (adds `cityMap.ts` + map assets) |
| **Still present on HEAD** | Yes — map files still exist in the root game; `app/` Home never was a map |

### Exact map files
| File | Role |
|------|------|
| `src/game/cityMap.ts` | City map controller (places, stickers, camera orbit) |
| `src/main.ts` | Boots map via `ensureCityMap()` / phase `map` |
| `src/ui/ui.ts` | Legacy `#screen-map` grid + HUD / confetti / back-to-map |
| `src/style.css` | `.city-map-*`, `#screen-map`, sticker/confetti keyframes |
| `public/worlds/map/city_map.glb` | 3D map model |
| `public/worlds/map/city_map_preview.png` | 2D preview of the map |
| `public/data/areas.json` | Area labels/colors for older 2D map cards |
| `public/worlds/places.json` | Place definitions |
| `scripts/city-map-smoke.mjs` | Smoke test for city map |

Map places in `cityMap.ts`: **home, yard, mosque, park, city, school**.

`app/src/screens/home/Home.tsx` (working tree) is week strip + mascot + plan cards — **not a map**. No `app/**/Home.tsx` history in git.

---

## Recovered file table

| file | commit it came from | what it does (map / animation name / game) | currently used? yes/no |
|------|---------------------|---------------------------------------------|-------------------------|
| `src/game/cityMap.ts` | `4b9813e` | **map** — 3D city map Home controller | yes (root game) |
| `src/style.css` | `4b9813e` | **map + animations** — city-map CSS + keyframes | yes (root game) |
| `src/ui/ui.ts` | `4b9813e` | **map UI** — screen-map grid, confetti, stars, HUD | yes (root game) |
| `src/main.ts` | `4b9813e` | **map boot** — ensureCityMap / phase map | yes (root game; file evolved) |
| `public/worlds/map/city_map.glb` | `4b9813e` | **map** 3D asset | yes |
| `public/worlds/map/city_map_preview.png` | `4b9813e` | **map** preview image | yes |
| `public/data/areas.json` | `4b9813e` | **map** area colors/labels | yes |
| `public/worlds/places.json` | `4b9813e` | **map/world** place data | yes |
| `scripts/city-map-smoke.mjs` | `4b9813e` | **map** smoke test | yes (scripts) |
| `docs/FILE_MAP.md` | `4b9813e` | docs pointing at city map | yes |
| `docs/INTERFACE_BUILD_PROMPT.md` | `4b9813e` | docs for map screen | yes |
| `docs/activities.md` | later commit if present | activity/map notes | yes if present |
| `public/sounds/*.wav` | `4b9813e` | SFX used with rewards/animations | yes |
| `public/intro/intro.mp4` | `4b9813e` | intro video | yes |
| `public/intro/Intro_theme.mp3` | `4b9813e` | intro music | yes |
| `public/assets/sounds/intro_theme.mp3` | `4b9813e` | intro music copy | yes |
| `public/intro/kanz_title.png` | `4b9813e` | title art | yes |
| `public/assets/title.svg` | `4b9813e` | title SVG | yes |
| `_from_4bbcee9/src/game/cityMap.ts` | `4bbcee9` | **map** first committed version | historical copy |
| `_from_4bbcee9/public/worlds/map/*` | `4bbcee9` | **map** first assets | historical copy |
| `_from_HEAD/src/game/cityMap.ts` | `HEAD` | **map** current tree snapshot | yes |
| `_from_HEAD/src/style.css` | `HEAD` | current CSS snapshot | yes |
| `_from_HEAD/public/worlds/map/*` | `HEAD` | current map assets | yes |
| `app_working_tree/app/src/index.css` | **working tree** (not in git) | kids PWA CSS animations | yes (app/) |
| `app_working_tree/app/src/fx.ts` | working tree | canvas-confetti celebrate | yes |
| `app_working_tree/app/src/fxCute.ts` | working tree | cute SFX (slap/giggle/boing/yay) | yes |
| `app_working_tree/app/src/screens/home/Home.tsx` | working tree | current Home (NOT map) | yes |
| `app_working_tree/app/src/games/shell/GameShell.tsx` | working tree | game end celebrate | yes |
| `app_working_tree/app/src/three/Mascot3D.tsx` | working tree | mascot wave/slap/talk/cheer | yes |
| `app_working_tree/app/src/three/anims.ts` | working tree | GLB clip name map | yes |
| `app_working_tree/app/src/story/shots.ts` | working tree | story shot motions + confetti | yes |
| `app_working_tree/app/public/scenes/*.svg` | working tree | scene backgrounds for stories/games | yes |
| `app_working_tree/app/public/icons/*` | working tree | PWA icons | yes |

---

## Animations by name

### Root game — `src/style.css` (from `4b9813e`)

| animation name | file | used by / screen |
|----------------|------|------------------|
| `introPlayPulse` | `src/style.css` | Intro Play button pulse |
| `floaty` | `src/style.css` | Look/menu floating decorations |
| `lookBgDrift` | `src/style.css` | Look screen background drift |
| `lookCloudFloat` | `src/style.css` | Look screen clouds |
| `lookBarShine` | `src/style.css` | Look progress/shine bar |
| `star-bounce` | `src/style.css` | HUD stars pop |
| `star-in` | `src/style.css` | Reward star appear |
| `fall` | `src/style.css` | Confetti pieces falling |
| `stickerBob` | `src/style.css` | **City map** place stickers bob |
| `goalStarPop` | `src/style.css` | Goal star pop on HUD |
| `lookSparkle` | `src/style.css` | Look screen sparkle |

Confetti DOM: `#confetti` / `.confetti` in `src/ui/ui.ts` (`burstConfetti`).

### Kids PWA — `app/src/index.css` (working tree; **not in git**)

| animation name | file | used by / screen |
|----------------|------|------------------|
| `flicker` | `app/src/index.css` | TopBar flame / caret |
| `pop` | `app/src/index.css` | Mashallah / layered title |
| `float` | `app/src/index.css` | heart-pop, tutorial hand |
| `shake` | `app/src/index.css` | wrong answer shake |
| `rain` | `app/src/index.css` | sad story rain overlay |
| `sheen` | `app/src/index.css` | skeleton loading |

### JS / 3D (not CSS keyframes)

| name | file | used by |
|------|------|---------|
| `celebrate` / canvas-confetti | `app/src/fx.ts` | games (3★), missions, stories, masha |
| cute fx: slap, giggle, boing, yay, pop | `app/src/fxCute.ts` | Home mascot poke |
| mascot gesture `wave` | `app/src/three/Mascot3D.tsx` | Home / onboarding |
| mascot gestures slap/talk/cheer | `app/src/three/Mascot3D.tsx` | Home / Billu / stories |
| GLB clips Idle/Walk/Waving/Jumping/Clapping/Cheering/Thinking/Talking/Sad/Dancing | `app/src/three/anims.ts` | MascotStage |
| story shot `celebrate_confetti` | `app/src/story/shots.ts` | MotionStoryPlayer |
| city map sticker bob + orbit | `src/game/cityMap.ts` | Map Home |
| arrow bob on map | `src/game/cityMap.ts` | story place arrow |

### Lottie / GIF sprites
**None found** in git media list for kids map UI (no `.lottie`, no animation `.gif` for UI). Media is mostly `.glb`, `.png`, `.svg`, `.wav`, `.mp3`, `.mp4`.

---

## Top 3 commits most likely to contain the old map and animations

1. **`4b9813e`** (2026-12-08) — *Camera, world, characters, story opening, UI, parent page, activities* — mature city map + full `style.css` animation set. **Primary recovery source.**
2. **`4bbcee9`** (2026-12-06) — *Merge Areeba's action agent…* — **first commit** that adds `src/game/cityMap.ts` + `public/worlds/map/city_map.glb` + preview PNG.
3. **`18aaee0`** (2026-12-07) — *Story player, library, props, features, fixes* — intermediate map/UI evolution between intro and mature map.

Honorable mention: **`fb6a0e8`** (2026-12-08) continues map/home wiring after `4b9813e`.

---

## Commands that found nothing (exact)

| Command | Result |
|---------|--------|
| `git log --all --diff-filter=D --name-only --pretty=format:"%h %s" -- kids \| head -100` | empty |
| `git stash list` | empty |
| `git grep … HEAD -- kids` | no matches |
| `ls .history` | `No such file or directory` |
| `find … *.bak *.orig *.zip` (map-related) | no useful kids/map backups |
| `git log --all --oneline -- "app/**/Home.tsx"` | empty (Home never committed) |
| `git ls-files app` | only **2** tracked files under `app/` (kids PWA source largely outside git) |

