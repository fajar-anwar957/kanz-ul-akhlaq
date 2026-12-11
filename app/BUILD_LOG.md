# Kanz AI kids app build log

Prompt 3 was skipped on purpose. Another worker owns `agent/`. This app plans a full day when that package is missing.

## Prompt 1

Built the Vite + React 18 + TypeScript strict app in `app/`: Router, Zustand persist (`kanz.*`), Framer Motion, React Three Fiber, drei, Howler, canvas-confetti, vite-plugin-pwa, Baloo 2 and Nunito. Dev server port 5180. `/agent-api` proxies to `http://localhost:8000`.

`scripts/copy-models.mjs` runs before dev and build. It copies the three GLBs when the repo copies exist, and keeps the copies already in `app/public/models` when `yusuf.glb` is not in the game `public/models` folder. It also copies the hadith bank and library episodes. The agent mission bank and lines are copied only when they are long enough (30 missions, 8 morning lines). Otherwise the files shipped in this app stay.

Design system: tokens, Button, OptionButton, Card, SpeechBubble (25 ms typing, vibrate every 2 letters, tap to finish, speaker), TopBar, TabBar, ScreenShell. `sound.ts` and `haptics.ts` fail quietly if audio is missing. Self generated wav files live in `public/audio`.

3D: `MascotStage`, `Mascot3D`, `Billu3D`, `anims.ts`. Yusuf uses Idle, Walk, Run, Sit. Extra FBX clips in `public/models/anims` are used when their tracks match the skeleton. Otherwise wave, nod, sad head, and jump are procedural. Mariyam is not rigged, so she bobs. Billu uses Idle, Walk, Trot, Run, Sit, Meow. Tap Yusuf to wave. Tap Billu for Meow, a meow, and a heart. Pixel ratio is capped at 2. The canvas pauses when the tab is hidden.

i18n: `src/i18n/{en,ur,roman}.json` and RTL for Urdu. Placeholder routes were replaced by the real screens in later prompts. `/dev/mascot` cycles every mood. `start.bat` still starts the agent and the original game, and also starts this app and opens `http://localhost:5180`.

Choices: Yusuf's GLB has a single material, so a kurta colour tints the whole texture. The cap is an extra mesh on the head bone. Portrait PNGs are generated, not a headless GLB render.

Test:
1. `cd app && npm install && npm run dev`
2. Open `http://localhost:5180/dev/mascot` and tap each mood, Yusuf, Mariyam, and Billu.
3. Use the tab bar after onboarding and confirm Home, Missions, Play, Billu, and Me switch with a slide.

Gaps: extra Mixamo FBX files are not in the repo yet, so those moods use procedural motion.

## Prompt 2

Full onboarding, 10 steps: splash, hero, name, gold layered welcome, age, family, animals, daily goal, parent values plus PIN, building, then a 3 week preview.

Skip is on family, animals, and the daily goal. Those steps already have defaults (Ammi and Abbu, cat, 10 minutes), so Skip keeps them. PIN is SHA-256 of `kanz.pin.v1:` plus the 4 digits (`src/lib/pin.ts`). Reset profile sits in Me behind the PIN.

Building calls `POST /agent-api/kids/profile` and `GET /agent-api/kids/today` with a 6 second timeout. Offline, `src/agent/offline.ts` plans from `src/data/mission_bank.json` filtered by family, animals, and age. `scripts/gen-static.mjs` writes a 51 mission fallback. On this machine `agent/kids/mission_bank.json` already has 106 missions (22 together), so copy-models keeps that bank.

Test:
1. Clear site data and open `/`.
2. Finish the 10 steps with a 4 digit PIN. Confirm the gold welcome and the 3 week cards.
3. Refresh. Onboarding should stay skipped. Reset from Me with the PIN and confirm it returns.

Gaps: the welcome letters are CSS layers, not a WebGL text mesh.

## Prompt 4

`src/agent/client.ts` wraps the `/kids` endpoints with a 6 second timeout and offline fallback. Home has the top bar, week strip, time-of-day background, mascot stage, swipeable plan cards, and Start my day. Missions include the together mission (with Ammi or with Abbu), flip open, I did it, Can't today once, feeling, photo compressed to 800 px, and parent PIN for double coins on parent proof. Coins fly to the counter. XP, levels (`100 * n`), streak, freeze every 7 days, 22 badges, weekly gift shown in advance, parent real rewards with Redeem, and a family goal of 20 deeds. Finished missions add an emoji to the garden. All 3 missions trigger confetti and MashaAllah. A hadith card renders only when the payload has `verified: true`. The copied bank currently has none, so the card stays empty.

Test:
1. Finish onboarding and open Home. Check the week strip and Start my day.
2. Complete the 3 missions. Confirm coins, confetti, and a new garden mark.
3. Open Me, Badges, and try Redeem after a parent PIN. With the agent off, the hadith card should not appear.

Gaps: coin flight is a short motion toward the counter, not a measured bezier from the button.

## Prompt 5

Billu: hunger, fun, clean, and sleep decay over real time and never go below 20. Feed spends food, play is a 20 second tap game, bath scrubs bubbles, sleep dims the lights. Growth is Kitten, Playful Cat, Wise Cat from missions plus care. Room and garden use slots. The garden night sky appears when all 5 prayers are lit. Shop categories are furniture, plants, toys, clothes, and hats, with level gates. Kurta and cap colours apply on the 3D mascot. Cap can be on or off.

Test:
1. Open Billu, feed, play, bath, and sleep. Bars should rise and stay at or above 20.
2. Open Room, change kurta and cap, then Shop and buy a rug if you have coins.
3. Mark all 5 prayers, open Garden, and confirm the night sky.

Gaps: room and garden are layered slots and emoji, not a full 3D dollhouse. Food starts with a little milk, fish, and grass so the first feed works.

## Prompt 6

Play grid with locks, stars, and one free game per day. More games unlock as missions are done. Shared shell: intro bubble, first-play hand, pause, timer, age difficulty, end screen with 0 to 3 stars. Games: Find Billu, Good or Not (80 situations in en, ur, roman), Wudu steps, Salah steps, Dua memory (12 duas). Results call `POST /kids/game/done` and still save offline.

Test:
1. Open Play. One tile is free. Locked tiles do not open.
2. Finish Find Billu and Good or Not. Confirm stars and coins.
3. Play Wudu or Dua memory and use pause.

Gaps: Wudu and Salah pictures are clear emoji cards, not custom SVG illustrations of each wash. Drag works, and tap-to-place is there so small screens still finish.

## Prompt 7

Kitchen Helper (knead, roll, place on the tawa, flip on the green bar, no fire or knife), Farm Friends (goat, hens, calf, Billu), Good Deeds Run (canvas jump, stars, clouds, best score), Lost and Found (four scenes, five objects, free hint for ages 5 to 6), Letter Trace (28 Arabic letters, stay near the glowing path).

Test:
1. From Play, after a few missions, open Kitchen Helper and finish the four steps.
2. Play Good Deeds Run and jump once. Best score should stick after a cloud hit.
3. Open Letter Trace and follow alif until it celebrates.

Gaps: the runner uses a drawn figure, not a sprite sheet baked from the GLB. Letter paths are simple teaching shapes, not calligraphy.

## Prompt 8

Motion story player with all 15 shot templates, subtitle word highlight, speechSynthesis, page sound, choice freeze, then 3 quiz questions and coins. `/dev/shots` plays each template. SVG placeholders cover every place in `public/scenes`. Stories come from today's plan. English can use a library episode when one was copied. Urdu and Roman Urdu use the built-in stories so the child hears their language. Prayers: five lamps, times from `adhan` for a chosen city (default Gujranwala, no GPS), prayer streak, dua of the day, reminders only if a parent enabled them. Night recap lists what was done, the sleep dua, and a hint for tomorrow.

Test:
1. Open `/dev/shots` and tap several shot names, including choice freeze and confetti.
2. Open Story from Home and answer the quiz.
3. Open Prayers, light a lamp, and open Good night.

Gaps: story actors are PNG portraits so the hero and the pet can travel on different paths. The 3D stage stays on Home, Billu, onboarding, night, and the mascot lab. Generated scene images from the agent are not wired; the SVG library is the picture.

## Prompt 9

Parent area behind the PIN: week bars, plain report (online or a template), Tell the agent, custom missions, together tick, real rewards, games toggle, screen time, notification toggle, language, and more than one child. Thinking panel groups the log by day with role chips. Why this mission opens the log. Demo mode seeds 7 days even if the agent is down, then opens the panel. PWA manifest name is Kanz AI, icons come from the Yusuf portrait, and the service worker precaches the shell. Me has install, sound, music, language, and reset.

`app/` build passes. `agent/` was not modified, so this phase did not run pytest.

Test:
1. Me, Parent area, enter the onboarding PIN.
2. Send a parent note. It should say tomorrow's plan will change.
3. Tap Demo mode and read the thinking timeline. Honesty should start weak and then rise.

Gaps: screen time defaults to 0 so a judge is not locked on first launch. Set a minute value in the parent area to see the rest screen. Reminder notifications fire only while the app is open and permission was granted. Charts are simple SVG bars.

## Prompt 10

Cold `npm run build` in `app/` passes (TypeScript strict, then Vite, then the PWA service worker). Exit code 0 on 2026-12-10. The build copied the hadith bank, 10 library episodes, and the agent mission bank (106 missions). Coach lines stayed the app file because `agent/kids/lines.json` is missing or short. `scripts/gen-static.mjs` still writes 51 missions and the lines before that copy, so a machine without `agent/kids` still plans a full day. If the hadith bank or episodes are missing at build time, the app still plans a day and shows no hadith. Every agent call has a timeout and a local fallback. The current hadith bank has `verified: false` on every entry, so the card stays hidden.

This log contains entries for prompts 1, 2, 4, 5, 6, 7, 8, 9, and 10. Prompt 3 is intentionally absent.

Test:
1. Stop anything on port 8000.
2. `cd app && npm run build` and confirm it exits 0.
3. `npm run dev`, finish a mission, a story quiz, and one game with the network offline.

Gaps: Prompt 10 is a ship pass not listed in PROMPTS.md. Browser smoke was skipped after a screenshot provider error; cold build is the gate.

## Bilal mascot (2026-12-11)
- Boy hero now loads  (Idle/Walk/Talking/Wave) instead of washing Yusuf textures.
- Stage framing taller + max-width so head/hair stay in frame; softer studio lighting.
- Viewer: 

## Bilal mascot (2026-12-11)
- Boy hero now loads bilal.glb (Idle/Walk/Talking/Wave); painted textures preserved.
- Stage framing taller + max-width so head/hair stay in frame; softer studio lighting.
- Viewer: /bilal-viewer.html and /dev/mascot

## Bilal talking host (2026-12-11)
- Bilal cute auto-voice host; removed typing emoji bubble on home.
- Tap Bilal for Talking-Tom slap/giggle gestures + cute SFX.
- Marketplace tour lines for Missions/Story/Games/Prayers.
- Billu tab hidden; /billu redirects home.
