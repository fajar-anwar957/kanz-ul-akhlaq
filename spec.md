# Values Game Agents: spec.md (v1)

This file is the contract between all agents. It defines what every agent receives and returns, so that all agents connect when merged.

Each person decides HOW their own agent thinks (instructions, examples, decisions). This file only decides WHAT goes in and out.

Changes to this file go through Fajar only. Ask in the group first.

---

## 1. Shared rules (every agent)

1. Language: Python. Model: Gemini Flash (Groq allowed as backup).
2. Output: always valid JSON. No text before or after the JSON.
3. Children are aged 5 to 10. Use simple words a 7-year-old understands.
4. Never include violence, fear, shaming, or harsh punishment. Wrong actions lead to a gentle consequence (a character looks sad, a plant wilts).
5. Use only IDs that exist in `library.json` (worlds, characters, objects, actions, animations, values). Never invent new IDs.
6. Never use a real child's name or real parent message in testing.
7. API keys live only in `.env`. Never inside code. Never pushed.
8. Every agent runs a self-check on its own output before returning it.

---

## 2. Folder structure

```
Gamist/
  spec.md            this file (team contract)
  TEAM_GUIDE.md      who builds what
  router.py          sends each message to the right agent (Fajar only)
  main.py            the main assistant (Fajar only)
  test_agent.py      tests any agent (Fajar only)
  requirements.txt   libraries to install
  .env.example       copy to .env and add GEMINI_API_KEY
  shared/
    library.json     the only names agents may use
    tests/           ready test inputs (stories, parent messages, children, play logs)
  fajar_coach/       Coach agent (Fajar)
  ayesha_story/      Parent Listener and Story agent (Ayesha)
  areeba_action/     Action Challenge agent (Areeba)
  aneeqa_spot/       Spot the Problem agent (Aneeqa)
  fatima_quest/      Quest agent (Fatima)
  khadija_memory/    Memory and Report agent (Khadija)
  docs/              task PDFs
```

Each agent folder contains exactly 6 files:

```
spec.md          the agent's job (do not change)
training.json    you write the handbook: who it is, job, rules, self-check, examples
agent.py         you build the code, step by step (keep the function names)
adapter.py       respond(message: str) -> str (do not change)
tests.json       your 30 test inputs
README.md        how to run your agent
```

The API key is read from the root .env, never written in code.

## 3. Shared data formats

### 3.1 Child profile

```json
{
  "child_id": "c001",
  "name": "Sara",
  "age": 7,
  "language": "en",
  "focus_values": ["sharing"],
  "parent_goals": ["Share toys with her little brother"],
  "difficulty": "easy",
  "history": [
    {"date": "2026-12-01", "activity_type": "action", "value": "sharing", "points": 6, "max_points": 10}
  ]
}
```

`difficulty` is one of: `easy`, `medium`, `hard`.
`activity_type` is one of: `action`, `spot`, `quest`.

### 3.2 Story (output of Story agent, input of activity agents)

```json
{
  "story_id": "s001",
  "title": "The Last Biscuit",
  "value": "sharing",
  "age_band": "5-7",
  "world": "home",
  "characters": ["hero", "little_brother", "mother"],
  "objects": ["biscuit_box"],
  "setup": "The hero comes home from school and finds one biscuit left in the box.",
  "problem": "Little brother is hungry too and looks at the biscuit sadly.",
  "good_path": "The hero breaks the biscuit in half and gives one piece to little brother.",
  "gentle_wrong_path": "The hero eats it all. Little brother looks sad and walks away.",
  "ending": "Both children smile and mother gives them a hug.",
  "moral_in_one_line": "Sharing makes two people happy instead of one."
}
```

`age_band` is one of: `5-7`, `8-10`.

### 3.3 Recipe (output of every activity agent, input of the game engine)

A game recipe tells the game engine what to put in the scene and what the child can do. The agent does the thinking. The engine does the building.

Every recipe MUST have these common fields. Each activity agent adds its own extra fields (section 3.4).

```json
{
  "recipe_id": "r001",
  "activity_type": "action",
  "story_id": "s001",
  "value": "sharing",
  "difficulty": "easy",
  "world": "home",
  "summary": "Little brother is hungry and looking at the last biscuit. Good choices: share it, or comfort him. Tempting choice: eat it all, and he looks sad.",
  "situation_text": "Your little brother is hungry. What will you do?",
  "characters": [
    {"id": "hero", "mood": "idle", "place": "centre"},
    {"id": "little_brother", "mood": "sad", "place": "right"}
  ],
  "objects": [
    {"id": "biscuit_box", "place": "front"}
  ],
  "max_points": 10,
  "time_limit_seconds": 120,
  "success_condition": "Complete at least one good action."
}
```

- `summary`: 2 or 3 plain English sentences that any person can read.
- `mood`: one of the animations in library.json (idle, happy, sad, crying, surprised, worried, wave, sit, fall).
- `place`: one of `centre`, `left`, `right`, `front`, `back`. The hero is always `centre`. The game engine turns these words into exact positions, so agents never write coordinates.

### 3.4 Extra fields per activity type

**action (Areeba)**

```json
{
  "good_actions": [
    {"action": "share", "target": "little_brother", "points": 10, "feedback_animation": "happy"}
  ],
  "tempting_wrong_actions": [
    {"action": "pick_up", "target": "biscuit_box", "consequence_animation": "sad", "consequence_target": "little_brother"}
  ],
  "bonus_action": null
}
```

**spot (Aneeqa)**

```json
{
  "problems": [
    {"id": "p1", "target": "tap", "what_is_wrong": "Water is running and nobody is using it.", "fix_action": "turn_off", "hint_text": "Listen. Can you hear water?", "why_line": "Water is precious. We only use what we need.", "points": 5}
  ],
  "red_herrings": [
    {"target": "new_student", "looks_like": "Sitting alone", "truth": "Happily reading a book. No help needed."}
  ],
  "hint_after_seconds": 30
}
```

**quest (Fatima)**

```json
{
  "quest_title": "The Lost Purse",
  "steps": [
    {"step_no": 1, "goal_text": "Find the purse near the bench.", "action": "pick_up", "target": "purse", "unlocks": 2}
  ],
  "choice_point": {
    "step_no": 2,
    "kind_choice": {"action": "return_item", "target": "elderly_neighbour"},
    "unkind_choice": {"action": "pick_up", "target": "coins"}
  },
  "repair_step": {"action": "say_sorry", "target": "elderly_neighbour"},
  "endings": {
    "kind": "The neighbour smiles and thanks the hero.",
    "unkind": "The neighbour looks worried. The hero can still say sorry and return it."
  },
  "reward": "golden_star"
}
```

### 3.5 Play log (sent by the game engine after the child plays)

```json
{
  "recipe_id": "r001",
  "child_id": "c001",
  "events": [
    {"t": 3.2, "action": "pick_up", "target": "biscuit_box"},
    {"t": 7.9, "action": "share", "target": "little_brother"}
  ],
  "finished": true,
  "total_seconds": 12.4
}
```

### 3.6 Score (output of Memory agent)

```json
{
  "recipe_id": "r001",
  "points": 10,
  "max_points": 10,
  "good_actions_done": ["share:little_brother"],
  "missed": [],
  "wrong_actions": [],
  "random_tapping": false,
  "notes": "Shared quickly without hesitation."
}
```

### 3.7 Progress (output of Memory agent, read by Coach)

```json
{
  "child_id": "c001",
  "values": {
    "sharing": {"score": 0.7, "trend": "improving"}
  },
  "strengths": ["sharing with friends"],
  "struggles": ["sharing with siblings"],
  "recommended_focus": "sharing",
  "recommended_activity": "action",
  "recommended_difficulty": "medium"
}
```

`score` is from 0 to 1. `trend` is one of: `improving`, `steady`, `struggling`, `new`.

### 3.8 Parent message understanding (output of Ayesha's agent)

```json
{
  "child_id": "c001",
  "concerns": ["Does not share toys with little brother"],
  "goals": ["Share toys with little brother"],
  "value_tags": ["sharing"],
  "urgency": "normal",
  "language": "en",
  "needs_human": false
}
```

`urgency` is one of: `low`, `normal`, `high`. `needs_human` is `true` for anything serious (deep sadness, bullying, safety). Those are never handled by a game.

### 3.9 Parent report (output of Khadija's agent)

```json
{
  "child_id": "c001",
  "language": "en",
  "summary": "Sara played 5 games this week and shared in 4 of them.",
  "wins": ["Shared her snack with her brother in the game twice."],
  "working_on": "Sharing toys, not only food.",
  "home_challenge": "Ask Sara to choose one toy to share with her brother today.",
  "approved_by_human": false
}
```

### 3.10 Coach plan (output of Coach agent)

```json
{
  "child_id": "c001",
  "event": "new_day",
  "steps": [
    {"tool": "get_progress", "reason": "Check last games before choosing."},
    {"tool": "make_story", "reason": "Sharing is still the focus."},
    {"tool": "make_action_challenge", "reason": "Sara does best in action games."}
  ],
  "recipe_id": "r001",
  "decision_summary": "Chose sharing because Sara grabbed toys in 3 of her last 4 games."
}
```

---

## 4. Function list (exact names)

- **Fajar:** `run_coach(child_id, event)`. `event` is `new_day`, `parent_message` or `game_finished`. Returns a Coach plan (3.10).
- **Ayesha:** `read_parent_message(text, child_id)`. Returns 3.8.
- **Ayesha:** `make_story(value, child_context, mode)`. `mode` is `quick` or `personal`. Returns a Story (3.2).
- **Areeba:** `make_action_challenge(story, difficulty)`. Returns a Recipe (3.3) plus the action fields (3.4).
- **Aneeqa:** `make_spot_problem(story, difficulty)`. Returns a Recipe (3.3) plus the spot fields (3.4).
- **Fatima:** `make_quest(story, difficulty)`. Returns a Recipe (3.3) plus the quest fields (3.4).
- **Khadija:** `score_game(child_id, recipe, play_log)`. Returns a Score (3.6).
- **Khadija:** `get_progress(child_id)`. Returns Progress (3.7).
- **Khadija:** `update_profile(child_id, new_info)`. Returns the updated child profile (3.1).
- **Khadija:** `write_report(child_id, week_data)`. `week_data` is a list of scores plus the latest progress. Returns 3.9.

Inputs and outputs are Python dicts that match the JSON above.

---

## 5. Version history

- v1.1 (2 Dec 2026): recipes use simple place words instead of coordinates, and include a plain English summary.
- v1 (2 Dec 2026): first version. Team of 6. One code file per agent. Parent message reading belongs to Ayesha, parent reports belong to Khadija.
