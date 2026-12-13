# Agentic plan

Phase 1 builds on the screen-time fields in `app/src/state/settings.ts` and the tick in `App.tsx`. Count seconds only while the tab is visible and focused, even when the limit is off. Parents pick off, 20, 30, 45, 60, or 90 minutes. A cream rest screen with Zuzu blocks the app; the parent PIN adds 15 minutes or unlocks the day. Every 20 minutes, a 30-second stretch card offers Done or Later. `POST /kids/screen-time` stores the minutes on today's day record and the Coach writes a plain-English line.

Phase 2 adds a `memory` object on each child in `agent/kids/store.py`: likes, what worked, and what did not. Mission done, swap, and past skips, plus finished stories and games, update it. The Planner prefers methods that worked and the Storyteller puts favourite characters into the story prompt. Both write a Memory or Planner log line when they use it.

Phase 3 adds `agent/kids/context.py`. Before `plan_day`, the Planner calls date, Islamic-moment, prayer, and Open-Meteo weather tools, each with a 3-second timeout and a safe fallback. The app sends Hijri date, city coordinates, and adhan prayer times on `GET /kids/today`. Friday, Ramadan, Eid eves, rain, and heat change which missions are chosen. New missions go in both mission banks.

Phase 4 counts skips and swaps per value over 7 days inside the Planner. Three misses start a ladder: story, then an easier mission, then a family mission. A run of finished missions prefers slightly harder ones. The reason is logged.

Phase 5 replaces `maybe_photo_check` with a Gemini vision call from `agent/shared/llm.py`. The model returns yes, unclear, or no, and only talks about the task. The photo bytes are dropped immediately. No key or any error accepts the mission and marks it for a parent. `Missions.tsx` shows Zuzu's line.

Phase 6 adds `agent/kids/guardian.py`. Rules run first (blocklist, length, links, personal data, unverified hadith), then the small model. Unsafe text is swapped for ready-made lines. Stories, mission titles, coach lines, WhatsApp, and PDF text all pass through it.

Phase 7 adds `GET /kids/report.pdf` with reportlab: cream page, navy type, value bars, missions, stories, prayer streak, screen time, highlights, a coach tip, one verified hadith, and the Kanz AI footer. The parent screen can download it or share it.

Phase 8 adds `agent/channels/whatsapp.py`. Missing settings or `WHATSAPP_DRY_RUN=1` write JSON into `agent/output/whatsapp_outbox/` and never call Meta. A scheduler sends Sunday's PDF and a 6 pm nudge in the child's time zone. The webhook stores parent notes, and report, stop, and start commands. The Guardian checks outgoing text.

Phase 9 colours Guardian, Tools, Memory, and WhatsApp on the thinking screen and adds a one-agent filter. The screen also pulls the agent log.

Phase 10 fills missing `t()` keys, docks Zuzu in the nav so it does not cover Quests, Stories, or Prayers, and fixes the known TypeScript and pytest failures.

Phase 11 adds pytest coverage for the new agent behaviour and `docs/AGENTIC_FEATURES.md`.
