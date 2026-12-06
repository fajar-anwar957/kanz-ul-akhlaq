# Action Challenge agent (Areeba)

It turns a story into a game where the child does good deeds with their own hands.

## Input
A short story that includes the word `easy`, `medium` or `hard`.
If the message has `yusuf` or `mariyam`, that child is the hero. Otherwise the hero is `hero_yusuf`.

## Output
One JSON game recipe with these fields:
`difficulty`, `world`, `summary`, `situation_text`, `characters`, `objects`, `good_actions`, `tempting_wrong_actions`, `max_points`.

## How to run
This agent turns a story into a small game recipe where a child does good deeds with their own hands.

### Setup
1. Install `python-dotenv` from the Gamist `requirements.txt`.
2. Put your Groq key in the Gamist `.env` file as `GROQ_API_KEY`. Never write a real key in code, README, or chat.

### Run one test
From the Gamist folder:

```
python test_agent.py areeba_action "Mariyam sees litter near the bin at home. easy"
```

### Run all tests
From the Gamist folder:

```
python test_agent.py areeba_action --all
```

You can also repeat each test three times with:

```
python test_agent.py areeba_action --all --times 3
```

### Note about the Groq key
The agent calls `https://api.groq.com/openai/v1` with the model `openai/gpt-oss-120b`. The `.env` line must be named `GROQ_API_KEY`.

## Notes
- Uses the Cast only for characters and places.
- Medium is 3 good actions and 2 tempting wrong actions.
- Serious stories (bullying, fighting, injury) are changed into a gentle safe scene that teaches a value.
- The agent never refuses: it always replies with a normal game recipe.
