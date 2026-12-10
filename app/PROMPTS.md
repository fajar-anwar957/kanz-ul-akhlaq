# Kanz AI Kids App: Build Prompts

## How to run them (unattended, overnight)

There are two lanes that can run AT THE SAME TIME, in two separate agent
chats, because they work in different folders:

* Lane A (agent backend, folder agent/ only): Prompt 3.
  Start it in its own chat right away.
* Lane B (the app, folder app/ only): Prompts 1, 2, 4, 5, 6, 7, 8, 9, 10
  in this order. Paste Prompt 1 in a second chat, then type each next
  prompt into the same chat while it is still working, so they queue and
  run one after another. Every prompt re-reads app/SPEC.md and
  app/BUILD_LOG.md, so a long chat is fine.

Never run two Lane B prompts at the same time.
Prompt 4 waits for Lane A by itself (it checks that agent/kids/ exists).
Prompt 10 is the final check that makes sure every feature in SPEC.md
works end to end and fixes what is missing.

Turn on auto run for terminal commands in the agent settings, so nothing
stops overnight waiting for a click.

Every prompt already contains the shared rules, so paste each one as it is.

---

## Prompt 1: Project setup, design system, 3D mascot and Billu

Model: the strongest Claude model in the list (Opus). Not Auto.

```
Read app/SPEC.md fully before doing anything. It is the source of truth.

Shared rules:
- No git commands at all.
- Never read, print or change agent/.env or any API key.
- Never create files in agent/output/, agent/data/ or tmp/ except where SPEC.md says the agent writes data at runtime.
- Do not touch the existing 3D game in src/ or public/ except reading the GLB files.
- No em dashes or en dashes in any user facing text.
- Do not stop to ask me questions. If something is unclear, choose the option closest to SPEC.md, write the choice in app/BUILD_LOG.md and continue.
- At the end: run `npm run build` inside app/ and fix every error until it passes. Then append the phase entry to app/BUILD_LOG.md as SPEC.md section 10 says.

Task (Phase 1):
1. Create the new app in app/ exactly as SPEC.md sections 3, 4 and 8 describe (Vite, React 18, TypeScript strict, React Router, Zustand with persist, Framer Motion, @react-three/fiber, @react-three/drei, Howler, canvas-confetti, vite-plugin-pwa, @fontsource Baloo 2 and Nunito). Port 5180, proxy /agent-api to http://localhost:8000.
2. Write app/scripts/copy-models.mjs that copies yusuf.glb, mariyam_shape.glb and billu.glb from public/models/ into app/public/models/, and copies agent/library/episodes/*.json, agent/library/hadith_bank.json and (when they exist) agent/kids/mission_bank.json and agent/kids/lines.json into app/src/data/. Run it automatically before dev and build (predev and prebuild scripts).
3. Build the design system in app/src/design/: tokens.ts with the SPEC palette, Button (3D pressed effect, tap sound, haptic), OptionButton (Archives style card with light blue bottom edge, selected state, multi select support), Card, SpeechBubble (types letter by letter at 25 ms, vibrates every 2 letters when supported, tap to finish, speaker button that reads aloud with speechSynthesis), TopBar (streak flame, coins, level ring), TabBar (Home, Missions, Play, Billu, Me), ScreenShell (page slide transitions).
4. Build app/src/sound.ts (Howler wrapper: tap, coin, success, page, meow, music loop; music and sound toggles stored in settings; missing files fail silently) and app/src/haptics.ts.
5. Build the 3D layer in app/src/three/ exactly as SPEC.md section 5 says: MascotStage, Mascot3D (moods idle, happy, cheer, talk, think, sad, sleep; uses GLB clips when present, looks for extra FBX clips in app/public/models/anims/, and uses procedural bone motion as fallback), Billu3D (uses its Idle, Walk, Trot, Run, Sit, Meow clips; tap plays Meow, a meow sound and a floating heart). Mariyam is static with a procedural bob. Soft studio light, contact shadow, fixed camera that never clips through the characters, works on a phone (limit pixel ratio to 2, pause rendering when the tab is hidden).
6. Create i18n files (en, ur, roman) with a tiny t() helper and RTL support for Urdu.
7. Create placeholder screens for every route in SPEC.md section 6 with the TopBar and TabBar so navigation works end to end.
8. Make a dev page /dev/mascot that shows Yusuf, Mariyam and Billu with buttons for every mood, so we can test the 3D quickly.
9. Update start.bat in the repo root so it also starts the kids app (`npm run dev` inside app/) and opens http://localhost:5180. Keep the existing agent and game start logic as it is. Use `py` when `python` is not available, like the current file does.
```

---

## Prompt 2: Onboarding flow

Model: Auto.

```
Read app/SPEC.md fully. Shared rules: no git commands; never touch agent/.env or keys; no em dashes or en dashes in UI text; do not stop to ask questions, decide and log choices in app/BUILD_LOG.md; finish with `npm run build` in app/ passing and a BUILD_LOG entry.

Task (Phase 2): Build the full onboarding from SPEC.md section 6.1, all 10 steps, so it looks and feels like the Archives app onboarding.
- Progress bar at the top with a back arrow and a Skip on optional steps.
- Mascot head plus typing SpeechBubble on every step. The 3D mascot appears big on the splash, the boy or girl choice and the final plan screen.
- The welcome screen shows "WELCOME, <NAME>!" in big layered letters (white face, light blue and lilac stacked shadow layers, black outline) on a gold background, with a bounce in and a success sound.
- Multi select picture chips for family and animals (use emoji plus label, large).
- Parent step asks to hand the phone to a parent, picks up to 3 values, sets a 4 digit PIN (stored hashed with SubtleCrypto SHA-256).
- "Building your plan" screen: animated open book and quill (SVG or CSS), typing status lines. It calls POST /agent-api/kids/profile then GET /agent-api/kids/today. If the agent is offline or slow (6 s), use app/src/agent/offline.ts to build the plan (create offline.ts now with a simple version: choose 3 missions from app/src/data/mission_bank.json if present, otherwise from a built in list of 30 missions in the same file, filtered by family, animals and age).
- Final "<NAME>, YOUR PLAN IS READY!" and a 3 week plan preview with cards and a dotted path between them, then GET STARTED goes to Home.
- Save everything in the profile store. On next launch skip onboarding. Add "Reset profile" in Settings behind the PIN.
- Test on a 390 x 844 viewport: no overflow, every button reachable with a thumb.
```

---

## Prompt 3: The agent backend (agent/kids)

Model: the strongest Claude model (Opus). Not Auto.

```
Read app/SPEC.md fully, especially sections 2 and 7. Read agent/api.py, agent/shared/llm.py (ask_llm), agent/shared/atomic_json.py, agent/library/loader.py and agent/library/hadith_bank.json before writing code.

Shared rules: no git commands; never read, print or change agent/.env or keys; tests must not need an API key (set the LLM to a dry or mocked mode in tests); runtime data only in agent/output/kids/; never let the model write a hadith, only attach verified entries by id from the bank; do not stop to ask questions, decide and log in app/BUILD_LOG.md.

Task (Phase 3): Build the package agent/kids/ exactly as SPEC.md section 7 and the folder list in section 8 describe.
1. store.py: load and save the child JSON with atomic writes, create the default record, keep the last 60 days only, keep the log to the last 300 lines.
2. mission_bank.json: at least 80 missions, plus at least 20 together missions (parent and child) marked "together": true as SPEC 6.11 describes. Each has id, title_en, title_ur, title_roman, why_en, why_ur, why_roman, value (one of the 10 values in SPEC 6.1 step 8), age_groups, needs (for example ["goat"], ["plants"], ["dadi"], [] for anyone), icon (emoji), coins (10 to 30), proof (self, photo or parent). Make them real, small, safe and doable at home in Pakistan (help lay the dastarkhwan, water plants, give grass to the goat, read to a younger sibling, say salam first, return something borrowed, keep the shoes in a line, thank the cook, and so on). Nothing dangerous: no stove, knives, electricity, rooftops, roads.
3. lines.json: mascot lines for morning, mission_done, all_done, streak_lost, night, in en, ur and roman, at least 8 per moment.
4. planner.py, storyteller.py, checker.py, coach.py, hadith.py following SPEC 7.2 to 7.5. Every LLM call goes through ask_llm with json_mode, a short timeout, a strict JSON shape check, and a deterministic fallback. The planner must never pick a mission whose needs are missing from the home, and must answer an unhandled parent message with one mission. Every decision writes log lines with role Planner, Storyteller, Checker or Coach.
5. storyteller writes Motion Story JSON exactly as SPEC 6.7b shows (shot templates, places, moods, one choice, quiz) and validates it with the checker rules there. Fallback converts the 10 library episodes into the same shape. Add agent/kids/scenes.py for the optional background generation in SPEC 6.7b: Cloudflare Workers AI first, Pollinations second, cache in agent/output/kids/scenes/, skip silently when the keys CF_ACCOUNT_ID and CF_API_TOKEN are not in the environment. Never generate people. Add GET /kids/scene/<name> to serve cached images.
6. router.py with all endpoints in SPEC 7.6, mounted in agent/api.py under /kids. Keep every existing endpoint working. Errors never return 500 to the app: log the traceback to agent/output/last_error.txt and return a safe fallback.
7. demo seed endpoint that writes 7 days of believable history in which one value is weak at the start and gets better after the agent adapts, so the thinking panel tells a clear story.
8. Tests in agent/kids/tests/: profile save and load, today returns 3 missions that fit the home, the same plan is returned twice on the same day, parent message gets answered, swap works once, value_scores update, hadith endpoint returns only verified entries (and 204 when none), demo seed produces 7 days and a log. Run `py -m pytest agent/kids/tests -q` and `py -m pytest agent -q` (use python3 if py is missing) and fix until both pass.
9. Work ONLY inside agent/ (plus the start scripts if needed). Another agent is building app/ at the same time, so do not create or edit anything in app/ except appending your entry to app/BUILD_LOG.md at the very end.
```

---

## Prompt 4: Home, Missions, rewards and the mirror world

Model: the strongest Claude model (Opus).

```
Read app/SPEC.md fully. Shared rules: no git commands; never touch agent/.env or keys; no em dashes or en dashes in UI text; do not stop to ask questions; finish with `npm run build` passing in app/ and a BUILD_LOG entry.

Task (Phase 4): Build SPEC.md sections 6.2, 6.3 and 6.9.
- First check that agent/kids/router.py exists (built by Prompt 3 in another chat). If it does not exist yet, wait: check again every 2 minutes for up to 60 minutes. If it is still missing, build the app against the API shapes in SPEC 7.6 with the offline fallback, and note it in BUILD_LOG.
- Run app/scripts/copy-models.mjs so app/src/data/ gets agent/kids/mission_bank.json and lines.json, and update app/src/agent/offline.ts to use them (offline planner must give the same kind of plan as the agent: 3 missions plus 1 together mission that fit the home and age).
- app/src/agent/client.ts with every /kids endpoint, 6 second timeout, offline fallback through offline.ts, and an online or offline status.
- Home screen: top bar, week strip, MascotStage with Yusuf (or Mariyam) and Billu in a room background that changes with time of day, swipeable Today's plan cards (Missions, Story, Game, Prayers) with progress, START MY DAY flow.
- Missions screen: the 3 daily missions plus the together mission (tagged "with Ammi" or "with Abbu", needs both the child tick and the parent PIN) as SPEC 6.11 says. Mission cards flip open, I DID IT and CAN'T TODAY, the three proof types (self plus feeling, photo with compression to max 800 px, parent PIN for double coins), mission swap once per day.
- Rewards: coins with a fly-to-counter animation, XP and levels, streak with freeze, at least 20 badges with an album screen under Me, weekly gift box shown in advance, parent real rewards with REDEEM and PIN confirm, family goal bar.
- Mirror world: every finished mission adds a visible item to the room or garden with a short animation (store the items in state).
- Mascot reactions: cheer when a mission is done, think while loading, talk while a bubble types, sad (kind, not scary) when the streak breaks. Billu reacts too.
- Confetti and success sound when all 3 missions are done, and a full screen "MashaAllah!" moment.
- Show a verified hadith card under a mission only when GET /kids/hadith returns one. Never show hadith text from anywhere else.
```

---

## Prompt 5: Billu pet care, room, garden and shop

Model: Auto.

```
Read app/SPEC.md fully. Shared rules: no git commands; never touch agent/.env or keys; no em dashes or en dashes in UI text; do not stop to ask questions; finish with `npm run build` passing and a BUILD_LOG entry.

Task (Phase 5): Build SPEC.md sections 6.4 and 6.5.
- Billu screen: big Billu3D, four need bars (hunger, fun, clean, sleep) that drop slowly over real time but never below 20, and four actions: feed (choose a food from the inventory, bowl animation, eating sound), play (a 20 second tap the ball mini game), bath (scrub with the finger, bubbles appear and pop), sleep (lights dim, Billu curls up, Zzz).
- Growth: Kitten, Playful Cat, Wise Cat, with a growth bar that needs both missions done and care. Show the stage change with a celebration. Use scale and small accessories to show growth.
- Room and garden scenes with slot based decorating. Garden shows the mirror world items and the night sky with moon and stars when all 5 prayers are done (read the prayer state, build a stub if Phase 8 is not done yet).
- Shop with categories furniture, plants, Billu toys, clothes colours, hats. Prices in coins, some items need a level. Buying plays the coin sound and the item flies into the scene.
- Mascot customise: kurta colour and cap colour applied to the 3D model materials, cap on or off.
```

---

## Prompt 6: Games pack 1

Model: the strongest Claude model (Opus).

```
Read app/SPEC.md fully, especially section 6.6. Shared rules: no git commands; never touch agent/.env or keys; no em dashes or en dashes in UI text; do not stop to ask questions; finish with `npm run build` passing and a BUILD_LOG entry.

Task (Phase 6): Build the Play screen and games 1 to 5: Find Billu, Good or Not, Wudu Steps, Salah Steps, Dua Memory.
- Play screen: a grid of colourful game tiles with lock states and stars earned. 1 game free per day, more unlock with missions, as SPEC says.
- Common game shell in app/src/games/shell/: intro card with the mascot explaining the rules in a typing bubble, first play tutorial hand, pause, timer, 3 difficulty levels by age group, end screen with 0 to 3 stars, coins, replay and back.
- Each game in its own folder with its own data file. Good or Not needs a bank of 80 short situations by value and age in en, ur and roman. Wudu and Salah steps need simple clear SVG pictures for each step (modest, no faces needed). Dua Memory uses a local list of 12 common duas with Arabic, transliteration and meaning.
- Smooth 60 fps on a mid range phone, touch first, big hit areas, sounds and haptics.
- Report results with POST /kids/game/done (offline safe).
```

---

## Prompt 7: Games pack 2

Model: the strongest Claude model (Opus).

```
Read app/SPEC.md fully, especially section 6.6, and read app/src/games/shell/ from the previous phase. Shared rules: no git commands; never touch agent/.env or keys; no em dashes or en dashes in UI text; do not stop to ask questions; finish with `npm run build` passing and a BUILD_LOG entry.

Task (Phase 7): Build games 6 to 10 with the same shell: Kitchen Helper, Farm Friends, Good Deeds Run, Lost and Found, Letter Trace.
- Kitchen Helper: knead (tap in rhythm), roll (circular swipe), place on the tawa, flip at the right moment. Ammi encourages in a bubble. No fire or knife actions for the child.
- Farm Friends: goat, hens, calf and Billu each need the right food or water before their timer runs out. Drag food to the animal.
- Good Deeds Run: canvas based endless runner with Yusuf or Mariyam (use the 3D model rendered to a sprite sheet at build time, or a 2D drawn version), tap to jump, collect good deed stars, avoid grey clouds, speed grows, best score saved.
- Lost and Found: hidden object scenes for the room, kitchen, classroom and masjid courtyard, 5 objects per round, hint button costs nothing for ages 5 to 6.
- Letter Trace: the 28 Arabic letters, trace along a glowing path, checks the finger stays near the path, celebrates each letter.
```

---

## Prompt 8: Story of the day, Prayers and Night recap

Model: Auto.

```
Read app/SPEC.md fully, especially 6.7, 6.8 and 6.10. Shared rules: no git commands; never touch agent/.env or keys; never show hadith text unless it is a verified entry from the bank; no em dashes or en dashes in UI text; do not stop to ask questions; finish with `npm run build` passing and a BUILD_LOG entry.

Task (Phase 8):
- Motion Story player exactly as SPEC 6.7b: all 15 shot templates in app/src/story/shots.ts with polished easing and timing, layered background and foreground, the 3D Yusuf and Billu (or portraits) reacting with the chosen moods, subtitles with word highlight, narration with speechSynthesis, music bed and sound effects, choice_freeze with branching, then 3 quiz questions and coins. Make a dev page /dev/shots that plays every template on its own so each one can be checked.
- Good looking illustrated SVG placeholder backgrounds for every place listed in SPEC 6.7b, used whenever no image exists in app/public/scenes/ and no generated scene is available.
- Story comes from GET /kids/today (story field) or the offline library stories converted to the same shape.
- Prayers screen: five lamps that light with a glow animation, times from the adhan package for the chosen city (city picker, default Gujranwala, no automatic GPS), prayer streak, dua of the day card, optional reminders if the parent enabled them. All five lit makes the garden night sky show the moon and stars.
- Night recap: Yusuf and Billu in bed, Yusuf lists what the child did today, the dua before sleeping, and a hint for tomorrow from the coach lines.
```

---

## Prompt 9: Parent area, Agent thinking panel, demo mode, PWA and polish

Model: the strongest Claude model (Opus).

```
Read app/SPEC.md fully, especially 6.11, 6.12 and 10. Shared rules: no git commands; never touch agent/.env or keys; no em dashes or en dashes in UI text; do not stop to ask questions; finish with `npm run build` passing, `py -m pytest agent -q` passing (python3 if py is missing), and a BUILD_LOG entry.

Task (Phase 9):
1. Parent area behind the PIN: week report charts (simple SVG bars, no heavy chart library), the agent's plain words report from GET /kids/report, "Tell the agent" box (POST /kids/parent/message, then show that tomorrow's plan will change), custom missions, the together mission of the day with a parent tick, real rewards, games on or off, daily screen time limit with a gentle "Time to rest, Billu is sleepy" lock screen, notification toggles, language, multiple child profiles.
2. Agent thinking panel: a timeline from GET /kids/log grouped by day, each item with the role (Planner, Storyteller, Checker, Coach) as a coloured chip, time and text, and a "Why this mission?" link from each mission card that opens the matching log lines.
3. Demo mode in Settings behind the PIN: calls POST /kids/demo/seed (or builds the same history offline), then opens the thinking panel. Must work in under 1 minute end to end.
4. PWA: manifest with name "Kanz AI", icons generated from a Yusuf portrait, offline caching of the app shell, models, audio and data, install prompt button in Settings.
5. Polish pass over every screen at 390 x 844 and 768 x 1024: no overflow, no console errors, consistent spacing, all text translated in en, ur and roman, Urdu right to left, loading skeletons, empty states with the mascot, every async action has a timeout and an offline path.
6. Write app/README.md: how to run, how to demo for judges in 3 minutes (onboarding, today's missions, mark one done, play one game, open the parent area and the agent thinking panel, run demo mode), and the list of agent roles.
```

---

## Prompt 10: Final check, every feature working end to end

Model: the strongest Claude model (Opus). Not Auto.

```
Read app/SPEC.md and app/BUILD_LOG.md fully. Shared rules: no git commands; never read, print or change agent/.env or keys; no em dashes or en dashes in UI text; never show hadith text unless it is a verified bank entry; do not stop to ask questions, fix things yourself.

Task (Phase 10): make sure the whole app works as one product, with every feature in SPEC.md section 6 and 7.
1. Make a checklist in app/FEATURE_CHECK.md: one line per feature and sub feature in SPEC sections 4, 5, 6 and 7 (onboarding steps, home, missions with all proof types, together missions, mirror world, Billu care and growth, room, garden, shop, mascot customise, all 10 games, Motion Story with all 15 shots and the choice and quiz, prayers with lamps, times and streak, night recap, rewards with coins, XP, levels, streak freeze, 20 badges, weekly gift, real rewards, family goal, parent area with every setting, agent thinking panel, demo mode, i18n en, ur, roman with RTL, sounds and music toggles, haptics, PWA install and offline).
2. Go through the checklist one by one. For each item, open the code and test it (run the app, use Playwright or the browser tools if available, at 390 x 844). Mark it DONE, FIXED or MISSING. Build every MISSING item and fix every broken one now. Do not leave placeholders where SPEC asks for a real feature.
3. Start the agent (python3 api.py inside agent/, or py on Windows) and test the full flow with the agent ON: onboarding, today's plan from /kids/today, mark a mission done, swap a mission, play a game, read the story, light a prayer lamp, send a parent message and check tomorrow's plan answers it, run demo mode and see the thinking panel. Then stop the agent and test the same flow OFFLINE. Fix anything that breaks.
4. Run `npm run build` in app/ and `py -m pytest agent -q` (python3 -m pytest on Mac) and fix until both pass with zero errors.
5. Add start.sh in the repo root for Mac: starts the agent (agent/.venv if it exists, python3 api.py) and the app (npm run dev in app/) and opens http://localhost:5180. Make it executable. Keep start.bat working on Windows.
6. Finish app/README.md (how to run on Windows and Mac, the 3 minute judge demo) and add the final BUILD_LOG entry with the full checklist result.
```

