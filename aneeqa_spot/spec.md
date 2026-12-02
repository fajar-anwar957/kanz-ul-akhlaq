# Aneeqa: Spot the Problem agent

**In one line:** Hides problems in a scene for the child to find and fix.

## What your agent does in Gamist
Some kindness starts with noticing. In a Spot the Problem game, the child walks around a 3D scene and looks for things that are not right: a tap left running, litter on the grass, or a child sitting alone and looking sad. When the child finds a problem, they fix it, and one short line explains why it matters. The agent also adds a red herring: something that LOOKS wrong but is actually fine, like a boy reading happily on his own. This teaches children not to judge people too quickly. If the child is stuck, the game gives a hint.

## Where it sits
Gets a story (from Ayesha's agent) and a difficulty (from the Coach). Sends the recipe to the game engine. Khadija's agent uses it to score.

## What comes in
A difficulty and a story: world, characters, objects and the value.

Example: Difficulty: medium. Story: The Messy Park. World: park. Characters: hero, friend_boy, new_student. Objects: litter, bin, tap, bench, book. Value: kindness and cleanliness.

## What must go out (JSON)
Your agent's final answer must be JSON. These fields must always come. If your own idea needs more, add extra fields, but never remove or rename these:

- **difficulty**: easy, medium or hard.
- **world**: Where the game happens.
- **summary**: 2 or 3 plain sentences. Read this first.
- **situation_text**: One short line for the child.
- **characters**: Who is there: mood and place.
- **objects**: What is there, and its place.
- **problems**: Each hidden problem: target, what_is_wrong, fix_action, hint_text, why_line, points.
- **red_herrings**: Things that look wrong but are fine: target, looks_like, truth.
- **hint_after_seconds**: When to show a hint, for example 30.
- **max_points**: Total points of all problems.

While training, labelled text (like `Value: honesty`) is fine. Once your agent works, switch to JSON with the same labels and run all your tests again.

## One example, in plain words
**A medium park scene**

Comes in: Difficulty: medium. Story: The Messy Park. World: park. Characters: hero, friend_boy, new_student. Objects: litter, bin, tap, bench, book. Value: kindness and cleanliness.

How the agent thinks: Medium means 3 problems. One is social (the new student alone). The boy reading is the red herring.

What goes out:
- difficulty: medium
- world: park
- summary: The park has three problems: litter on the grass, a running tap, and a new student sitting alone. A boy reading on the bench looks lonely but is happy.
- situation_text: Something is not right in the park. Can you find it?
- characters:
    - hero (idle, centre)
    - new_student (sad, left)
    - friend_boy (happy, back)
- objects:
    - litter (front)
    - bin (right)
    - tap (right)
    - bench (back)
    - book (back)
- problems:
    - litter: A wrapper on the grass. Fix: clean. Hint: Look at the grass. Why: A clean park is a gift for everyone. (3 points)
    - tap: Water is running and nobody is using it. Fix: turn_off. Hint: Can you hear water? Why: Water is precious. (3 points)
    - new_student: Sitting alone and looking sad. Fix: invite_to_play. Hint: Is everyone having fun? Why: One kind invitation can change a whole day. (4 points)
- red_herrings: friend_boy looks like: Sitting alone on the bench. Truth: He is happily reading his book and does not need help.
- hint_after_seconds: 30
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
- Never forget the social problem.
- Never make a red herring that is mean about a person.
- Never use names that are not in the library.

## Your freedom
How you build it is your choice. You design your agent's context (who it is, its rules, what each value means, good examples). You can split its job into smaller steps. You can add extra features. Ideas:
- Hints that get clearer the longer the child is stuck.
- A bonus problem only the most careful children find.
- A short "why it matters" voice line for younger children.

## Your files (work only in these, do not create new ones)
- `aneeqa_spot/agent.py`: your agent's code.
- `aneeqa_spot/training.json`: your agent's context: instructions, rules, value meanings, examples.
- `aneeqa_spot/tests.json`: your test messages (aim for 30: normal, tricky and safety ones). Each test has: id, type (normal, tricky or safety), input (the message), and good_answer_should (what a good answer does).
- `aneeqa_spot/adapter.py`: one function, `respond(message)`. It takes the message as text and returns your agent's JSON answer as text. This is how Fajar connects all agents. Keep the name.
- `aneeqa_spot/spec.md`: this file. Add your own notes at the end.

## Know your agent in Gamist (answer these in your own words)
1. What does my agent do in Gamist, in one sentence?
2. What comes in, and who sends it?
3. What goes out, and who uses it next?
4. What goes wrong in Gamist if my agent makes a mistake?

## Your task
1. Build your agent in agent.py and training.json.
2. Write your test messages in tests.json.
3. Test it: `python test_agent.py aneeqa_spot --all --times 3`. Every run is saved in test_runs.
4. Read every answer and score it from 1 to 5 (5 perfect, 4 good, 3 needs fixing, 2 wrong, 1 broken or unsafe).
5. Change one thing, test again. Write down what you changed and why. That loop is your training.
6. Record your screen while your agent runs the tests, with the answers visible.
7. Record a short explanation: what your agent does in Gamist, and how you trained it.
8. Commit only your own folder, push to your own branch, and open a pull request.
