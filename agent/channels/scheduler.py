"""Sunday report and evening nudge, in the child's city time zone."""

from __future__ import annotations

import os
import threading

_started = False
_lock = threading.Lock()


def start_scheduler() -> None:
    """Start once. Set WHATSAPP_SCHEDULER=0 to keep tests quiet."""
    global _started
    flag = (os.getenv("WHATSAPP_SCHEDULER") or "1").strip().lower()
    if flag in {"0", "false", "no", "off"}:
        return
    with _lock:
        if _started:
            return
        _started = True
    try:
        from apscheduler.schedulers.background import BackgroundScheduler

        from channels.notify import nudge_and_weekly

        scheduler = BackgroundScheduler()
        scheduler.add_job(nudge_and_weekly, "interval", minutes=1, id="parent_channel_loop")
        scheduler.start()
        print("[channels] APScheduler checks the Sunday report and the 6 pm nudge")
    except Exception as exc:
        print(f"[whatsapp] scheduler not started: {exc}")
