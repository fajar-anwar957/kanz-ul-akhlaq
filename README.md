# Kanz AI: the game agent for good values

Kanz AI is a team of AI agents that helps parents raise honest, kind and respectful children, one small good deed at a time.
Every day the agents plan real-life missions for each child, turn a parent's one-line note into a brand new 3D story starring that child, check what the child really did, and email parents a report with a one-tap feedback link that shapes tomorrow's plan.
Children play inside a colourful 3D town, guided by a friendly mascot named Zuzu.

Entry to the Create AI Agents Championship (Dubai), category: Best Societal AI Agent.

## The daily loop

Plan, Teach, Act, Verify, Learn, Report.

| Agent | What it does |
| --- | --- |
| Planner | Builds each child's day: three home missions that fit that exact home, one mission done together with a parent, a story and a game. Focuses on weak values, answers parent notes and adds the family mission to the parent's calendar. |
| Writers' room | Listener, Story Planner, Scene Writer, Critic and Assembler turn a parent's note into a new playable 3D story with a moral choice. The Critic rejects weak or unsuitable drafts. |
| Storyteller | Matches each parent note to a ready story from a library of ten hand-written 3D stories, so the child never waits. |
| Checker | Confirms missions with a tick, the parent's PIN or a photo check (the photo is deleted straight after) and updates a growth score for every value. |
| Coach | Speaks to the child through Zuzu, writes the daily parent email with a PDF report and a calendar invite, and makes a celebration card to share. |
| Guardian | Safety-checks every line before it reaches a child or a parent. |

Every decision is written to an "Agent thinking" timeline that parents can read.

## Project layout

```
app/        Kids and parent app (React, Vite, installable on phones)    http://localhost:5180
src/        3D story game (Three.js, Vite), embedded in the app          http://localhost:5173
agent/      Python multi-agent service (FastAPI)                         http://localhost:8000
public/     Game assets (3D worlds, characters, sounds)
scripts/    Build and asset tools
docs/       Build notes
```

## How to run (Windows)

Requirements: Node.js 20 or newer, Python 3.11 or newer, and a free Groq API key from https://console.groq.com.

1. Copy `agent/.env.example` to `agent/.env` and set `GROQ_API_KEY`.
   `GEMINI_API_KEY` is optional (backup model and photo checks).
   Emails are written to `agent/output/email_outbox/` unless Gmail is set up.
2. Double-click `start.bat`.
   It installs what is missing, starts the agent, the 3D game and the kids app, and opens http://localhost:5180.

To start the parts by hand, use three terminals:

```
cd agent && python -m pip install -r requirements.txt && python api.py
npm install && npm run dev
cd app && npm install && npm run dev
```

If the AI service is unavailable, built-in fallbacks still produce a full day, so the app keeps working.

## Tests

```
cd agent && python -m pytest
cd app && npm run build
```

## Safety and privacy

- The app asks only for a child's first name, age group and who lives at home. No surnames, addresses, school names or GPS.
- Mission photos are checked and then deleted. They are never stored.
- The parent area is protected by a PIN stored only as a salted hash.
- Religious content comes only from a verified bank. The AI never writes a hadith or a verse.
- API keys live only in `agent/.env`, which is never committed. Never put a real key in an `.env.example` file.

## Team

Fajar Anwar (team lead), Aneeqa Daniyal, Areeba Abdullah, Fatima Anwar, Khadijah Ali and Ayesha Ali.

## Licence

All rights reserved. See [LICENSE](LICENSE). The code is public for viewing and review only.
