# Kanz AI kids app

A mobile first web app for children aged 5 to 12. Yusuf (or Mariyam) and Billu the kitten live on the home screen. The day has real life missions, a motion story, a game, and the five prayers.

The app works with the local agent off. If `http://localhost:8000` is up, plans, reports, and the thinking log get smarter. If it is not, the same screens use the banks in `src/data`.

## Run (one command)

From the Gamist repo root:

```bash
.\start.bat
```

or:

```bash
npm start
```

That starts the agent (port 8000) and this kids app together, then opens **one link**: `http://localhost:5180`.

Manual (two terminals) still works: `cd agent && python api.py`, then `cd app && npm install && npm run dev`.

Hadith text is shown only when an entry in `agent/library/hadith_bank.json` has `"verified": true`. The current bank has none verified, so the card stays hidden. The app never writes a hadith.

## Demo for judges (about 3 minutes)

1. Onboarding: salam, pick Yusuf or Mariyam, name, age, home, up to 3 values, and a 4 digit parent PIN. The plan builds even if the agent is offline.
2. Home: streak, coins, week strip, mascot, and today's cards. Tap Start my day.
3. Missions: open a card, tap I did it, and pick a feeling. All three done shows MashaAllah.
4. Play: open the free game, finish it, and see stars.
5. Me, then Parent area: enter the PIN. Read the week report, send a note to the agent, and tap Demo mode.
6. The thinking panel opens with a week of Planner, Storyteller, Checker, and Coach lines. Honesty starts weak and then improves.

Dev checks: `/dev/mascot` for moods, `/dev/shots` for every story shot.

## Agent roles

The kids agent (when `agent/kids` is mounted) has four roles. This app speaks to them through `/agent-api/kids` and falls back locally.

- Planner: picks 3 missions that fit the home, plus one together mission, and explains why.
- Storyteller: fills a motion story (shots, places, one choice, three quiz questions). Unknown shots become safe defaults.
- Checker: updates value scores when a mission is done, swapped, or parent confirmed.
- Coach: short kind lines for morning, mission done, all done, a missed streak, and night.

## Notes

- Child data stays in this browser (`localStorage` keys starting with `kanz.`) and on the local agent.
- No chat with strangers, no ads, no links out for children.
- Rewards are fixed and shown before they are earned.
- Screen time limit defaults to off (0). A parent can set minutes. The rest screen says Billu is sleepy.
- Urdu uses a right to left layout. English and Roman Urdu stay left to right.
