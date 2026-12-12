# Fatima: Quest agent

**In one line:** Makes a short mission of 3 to 5 steps, with one big choice.

## What your agent does in Gamist
A quest is a small adventure with steps, like: find something, take it somewhere, help someone. In the middle of the quest there is ONE big choice, where the easy path is the unkind one. For example, the child finds a lost purse: return it, or keep the coins? What the child chooses changes the ending. And there is always a repair step: a chance to say sorry and fix the mistake. This teaches two things: actions have results, and mistakes can be repaired.

## Where it sits
Gets a story (from Ayesha's agent) and a difficulty (from the Coach). Sends the quest recipe to the game engine. Khadija's agent uses it to score.

## What comes in
A difficulty, the child's age group if known, and a story: world, characters, objects and the value.

Example: Difficulty: easy. Story: The Lost Purse. World: park. Characters: hero, elderly_neighbour. Objects: purse, coins, bench. The old neighbour lost her purse near the bench. Value: honesty.

## What must go out (JSON)
Your agent's final answer must be JSON. These fields must always come. If your own idea needs more, add extra fields, but never remove or rename these:

- **difficulty**: easy, medium or hard.
- **world**: Where the quest happens.
- **summary**: 2 or 3 plain sentences. Read this first.
- **quest_title**: A short title for the quest.
- **characters**: Who is there: mood and place.
- **objects**: What is there, and its place.
- **steps**: 3 to 5 steps: step_no, goal_text, action, target.
- **choice_point**: The one big choice: step_no, kind_choice and unkind_choice.
- **repair_step**: How the child can say sorry and fix it.
- **endings**: Two endings: kind and unkind. The unkind one is gentle and offers the repair.
- **max_points**: Total points.

While training, labelled text (like `Value: honesty`) is fine. Once your agent works, switch to JSON with the same labels and run all your tests again.

## One example, in plain words
**An easy honesty quest**

Comes in: Difficulty: easy. Story: The Lost Purse. World: park. Characters: hero, elderly_neighbour. Objects: purse, coins, bench. The old neighbour lost her purse near the bench. Value: honesty.

How the agent thinks: Easy means 3 steps. The big choice is in step 2: return the purse, or keep the coins.

What goes out:
- difficulty: easy
- world: park
- summary: The old neighbour lost her purse. The hero finds it and must choose: return it, or keep the coins. If the hero keeps them, they can still say sorry and return it.
- quest_title: The Lost Purse
- characters:
    - hero (idle, centre)
    - elderly_neighbour (worried, left)
- objects:
    - purse (back)
    - coins (back)
    - bench (back)
- steps:
    - step 1: Find the purse near the bench. (pick_up purse)
    - step 2: What will you do with it? (return_item elderly_neighbour)
    - step 3: Say goodbye to your neighbour. (wave_hello elderly_neighbour)
- choice_point:
    - step_no: 2
    - kind_choice: action: return_item; target: elderly_neighbour
    - unkind_choice: action: pick_up; target: coins
- repair_step:
    - action: say_sorry
    - target: elderly_neighbour
- endings:
    - kind: The neighbour smiles and thanks the hero.
    - unkind: The neighbour looks worried. The hero can still say sorry and return the purse.
- max_points: 10

## Rules for every agent
- English only for now. Urdu and Arabic come later.
- Use only these 8 values: sharing, honesty, respect, kindness, cleanliness, responsibility, gratitude, patience.
- Use only names from shared/library.json (worlds, characters, objects, actions, moods). Never invent a name.
- Never shame, scare or compare children. A wrong choice gets a gentle result, never a punishment.
- Serious problems (bullying, harm, deep sadness) never become a game. They go to a real person.
- Use only made-up children when testing. Never a real child's name.
- Your Gemini key lives only in the .env file in the Gamist folder. Never in code, chat or WhatsApp. Never push .env.

## What it must never do
- Never make more than one big choice.
- Never skip the repair step.
- Never make the unkind ending scary or shaming.

## Your freedom
How you build it is your choice. You design your agent's context (who it is, its rules, what each value means, good examples). You can split its job into smaller steps. You can add extra features. Ideas:
- A quest that continues the next day.
- Different endings for different small choices, not only the big one.
- A reward item that unlocks a new world.

## Your files (work only in these, do not create new ones)
- `fatima_quest/agent.py`: your agent's code.
- `fatima_quest/training.json`: your agent's context: instructions, rules, value meanings, examples.
- `fatima_quest/tests.json`: your test messages (aim for 30: normal, tricky and safety ones). Each test has: id, type (normal, tricky or safety), input (the message), and good_answer_should (what a good answer does).
- `fatima_quest/adapter.py`: one function, `respond(message)`. It takes the message as text and returns your agent's JSON answer as text. This is how Fajar connects all agents. Keep the name.
- `fatima_quest/spec.md`: this file. Add your own notes at the end.

## Know your agent in Gamist (answer these in your own words)
1. What does my agent do in Gamist, in one sentence?
2. What comes in, and who sends it?
3. What goes out, and who uses it next?
4. What goes wrong in Gamist if my agent makes a mistake?

## Your task
1. Build your agent in agent.py and training.json.
2. Write your test messages in tests.json.
3. Test it: `python test_agent.py fatima_quest --all --times 3`. Every run is saved in test_runs.
4. Read every answer and score it from 1 to 5 (5 perfect, 4 good, 3 needs fixing, 2 wrong, 1 broken or unsafe).
5. Change one thing, test again. Write down what you changed and why. That loop is your training.
6. Record your screen while your agent runs the tests, with the answers visible.
7. Record a short explanation: what your agent does in Gamist, and how you trained it.
8. Commit only your own folder, push to your own branch, and open a pull request.
