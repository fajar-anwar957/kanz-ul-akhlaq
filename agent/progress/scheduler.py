"""Generate reports on a daily schedule.

Uses APScheduler when it is installed. Otherwise a small background thread
runs the same job at 20:00 server time. Set PROGRESS_SCHEDULER=0 to turn it off.
"""

from __future__ import annotations

import os
import threading
from datetime import date, datetime, timedelta

from progress.db import list_all_children
from progress.reports import generate_report, latest_report, report_exists

_started = False
_lock = threading.Lock()
_scheduler = None


def _due(kind: str, child_id: str, today: date) -> bool:
    """Daily is due once per day. Weekly every 7 days. Monthly every 30 days."""
    if report_exists(child_id, kind, today.isoformat()):
        return False
    if kind == "daily":
        return True
    previous = latest_report(child_id, kind)
    if previous is None:
        return True
    try:
        last_end = date.fromisoformat(str(previous["period_end"]))
    except ValueError:
        return True
    gap = 7 if kind == "weekly" else 30
    return today >= last_end + timedelta(days=gap)


def run_due_reports(today: date | None = None) -> dict[str, int]:
    """Write any reports that are due. Safe to call by hand or from the scheduler."""
    today = today or date.today()
    made = {"daily": 0, "weekly": 0, "monthly": 0}
    for child in list_all_children():
        child_id = str(child["id"])
        for kind in ("daily", "weekly", "monthly"):
            if not _due(kind, child_id, today):
                continue
            try:
                generate_report(child_id, kind, end=today, use_llm=True)
                made[kind] += 1
            except Exception as exc:
                print(f"[progress] {kind} report skipped for {child_id}: {exc}")
    return made


def _thread_loop() -> None:
    while True:
        now = datetime.now()
        target = now.replace(hour=20, minute=0, second=0, microsecond=0)
        if target <= now:
            target += timedelta(days=1)
        threading.Event().wait((target - now).total_seconds())
        try:
            run_due_reports()
        except Exception as exc:
            print(f"[progress] scheduled reports failed: {exc}")


def start_scheduler() -> None:
    """Start the daily job once. Does nothing when PROGRESS_SCHEDULER=0."""
    global _started, _scheduler
    flag = os.getenv("PROGRESS_SCHEDULER", "1").strip().lower()
    if flag in ("0", "false", "no", "off"):
        print("[progress] scheduler off (PROGRESS_SCHEDULER=0)")
        return
    with _lock:
        if _started:
            return
        _started = True
    try:
        from apscheduler.schedulers.background import BackgroundScheduler

        _scheduler = BackgroundScheduler()
        _scheduler.add_job(run_due_reports, "cron", hour=20, minute=0, id="progress_reports")
        _scheduler.start()
        print("[progress] APScheduler will write reports at 20:00")
    except Exception as exc:
        print(f"[progress] APScheduler unavailable ({exc}); using a daily thread")
        threading.Thread(target=_thread_loop, name="progress-reports", daemon=True).start()
