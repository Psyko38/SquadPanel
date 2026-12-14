"""System Logs plugin — reads journalctl with fallback to /var/log/syslog or /var/log/messages."""

from __future__ import annotations

import re
import shutil
import subprocess
from collections import deque
from pathlib import Path
from typing import Any

SAFE_UNIT_RE = re.compile(r"^[a-zA-Z0-9_.@-]{1,96}$")
ALLOWED_PRIORITIES = {"emerg", "alert", "crit", "err", "warning", "notice", "info", "debug"}


def _tail_file(path: Path, lines: int) -> list[str]:
    with path.open("r", encoding="utf-8", errors="replace") as f:
        return [line.rstrip("\n") for line in deque(f, maxlen=lines)]


def _read_logs(lines: int, unit: str = "", priority: str = "") -> dict[str, Any]:
    journalctl = shutil.which("journalctl")
    if journalctl:
        cmd = [journalctl, "-n", str(lines), "--no-pager", "-o", "short-iso"]
        if unit:
            cmd.extend(["-u", unit])
        if priority:
            cmd.extend(["-p", priority])
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=4, check=False)
            if res.returncode == 0:
                out_lines = [ln for ln in res.stdout.splitlines() if ln.strip()]
                return {"source": "journalctl", "lines": out_lines, "error": None}
            err_msg = (res.stderr or res.stdout).strip()
        except (OSError, subprocess.TimeoutExpired) as e:
            err_msg = str(e)
    else:
        err_msg = "journalctl absent"

    # Fallback to classic log files if readable
    for candidate in (Path("/var/log/syslog"), Path("/var/log/messages")):
        if candidate.is_file():
            try:
                return {"source": str(candidate), "lines": _tail_file(candidate, lines), "error": None}
            except OSError:
                continue

    return {
        "source": "unavailable",
        "lines": [],
        "error": f"Impossible de lire les logs ({err_msg}). Ajoutez l'utilisateur au groupe 'systemd-journal' ou 'adm'.",
    }


def register(ctx) -> None:
    def handle_tail(req):
        try:
            lines = max(10, min(300, int((req.query.get("lines") or ["80"])[0])))
        except ValueError:
            lines = 80

        unit = (req.query.get("unit") or [""])[0].strip()
        if unit and not SAFE_UNIT_RE.match(unit):
            return 400, {"error": "Nom d'unité systemd invalide"}

        priority = (req.query.get("priority") or [""])[0].strip().lower()
        if priority and priority not in ALLOWED_PRIORITIES:
            return 400, {"error": "Priorité invalide"}

        return _read_logs(lines=lines, unit=unit, priority=priority)

    ctx.add_route("GET", "/tail", handle_tail)
