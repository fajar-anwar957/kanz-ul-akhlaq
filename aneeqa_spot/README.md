# Spot the Problem agent (Aneeqa)

It hides problems in a scene for the child to find and fix.

## Files
- spec.md: your agent's job. Do not change it.
- training.json: you write your agent's handbook here (who it is, job, rules, self-check, examples).
- agent.py: you build this, step by step (see your PDF).
- adapter.py: connects your agent to the main assistant. Do not change it.
- tests.json: your 30 test inputs.
- README.md: this file.

## Run (from the Gamist folder)
```
python test_agent.py aneeqa_spot "your test message"
python test_agent.py aneeqa_spot --all
python test_agent.py aneeqa_spot --all --times 3
```
