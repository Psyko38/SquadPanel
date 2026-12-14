"""Process Explorer plugin — pure-Linux /proc reader (32-bit & 64-bit safe)."""

from __future__ import annotations

import os
import pwd
from pathlib import Path
from typing import Any


def _read_proc_entry(pid: int) -> dict[str, Any] | None:
    pdir = Path(f"/proc/{pid}")
    try:
        status_text = (pdir / "status").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None

    name = ""
    state = "?"
    rss_kb = 0
    threads = 1
    uid = -1

    for line in status_text.splitlines():
        if line.startswith("Name:"):
            name = line.split(":", 1)[1].strip()
        elif line.startswith("State:"):
            state = line.split(":", 1)[1].strip().split()[0]
        elif line.startswith("VmRSS:"):
            parts = line.split(":", 1)[1].strip().split()
            if parts and parts[0].isdigit():
                rss_kb = int(parts[0])
        elif line.startswith("Threads:"):
            val = line.split(":", 1)[1].strip()
            if val.isdigit():
                threads = int(val)
        elif line.startswith("Uid:"):
            parts = line.split(":", 1)[1].strip().split()
            if parts and parts[0].isdigit():
                uid = int(parts[0])

    try:
        raw_cmd = (pdir / "cmdline").read_bytes()
        cmdline = raw_cmd.replace(b"\x00", b" ").decode("utf-8", errors="replace").strip()
    except OSError:
        cmdline = ""

    user = str(uid) if uid >= 0 else "?"
    if uid >= 0:
        try:
            user = pwd.getpwuid(uid).pw_name
        except KeyError:
            pass

    return {
        "pid": pid,
        "name": name or f"pid-{pid}",
        "user": user,
        "state": state,
        "rss_bytes": rss_kb * 1024,
        "threads": threads,
        "cmdline": cmdline[:220] if cmdline else f"[{name}]",
    }


def _scan_processes() -> list[dict[str, Any]]:
    procs: list[dict[str, Any]] = []
    try:
        entries = os.listdir("/proc")
    except OSError:
        return procs

    for entry in entries:
        if not entry.isdigit():
            continue
        item = _read_proc_entry(int(entry))
        if item:
            procs.append(item)
    return procs


def register(ctx) -> None:
    def collect_summary() -> dict[str, Any]:
        procs = _scan_processes()
        running = sum(1 for p in procs if p["state"] == "R")
        top_mem = sorted(procs, key=lambda p: p["rss_bytes"], reverse=True)[:5]
        return {
            "total": len(procs),
            "running": running,
            "top_mem": [
                {"pid": p["pid"], "name": p["name"], "rss_bytes": p["rss_bytes"], "user": p["user"]}
                for p in top_mem
            ],
        }

    ctx.add_collector("summary", collect_summary)

    def handle_list(req):
        sort_by = (req.query.get("sort") or ["mem"])[0]
        search = (req.query.get("q") or [""])[0].strip().lower()
        try:
            limit = max(5, min(200, int((req.query.get("limit") or ["50"])[0])))
        except ValueError:
            limit = 50

        procs = _scan_processes()
        if search:
            procs = [
                p
                for p in procs
                if search in p["name"].lower()
                or search in p["cmdline"].lower()
                or search in p["user"].lower()
                or search == str(p["pid"])
            ]

        if sort_by == "pid":
            procs.sort(key=lambda p: p["pid"])
        elif sort_by == "name":
            procs.sort(key=lambda p: p["name"].lower())
        elif sort_by == "threads":
            procs.sort(key=lambda p: p["threads"], reverse=True)
        else:
            procs.sort(key=lambda p: p["rss_bytes"], reverse=True)

        return {
            "total": len(procs),
            "sort": sort_by,
            "processes": procs[:limit],
        }

    ctx.add_route("GET", "/list", handle_list)
