# Kanz ul Akhlaq: file map

Read this first. Go straight to the files listed for your task. Do not search the whole project.

## Run
- `start.bat` starts the agent (port 8000) and the game (Vite, port 5173). Fajar runs it, agents never do.
- Tests use port 8001. Never start or stop servers inside an agent task.

## Game (TypeScript, `src/`)
- Startup and wiring: `src/main.ts`
- Menus, screens, Library list, HUD buttons: `src/ui/ui.ts`, styles in `src/style.css`
- Camera: `src/engine/camera.ts`
- Hero movement and input: `src/engine/player.ts`, `src/engine/input.ts`, `src/game/movementSettings.ts`
- Character models and stand-ins: `src/engine/character.ts`, `src/game/characterModels.ts`
- NPC behaviour (idle, look at hero, reactions): `src/game/npcActor.ts`, ambient people in `src/game/livingWorld.ts`
- Hero actions (pick up, give, sit, push, search) and the E/tap prompt: `src/game/heroActions.ts`, `src/game/heroProps.ts`, `src/game/actionFeedback.ts`
- Tutorial: `src/game/tutorial.ts`
- City map: `src/game/cityMap.ts`
- Places and worlds: `src/world/WorldManager.ts` (switching places), `src/world/WorldLoader.ts` (GLB loading), `src/world/colliders.ts`, `src/world/interactiveDoors.ts` (doors), `src/world/zones.ts`
- Old placeholder geometry (boxes, plain rooms): `src/world/placeholderOutdoor.ts`, `src/world/proceduralRoom.ts`, `src/places/*.ts`
- Lighting, sky, post effects, quality: `src/world/lighting.ts`, `src/world/sky.ts`, `src/look/*`
- Story player (v3 episodes, cutscenes, steps, choices, hadith card): `src/story/EpisodePlayer.ts`, `src/story/StoryOverlay.ts`, `src/story/cinematicFraming.ts`, `src/story/storyProps.ts`, `src/story/HadithCard.ts`, `src/story/normalizeLibraryEpisode.ts`
- Older recipe player (v1/v2): `src/agent/RecipePlayer.ts`
- Game to agent connection: `src/agent/AgentClient.ts`, `src/game/agentConfig.ts`
- Activities (feed hens, water calf...): `src/features/<id>/`
- Sound and voice: `src/audio/sound.ts`, `src/audio/voice.ts`
- Parent page: `src/parent/`; Review page: `src/review/`

## Assets (`public/`)
- Characters: `public/models/*.glb`
- Worlds: `public/worlds/<place>/*.glb`, index in `public/worlds/world_index.json`
- Story props: `public/props/*.glb` + `public/props/props.json`

## Agent (Python, `agent/`)
- API routes: `agent/api.py`
- Builds a session/story: `agent/orchestrator.py`
- Story library (authored episodes + hadith bank): `agent/library/loader.py`, `agent/library/episodes/*.json`, `agent/library/hadith_bank.json`
- Student agents: `agent/fajar_coach/`, `agent/ayesha_story/`, `agent/fatima_quest/`, `agent/areeba_action/`, `agent/aneeqa_spot/`, `agent/khadija_memory/`
- Shared rules and validation: `agent/shared/` (`world_index.json`, `characters.json`, `menu.json`, `episode_v3.py`, `validate_world.py`, `llm.py` for Groq/Gemini)
- Child memory store: `agent/game_memory/agent.py` (files in `agent/output/game_memory/`)
- Never read or print `agent/.env`.

## Rules for every agent
- No git commands. No servers. Verify with `npm run build` (and `pytest` for Python).
- `npm run build` regenerates `world_index.json`. Never hand-edit the generated file, change its source data instead.
- Hadith text only ever comes from `agent/library/hadith_bank.json`. Never write or change a hadith.
