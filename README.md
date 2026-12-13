# Kanz ul Akhlaq

A short daily 3D adventure for kids (~age 10) that practises one Islamic value — kindness, honesty, sharing, and more — through play, not lectures.

## How each day's game is made

A small team of Groq-powered agents in `agent/` designs the adventure:

1. **Game Memory** — what this child played recently  
2. **Story Designer** — dilemma, cast, twist, endings  
3. **Game Mechanic Designer** — scenes and steps that fit the story  
4. **Dialogue Writer** — short kid-friendly lines  
5. **Critic** — scores the recipe; may ask for one revise  
6. **Live Director** — optional hints during play  

If the pipeline fails (timeout, rate limit, bad JSON), the API serves a hand-authored fallback from `agent/recipes/fallback/`. The Three.js game talks to the API at `http://localhost:8000` and shows **Agent: live** when the connection works.

## Folder layout

```
kanzulakhlaq/
  agent/                 Python multi-agent API (FastAPI :8000)
    shared/              menu.json + recipe_schema.json (source of truth)
    recipes/fallback/    10 offline recipes
    api.py               run with: python api.py
  src/                   Three.js / Vite game
  public/                runtime assets (worlds GLBs, sounds, synced fallbacks)
  scripts/               export-menu, sync-fallbacks, world tools
  docs/                  build notes / prompts
  start.bat              start agent + game together
  worlds/                raw Blender sources (gitignored; shared on OneDrive)
```

The source 3D models (`.blend` and work-in-progress scenes) are **not** in git. They are shared separately on OneDrive under the top-level `worlds/` folder (ignored by `.gitignore`).

## How to run

### Option A — one click

Double-click `start.bat`. It opens:

- Agent window: `cd agent && python api.py`
- Game window: `npm run dev`
- Browser: `http://localhost:5173`

### Option B — two terminals

```bash
# Terminal 1 — agent
cd agent
# copy .env.example → .env and set GROQ_API_KEY
python api.py

# Terminal 2 — game
npm install
npm run export-menu    # syncs places/spots → agent/shared/menu.json
npm run sync-fallbacks # copies fallbacks → public/recipes/fallback/
npm run dev
```

Set `VITE_AGENT_URL=http://localhost:8000` in a root `.env` if you need to override the default.

### Fetching Poly Haven models

Use the asset ID from Poly Haven (for example, `rubber_duck_toy`) to download a glTF model and all files it references:

```bash
npm run polyhaven:fetch -- rubber_duck_toy 1k
```

The `.gltf`, `.bin`, and texture files are saved under `public/models/polyhaven_story_props/<asset-id>/` and can be loaded by Three.js with the printed `/models/polyhaven_story_props/...` URL. This is an explicit command rather than part of `dev` or `build`, so ordinary development and production builds do not need network access.

The [manifest](./public/models/polyhaven_story_props/manifest.json) is kept alongside the downloaded pack for reference. The game and story director do not read this pack, so it does not change existing stories or gameplay.

### Useful scripts

| Command | What it does |
|---------|----------------|
| `npm run export-menu` | Build `agent/shared/menu.json` from `public/worlds/places.json` |
| `npm run sync-fallbacks` | Copy agent fallbacks into `public/recipes/fallback/` |
| `npm run polyhaven:fetch -- <asset-id> [resolution]` | Download a Poly Haven model and its glTF dependencies into `public/models/polyhaven_story_props/` (defaults to 1k) |
| `npm run build` | Typecheck + production build |
| `cd agent && python -m pytest` | Agent unit tests |
| `cd agent && python tools/eval_games.py --games 3` | Generate a few eval games |

## Requirements

- Node.js 20+ and npm  
- Python 3.11+ with `agent/requirements.txt`  
- Groq API key in `agent/.env` (`GROQ_API_KEY`)  
