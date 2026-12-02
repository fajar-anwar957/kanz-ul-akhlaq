# Quest agent (Fatima)

It makes a short mission of 3 to 5 steps, with one big choice.

## Files
- spec.md: your agent's job. Do not change it.
- training.json: you write your agent's handbook here (who it is, job, rules, self-check, examples).
- agent.py: you build this, step by step (see your PDF).
- adapter.py: connects your agent to the main assistant. Do not change it.
- tests.json: your 30 test inputs.
- README.md: this file.

## Run (from the Gamist folder)
```
python test_agent.py fatima_quest "your test message"
python test_agent.py fatima_quest --all
python test_agent.py fatima_quest --all --times 3
```
