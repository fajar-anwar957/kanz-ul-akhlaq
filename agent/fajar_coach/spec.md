# Fajar: Coach agent (the boss)

**In one line:** Decides what each child needs today, and which agents should work, in which order.

## What your agent does in Gamist
Think of a football coach. The coach does not play every position, but decides who plays, when, and why. The Coach agent does the same for our app. Every day it looks at one child's profile: their age, the values to work on, and how they did in their last games. It also checks the parent advice list. If a parent gave advice, that goes to the top. Then it decides: which value to practise today (for example sharing), which kind of game (Action Challenge, Spot the Problem, or Quest), and whether the game should be easier or harder. Then it calls the other agents in the right order. It also explains every decision in one simple sentence, so a parent can understand why.

Fajar also builds the game engine, writes the shared files, and merges everyone's work.

## Where it sits
Gets the child's profile, Khadija's progress notes, and the parent advice list from Ayesha's agent. Sends its plan to Ayesha's agent (story first) and then to one game agent (Areeba, Aneeqa or Fatima). Decides when Khadija's agent should send a report to the parent.

## What comes in
A short text about one child: the profile, the last results, the parent advice list (it may be empty), and the event: new_day (time for a new game) or game_finished (the child just played).

Example: Child c001, Sara, age 7. Values to work on: sharing. Last games: action sharing 3/10, action sharing 5/10, spot sharing 6/10. Parent advice: none. Event: new_day.

## What must go out (JSON)
Your agent's final answer must be JSON. These fields must always come. If your own idea needs more, add extra fields, but never remove or rename these:

- **child_id**: Which child this plan is for.
- **value_focus**: The one value to practise today, from the library values.
- **activity_type**: The game type: action, spot or quest.
- **difficulty**: easy, medium or hard.
- **agents_to_call**: The agents to call, in order. Always the story agent first, then one game agent.
- **used_parent_advice**: true if today's plan comes from the parent's advice.
- **tell_parent**: true or false. Should the parent get an update now?
- **reason**: One short sentence explaining the decision, for the parent.

While training, labelled text (like `Value: honesty`) is fine. Once your agent works, switch to JSON with the same labels and run all your tests again.

## One example, in plain words
**Parent advice goes to the top**

Comes in: Child c003, Hana, age 9. Goals: respect elders, stop leaving rubbish. Last games: quest respect 4/10, quest respect 3/10, spot cleanliness 9/10. Parent advice: respect (she was rude to her grandmother today). Event: new_day.

How the agent thinks: The parent gave advice about respect, so it goes to the top. Two weak quest scores mean: make it easier, and do not give a quest again. The parent wrote, so reply.

What goes out:
- child_id: c003
- value_focus: respect
- activity_type: action
- difficulty: easy
- agents_to_call: story, action
- used_parent_advice: yes
- tell_parent: yes
- reason: Hana found the last two respect quests hard, so today is an easier respect game, as you asked.

## Rules for every agent
- English only for now. Urdu and Arabic come later.
- Use only these 8 values: sharing, honesty, respect, kindness, cleanliness, responsibility, gratitude, patience.
- Use only names from shared/library.json (worlds, characters, objects, actions, moods). Never invent a name.
- Never shame, scare or compare children. A wrong choice gets a gentle result, never a punishment.
- Serious problems (bullying, harm, deep sadness) never become a game. They go to a real person.
- Use only made-up children when testing. Never a real child's name.
- Your Gemini key lives only in the .env file in the Gamist folder. Never in code, chat or WhatsApp. Never push .env.

## What it must never do
- Never pick a value that is not in the library.
- Never call a game agent before the story agent.
- Never shame the child in the reason.

## Your freedom
How you build it is your choice. You design your agent's context (who it is, its rules, what each value means, good examples). You can split its job into smaller steps. You can add extra features. Ideas:
- Weekly plan: plan the next 5 days, not only today.
- Mood check: if the child stopped early twice, choose a shorter, easier game.
- Balance: make sure no value is forgotten for more than 2 weeks.

## Your files (work only in these, do not create new ones)
- `fajar_coach/agent.py`: your agent's code.
- `fajar_coach/training.json`: your agent's context: instructions, rules, value meanings, examples.
- `fajar_coach/tests.json`: your test messages (aim for 30: normal, tricky and safety ones). Each test has: id, type (normal, tricky or safety), input (the message), and good_answer_should (what a good answer does).
- `fajar_coach/adapter.py`: one function, `respond(message)`. It takes the message as text and returns your agent's JSON answer as text. This is how Fajar connects all agents. Keep the name.
- `fajar_coach/spec.md`: this file. Add your own notes at the end.

## Know your agent in Gamist (answer these in your own words)
1. What does my agent do in Gamist, in one sentence?
2. What comes in, and who sends it?
3. What goes out, and who uses it next?
4. What goes wrong in Gamist if my agent makes a mistake?

## Your task
1. Build your agent in agent.py and training.json.
2. Write your test messages in tests.json.
3. Test it: `python test_agent.py fajar_coach --all --times 3`. Every run is saved in test_runs.
4. Read every answer and score it from 1 to 5 (5 perfect, 4 good, 3 needs fixing, 2 wrong, 1 broken or unsafe).
5. Change one thing, test again. Write down what you changed and why. That loop is your training.
6. Record your screen while your agent runs the tests, with the answers visible.
7. Record a short explanation: what your agent does in Gamist, and how you trained it.
8. Commit only your own folder, push to your own branch, and open a pull request.
