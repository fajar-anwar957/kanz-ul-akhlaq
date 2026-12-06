import os

os.environ["LLM_PROVIDER_ORDER"] = "gemini"

from shared.llm import ask_llm, print_token_table, reset_episode_usage

candidates = [
    "gemini-flash-latest",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-3-flash-preview",
    "gemma-4-31b-it",
]

for model in candidates:
    os.environ["GEMINI_MODEL"] = model
    # reload resolve - cfg reads env each call
    reset_episode_usage()
    try:
        text = ask_llm(
            "Return a tiny JSON object only.",
            'Reply with {"ok":true,"via":"gemini"}',
            agent_name="fajar_coach",
            max_tokens=80,
        )
        print("OK", model, text[:120])
        print_token_table(model)
        break
    except Exception as e:
        print("FAIL", model, str(e)[:160])
