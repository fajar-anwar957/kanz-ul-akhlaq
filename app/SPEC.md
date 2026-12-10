# Kanz AI Kids App: Build Spec

This file is the single source of truth for the new Kanz AI kids app.
Every build phase reads this file first. Do not change the decisions here
unless a phase prompt says so.

## 1. What the app is

A mobile first web app (installable PWA) for children aged 5 to 12.
An AI agent plans each child's day around good values (akhlaq):
real life missions, a short story, games, and the five daily prayers.
A 3D mascot (Yusuf, or Mariyam for girls) and a pet kitten (Billu)
live on the home screen and react to everything the child does.
Parents see what the agent decided and why.

The app must feel as polished and alive as Duolingo or the Archives app:
big friendly buttons, bouncy motion, typing speech bubbles, haptics,
sound effects and soft background music, confetti on success.

## 2. Hard rules (never break these)

1. Hadith and ayat come ONLY from `agent/library/hadith_bank.json`, and
   only entries with `"verified": true` are ever shown. The AI must never
   write, invent or paraphrase a hadith or ayah. If no verified entry fits,
   show nothing.
2. Never print, log or commit `agent/.env` or any API key.
3. Never commit `agent/output/`, `agent/data/` or `tmp/`.
4. No git commands. The team does all git work by hand.
5. The app must fully work with the agent OFF (offline fallback for every
   agent call). The agent makes it smarter, never makes it break.
6. No chat with strangers, no ads, no links out of the app for children.
7. No gambling style mechanics: no spin wheels, no random loot boxes.
   Every reward is fixed and shown before it is earned.
8. Child data stays on the device and the local agent only.
9. No em dashes or en dashes in any user facing text.

## 3. Tech stack

App (new folder `app/`, its own `package.json`):

* Vite + React 18 + TypeScript (strict)
* React Router for screens
* Zustand for state, persisted to localStorage (key prefix `kanz.`)
* Framer Motion for all UI motion
* @react-three/fiber + @react-three/drei for the 3D mascot and pet
* Howler.js for sound effects and music
* canvas-confetti for celebrations
* vite-plugin-pwa for install and offline
* Fonts: "Baloo 2" for headings, "Nunito" for body (Google Fonts,
  self hosted through @fontsource so it works offline)
* Dev server port: 5180. Proxy `/agent-api` to `http://localhost:8000`.

Agent (existing Python FastAPI in `agent/`, port 8000):

* New package `agent/kids/` with its own router mounted in `agent/api.py`
  under the prefix `/kids`.
* Uses the existing `shared/llm.py` `ask_llm(...)` (Groq first, Gemini
  fallback, cache). Every LLM call has a deterministic fallback.
* Storage: `agent/output/kids/<child_id>.json` written with the existing
  `shared/atomic_json.py` helpers.
* Tests in `agent/kids/tests/`, run with `py -m pytest agent/kids/tests -q`
  on Windows (`python3 -m pytest` elsewhere). Tests must not need an API key.

## 4. Look and feel (design system)

* Palette: soft lavender background `#EFE7FF`, deep purple text and
  headings `#3B2A6B`, primary button near black `#1B1B1F` with white text,
  accent pink `#E0567A`, success green `#2FBF71`, gold `#F6C343`,
  card white `#FFFFFF`, card border navy `#1F3A8A` with a 6px light blue
  bottom "3D" edge `#A5C4FF` (like the Archives option buttons).
* Corners: 28px on cards and buttons. Buttons are full width, 64px tall,
  uppercase, bold, with a pressed state that moves down 4px.
* Every screen has the mascot head plus a speech bubble at the top.
  Bubble text types out letter by letter (25 ms per letter) and calls
  `navigator.vibrate(5)` every 2 letters when supported (Android).
  Tap the bubble to finish typing instantly.
* Motion: screens slide in from the right, cards pop with a spring,
  coins fly to the coin counter, streak flame flickers.
* Sound: soft tap sound on every button, coin sound, success sound,
  page turn sound in stories, kitten meow. Soft background music loop on
  the home screen with a music toggle and a separate sound toggle in
  Settings. Use only royalty free or self generated audio placed in
  `app/public/audio/`. If a file is missing, fail silently.
* Text size large (body 18px, headings 32 to 64px). Every text the child
  must read also has a speaker button that reads it aloud with the browser
  `speechSynthesis` (English and Urdu voices when available).
* Languages: English, Urdu, Roman Urdu. All strings live in
  `app/src/i18n/{en,ur,roman}.json`. Urdu uses right to left layout.

## 5. Characters

* Mascot: `yusuf.glb` (rigged, Mixamo skeleton, clips Idle, Walk, Run,
  Sit). Mariyam: `mariyam_shape.glb` is NOT rigged yet, so for now show
  her as a static model with a gentle procedural bob and sway.
* Pet: `billu.glb` (clips Idle, Walk, Trot, Run, Sit, Meow).
* Copy the three GLB files from `public/models/` into
  `app/public/models/` with a small node script `app/scripts/copy-models.mjs`
  that runs before `dev` and `build`.
* Extra mascot clips (Waving, Jumping, Clapping, Cheering, Thinking,
  Talking, Sad, Dancing) will be added later as FBX files in
  `app/public/models/anims/`. Code must look for them and use them when
  present, and fall back to procedural motion when absent
  (wave = raise and rotate right arm bone, jump = root bounce,
  sad = head bone down, talk = small head nods).
* Mascot moods: `idle`, `happy`, `cheer`, `talk`, `think`, `sad`, `sleep`.
  One React component `<Mascot3D mood=... size=... />` and one
  `<Billu3D mood=... />`. A shared `<MascotStage>` renders both in one
  canvas with soft studio light, a round floor shadow and a camera that
  never moves through them. Tapping Yusuf makes him wave. Tapping Billu
  plays Meow plus a meow sound and a heart pops up.
* For small heads in speech rows, use pre rendered PNG portraits
  (`app/public/portraits/yusuf_*.png`, `mariyam_*.png`, `billu_*.png`).
  Generate them once with a script `app/scripts/render-portraits.mjs`
  using a headless render of the same GLB, or ship simple placeholder
  PNGs and keep the script for later.

## 6. Screens and features

### 6.1 Onboarding (first launch)
1. Splash: "SAY SALAM TO YUSUF" huge title, 3D Yusuf waving, Billu at his
   feet, CONTINUE and "I already have a profile".
2. Who is playing: Yusuf (boy) or Mariyam (girl). The mascot switches live.
3. Child's first name, then "WELCOME, <NAME>!" full screen gold title with
   layered 3D letters (like the Archives welcome screen).
4. Age group: 5 to 6, 7 to 8, 9 to 10, 11 to 12.
5. Who lives at home: Ammi, Abbu, Dada, Dadi, Nana, Nani, brothers,
   sisters (multi select, big picture chips).
6. Animals and plants at home: cat, goat, hens, cow, parrot, plants,
   garden, none (multi select).
7. Daily goal: 5, 10, 15 or 20 minutes.
8. Parent step (a parent hands over): which values to grow first
   (pick up to 3 from: honesty, kindness, patience, respect for elders,
   helping at home, sharing, cleanliness, gratitude, keeping promises,
   kindness to animals), and a 4 digit parent PIN.
9. "Building your plan..." screen: an open book with a quill writing,
   and live lines of what the agent is doing ("Reading your family...",
   "Choosing today's missions...").
10. "<NAME>, YOUR PLAN IS READY!" then a plan preview with 3 week cards
    (Week 1 value, Week 2 value, Week 3 value) and GET STARTED.

### 6.2 Home (Today)
* Top bar: streak flame with days, coins, level badge with XP ring.
* Week strip Mo to Su with today highlighted, past days ticked or missed.
* `<MascotStage>` with Yusuf and Billu in the current room background.
  Billu shows a mood bubble (hungry, happy, sleepy).
* "Today's plan" card stack (swipeable, like Archives): Missions, Story,
  Game, Prayers. Each card shows progress.
* Big button START MY DAY that walks the child through the plan in order.
* Bottom tab bar: Home, Missions, Play, Billu, Me.
* Time of day changes the background (morning, afternoon, evening, night).

### 6.3 Missions (real life tasks)
* 3 missions per day chosen by the agent (see 7.2). Each card: icon,
  title, one line "why", value tag, coins reward, proof type.
* Card flips open with sound. Buttons: I DID IT, CAN'T TODAY (swap for a
  new mission once per day).
* Proof: self tick plus a one tap feeling question (happy, proud, tired),
  or a photo (camera input, stored locally as a small compressed image),
  or parent check (parent enters PIN to confirm, double coins).
* Mirror world: each finished mission adds something to the garden or
  room (watering plants adds a flower, feeding animals makes Billu's bowl
  full, helping Ammi adds a kitchen sticker). Show the item flying into
  the scene.
* A verified hadith card can appear under a mission if one is tagged with
  that value and verified.

### 6.4 Billu (pet care)
* Needs: hunger, fun, clean, sleep (0 to 100, slowly drop over real time,
  never below 20 so Billu never looks badly hurt).
* Actions: feed (costs a food item), play with ball (mini tap game),
  bath (scrub with finger, bubbles), sleep (lights off).
* Growth: Kitten, then Playful Cat, then Wise Cat. Growth needs both
  good deeds (missions done) and care. Show a growth bar.
* If no missions for 2 days, Billu looks a bit sad and Yusuf says a kind
  line. Never scary, never guilt.

### 6.5 Room and garden (decorate)
* Two scenes: Yusuf's room and the garden. Simple 2.5D layered art or a
  light 3D scene. Items snap to slots (no free placement needed).
* Shop: items cost coins and some need a level. Categories: furniture,
  plants, Billu toys, Yusuf clothes colours, hats.
* Mascot customise: kurta colour, cap colour, cap on or off.

### 6.6 Play (games)
Each game is a self contained React component in `app/src/games/<id>/`
with a common interface `{ onFinish(result: { stars: 0..3, coins }) }`.
Every game: 60 to 120 seconds, 3 difficulty levels by age, tutorial hand
on first play, sound, haptics, end screen with stars.
Unlocking: 1 game is free each day, more unlock as missions are done.

1. Find Billu: Billu hides in one of the room objects, tap to search,
   gets harder with more objects and faster shuffles.
2. Good or Not: swipe cards right (kind) or left (not kind). Cards from
   a bank of 80 short situations by value and age.
3. Wudu Steps: drag the wudu steps into the right order with pictures.
4. Salah Steps: same for the steps of salah (standing, ruku, sajdah...).
5. Dua Memory: flip cards and match a dua title to its meaning.
6. Kitchen Helper: help Ammi: knead dough (tap rhythm), roll roti
   (circle swipe), put it on the tawa, flip it at the right time.
7. Farm Friends: give the right food and water to goat, hens, calf,
   Billu before their timer runs out.
8. Good Deeds Run: endless runner, Yusuf runs, jump to collect stars of
   good deeds, avoid grey clouds (lies, anger). Speed grows.
9. Lost and Found: hidden object picture, find Dada's glasses, a pencil,
   a wallet, a key.
10. Letter Trace: trace Arabic letters with a finger, glowing path.

### 6.7 Story of the day
* 2D illustrated story in 5 to 8 pages, page turn animation, narration
  with speechSynthesis, background music.
* One choice page in the middle ("What would you do?") with 2 or 3
  options; each option has its own next page.
* 3 quiz questions after the story, reward coins.
* The agent picks the value and writes the story (see 7.3). Use the
  existing 10 library episodes in `agent/library/episodes/` as offline
  stories (convert their text into pages; images can be emoji scenes or
  simple illustrated SVG backgrounds by place: home, school, farm, masjid,
  street).

### 6.7b Motion Story (looks like a cartoon video, made by templates)
The agent is NOT a video maker, so it never controls the camera or timing
directly. All the professional work lives in tested code templates. The
agent only fills in a small JSON and picks from fixed menus.

* Player: `app/src/story/MotionStoryPlayer.tsx`. Each page plays one shot
  template for 4 to 8 seconds: background image layer, optional foreground
  layer, the 3D Yusuf and Billu (or their PNG portraits) on top, subtitle
  with word highlight, narration (speechSynthesis), music bed and sound
  effects. Tap to skip ahead, auto advance, pause button.
* Shot templates (`app/src/story/shots.ts`), each with fixed easing,
  duration, layer motion and default sound:
  `establish_zoom_in`, `pan_left_to_right`, `pan_right_to_left`,
  `hero_walks_in_left`, `hero_walks_in_right`, `closeup_hero`,
  `closeup_pet`, `two_shot`, `pet_jumps_heart`, `surprise_shake`,
  `thinking_pause`, `celebrate_confetti`, `sad_soft_rain`,
  `day_to_night_fade`, `choice_freeze` (pauses and shows the choice cards).
* Moods allowed: happy, sad, think, cheer, talk, sleep, surprised.
* Backgrounds: a scene library in `app/public/scenes/<place>_<variant>.webp`
  (places: home_kitchen, home_room, home_courtyard, garden, farm,
  classroom, school_yard, masjid_courtyard, street, park, night_sky).
  Until real art exists, ship good looking illustrated SVG placeholders
  for every place so nothing is ever blank.
* Agent output (from the Storyteller), validated by a strict schema:
```
{ "story_id", "title", "value", "pages": [
    { "shot": <template name>, "place": <place>, "hero_mood": <mood>,
      "pet_mood": <mood>|null, "line": str, "sfx": str|null,
      "choice": null | { "prompt": str, "options": [ {"text": str, "next_page": int} ] } } ],
  "quiz": [ {"q": str, "options": [str], "answer": int} ] }
```
* Checker: any unknown shot, place or mood is replaced with a safe default
  (`two_shot`, `home_room`, `happy`), lines longer than 140 characters are
  trimmed at a sentence end, and the story must have 5 to 8 pages and one
  choice. Invalid stories fall back to a library story.
* Optional free background generation (off unless keys exist in
  `agent/.env`): the agent may generate a NEW background with NO people in
  it through Cloudflare Workers AI (FLUX schnell, free daily allowance),
  then Pollinations as a second try, and caches every image under
  `agent/output/kids/scenes/` so each prompt is made once. Characters are
  always our own Yusuf and Billu layered on top, never generated. A fixed
  safe style prompt is added ("soft children's book illustration, warm
  colours, no people, no text"). Parents can hide any generated image.
  If generation fails or is off, the scene library is used.

### 6.8 Prayers
* Five lamps: Fajr, Dhuhr, Asr, Maghrib, Isha. Tap to light after praying.
* Prayer times computed offline with the `adhan` npm package. Location:
  ask once (city list, default Gujranwala), never use GPS automatically.
* When all 5 are lit, the night sky in the garden shows the moon and stars.
* Prayer streak separate from the main streak.
* Dua of the day card (from a small local list stored in the app, Arabic,
  transliteration, meaning).
* Optional local notification reminders (only if the parent enables).

### 6.9 Rewards
* Coins for missions, games, stories, prayers.
* XP and levels (level n needs 100 * n XP).
* Streak: a day counts when at least 1 mission is done. One streak freeze
  is earned every 7 days.
* Badges (at least 20) with an album screen, for example "Ammi's Helper",
  "Truth Teller", "Five Lamps", "Billu's Best Friend", "7 Day Flame".
* Weekly gift box on day 7 of a streak: fixed, shown in advance.
* Real reward chosen by a parent (for example "500 coins = trip to the
  park"). Child taps REDEEM, parent confirms with PIN.
* Family goal: all children in the family together reach N good deeds,
  then Billu has a party (animation plus confetti).

### 6.10 Night recap
* After Isha time or when the child taps "Good night": Yusuf and Billu
  in bed, Yusuf says what the child did today, the dua before sleeping,
  and a hint for tomorrow from the agent.

### 6.11 Parent area (behind PIN)
* Week report: missions done per value, prayers, streak, mood trend.
* Agent report in plain words (see 7.5).
* "Tell the agent" box: parent writes a message ("He fought with his
  brother today") and the agent changes tomorrow's plan.
* Add custom missions. Set real rewards.
* Together missions: the agent also plans 1 small mission per day that a
  parent and child do together (pray one salah together, read a story
  together, cook something simple together, visit Dada and Dadi). It shows
  on the child's mission list with a "with Ammi" or "with Abbu" tag and in
  the parent area. Both must tick it (parent with PIN). Extra coins for
  the child and a "Family Team" badge path. Turn games on or off.
  Daily screen time limit. Notification toggles. Language.
* Multiple child profiles on one device.

### 6.12 Agent thinking panel (for judges and parents)
* A screen that shows, as a timeline, every decision the agent made for
  this child: inputs it read, what it planned, why, and what it changed
  after results. Each item: time, agent role (Planner, Checker,
  Storyteller, Coach), short text.
* Demo mode (in Settings, behind PIN): one button creates 7 days of
  example history, so the agent's adapting can be shown in 1 minute.

## 7. The agent (backend, `agent/kids/`)

The agent has four roles. Each role is a small module with a clear
function and a deterministic fallback.

### 7.1 Data model (`agent/output/kids/<child_id>.json`)
```
{
  "child_id": str, "name": str, "hero": "yusuf"|"mariyam", "age_group": str,
  "family": [str], "animals": [str], "goal_minutes": int,
  "focus_values": [str], "language": "en"|"ur"|"roman",
  "days": { "YYYY-MM-DD": {
      "missions": [Mission], "done": [mission_id], "swapped": [mission_id],
      "moods": {mission_id: str}, "story_id": str, "story_done": bool,
      "games": [{ "id": str, "stars": int }], "prayers": [str] } },
  "value_scores": { value: float },     # 0..1, updated daily
  "parent_messages": [{ "at": iso, "text": str, "handled": bool }],
  "log": [{ "at": iso, "role": str, "text": str }]   # thinking panel
}
Mission = { "id", "title", "why", "value", "icon", "coins",
            "proof": "self"|"photo"|"parent", "needs": [str] }
```

### 7.2 Planner
* `plan_day(child, date) -> {missions[3], story, game_ids, mascot_lines}`
* Inputs: profile, last 7 days, value_scores, unhandled parent messages,
  day of week (Friday is Jumu'ah), simple season from the month.
* Picks values: 2 missions for the weakest focus value, 1 for variety.
  If a parent message is unhandled, 1 mission must answer it, and the
  message is marked handled.
* Only missions that fit the home: never "feed the goat" if there is no
  goat. Age fits the age group.
* LLM writes friendly titles and the one line "why" in the child's
  language. Fallback: `agent/kids/mission_bank.json` with at least 80
  missions tagged by value, age groups and needs (for example
  needs `goat`, `plants`, `dadi`).
* Also plans 1 together mission (parent plus child), see 6.11. Mission
  bank entries for these have `"together": true`.
* Writes 2 to 4 log lines explaining the choices.

### 7.3 Storyteller
* `story_for(child, value) -> Story` with 5 to 8 pages, one choice page,
  3 quiz questions, using the child's name and family members.
* Fallback: the library episodes converted to the same Story shape.
* The story never contains hadith text written by the model. A hadith can
  only be attached by id from the verified bank.

### 7.4 Checker
* `check_day(child, date)` runs when a mission is marked done or at the
  first request of the next day. Updates value_scores
  (done +0.08, swapped -0.02, parent confirmed +0.12, capped 0..1),
  handles photo proof by calling the existing `tasks/photo_check.py` when
  available (else accepts), and writes log lines.

### 7.5 Coach
* `mascot_lines(child, moment)` gives short kind lines for moments:
  morning, mission_done, all_done, streak_lost, night. Fallback lines in
  `agent/kids/lines.json` in all three languages.
* `week_report(child)` gives a plain parent report: what grew, what is
  weak, 2 tips for parents. Fallback is a template.

### 7.6 HTTP API (prefix `/kids`)
* `POST /kids/profile` save or update profile, returns child
* `GET  /kids/today?child_id=&date=` returns the day plan (creates it once
  per day, then returns the same plan)
* `POST /kids/mission/done` `{child_id, date, mission_id, proof, mood, photo_b64?}`
* `POST /kids/mission/swap` `{child_id, date, mission_id}` returns new mission
* `POST /kids/story/done` `{child_id, date, story_id, choice, quiz_score}`
* `POST /kids/game/done` `{child_id, date, game_id, stars}`
* `POST /kids/prayer` `{child_id, date, prayer}`
* `POST /kids/parent/message` `{child_id, text}`
* `GET  /kids/report?child_id=` week report
* `GET  /kids/log?child_id=` thinking panel timeline
* `POST /kids/demo/seed` `{child_id}` creates 7 days of example history
* `GET  /kids/hadith?value=` returns one verified entry or 204

### 7.7 App side
* `app/src/agent/client.ts` wraps every endpoint with a 6 second timeout.
* `app/src/agent/offline.ts` mirrors the planner, coach and story fallback
  in TypeScript using the same JSON banks (copied into `app/src/data/`
  by `app/scripts/copy-models.mjs`), so the app plans a full day with the
  agent off.
* A small status dot in Settings: Agent online or Offline mode.

## 8. Folder layout

```
app/
  index.html, package.json, vite.config.ts, tsconfig.json
  scripts/copy-models.mjs, scripts/render-portraits.mjs
  public/models, public/audio, public/portraits, public/icons
  src/main.tsx, src/App.tsx, src/routes.tsx
  src/design/ (tokens.ts, Button.tsx, Card.tsx, SpeechBubble.tsx, TopBar.tsx, TabBar.tsx)
  src/three/ (MascotStage.tsx, Mascot3D.tsx, Billu3D.tsx, anims.ts)
  src/screens/ (onboarding/, home/, missions/, billu/, room/, play/, story/, prayers/, me/, parent/, thinking/)
  src/games/<id>/
  src/state/ (profile.ts, day.ts, rewards.ts, billu.ts, settings.ts)
  src/agent/ (client.ts, offline.ts)
  src/i18n/
  src/data/
  src/sound.ts, src/haptics.ts
agent/kids/
  __init__.py, router.py, store.py, planner.py, storyteller.py,
  checker.py, coach.py, hadith.py, mission_bank.json, lines.json,
  tests/
```

## 9. Run commands

* Agent: in `agent/`: `py api.py` (Windows) or `python3 api.py`
* App: in `app/`: `npm install` once, then `npm run dev`, open
  `http://localhost:5180`
* `start.bat` in the repo root should also start the kids app on 5180.

## 10. Definition of done for every phase

* `npm run build` in `app/` passes with zero TypeScript errors.
* `py -m pytest agent/kids/tests -q` passes (when the phase touched the agent).
* Existing tests `py -m pytest agent -q` still pass.
* The phase's screens open on a 390 x 844 phone viewport with no layout
  overflow and no console errors.
* A short entry is appended to `app/BUILD_LOG.md`: phase, what was built,
  how to test it in 3 steps, known gaps.
