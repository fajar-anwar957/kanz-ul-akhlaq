# Example episodes (gold standard v3)

Night Task A gold set — mini cartoons in 3 acts (intro cutscene, investigate, moral choice).

| File | Value | Place | Story |
|------|-------|-------|-------|
| `missing_pencil_classroom.json` | honesty | school | The Missing Pencil |
| `billu_bookcase.json` | helping | home | Billu on the Bookcase |
| `doggi_plants.json` | kindness_to_animals | outdoor | Doggi and the Dug-up Garden |
| `uncle_saeed_change.json` | honesty | city | Too Much Change |
| `hens_missing_eggs.json` | helping | outdoor | The Hens' Missing Eggs |
| `lost_prayer_cap_mosque.json` | respect_for_elders | mosque | The Lost Prayer Cap |
| `last_cake_slice_kitchen.json` | sharing | kitchen | The Last Cake Slice |
| `masked_man_shop.json` | helping | city | The Masked Man Near the Shop |

Validate:
```bash
cd agent && python tools/build_gold_episodes_v3.py
```
