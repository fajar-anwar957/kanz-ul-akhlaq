# Areeba: Action Challenge agent

**In one line:** Turns a story into a game where the child does good deeds with their own hands.

## What your agent does in Gamist
In an Action Challenge, the child does not answer questions. The child DOES things in a 3D scene: shares a biscuit, comforts a crying friend, picks up litter. This agent reads a story and writes the game recipe: where it happens, who is there and where they stand, which objects are there, which good actions the child can do (with points), and which tempting wrong actions are also there. A tempting action is the easy, selfish choice, like eating the biscuit alone. If the child picks it, something gentle happens, like a character looking sad. Never a punishment.

## Where it sits
Gets a story (from Ayesha's agent) and a difficulty (from the Coach). Sends the recipe to the game engine, which draws the game. After the child plays, Khadija's agent uses the recipe to score.

## What comes in
A difficulty (easy, medium or hard) and a story: title, world, characters, objects, the problem, and the value.

Example: Difficulty: easy. Story: The Red Toy Car. World: home. Characters: hero, little_sister. Objects: toy_car. Little sister wants a turn and starts to cry. Value: sharing.

## What must go out (JSON)
Your agent's final answer must be JSON. These fields must always come. If your own idea needs more, add extra fields, but never remove or rename these:

- **difficulty**: easy, medium or hard (copied from the input).
- **world**: Where the game happens.
- **summary**: 2 or 3 plain sentences anyone can read. Read this first when testing.
- **situation_text**: One short line shown to the child on screen.
- **characters**: Who is in the scene, their mood (an animation name) and their place: centre, left, right, front or back. The hero is always centre.
- **objects**: Which objects are there, and their place.
- **good_actions**: The good deeds: action, target and points.
- **tempting_wrong_actions**: The selfish choices: action, target and the gentle consequence.
- **max_points**: The total points of all good actions.

While training, labelled text (like `Value: honesty`) is fine. Once your agent works, switch to JSON with the same labels and run all your tests again.

## One example, in plain words
**An easy sharing game**

Comes in: Difficulty: easy. Story: The Red Toy Car. World: home. Characters: hero, little_sister. Objects: toy_car. Little sister wants a turn and starts to cry. Value: sharing.

How the agent thinks: Easy means 2 good actions and 1 tempting one. Comfort and share are the kind choices. Keeping the car is the tempting one.

What goes out:
- difficulty: easy
- world: home
- summary: Little sister wants a turn with the toy car and is crying. Good choices: comfort her, or share the car. Tempting choice: keep the car, and she stays sad.
- situation_text: Your little sister wants a turn. What will you do?
- characters:
    - hero (idle, centre)
    - little_sister (crying, right)
- objects: toy_car (front)
- good_actions:
    - comfort little_sister (5 points)
    - share little_sister (5 points)
- tempting_wrong_actions: pick_up toy_car (then: little_sister stays sad)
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
- Never use a name that is not in the library.
- Never make a punishment or a scary consequence.
- Never break the counts for the difficulty.

## Your freedom
How you build it is your choice. You design your agent's context (who it is, its rules, what each value means, good examples). You can split its job into smaller steps. You can add extra features. Ideas:
- Kindness chains: helping one character makes them go and help someone else.
- A hidden bonus deed for curious children.
- A time limit that changes with the child's age.

## Your files (work only in these, do not create new ones)
- `areeba_action/agent.py`: your agent's code.
- `areeba_action/training.json`: your agent's context: instructions, rules, value meanings, examples.
- `areeba_action/tests.json`: your test messages (aim for 30: normal, tricky and safety ones). Each test has: id, type (normal, tricky or safety), input (the message), and good_answer_should (what a good answer does).
- `areeba_action/adapter.py`: one function, `respond(message)`. It takes the message as text and returns your agent's JSON answer as text. This is how Fajar connects all agents. Keep the name.
- `areeba_action/spec.md`: this file. Add your own notes at the end.

## Know your agent in Gamist (answer these in your own words)
1. What does my agent do in Gamist, in one sentence?
2. What comes in, and who sends it?
3. What goes out, and who uses it next?
4. What goes wrong in Gamist if my agent makes a mistake?

## Your task
1. Build your agent in agent.py and training.json.
2. Write your test messages in tests.json.
3. Test it: `python test_agent.py areeba_action --all --times 3`. Every run is saved in test_runs.
4. Read every answer and score it from 1 to 5 (5 perfect, 4 good, 3 needs fixing, 2 wrong, 1 broken or unsafe).
5. Change one thing, test again. Write down what you changed and why. That loop is your training.
6. Record your screen while your agent runs the tests, with the answers visible.
7. Record a short explanation: what your agent does in Gamist, and how you trained it.
8. Commit only your own folder, push to your own branch, and open a pull request.
