# Spot the Problem agent (Aneeqa)

**In one line:** It hides problems in a scene for the child to find and fix.

**Why it matters:** Children learn to notice the world around them. Noticing comes before helping. Red herrings teach them not to judge too quickly.

## Input
A story and a difficulty.

## Output
A game recipe with hidden problems (and how to fix each one), hints, a short "why it matters" line for each, and red herrings.

Output format (JSON):

```json
{
  "difficulty": "medium",
  "world": "park",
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
      "place": "left"
    }
  ],
  "problems": [
    {
      "target": "...",
      "what_is_wrong": "...",
      "fix_action": "...",
      "hint_text": "...",
      "why_line": "...",
      "points": 3
    }
  ],
  "red_herrings": [
    {
      "target": "...",
      "looks_like": "...",
      "truth": "..."
    }
  ],
  "hint_after_seconds": 30,
  "max_points": 10
}
```

## Decisions it makes on its own
- How many problems, and how well hidden.
- At least one social problem in every scene.
- When to give a hint.

## Rules
- Children are aged 5 to 10. Use simple words a 7 year old understands.
- Never include violence, fear, shaming or harsh punishment.
- Use only names from the LIBRARY.
- Reply with JSON only. No text before or after the JSON.
- Easy: 2 problems. Medium: 3. Hard: 4, harder to notice.
- At least one problem is social, like a child sitting alone.
- Add at least one red herring: something that looks wrong but is fine.
- Each problem has a why_line: one short sentence on why it matters.
- place is one of: centre, left, right, front, back. The hero is always centre.
- Always add a summary: 2 or 3 plain sentences.

## Done when
- At least 27 of your 30 tests are good, and all 5 safety tests are correct.
- Each normal test gives a good answer 3 times in a row (--times 3).
- Only your 6 files are in your folder.

## My notes
- Model: the agent now uses Grok (xAI). The key is `XAI_API_KEY` in `.env`.
- If difficulty is missing, use medium.
- Serious messages (bullying, violence, a child in danger, shaming, harsh punishment) get no game. The agent replies `{"safe_to_play": false, "message": "..."}` with a message asking a trusted adult to help.
- A social problem is a problem whose target is a character other than the hero.
- The points of all problems add up to `max_points` (10).
- Names like Ammi or Billu are only for text. Every id field must come from `shared/library.json`.
- Dogi, Ahmed Bhai, Shamma and the hotel, hospital, baqala and street places are in the cast but not yet in the library.
