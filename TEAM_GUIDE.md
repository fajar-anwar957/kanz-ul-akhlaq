# Team Guide: Who Builds What, and Why It Matters

## The product in one paragraph

Parents tell the app about a habit they want to improve in their child, for example "my son is rude" or "she never shares". A team of AI agents then works on its own: it understands the concern, writes a short story, turns that story into a 3D game where the child does good deeds, watches how the child plays, and reports progress back to the parent. Every day the system learns more about the child and adapts the next game.

The judges are looking for agents that think and act on their own. That is exactly what this team is building.

## How the agents work together

1. A parent writes a message: "Omar lies when he breaks something."
2. **Ayesha's agent** understands the message (value: honesty, age 5).
3. **Fajar's Coach agent** checks the child's history with **Khadija's agent**, then decides the value, the type of game and the difficulty for today.
4. **Ayesha's agent** writes a short, gentle story about that value.
5. One of three activity agents turns the story into a game recipe:
   - **Areeba's agent** (Action Challenge)
   - **Aneeqa's agent** (Spot the Problem)
   - **Fatima's agent** (Quest)
6. **Fajar's game engine** reads the recipe and shows the 3D game. The child plays.
7. **Khadija's agent** scores what the child did and updates the child's progress.
8. **Khadija's agent** writes the weekly report for the parent, with one small home challenge.
9. The next day, the Coach uses everything it has learned and the loop starts again.

No agent works alone. Each agent's output is the next agent's input. If one agent is weak, the whole game is weak. If every agent is strong, the system feels like magic.

---

## Fajar: Coach agent (the brain)

**What it is:** the agent that makes all the big decisions.

**What it does:** for each child, it decides which value to work on, which type of game to give, and how hard it should be. Then it calls the other agents, in the right order, to make it happen. It explains every decision in one sentence, for example: "Chose sharing because Sara grabbed toys in 3 of her last 4 games."

**How it helps the team:** it connects every other agent into one system. Without the Coach, there are only separate tools. With it, there is a real AI agent that thinks, acts and learns.

Fajar also builds the game engine (which turns recipes into 3D scenes), writes spec.md, and merges everyone's work.

---

## Ayesha: Parent Listener and Story agent

**What it is:** the agent that turns a parent's words into a story.

**What it does:** it has two jobs.

1. **Listen:** it reads parent messages in English, Urdu, Roman Urdu or Arabic, and works out the real concern and the value behind it. "He is always on the tablet and ignores us" becomes respect and listening. If a message is serious (bullying, deep sadness, safety), it marks it as needing a human and does not turn it into a game.
2. **Tell:** it writes a short, warm story for that value, with characters and places familiar to children in the UAE and Pakistan. The child's real problem is told gently, about "a girl who", never "you".

**How it helps the team:** every game starts with Ayesha's story. Three activity agents depend on her output, so clear, well-structured stories make every game better.

---

## Areeba: Action Challenge agent

**What it is:** the agent that creates "do a good deed" games.

**What it does:** it turns a story into a 3D scene where the child acts with their own hands: picks up litter, comforts a crying friend, shares a biscuit. It decides how many good actions and tempting wrong actions to include, based on difficulty. Wrong choices lead to a gentle consequence, never a punishment.

**How it helps the team:** this is the heart of the app. Children learn values by doing, not by reading or answering quizzes. Kindness chains (helping one character makes them help someone else) show the child that kindness spreads.

---

## Aneeqa: Spot the Problem agent

**What it is:** the agent that creates "find what is wrong and fix it" games.

**What it does:** it builds a scene with hidden problems: a tap left running, litter on the grass, a child sitting alone. The child explores, finds each problem and fixes it. After each fix, one short line explains why it matters. It also adds red herrings, such as a child reading alone who is actually happy, so children learn not to judge too quickly.

**How it helps the team:** it teaches children to notice the world around them. Noticing comes before helping. It also gives variety, so children do not get bored of one game type.

---

## Fatima: Quest agent

**What it is:** the agent that creates short missions of 3 to 5 steps.

**What it does:** it builds a quest where being kind takes some effort, such as finding a lost purse and returning it. Each quest has one choice point where the easy path is the unkind one. Choices carry forward: an unkind choice makes a later step harder. There is always a chance to say sorry and fix it.

**How it helps the team:** it teaches that actions have consequences, and that mistakes can be repaired. This makes the app feel like a real adventure, not a lesson.

---

## Khadija: Memory, Observer and Parent Report agent

**What it is:** the agent that remembers everything and tells the parent how the child is doing.

**What it does:** it has three jobs.

1. **Score:** after every game, it checks what the child actually did, and tells real learning apart from random tapping.
2. **Remember:** it keeps each child's progress for every value, and finds patterns over days, for example "helps strangers but not his own siblings". It recommends the next focus and difficulty to the Coach.
3. **Report:** each week, it writes a warm, simple report for the parent in their language, with one small home challenge that links the game to real life, for example "Ask Sara to share her snack with her brother today."

**How it helps the team:** without memory, the app cannot learn or adapt, and it is not truly agentic. The parent report is also the proof of impact the judges will look for.

---

## Rules for building your agent

1. **Build agent.py yourself, step by step, and write your handbook in training.json.** Keep the function names in agent.py. Do not change adapter.py. No extra files.
2. **Your API key goes only in your .env file,** never inside agent.py. Gemini or Groq, pick one.
3. **Follow spec.md exactly** for your function name, inputs and outputs.
4. **Use only items from library.json.**
5. **Test with the files in shared/tests and your own tests.json.** Made-up children only, never real names.
6. **When asking the code editor's AI for help,** ask for one small thing at a time, start a new chat for each task, and always add: "Do not create or change any files outside my folder."
7. **Push only to your own branch,** then open a pull request for Fajar to review.
