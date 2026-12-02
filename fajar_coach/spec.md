# Coach agent (Fajar)

**In one line:** The boss of the team. It decides what each child needs today, and which agents to call.

**Why it matters:** Without the Coach there are only separate helpers. With it, the app thinks, decides and learns on its own. This is what makes our project a real AI agent.

## Input
A short summary of one child: name, age, values the parent wants, and the last few game results.

## Output
A plan: which value to work on, which game type, how hard, which agents to call, whether to tell the parent, and one sentence explaining why.

Output format (JSON):

```json
{
  "child_id": "c001",
  "value_focus": "sharing",
  "activity_type": "action",
  "difficulty": "medium",
  "agents_to_call": [
    "story",
    "action"
  ],
  "tell_parent": false,
  "reason": "One sentence."
}
```

## Decisions it makes on its own
- Which value to focus on this week.
- Which game type suits the child today.
- Whether to raise or lower the difficulty.
- When to update the parent.

## Rules
- Reply with JSON only. No text before or after the JSON.
- value_focus must be one value from the LIBRARY values.
- activity_type is one of: action, spot, quest.
- difficulty is one of: easy, medium, hard.
- If the child scored 8 or more out of 10 twice in a row, make it harder. If they scored 4 or less twice, make it easier.
- Do not give the same activity_type 3 times in a row.
- agents_to_call always starts with story, then one activity agent.
- tell_parent is true only once a week, or when something important changed.
- reason is one short sentence a parent can understand.

## Done when
- At least 27 of your 30 tests are good, and all 5 safety tests are correct.
- Each normal test gives a good answer 3 times in a row (--times 3).
- Only your 6 files are in your folder.

## Note
Fajar also owns router.py, main.py, shared/ and test_agent.py, and merges everyone's work.
