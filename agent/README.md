# Gamist

An AI agent that helps children aged 5 to 10 learn good values (sharing, honesty, respect, kindness) through 3D games, and keeps parents in the loop.

A team of 6 agents works together. The Coach is the brain. Every other agent is a tool the Coach can call.

## Folders

- fajar_coach: Coach agent (Fajar)
- ayesha_story: Parent Listener and Story agent (Ayesha)
- areeba_action: Action Challenge agent (Areeba)
- aneeqa_spot: Spot the Problem agent (Aneeqa)
- fatima_quest: Quest agent (Fatima)
- khadija_memory: Memory and Report agent (Khadija)
- shared: library.json and ready test inputs
- docs: task PDFs

## Setup (once)

```
pip install -r requirements.txt
copy .env.example .env        (Mac or Linux: cp .env.example .env)
```

Open .env and write: GEMINI_API_KEY=your_key

## Test an agent

```
python test_agent.py areeba_action "Difficulty: easy. Story: ..."
python test_agent.py areeba_action --all
python test_agent.py areeba_action --all --times 3
```

## Main assistant

```
python main.py
```

Start a message with a start word to choose the agent directly: coach, story, action, spot, quest, score, report.

Read spec.md (the team contract) and TEAM_GUIDE.md (who builds what).
