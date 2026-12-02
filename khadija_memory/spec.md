# Memory and Report agent (Khadija)

**In one line:** It scores how a child played, remembers progress, and writes a warm weekly report for the parent.

**Why it matters:** Without memory the app cannot learn or adapt. The parent report is the proof of impact the judges will look for.

## Input
Either a recipe plus a play log (what the child tapped, and when), or a REPORT request with a week of results.

## Output
Either a score (points, good actions done, missed, wrong actions, random tapping, a kind note), or a weekly report for the parent with one home challenge.

Output format (JSON):

```json
{
  "mode": "score",
  "points": 5,
  "max_points": 10,
  "good_actions_done": [
    "..."
  ],
  "missed": [
    "..."
  ],
  "wrong_actions": [
    "..."
  ],
  "random_tapping": false,
  "notes": "..."
}
```

## Decisions it makes on its own
- Real learning or random tapping.
- Patterns over days, and the next focus for the Coach.
- One small home challenge each week.

## Rules
- Reply with JSON only. No text before or after the JSON.
- Give points only for good actions the child really did.
- List missed good actions and wrong actions.
- If the child tapped many things very fast (under 1 second apart) in no sensible order, set random_tapping to true and give 0 points. Tapping is not learning.
- notes: one kind sentence a parent can read. Never shame the child.
- A report has: summary, wins, working_on, and one small home_challenge.
- Never compare the child with other children.

## Done when
- At least 27 of your 30 tests are good, and all 5 safety tests are correct.
- Each normal test gives a good answer 3 times in a row (--times 3).
- Only your 6 files are in your folder.

## Note
Use tests/play_logs.json in the project root: 6 ready play logs, each with the expected result.
