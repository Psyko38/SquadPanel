"""Linux active sessions, login history & ~/.ssh/authorized_keys plugin (pure stdlib)."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import pwd
import shutil
import subprocess
from typing import Any


VALID_KEY_PREFIXES = ("ssh-ed25519 ", "ssh-rsa ", "ecdsa-sha2-nistp256 ", "ecdsa-sha2-nistp384 ", "ecdsa-sha2-nistp521 ", "sk-ssh-ed25519@openssh.com ")


def _auth_keys_path() -> Path:
    try:
        home = Path(pwd.getpwuid(os.getuid()).pw_dir)
    except KeyError:
        home = Path(os.path.expanduser("~"))
    return home / ".ssh" / "authorized_keys"


def _read_who() -> list[dict[str, Any]]:
    if not shutil.which("who"):
        return []
    try:
        p = subprocess.run(["who"], capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.TimeoutExpired):
        return []
    rows = []
    for ln in p.stdout.splitlines():
        cols = ln.split()
        if len(cols) >= 4:
            rows.append(
                {
                    "user": cols[0],
                    "tty": cols[1],
                    "since": f"{cols[2]} {cols[3]}",
                    "from": cols[4].strip("()") if len(cols) > 4 else "local",
                }
            )
    return rows


def _read_last(limit: int = 25) -> list[dict[str, Any]]:
    if not shutil.which("last"):
        return []
    try:
        p = subprocess.run(["last", "-n", str(limit), "-w"], capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.TimeoutExpired):
        return []
    rows = []
    for ln in p.stdout.splitlines():
        s = ln.strip()
        if not s or s.startswith(("wtmp begins", "btmp begins")):
            continue
        cols = s.split()
        if len(cols) >= 4:
            rows.append(
                {
                    "user": cols[0],
                    "tty": cols[1],
                    "host": cols[2],
                    "detail": " ".join(cols[3:]),
                }
            )
    return rows[:limit]


def _parse_authorized_keys(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    keys = []
    try:
        lines = path.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return []
    for idx, ln in enumerate(lines):
        s = ln.strip()
        if not s or s.startswith("#"):
            continue
        parts = s.split(None, 2)
        if len(parts) < 2:
            continue
        ktype, blob = parts[0], parts[1]
        comment = parts[2] if len(parts) > 2 else "—"
        fp = hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]
        keys.append(
            {
                "id": f"{idx}:{fp}",
                "line": idx,
                "type": ktype,
                "fingerprint": fp,
                "comment": comment,
                "preview": f"{blob[:14]}…{blob[-8:]}" if len(blob) > 24 else blob,
            }
        )
    return keys


def register(ctx):
    def summary_collector():
        sessions = _read_who()
        keys = _parse_authorized_keys(_auth_keys_path())
        return {"sessions": len(sessions), "ssh_keys": len(keys)}

    ctx.add_collector("summary", summary_collector)

    def get_overview(req):
        kpath = _auth_keys_path()
        return {
            "sessions": _read_who(),
            "history": _read_last(25),
            "ssh_keys": _parse_authorized_keys(kpath),
            "authorized_keys_path": str(kpath),
        }

    def add_ssh_key(req):
        if not ctx.get_config().get("allow_key_edit", True):
            return (403, {"error": "Modification des clés SSH désactivée dans la configuration du plugin."})
        body = req.json() or {}
        key_line = str(body.get("key") or "").strip().replace("\r", "").replace("\n", "")
        if not key_line or not key_line.startswith(VALID_KEY_PREFIXES) or len(key_line.split()) < 2:
            return (400, {"error": "Clé publique SSH invalide (attendu ssh-ed25519 / ssh-rsa / ecdsa-sha2-...)"})
        kpath = _auth_keys_path()
        kpath.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        existing = kpath.read_text(encoding="utf-8", errors="ignore").splitlines() if kpath.is_file() else []
        if key_line in existing:
            return (409, {"error": "Cette clé SSH est déjà présente"})
        existing.append(key_line)
        kpath.write_text("\n".join(existing) + "\n", encoding="utf-8")
        try:
            os.chmod(kpath, 0o600)
        except OSError:
            pass
        return (201, {"added": True, "ssh_keys": _parse_authorized_keys(kpath)})

    def delete_ssh_key(req):
        if not ctx.get_config().get("allow_key_edit", True):
            return (403, {"error": "Modification des clés SSH désactivée."})
        kid = req.param("id")
        if ":" not in kid:
            return (400, {"error": "ID clé invalide"})
        line_str, fp = kid.split(":", 1)
        try:
            target_idx = int(line_str)
        except ValueError:
            return (400, {"error": "Index invalide"})
        kpath = _auth_keys_path()
        if not kpath.is_file():
            return (404, {"error": "authorized_keys introuvable"})
        lines = kpath.read_text(encoding="utf-8", errors="ignore").splitlines()
        if target_idx < 0 or target_idx >= len(lines):
            return (404, {"error": "Clé introuvable"})
        parts = lines[target_idx].strip().split(None, 2)
        if len(parts) < 2 or hashlib.sha256(parts[1].encode("utf-8")).hexdigest()[:16] != fp:
            return (409, {"error": "Le fichier authorized_keys a changé, rechargez la page"})
        lines.pop(target_idx)
        kpath.write_text(("\n".join(lines) + "\n") if lines else "", encoding="utf-8")
        return {"deleted": kid}

    ctx.add_route("GET", "/overview", get_overview)
    ctx.add_route("POST", "/ssh-keys", add_ssh_key)
    ctx.add_route("DELETE", "/ssh-keys", delete_ssh_key)
