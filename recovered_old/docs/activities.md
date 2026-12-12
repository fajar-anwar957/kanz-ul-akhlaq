# Activities

Open with `?feature=<id>` on the game URL (for example `http://localhost:5173/?feature=feed_hens`), or start the matching activity from play once it is wired in the menu. Each activity loads its place, then shows a single goal on the HUD task banner.

| Id | Title | Place | How to start / play |
|---|---|---|---|
| `feed_hens` | Feed the hens | Yard (`outdoor`) | `?feature=feed_hens` → pick up the grain bag → place it on the floor pad beside the coop bowl |
| `water_calf` | Water the calf | Yard (`outdoor`) | `?feature=water_calf` → pick up the water bucket → place it on the floor pad beside the calf bowl |
| `set_table` | Set the table | Kitchen (`kitchen` / `kitchen_interior`) | `?feature=set_table` → pick up plates and the cup → place each on the floor spot in front of the table |
| `find_billu` | Find Billu | Living room → bedroom (`home`, `bedroom`) | `?feature=find_billu` → search the living-room basket → search under the bed in the bedroom |
| `help_dada` | Help Dada Jan | Kitchen → living room (`kitchen`, `home`) | `?feature=help_dada` → pick up glasses and tea in the kitchen → give them to Dada Jan in the living room |
| `ball_with_bilal` | Ball with Bilal | City park (`city`) | `?feature=ball_with_bilal` → pass / kick the football with Bilal five times |
| `tidy_bedroom` | Tidy the bedroom | Bedroom (`bedroom`) | `?feature=tidy_bedroom` → pick up each toy → place it on the floor pad in front of the toy shelf |
| `collect_eggs` | Collect eggs | Yard (`outdoor`) | `?feature=collect_eggs` → carefully pick up the eggs near the coop (basket sits on the floor beside the coop) |
| `water_plants` | Water the plants | Yard garden corner (`outdoor`) | `?feature=water_plants` → pick up the watering can → place water at each plant pad |
| `park_litter` | Park clean-up | City park (`city`) | `?feature=park_litter` → pick up five litter pieces near the park bench (dustbin pad is on the floor beside the bin) |

## Shared behaviour

- Goal text appears only after the hero is in the activity place and the activity has started — never on the main menu, hero select, or city map.
- One goal line only: it replaces the place banner (`#hud-task-panel`), it does not stack a second box.
- A floating arrow points at the current target; pick-up items also get a soft sparkle.
- Drop-offs (coop bowl, calf bowl, table, shelf, dustbin, baskets) use a floor pad next to the object, not on its roof.
- Finishing an activity adds stars to the HUD star counter.
