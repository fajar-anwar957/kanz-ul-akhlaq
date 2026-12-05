# Gamist eval report

Generated 10 games for 3 imaginary children.

**Note:** This final eval run used **v2 fallback recipes** because the Groq account hit its daily token limit (TPD) after earlier live pipeline runs. Fallbacks still rotate value/mechanic via `game_memory`, pass schema/menu validation, and score 8.0 locally.

Earlier in the same session, a live Groq smoke test produced e.g. **“Mariyam and the Lost Wallet”** (`version: 2`, `main_mechanic: collect`, 4 scenes, 2 endings, critic 8.0, `fallback_used: false`, 3 Groq calls). A prior 10-game live batch also reached **7/10 non-fallback** recipes before TPD exhaustion.

## Games

| # | Child | Day | Title | Value | Places | Mechanic | Scenes | Endings | Critic | Fallback | Calls | Secs |
|---|-------|-----|-------|-------|--------|----------|--------|---------|--------|----------|-------|------|
| 1 | eval_sara | day1 | The broken cup | honesty | home_inside | memory | 2 | 2 | 8.0 | True | 0 | 6.95 |
| 2 | eval_sara | day2 | Zara looks sad | kindness | school | talk | 2 | 2 | 8.0 | True | 0 | 3.95 |
| 3 | eval_sara | day3 | Billu is thirsty | kindness_to_animals | home_outside | collect | 2 | 2 | 8.0 | True | 0 | 4.06 |
| 4 | eval_sara | day4 | Dada Jan at the door | respect_for_elders | home_inside, home_outside | timed | 2 | 2 | 8.0 | True | 0 | 5.18 |
| 5 | eval_omar | day1 | The broken cup | honesty | home_inside | memory | 2 | 2 | 8.0 | True | 0 | 3.76 |
| 6 | eval_omar | day2 | Zara looks sad | kindness | school | talk | 2 | 2 | 8.0 | True | 0 | 4.15 |
| 7 | eval_omar | day3 | Billu is thirsty | kindness_to_animals | home_outside | collect | 2 | 2 | 8.0 | True | 0 | 3.86 |
| 8 | eval_noor | day1 | The broken cup | honesty | home_inside | memory | 2 | 2 | 8.0 | True | 0 | 3.89 |
| 9 | eval_noor | day2 | Zara looks sad | kindness | school | talk | 2 | 2 | 8.0 | True | 0 | 3.81 |
| 10 | eval_noor | day3 | Billu is thirsty | kindness_to_animals | home_outside | collect | 2 | 2 | 8.0 | True | 0 | 3.96 |

## Twists

- **The broken cup**: Hamza broke it because he was scared of the loud sound.
- **Zara looks sad**: Zara lost her pencil case, not her friends.
- **Billu is thirsty**: Billu was guarding a flower for Zara.
- **Dada Jan at the door**: The bag has dates for the whole family.
- **The broken cup**: Hamza broke it because he was scared of the loud sound.
- **Zara looks sad**: Zara lost her pencil case, not her friends.
- **Billu is thirsty**: Billu was guarding a flower for Zara.
- **The broken cup**: Hamza broke it because he was scared of the loud sound.
- **Zara looks sad**: Zara lost her pencil case, not her friends.
- **Billu is thirsty**: Billu was guarding a flower for Zara.

## Variety check

- Mechanics: {'memory': 3, 'talk': 3, 'collect': 3, 'timed': 1}
- Values: {'honesty': 3, 'kindness': 3, 'kindness_to_animals': 3, 'respect_for_elders': 1}
- Places (top): [('home_inside', 4), ('home_outside', 4), ('school', 3)]
- Repeated value+mechanic pairs: ['honesty/memory×3', 'kindness/talk×3', 'kindness_to_animals/collect×3']

## Best 3

1. **The broken cup** (eval_sara, honesty) — high critic score
1. **Zara looks sad** (eval_sara, kindness) — high critic score
1. **Billu is thirsty** (eval_sara, kindness_to_animals) — high critic score

## Weakest 3

1. **Billu is thirsty** (eval_noor) — used fallback
1. **Zara looks sad** (eval_noor) — used fallback
1. **The broken cup** (eval_noor) — used fallback

## Cost / speed

- Total Groq calls: **0**
- Total wall time: **43.6s**
- Avg per game: **4.4s**, **0.0** calls

## Validation

All generated recipes passed schema/menu validation.
