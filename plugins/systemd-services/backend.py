"""Systemd Services monitor plugin (read-only, zero external deps)."""

from __future__ import annotations

import shutil
import subprocess
from typing import Any


def _list_systemd_units() -> tuple[bool, list[dict[str, Any]], str | None]:
    systemctl = shutil.which("systemctl")
    if not systemctl:
        return False, [], "systemctl introuvable sur ce système"

    try:
        res = subprocess.run(
            [systemctl, "list-units", "--type=service", "--all", "--no-pager", "--no-legend"],
            capture_output=True,
            text=True,
            timeout=4,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, [], str(e)

    if res.returncode != 0 and not res.stdout.strip():
        return False, [], (res.stderr or "systemctl unavailable").strip()

    units: list[dict[str, Any]] = []
    for raw_line in res.stdout.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        # Remove leading status bullet (●) if present
        if line[0] in ("●", "*"):
            line = line[1:].strip()
        parts = line.split(None, 4)
        if len(parts) < 4:
            continue
        units.append(
            {
                "unit": parts[0],
                "load": parts[1],
                "active": parts[2],
                "sub": parts[3],
                "description": parts[4] if len(parts) > 4 else "",
            }
        )
    return True, units, None


def register(ctx) -> None:
    def collect_counts() -> dict[str, Any]:
        available, units, err = _list_systemd_units()
        if not available:
            return {"available": False, "error": err, "total": 0, "active": 0, "failed": 0}
        active = sum(1 for u in units if u["active"] == "active")
        failed = sum(1 for u in units if u["active"] == "failed")
        return {
            "available": True,
            "total": len(units),
            "active": active,
            "failed": failed,
        }

    ctx.add_collector("counts", collect_counts)

    def handle_units(req):
        state_filter = (req.query.get("state") or ["all"])[0].lower()
        search = (req.query.get("q") or [""])[0].strip().lower()
        available, units, err = _list_systemd_units()
        if not available:
            return {"available": False, "error": err, "units": []}

        if state_filter != "all":
            units = [u for u in units if u["active"].lower() == state_filter]
        if search:
            units = [
                u
                for u in units
                if search in u["unit"].lower() or search in u["description"].lower()
            ]

        return {
            "available": True,
            "total": len(units),
            "units": units[:200],
        }

    ctx.add_route("GET", "/units", handle_units)
