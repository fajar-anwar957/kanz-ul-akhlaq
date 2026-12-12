# Khadija: Memory and Report agent

**In one line:** Scores how a child played, remembers their progress, and writes a warm weekly report for the parent.

## What your agent does in Gamist
After every game, this agent looks at the play log: a list of what the child tapped, and when. It compares that with the game recipe and gives a fair score. It only gives points for good actions the child really did. If the child just tapped everything very fast without thinking, it gives zero points, because tapping is not learning. Over many days, it remembers how the child is doing in each value, and tells the Coach what the child needs next. Once a week, it writes a short, kind report for the parent, in their language, with one small task to try at home. That task links the game to real life.

## Where it sits
Gets the recipe (from Areeba, Aneeqa or Fatima) and the play log (from the game). Sends scores and progress to the Coach, and reports to the parent.

## What comes in
Either: a recipe plus a play log (to score one game). Or: a message starting with REPORT, with a week of results (to write the weekly report).

Example: Recipe: good_actions: share little_brother (+5), give little_brother (+5). Tempting: pick_up biscuit_box. max_points 10. Play log: 3.0s pick_up biscuit_box, 8.5s share little_brother.

## What must go out (JSON)
Your agent's final answer must be JSON. These fields must always come. If your own idea needs more, add extra fields, but never remove or rename these:

- **mode**: score (one game) or report (weekly report).
- **points and max_points**: Score mode: points earned, and the most possible.
- **good_actions_done**: Score mode: good actions the child really did.
- **missed**: Score mode: good actions the child did not do.
- **wrong_actions**: Score mode: tempting actions the child chose.
- **random_tapping**: Score mode: true if the child tapped everything without thinking.
- **notes**: Score mode: one kind sentence a parent can read.
- **summary, wins, working_on, home_challenge, language**: Report mode: the weekly report, with exactly one small task for home.

While training, labelled text (like `Value: honesty`) is fine. Once your agent works, switch to JSON with the same labels and run all your tests again.

## One example, in plain words
**A child who tapped everything**

Comes in: Recipe: same as the biscuit game. Play log: 1.0s pick_up biscuit_box, 1.3s share little_brother, 1.5s give mother, 1.7s pick_up biscuit_box, 1.9s give little_brother.

How the agent thinks: Five taps in under one second each, in no sensible order. That is not thinking, so zero points, and a kind note.

What goes out:
- mode: score
- points: 0
- max_points: 10
- good_actions_done: none
- missed: share:little_brother, give:little_brother
- wrong_actions: pick_up:biscuit_box
- random_tapping: yes
- notes: Tapped very quickly. Next time, taking a moment to choose will help.

For a weekly report (message starts with REPORT), what goes out:
- mode: report
- language: en
- summary: Sara played 5 games this week and shared in 4 of them.
- wins: Shared her snack with her brother in the game, twice.
- working_on: Sharing toys, not only food.
- home_challenge: Ask Sara to choose one toy to share with her brother today.

## Rules for every agent
- English only for now. Urdu and Arabic come later.
- Use only these 8 values: sharing, honesty, respect, kindness, cleanliness, responsibility, gratitude, patience.
- Use only names from shared/library.json (worlds, characters, objects, actions, moods). Never invent a name.
- Never shame, scare or compare children. A wrong choice gets a gentle result, never a punishment.
- Serious problems (bullying, harm, deep sadness) never become a game. They go to a real person.
- Use only made-up children when testing. Never a real child's name.
- Your Gemini key lives only in the .env file in the Gamist folder. Never in code, chat or WhatsApp. Never push .env.

## What it must never do
- Never give more points than max_points.
- Never shame a child or compare children.
- Never give more than one home challenge per report.

## Your freedom
How you build it is your choice. You design your agent's context (who it is, its rules, what each value means, good examples). You can split its job into smaller steps. You can add extra features. Ideas:
- Progress charts for each value over weeks.
- Noticing improvement and celebrating it with the child.
- Reports in Urdu and Arabic, not only English.

## Your files (work only in these, do not create new ones)
- `khadija_memory/agent.py`: your agent's code.
- `khadija_memory/training.json`: your agent's context: instructions, rules, value meanings, examples.
- `khadija_memory/tests.json`: your test messages (aim for 30: normal, tricky and safety ones). Each test has: id, type (normal, tricky or safety), input (the message), and good_answer_should (what a good answer does).
- `khadija_memory/adapter.py`: one function, `respond(message)`. It takes the message as text and returns your agent's JSON answer as text. This is how Fajar connects all agents. Keep the name.
- `khadija_memory/spec.md`: this file. Add your own notes at the end.

## Know your agent in Gamist (answer these in your own words)
1. What does my agent do in Gamist, in one sentence?
2. What comes in, and who sends it?
3. What goes out, and who uses it next?
4. What goes wrong in Gamist if my agent makes a mistake?

## Your task
1. Build your agent in agent.py and training.json.
2. Write your test messages in tests.json.
3. Test it: `python test_agent.py khadija_memory --all --times 3`. Every run is saved in test_runs.
4. Read every answer and score it from 1 to 5 (5 perfect, 4 good, 3 needs fixing, 2 wrong, 1 broken or unsafe).
5. Change one thing, test again. Write down what you changed and why. That loop is your training.
6. Record your screen while your agent runs the tests, with the answers visible.
7. Record a short explanation: what your agent does in Gamist, and how you trained it.
8. Commit only your own folder, push to your own branch, and open a pull request.
