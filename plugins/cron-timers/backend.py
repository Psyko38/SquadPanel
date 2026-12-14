"""Cron & Systemd Timers inspector plugin (read-only)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any


def _parse_cron_file(path: Path) -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return jobs

    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#") or "=" in line.split()[0]:
            continue
        if line.startswith("@"):
            parts = line.split(None, 2)
            if len(parts) >= 3:
                jobs.append(
                    {
                        "source": str(path),
                        "schedule": parts[0],
                        "user": parts[1],
                        "command": parts[2],
                    }
                )
        else:
            parts = line.split(None, 6)
            if len(parts) >= 7:
                jobs.append(
                    {
                        "source": str(path),
                        "schedule": " ".join(parts[:5]),
                        "user": parts[5],
                        "command": parts[6],
                    }
                )
    return jobs


def _read_crons() -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    etc_crontab = Path("/etc/crontab")
    if etc_crontab.is_file():
        jobs.extend(_parse_cron_file(etc_crontab))

    cron_d = Path("/etc/cron.d")
    if cron_d.is_dir():
        for entry in sorted(cron_d.iterdir()):
            if entry.is_file() and not entry.name.startswith("."):
                jobs.extend(_parse_cron_file(entry))
    return jobs[:100]


def _read_timers() -> list[dict[str, Any]]:
    systemctl = shutil.which("systemctl")
    if not systemctl:
        return []
    try:
        res = subprocess.run(
            [systemctl, "list-timers", "--all", "--no-pager", "--no-legend"],
            capture_output=True,
            text=True,
            timeout=4,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return []

    timers: list[dict[str, Any]] = []
    for raw in res.stdout.splitlines():
        line = raw.strip()
        if not line:
            continue
        # Extract unit ending with .timer and activates
        tokens = line.split()
        timer_idx = next((i for i, t in enumerate(tokens) if t.endswith(".timer")), -1)
        if timer_idx == -1:
            continue
        unit = tokens[timer_idx]
        activates = tokens[timer_idx + 1] if timer_idx + 1 < len(tokens) else ""
        timing = " ".join(tokens[:timer_idx])
        timers.append({"unit": unit, "activates": activates, "timing": timing})
    return timers[:100]


def register(ctx) -> None:
    def handle_list(_req):
        return {
            "crons": _read_crons(),
            "timers": _read_timers(),
        }

    ctx.add_route("GET", "/list", handle_list)
