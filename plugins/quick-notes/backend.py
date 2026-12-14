"""Quick Notes & Runbooks plugin — persistent per-node notes stored in plugin data_dir."""

from __future__ import annotations

import json
import secrets
import threading
import time
from typing import Any


def register(ctx) -> None:
    store_file = ctx.data_dir / "notes.json"
    lock = threading.Lock()

    def load_notes() -> list[dict[str, Any]]:
        if not store_file.is_file():
            return []
        try:
            raw = json.loads(store_file.read_text(encoding="utf-8"))
            return raw if isinstance(raw, list) else []
        except (OSError, json.JSONDecodeError):
            return []

    def save_notes(items: list[dict[str, Any]]) -> None:
        store_file.write_text(json.dumps(items, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    def collect_latest() -> dict[str, Any]:
        with lock:
            items = load_notes()
        return {
            "count": len(items),
            "latest": items[0] if items else None,
        }

    ctx.add_collector("summary", collect_latest)

    def handle_get(_req):
        with lock:
            return {"notes": load_notes()}

    def handle_post(req):
        try:
            payload = req.json() or {}
        except Exception:
            return 400, {"error": "JSON invalide"}
        title = str(payload.get("title") or "").strip()
        body = str(payload.get("body") or "").strip()
        if not title and not body:
            return 400, {"error": "Le titre ou le contenu est requis"}
        note = {
            "id": secrets.token_hex(6),
            "title": title or "Note rapide",
            "body": body,
            "created_at": int(time.time()),
        }
        with lock:
            items = load_notes()
            items.insert(0, note)
            save_notes(items[:100])
        return 201, {"note": note}

    def handle_delete(req):
        note_id = (req.query.get("id") or [""])[0].strip()
        if not note_id:
            return 400, {"error": "Paramètre ?id=... requis"}
        with lock:
            items = load_notes()
            filtered = [n for n in items if n.get("id") != note_id]
            if len(filtered) == len(items):
                return 404, {"error": "Note introuvable"}
            save_notes(filtered)
        return {"deleted": note_id}

    ctx.add_route("GET", "/items", handle_get)
    ctx.add_route("POST", "/items", handle_post)
    ctx.add_route("DELETE", "/items", handle_delete)
