"""Reusable shell scripts & cluster-wide action runner plugin (pure Python stdlib)."""

from __future__ import annotations

import os
import subprocess
import time
import uuid
from typing import Any


STORE_FILE = "scripts.json"
STARTER_SCRIPTS = [
    {"id": "sys-uptime", "name": "Uptime & Charge", "command": "uptime && uname -a", "description": "Affiche l'uptime et le noyau Linux"},
    {"id": "sys-disk", "name": "Espace Disque", "command": "df -h -x tmpfs -x devtmpfs", "description": "Résumé rapide des partitions"},
    {"id": "sys-mem", "name": "Mémoire RAM", "command": "free -h", "description": "Utilisation mémoire et swap"},
]


def register(ctx):
    def _load() -> list[dict[str, Any]]:
        data = ctx.read_json(STORE_FILE, None)
        if not isinstance(data, list):
            ctx.write_json(STORE_FILE, STARTER_SCRIPTS)
            return list(STARTER_SCRIPTS)
        return data

    ctx.add_collector("summary", lambda: {"count": len(_load())})

    def list_scripts(req):
        return {"scripts": _load()}

    def add_script(req):
        body = req.json() or {}
        name = str(body.get("name") or "").strip()
        cmd = str(body.get("command") or "").strip()
        desc = str(body.get("description") or "").strip()
        if not name or not cmd:
            return (400, {"error": "Nom et commande requis"})
        items = _load()
        rec = {
            "id": uuid.uuid4().hex[:10],
            "name": name[:80],
            "command": cmd[:4000],
            "description": desc[:160],
        }
        items.append(rec)
        ctx.write_json(STORE_FILE, items)
        return (201, {"script": rec})

    def delete_script(req):
        sid = req.param("id")
        items = [s for s in _load() if s.get("id") != sid]
        ctx.write_json(STORE_FILE, items)
        return {"deleted": sid}

    def run_script(req):
        body = req.json() or {}
        sid = str(body.get("id") or "").strip()
        override_cmd = str(body.get("command") or "").strip()
        target = next((s for s in _load() if s.get("id") == sid), None) if sid else None
        command = target["command"] if target else override_cmd
        if not command:
            return (404, {"error": "Script introuvable"})

        cfg = ctx.get_config()
        timeout = max(2, min(120, int(cfg.get("timeout_sec") or 30)))
        shell_bin = str(cfg.get("shell") or "/bin/sh")
        if not os.path.isfile(shell_bin):
            shell_bin = "/bin/sh"

        t0 = time.monotonic()
        try:
            proc = subprocess.run(
                [shell_bin, "-c", command],
                capture_output=True,
                text=True,
                timeout=timeout,
            )
            dur_ms = int((time.monotonic() - t0) * 1000)
            output = proc.stdout
            if proc.stderr:
                output = (output + "\n--- stderr ---\n" + proc.stderr).strip()
            return {
                "ok": proc.returncode == 0,
                "returncode": proc.returncode,
                "duration_ms": dur_ms,
                "output": (output or "(aucune sortie)")[-16000:],
            }
        except subprocess.TimeoutExpired:
            return (408, {"ok": False, "returncode": -1, "error": f"Timeout dépassé ({timeout}s)"})
        except OSError as exc:
            return (500, {"ok": False, "returncode": -1, "error": str(exc)})

    ctx.add_route("GET", "/scripts", list_scripts)
    ctx.add_route("POST", "/scripts", add_script)
    ctx.add_route("DELETE", "/scripts", delete_script)
    ctx.add_route("POST", "/run", run_script)
