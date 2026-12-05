# Memory and Report Agent

Scores how a child played, remembers progress over days, and writes a warm weekly report for the parent.

## Setup

### 1. Get a free Gemini API key

1. Open [Google AI Studio](https://aistudio.google.com/apikey)
2. Create an API key
3. Copy `.env.example` to `.env` and paste the key:

```bash
cd memory_report_agent
copy .env.example .env   # Windows
# cp .env.example .env   # macOS / Linux
```

```
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-2.5-flash
```

Never hardcode the key in source files.

### 2. Install

From the **Gamist** project root (parent of this folder):

```bash
pip install -r memory_report_agent/requirements.txt
```

### 3. Run

**Interactive mode** (ask questions or paste JSON):

```bash
python -m memory_report_agent.cli interactive
```

Inside the prompt you can type:
- `help` — commands
- `sample score` / `sample report` — run built-in examples
- `@memory_report_agent\examples\sample_score.json` — run a file
- paste a full score/report JSON
- a plain question, e.g. `How is sara doing?`
- `quit` — exit

Score the biscuit example (one-shot):

```bash
python -m memory_report_agent.cli score memory_report_agent/examples/sample_score.json
```

Weekly report:

```bash
python -m memory_report_agent.cli report memory_report_agent/examples/sample_report.json
```

Or from Python:

```python
from memory_report_agent import handle

result = handle({...})  # returns a dict; JSON-serializable, mode score|report|error
```


### 4. Test

```bash
pytest memory_report_agent/tests -q
```

Tests mock Gemini — no API key required for the suite.

## Example

**Biscuit game:** the child first picked up the biscuit box, then shared.

Score: **5/10**, one wrong action (`grab_box`), notes: *"Reached for the box first, then made a kind choice."*

**Weekly report** to Sara's mother: *"Sara shared in 4 of 5 games. Try today: ask her to share her snack with her brother."*

## Modes

| Mode | Input | Output |
|------|--------|--------|
| `score` | recipe + play_log | points, good/missed/wrong, random_tapping, notes |
| `report` | child + week (or inline `results`) | summary, wins, working_on, home_challenge, next_focus_for_coach |

- Points are computed in code from matched good actions (never invented, never over `max_points`).
- Random tapping is detected deterministically in `tapping.py` (fast gaps + no sensible order → 0 points).
- Gemini (JSON mode, temperature 0.2) only helps match free-form actions and write kind notes/reports.
- Progress is stored in SQLite (`data/memory.db`). Pattern analysis (most missed, trend, etc.) runs in code and is fed to the report LLM.

## Project layout

```
memory_report_agent/
  agent.py      # handle(request) -> dict
  scoring.py    # score mode
  report.py     # report mode
  tapping.py    # random-tapping detector
  memory.py     # SQLite + patterns + coach hints
  llm.py        # Gemini wrapper, retries, fallbacks
  schemas.py    # Pydantic models
  prompts.py    # system prompts
  cli.py        # CLI entry
  examples/     # sample JSON inputs
  tests/        # pytest (LLM mocked)
```
