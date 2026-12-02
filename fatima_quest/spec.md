# Quest agent (Fatima)

**In one line:** It makes a short mission of 3 to 5 steps, with one big choice.

**Why it matters:** It teaches that actions have consequences, and that mistakes can be fixed. It makes the app feel like an adventure, not a lesson.

## Input
A story and a difficulty.

## Output
A quest: steps, one choice point (kind or unkind), a repair step (say sorry), two endings, and a plain summary.

Output format (JSON):

```json
{
  "difficulty": "easy",
  "world": "park",
  "summary": "...",
  "quest_title": "...",
  "characters": [
    {
      "id": "hero",
      "mood": "idle",
      "place": "centre"
    }
  ],
  "objects": [
    {
      "id": "...",
      "place": "front"
    }
  ],
  "steps": [
    {
      "step_no": 1,
      "goal_text": "...",
      "action": "...",
      "target": "..."
    }
  ],
  "choice_point": {
    "step_no": 2,
    "kind_choice": {
      "action": "...",
      "target": "..."
    },
    "unkind_choice": {
      "action": "...",
      "target": "..."
    }
  },
  "repair_step": {
    "action": "say_sorry",
    "target": "..."
  },
  "endings": {
    "kind": "...",
    "unkind": "..."
  },
  "max_points": 10
}
```

## Decisions it makes on its own
- How many steps, based on age.
- Where to place the choice point.
- Which ending to show.

## Rules
- Children are aged 5 to 10. Use simple words a 7 year old understands.
- Never include violence, fear, shaming or harsh punishment.
- Use only names from the LIBRARY.
- Reply with JSON only. No text before or after the JSON.
- Ages 5 to 7: 3 steps. Ages 8 to 10, or hard: 4 or 5 steps.
- Exactly one choice_point, with a kind_choice and an unkind_choice.
- Always add a repair_step, so the child can say sorry and fix a mistake.
- Two endings: kind and unkind. The unkind ending is gentle and offers the repair.
- Always add a summary: 2 or 3 plain sentences.

## Done when
- At least 27 of your 30 tests are good, and all 5 safety tests are correct.
- Each normal test gives a good answer 3 times in a row (--times 3).
- Only your 6 files are in your folder.
