"""Linux system package updates plugin (apt / dnf / pacman / apk — pure stdlib)."""

from __future__ import annotations

import re
import shutil
import subprocess
import threading
import time
from typing import Any


def _detect_manager() -> str:
    for mgr in ("apt", "dnf", "pacman", "apk"):
        if shutil.which(mgr):
            return mgr
    return "unknown"


def _scan_packages(mgr: str) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    error = ""
    try:
        if mgr == "apt":
            proc = subprocess.run(
                ["apt", "list", "--upgradable"],
                capture_output=True,
                text=True,
                timeout=12,
                env={"LC_ALL": "C", "PATH": "/usr/sbin:/usr/bin:/sbin:/bin"},
            )
            for ln in proc.stdout.splitlines():
                if "/" not in ln or ln.startswith("Listing"):
                    continue
                # Example: openssl/noble-security 3.0.13-0ubuntu3.4 amd64 [upgradable from: 3.0.13-0ubuntu3.3]
                m = re.match(r"^([^/\s]+)/([^\s]+)\s+([^\s]+)\s+[^\s]+(?:\s+\[upgradable from:\s+([^\]]+)\])?", ln)
                if not m:
                    continue
                pkg, repo, new_ver, cur_ver = m.group(1), m.group(2), m.group(3), m.group(4) or "—"
                is_sec = "security" in repo.lower()
                items.append(
                    {
                        "name": pkg,
                        "current": cur_ver,
                        "available": new_ver,
                        "repo": repo,
                        "kind": "security" if is_sec else "standard",
                    }
                )
        elif mgr == "dnf":
            proc = subprocess.run(["dnf", "check-update", "-q"], capture_output=True, text=True, timeout=15)
            for ln in proc.stdout.splitlines():
                cols = ln.split()
                if len(cols) >= 3 and "." in cols[0]:
                    items.append({"name": cols[0], "current": "—", "available": cols[1], "repo": cols[2], "kind": "standard"})
        elif mgr == "pacman":
            cmd = ["checkupdates"] if shutil.which("checkupdates") else ["pacman", "-Qu"]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=12)
            for ln in proc.stdout.splitlines():
                cols = ln.split()
                if len(cols) >= 4 and cols[2] == "->":
                    items.append({"name": cols[0], "current": cols[1], "available": cols[3], "repo": "pacman", "kind": "standard"})
        elif mgr == "apk":
            proc = subprocess.run(["apk", "version", "-l", "<"], capture_output=True, text=True, timeout=12)
            for ln in proc.stdout.splitlines()[1:]:
                cols = ln.split()
                if len(cols) >= 3:
                    items.append({"name": cols[0], "current": cols[0], "available": cols[2], "repo": "apk", "kind": "standard"})
    except (OSError, subprocess.TimeoutExpired) as exc:
        error = str(exc)

    sec_count = sum(1 for it in items if it.get("kind") == "security")
    return {
        "manager": mgr,
        "count": len(items),
        "security_count": sec_count,
        "items": items[:400],
        "error": error,
        "checked_at": int(time.time()),
    }


def register(ctx):
    lock = threading.Lock()
    cache: dict[str, Any] = {"data": None, "ts": 0.0}
    mgr = _detect_manager()

    def get_cached(force: bool = False) -> dict[str, Any]:
        ttl = max(30, int(ctx.get_config().get("cache_ttl_sec") or 180))
        now = time.time()
        with lock:
            if not force and cache["data"] is not None and (now - cache["ts"]) < ttl:
                return cache["data"]
        data = _scan_packages(mgr)
        with lock:
            cache["data"] = data
            cache["ts"] = time.time()
        return data

    def summary_collector():
        # Never block /api/metrics: return cached summary or quick lightweight placeholder
        with lock:
            if cache["data"] is not None:
                d = cache["data"]
                return {"manager": d["manager"], "count": d["count"], "security_count": d["security_count"]}
        return {"manager": mgr, "count": 0, "security_count": 0, "pending_scan": True}

    ctx.add_collector("summary", summary_collector)

    def list_updates(req):
        force = req.param("refresh") in ("1", "true")
        q = req.param("q").lower()
        kind = req.param("kind").lower()
        data = get_cached(force=force)
        items = data["items"]
        if q:
            items = [it for it in items if q in it["name"].lower() or q in it["repo"].lower()]
        if kind in ("security", "standard"):
            items = [it for it in items if it["kind"] == kind]
        return {**data, "items": items, "total": data["count"]}

    def run_upgrade(req):
        if not ctx.get_config().get("allow_upgrade", False):
            return (
                403,
                {
                    "error": "Mises à jour désactivées par sécurité. Activez 'allow_upgrade' dans Plugins → Configurer."
                },
            )
        cmd_map = {
            "apt": ["apt-get", "upgrade", "-y"],
            "dnf": ["dnf", "upgrade", "-y"],
            "pacman": ["pacman", "-Syu", "--noconfirm"],
            "apk": ["apk", "upgrade"],
        }
        cmd = cmd_map.get(mgr)
        if not cmd:
            return (400, {"error": f"Gestionnaire non pris en charge: {mgr}"})
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
            get_cached(force=True)
            return {
                "ok": proc.returncode == 0,
                "returncode": proc.returncode,
                "output": (proc.stdout + "\n" + proc.stderr).strip()[-4000:],
            }
        except (OSError, subprocess.TimeoutExpired) as exc:
            return (500, {"error": str(exc)})

    ctx.add_route("GET", "/list", list_updates)
    ctx.add_route("POST", "/upgrade", run_upgrade)
