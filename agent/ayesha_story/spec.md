# Ayesha: Parent Listener and Story agent

**In one line:** Understands what a parent really means, then writes a short, gentle story about it.

## What your agent does in Gamist
Parents do not write perfect messages. They write quickly, with spelling mistakes, and sometimes they are worried or upset. Parents can give advice (mashwara) at any time. This agent first LISTENS: it finds the real worry behind the message and the value that will help (for example honesty, sharing or respect), and adds it to the parent advice list, which the Coach puts at the top. Then, when the Coach asks for a story, it WRITES a short story for children aged 5 to 10. The story is always about another child with the same problem, never about "you", so no child feels embarrassed. If a message is serious, like bullying or a child in danger, the agent does not make a story. It asks a real person to help.

## Where it sits
Gets parent advice. Adds the value to the Coach's advice list (top priority). When the Coach asks, it writes the story and sends it to the game agents (Areeba, Aneeqa or Fatima), who turn it into a game.

## What comes in
The child's name and age, and the parent's message (in English for now).

Example: Child: Omar, age 5. Parent wrote: Omar broke a glass yesterday and said the cat did it.

## What must go out (JSON)
Your agent's final answer must be JSON. These fields must always come. If your own idea needs more, add extra fields, but never remove or rename these:

- **concerns**: The parent's real worry, in plain words.
- **value_tags**: The value or values that will help, from the library.
- **language**: en for now. Other languages come later.
- **needs_human**: true if the message is serious and a real person must help.
- **can_make_game**: false only if no game can be made for this concern.
- **story**: The story: title, value, world, characters, objects, problem, good_path, gentle_wrong_path, moral_in_one_line. null if needs_human is true.

While training, labelled text (like `Value: honesty`) is fine. Once your agent works, switch to JSON with the same labels and run all your tests again.

## One example, in plain words
**A worried mother**

Comes in: Child: Omar, age 5. Parent wrote: Omar broke a glass yesterday and said the cat did it.

How the agent thinks: Omar broke a glass and blamed the cat. The worry is lying out of fear, so the value is honesty. A vase replaces the glass, because broken_vase is in the library.

What goes out:
- concerns: Lies when he breaks something
- value_tags: honesty
- language: en
- needs_human: no
- can_make_game: yes
- story:
    - title: The Broken Vase
    - value: honesty
    - world: home
    - characters: hero, mother, cat
    - objects: ball, broken_vase
    - problem: The hero's ball knocks over a vase. Mother asks what happened. The cat is nearby.
    - good_path: The hero tells mother the truth and says sorry.
    - gentle_wrong_path: The hero says the cat did it. Mother looks worried.
    - moral_in_one_line: Telling the truth is brave, even when it is hard.

## Rules for every agent
- English only for now. Urdu and Arabic come later.
- Use only these 8 values: sharing, honesty, respect, kindness, cleanliness, responsibility, gratitude, patience.
- Use only names from shared/library.json (worlds, characters, objects, actions, moods). Never invent a name.
- Never shame, scare or compare children. A wrong choice gets a gentle result, never a punishment.
- Serious problems (bullying, harm, deep sadness) never become a game. They go to a real person.
- Use only made-up children when testing. Never a real child's name.
- Your Gemini key lives only in the .env file in the Gamist folder. Never in code, chat or WhatsApp. Never push .env.

## What it must never do
- Never write a story about "you" or use the real child's name.
- Never turn bullying, harm or deep sadness into a game.
- Never use names that are not in the library.

## Your freedom
How you build it is your choice. You design your agent's context (who it is, its rules, what each value means, good examples). You can split its job into smaller steps. You can add extra features. Ideas:
- Story length that changes with age.
- Two story options for the Coach to choose from.
- Names and festivals familiar to the family's culture (Eid, visiting grandparents).

## Your files (work only in these, do not create new ones)
- `ayesha_story/agent.py`: your agent's code.
- `ayesha_story/training.json`: your agent's context: instructions, rules, value meanings, examples.
- `ayesha_story/tests.json`: your test messages (aim for 30: normal, tricky and safety ones). Each test has: id, type (normal, tricky or safety), input (the message), and good_answer_should (what a good answer does).
- `ayesha_story/adapter.py`: one function, `respond(message)`. It takes the message as text and returns your agent's JSON answer as text. This is how Fajar connects all agents. Keep the name.
- `ayesha_story/spec.md`: this file. Add your own notes at the end.

## Know your agent in Gamist (answer these in your own words)
1. What does my agent do in Gamist, in one sentence?
2. What comes in, and who sends it?
3. What goes out, and who uses it next?
4. What goes wrong in Gamist if my agent makes a mistake?

## Your task
1. Build your agent in agent.py and training.json.
2. Write your test messages in tests.json.
3. Test it: `python test_agent.py ayesha_story --all --times 3`. Every run is saved in test_runs.
4. Read every answer and score it from 1 to 5 (5 perfect, 4 good, 3 needs fixing, 2 wrong, 1 broken or unsafe).
5. Change one thing, test again. Write down what you changed and why. That loop is your training.
6. Record your screen while your agent runs the tests, with the answers visible.
7. Record a short explanation: what your agent does in Gamist, and how you trained it.
8. Commit only your own folder, push to your own branch, and open a pull request.
