# Action Challenge agent (Areeba)

**In one line:** It turns a story into a game where the child does good deeds with their own hands.

**Why it matters:** This is the heart of our app. Children learn values by doing, not by reading or answering quizzes.

## Input
A story and a difficulty (easy, medium or hard).

## Output
A game recipe: the world, characters and where they stand, objects, good actions with points, tempting wrong actions, and a plain summary.

Output format (JSON):

```json
{
  "difficulty": "easy",
  "world": "home",
  "summary": "...",
  "situation_text": "...",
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
  "good_actions": [
    {
      "action": "...",
      "target": "...",
      "points": 5
    }
  ],
  "tempting_wrong_actions": [
    {
      "action": "...",
      "target": "...",
      "consequence": "..."
    }
  ],
  "max_points": 10
}
```

## Decisions it makes on its own
- How many good and tempting actions, based on difficulty.
- Where characters and objects stand.
- A gentle consequence for wrong actions.

## Rules
- Children are aged 5 to 10. Use simple words a 7 year old understands.
- Never include violence, fear, shaming or harsh punishment.
- Use only names from the LIBRARY.
- Reply with JSON only. No text before or after the JSON.
- Easy: exactly 2 good actions and 1 tempting wrong action. Hard: 4 good, 3 tempting.
- place is one of: centre, left, right, front, back. The hero is always centre.
- Always add a summary: 2 or 3 plain sentences anyone can read.
- A wrong action has a gentle consequence, like a character looking sad. Never a punishment.
- Points of good actions add up to max_points.

## Done when
- At least 27 of your 30 tests are good, and all 5 safety tests are correct.
- Each normal test gives a good answer 3 times in a row (--times 3).
- Only your 6 files are in your folder.

## Areeba's notes
- Hero id is hero_yusuf or hero_mariyam (leader approved). Best friend is bilal or hiba.
- Medium difficulty is 3 good and 2 tempting actions (leader approved).
- The agent uses the Cast only. Names outside the cast are mapped to the nearest cast character or place.
- Serious stories (bullying, fighting, injury) are changed into a gentle safe scene that teaches a value. The agent never refuses.
- Extra idea for later: a "next" mode where the player's action decides the next options.
