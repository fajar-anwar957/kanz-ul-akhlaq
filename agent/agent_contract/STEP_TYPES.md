# Step types (Kanz ul Akhlaq)

Every step is a JSON object with a `type` field. The game engine must support these.

Menu rule: every `place`, `spot`, `character`/`name`, `item`, and `action` must exist in `shared/menu.json`.

---

## Navigation & look

### `go_to`
Move the hero to a spot.
```json
{"type": "go_to", "spot": "park_bench"}
```

### `spot_the_problem`
Child looks around and clicks what is wrong.
```json
{"type": "spot_the_problem", "target": "trash", "hint": "What does not belong here?"}
```

---

## Talk & choose

### `talk`
A short conversation (2–3 turns). Each turn has a speaker line and optional reply choices.
```json
{
  "type": "talk",
  "turns": [
    {"speaker": "Ammi", "line": "Beta, have you seen Hamza?"},
    {
      "speaker": "hero",
      "choices": [
        {"text": "I will find him.", "set": {"courage": 1}, "next": "s2"},
        {"text": "Maybe later.", "set": {}, "next": "s2_soft"}
      ]
    },
    {"speaker": "Ammi", "line": "Shukriya. Be gentle with him."}
  ]
}
```

### `choice`
One prompt with options. Each option may change variables and jump to another scene.
```json
{
  "type": "choice",
  "prompt": "What will you do?",
  "options": [
    {"text": "Tell the truth", "action": "talk", "target": "Ammi", "set": {"trust": 2}, "points": {"honesty": 3}, "next": "s3_honest"},
    {"text": "Stay quiet", "action": "walk_to", "spot": "window", "set": {}, "next": "s3_quiet"}
  ]
}
```

---

## Mini-games

### `collect`
Find N items before time runs out.
```json
{
  "type": "collect",
  "items": ["flower", "water_bowl", "toy"],
  "count": 3,
  "time_limit_seconds": 45,
  "on_success": {"next": "s4", "set": {"friendship": 1}},
  "on_fail": {"next": "s4_late", "set": {}}
}
```

### `sort`
Put items in the right places.
```json
{
  "type": "sort",
  "pairs": [
    {"item": "trash", "spot": "bin"},
    {"item": "book", "spot": "kitchen_table"},
    {"item": "shoes", "spot": "shoe_rack"}
  ],
  "time_limit_seconds": 40,
  "on_success": {"next": "s5"},
  "on_fail": {"next": "s5_messy"}
}
```

### `follow`
Follow a character along spots (keep close).
```json
{
  "type": "follow",
  "target": "Billu",
  "path": ["garden_corner", "home_door", "street.corner"],
  "max_distance": 1,
  "on_success": {"next": "s3"},
  "on_fail": {"next": "s3_lost"}
}
```

### `timed`
Finish a small goal before a timer.
```json
{
  "type": "timed",
  "goal": "Bring water_bottle to Dada Jan",
  "action": "give_item",
  "item": "water_bottle",
  "target": "Dada Jan",
  "time_limit_seconds": 30,
  "on_success": {"next": "end_kind", "set": {"respect": 1}},
  "on_fail": {"next": "end_late"}
}
```

### `memory`
Remember what someone said, then pick the right answer.
```json
{
  "type": "memory",
  "heard": {"speaker": "Uncle Jameel", "line": "Please return the book before Maghrib."},
  "question": "What did Uncle Jameel ask?",
  "options": [
    {"text": "Return the book before Maghrib", "correct": true, "next": "s4", "set": {"trust": 1}},
    {"text": "Keep the book until tomorrow", "correct": false, "next": "s4_wrong"}
  ]
}
```

---

## Items & helpers

### `give_item` / `pick_up` / `wave` / `sit` / `help_up` / `clean` / `pray`
Simple menu actions (same ids as `menu.json` actions).
```json
{"type": "give_item", "item": "water_bowl", "target": "Billu", "next": "s2"}
```

---

## Branching rules (v2)

- Every `choice` / mini-game outcome should set `next` to a **scene id** or **ending id**.
- A v2 recipe needs **at least 2 endings** and a **twist** scene (`is_twist: true` or `twist.scene_id`).
- Scenes may include `condition` such as `"friendship >= 2"` so the engine only enters them when variables allow.
