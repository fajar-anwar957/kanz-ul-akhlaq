# Example episodes (gold standard)

These JSON files are **reference recipes** for the **Story Designer** and the rest of the agent pipeline. They show the full v2 shape the game understands: cast goals/secrets, scene goals, dialogue, branched choices, twist scene, and warm endings (never lectures).

## Files

| File | Value | Hero | Place |
|------|-------|------|-------|
| `honesty_school_aunty_amina.json` | honesty | Yusuf | school (legacy home mapping) |
| `respect_elders_dada_jan.json` | respect_for_elders | Yusuf | home |
| `kindness_animals_yard.json` | kindness_to_animals | Yusuf | outdoor |
| `sharing_bedroom_bilal.json` | sharing | Mariyam | bedroom |
| `staying_safe_city_thief.json` | helping (tell an adult) | Yusuf | city |
| `helping_kitchen_ammi.json` | helping | Mariyam | kitchen |
| `professor_aslam_science_day.json` | honesty | Yusuf | school |
| `shamma_copies_homework.json` | honesty + friendship | Mariyam | school |
| `billu_bookcase.json` | helping | Mariyam | home |
| `doggi_plants.json` | kindness_to_animals | Yusuf | outdoor |
| `shamma_breaks_toy.json` | forgiveness | Mariyam | bedroom |
| `uncle_saeed_change.json` | honesty | Yusuf | city |
| `masked_man_shop.json` | helping (tell an adult) | Yusuf | city |

## How to use

1. **Story Designer** — Match dilemma depth, cast `goal` / `feeling` / `secret`, one midpoint twist, and 2–3 endings that feel different (not cartoon good vs evil).
2. **Dialogue Writer** — Scene `dialogue` is back-and-forth, 4–10 lines, short Urdu–English mix (Ammi, Abbu, Dada Jan, Beta, Shukriya, MashaAllah, InshaAllah).
3. **Game Mechanic Designer** — Keep supported step types; branch with `choice` → `next` scene ids; use real spots only (`classroom_door`, `teacher_desk`, `board_front`, `desk_row_1`, `bookcase`, `yard_centre`, `coop`, `safe_shop`, etc.).
4. **Playable note** — If both `narration` and `dialogue` are set on a scene, the web client shows **narration first** and does not auto-play `dialogue` until narration is dismissed. For live play tests, prefer one-line narration or dialogue-only scenes.
5. **School & safety** — School episodes use `place: "school"` and classroom spots. City safety stories use **the thief** only in staying-safe plots: tell a trusted adult, never chase or fight.

Adapted copies of the first five stories also live in `agent/recipes/fallback/` (same content, `recipe_id` prefixed with `fallback-`). Later gold examples are pipeline references only unless copied to fallback.

Validate with:

```bash
cd agent && python -c "from shared.recipe_validate import validate_recipe; import json; from pathlib import Path; p=Path('shared/example_episodes/FILE.json'); r=json.loads(p.read_text()); print(validate_recipe(r))"
```

Replace `FILE.json` with each episode filename.