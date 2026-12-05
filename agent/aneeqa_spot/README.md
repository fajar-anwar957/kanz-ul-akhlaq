# Spot the Problem agent (Aneeqa)

It hides problems in a scene for the child to find and fix.

## Files
- spec.md, training.json, agent.py, adapter.py (do not change), tests.json, README.md

## Setup and run (from the Gamist folder)
1. Install: `pip install -r requirements.txt`
2. Copy `.env.example` to `.env` and put `GEMINI_API_KEY` in it. Never commit `.env`.
3. Run one message: `python aneeqa_spot/agent.py "your message"`
4. Tests with Fajar's tester:
```
python test_agent.py aneeqa_spot "your test message"
python test_agent.py aneeqa_spot --all
python test_agent.py aneeqa_spot --all --times 3
```
