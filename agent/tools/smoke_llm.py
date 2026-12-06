from shared.llm import ask_llm, print_token_table, reset_episode_usage

reset_episode_usage()
# Force gemini by exhausting order in env for this process if needed —
# normal chain will try groq first; for smoke, call ask_llm and show table.
text = ask_llm(
    "Return a tiny JSON object only.",
    'Reply with {"ok":true,"agent":"smoke"}',
    agent_name="fajar_coach",
    max_tokens=80,
)
print("TEXT", text[:200])
print_token_table("smoke")
