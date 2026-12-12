#!/usr/bin/env bash
# Kanz AI: start the agent, the story player and the kids app with one command (Mac and Linux).
# Usage: ./start.sh      Stop everything: press Ctrl+C in this window.
cd "$(dirname "$0")"
ROOT="$(pwd)"

AGENT_URL="http://localhost:8000/health"
GAME_URL="http://localhost:5173"
KIDS_URL="http://localhost:5180"
PIDS=()

up() { curl -s -m 2 "$1" >/dev/null 2>&1; }

stop_all() {
  echo
  echo "Stopping Kanz AI ..."
  for pid in "${PIDS[@]}"; do kill "$pid" 2>/dev/null; done
  wait 2>/dev/null
  exit 0
}
trap stop_all INT TERM

# First run on this computer: install everything.
[ -d node_modules ] || { echo "Installing game packages, first time only ..."; npm install; }
[ -d app/node_modules ] || { echo "Installing kids app packages, first time only ..."; (cd app && npm install); }
if [ ! -d agent/.venv ]; then
  echo "Setting up the agent, first time only ..."
  PYBIN="$(command -v python3.12 || command -v python3)"
  "$PYBIN" -m venv agent/.venv
  agent/.venv/bin/pip install -q -r agent/requirements.txt
fi

# Agent (the brain)
if up "$AGENT_URL"; then
  echo "Agent already running."
else
  echo "Starting agent ..."
  (cd agent && exec .venv/bin/python api.py) > /tmp/kanz-agent.log 2>&1 &
  PIDS+=($!)
fi

# Story player (old 3D game, runs in the background)
if up "$GAME_URL"; then
  echo "Story player already running."
else
  echo "Starting story player ..."
  npm run dev > /tmp/kanz-game.log 2>&1 &
  PIDS+=($!)
fi

# Kids app (the main app)
if up "$KIDS_URL"; then
  echo "Kids app already running."
else
  echo "Starting kids app ..."
  (cd app && exec npm run dev) > /tmp/kanz-kids.log 2>&1 &
  PIDS+=($!)
fi

echo "Waiting for the agent ..."
for i in $(seq 1 60); do up "$AGENT_URL" && break; sleep 1; done
up "$AGENT_URL" && echo "Agent is ready." || echo "WARNING: agent not ready. See /tmp/kanz-agent.log"

for i in $(seq 1 30); do up "$KIDS_URL" && break; sleep 1; done

# Open only the kids app, in Chrome if it is installed.
if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "$KIDS_URL"
elif command -v open >/dev/null; then
  open "$KIDS_URL"
fi

echo
echo "Kanz AI (open this):  $KIDS_URL"
echo "Agent:                $AGENT_URL"
echo "Story player:         $GAME_URL"
echo "Logs: /tmp/kanz-agent.log  /tmp/kanz-game.log  /tmp/kanz-kids.log"
echo "Press Ctrl+C here to stop everything."
wait
