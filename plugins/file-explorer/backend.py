"""File Explorer plugin — browse, preview, edit, create, rename, and delete files safely."""

from __future__ import annotations

import os
import shutil
import stat
from pathlib import Path
from typing import Any


def _safe_name(name: str) -> bool:
    clean = name.strip()
    return bool(clean) and clean not in (".", "..") and "/" not in clean and "\x00" not in clean


def register(ctx) -> None:
    cfg = ctx.get_config()
    root_path = Path(str(cfg.get("root") or "/")).resolve()
    allow_write = bool(cfg.get("allow_write", True))
    max_preview = int(cfg.get("max_preview_bytes", 262144))

    def resolve_target(raw_path: str | None) -> Path:
        if not raw_path:
            target = Path.home().resolve()
            try:
                target.relative_to(root_path)
            except ValueError:
                target = root_path
            return target

        p = Path(raw_path)
        if not p.is_absolute():
            p = root_path / p
        resolved = p.resolve()
        try:
            resolved.relative_to(root_path)
        except ValueError:
            raise PermissionError(f"Chemin hors de la racine autorisée ({root_path})")
        return resolved

    def build_breadcrumbs(current: Path) -> list[dict[str, str]]:
        crumbs: list[dict[str, str]] = []
        rel = current.relative_to(root_path)
        crumbs.append({"label": str(root_path), "path": str(root_path)})
        acc = root_path
        for part in rel.parts:
            acc = acc / part
            crumbs.append({"label": part, "path": str(acc)})
        return crumbs

    def stat_entry(entry: Path) -> dict[str, Any] | None:
        try:
            st = entry.lstat()
            is_symlink = stat.S_ISLNK(st.st_mode)
            target_st = entry.stat() if is_symlink else st
            is_dir = stat.S_ISDIR(target_st.st_mode)
            return {
                "name": entry.name,
                "path": str(entry),
                "is_dir": is_dir,
                "is_symlink": is_symlink,
                "size": 0 if is_dir else target_st.st_size,
                "mtime": int(target_st.st_mtime),
                "mode": stat.filemode(st.st_mode),
                "readable": os.access(entry, os.R_OK),
                "writable": allow_write and os.access(entry, os.W_OK),
            }
        except OSError:
            return None

    def handle_list(req):
        raw_path = (req.query.get("path") or [""])[0].strip() or None
        show_hidden = (req.query.get("show_hidden") or ["0"])[0] in ("1", "true", "yes")
        try:
            target = resolve_target(raw_path)
        except PermissionError as e:
            return 403, {"error": str(e)}

        if not target.exists():
            return 404, {"error": f"Dossier introuvable : {target}"}
        if not target.is_dir():
            return 400, {"error": f"N'est pas un dossier : {target}"}

        entries: list[dict[str, Any]] = []
        try:
            for child in target.iterdir():
                if not show_hidden and child.name.startswith("."):
                    continue
                item = stat_entry(child)
                if item:
                    entries.append(item)
        except PermissionError:
            return 403, {"error": f"Permission refusée pour lire {target}"}
        except OSError as e:
            return 500, {"error": str(e)}

        entries.sort(key=lambda e: (not e["is_dir"], e["name"].lower()))
        parent = str(target.parent) if target != root_path else None

        return {
            "path": str(target),
            "root": str(root_path),
            "parent": parent,
            "allow_write": allow_write,
            "writable": allow_write and os.access(target, os.W_OK),
            "breadcrumbs": build_breadcrumbs(target),
            "entries": entries[:500],
            "total": len(entries),
        }

    def handle_read(req):
        raw_path = (req.query.get("path") or [""])[0].strip()
        if not raw_path:
            return 400, {"error": "Paramètre ?path=... requis"}
        try:
            target = resolve_target(raw_path)
        except PermissionError as e:
            return 403, {"error": str(e)}

        if not target.is_file():
            return 404, {"error": "Fichier introuvable"}

        try:
            size = target.stat().st_size
            with target.open("rb") as f:
                raw = f.read(max_preview + 1)
        except PermissionError:
            return 403, {"error": f"Permission refusée : {target}"}
        except OSError as e:
            return 500, {"error": str(e)}

        truncated = len(raw) > max_preview
        sample = raw[:max_preview]
        is_binary = b"\x00" in sample[:4096]
        content = "" if is_binary else sample.decode("utf-8", errors="replace")

        return {
            "path": str(target),
            "name": target.name,
            "size": size,
            "truncated": truncated,
            "is_binary": is_binary,
            "writable": allow_write and os.access(target, os.W_OK) and not is_binary and not truncated,
            "content": content,
        }

    def handle_write(req):
        if not allow_write:
            return 403, {"error": "Écriture désactivée dans la configuration du plugin"}
        try:
            payload = req.json() or {}
        except Exception:
            return 400, {"error": "JSON invalide"}

        raw_path = str(payload.get("path") or "").strip()
        content = payload.get("content")
        if not raw_path or not isinstance(content, str):
            return 400, {"error": "'path' et 'content' (string) requis"}

        try:
            target = resolve_target(raw_path)
        except PermissionError as e:
            return 403, {"error": str(e)}

        if target.is_dir():
            return 400, {"error": "Impossible d'écrire sur un dossier"}
        if not target.parent.is_dir():
            return 404, {"error": "Dossier parent introuvable"}

        try:
            target.write_text(content, encoding="utf-8")
        except PermissionError:
            return 403, {"error": f"Permission refusée pour écrire {target}"}
        except OSError as e:
            return 500, {"error": str(e)}

        return {"saved": str(target), "size": target.stat().st_size}

    def handle_mkdir(req):
        if not allow_write:
            return 403, {"error": "Écriture désactivée"}
        try:
            payload = req.json() or {}
        except Exception:
            return 400, {"error": "JSON invalide"}

        parent_raw = str(payload.get("path") or "").strip()
        name = str(payload.get("name") or "").strip()
        if not parent_raw or not _safe_name(name):
            return 400, {"error": "Dossier parent et nom valide requis"}

        try:
            parent = resolve_target(parent_raw)
            new_dir = resolve_target(str(parent / name))
        except PermissionError as e:
            return 403, {"error": str(e)}

        if new_dir.exists():
            return 409, {"error": "Un fichier ou dossier porte déjà ce nom"}

        try:
            new_dir.mkdir(parents=False, exist_ok=False)
        except PermissionError:
            return 403, {"error": "Permission refusée"}
        except OSError as e:
            return 500, {"error": str(e)}

        return 201, {"created": str(new_dir)}

    def handle_rename(req):
        if not allow_write:
            return 403, {"error": "Écriture désactivée"}
        try:
            payload = req.json() or {}
        except Exception:
            return 400, {"error": "JSON invalide"}

        raw_path = str(payload.get("path") or "").strip()
        new_name = str(payload.get("new_name") or "").strip()
        if not raw_path or not _safe_name(new_name):
            return 400, {"error": "Chemin source et nouveau nom valide requis"}

        try:
            src = resolve_target(raw_path)
            if src == root_path:
                return 403, {"error": "Impossible de renommer la racine"}
            dst = resolve_target(str(src.parent / new_name))
        except PermissionError as e:
            return 403, {"error": str(e)}

        if not src.exists():
            return 404, {"error": "Élément introuvable"}
        if dst.exists():
            return 409, {"error": "Un élément porte déjà ce nom"}

        try:
            src.rename(dst)
        except PermissionError:
            return 403, {"error": "Permission refusée"}
        except OSError as e:
            return 500, {"error": str(e)}

        return {"path": str(dst)}

    def handle_delete(req):
        if not allow_write:
            return 403, {"error": "Écriture désactivée"}
        raw_path = (req.query.get("path") or [""])[0].strip()
        recursive = (req.query.get("recursive") or ["0"])[0] in ("1", "true")
        if not raw_path:
            return 400, {"error": "Paramètre ?path=... requis"}

        try:
            target = resolve_target(raw_path)
        except PermissionError as e:
            return 403, {"error": str(e)}

        if target == root_path or str(target) == "/":
            return 403, {"error": "Suppression de la racine interdite"}
        if not target.exists() and not target.is_symlink():
            return 404, {"error": "Élément introuvable"}

        try:
            if target.is_dir() and not target.is_symlink():
                if recursive:
                    shutil.rmtree(target)
                else:
                    target.rmdir()
            else:
                target.unlink()
        except PermissionError:
            return 403, {"error": "Permission refusée"}
        except OSError as e:
            return 400, {"error": str(e)}

        return {"deleted": str(target)}

    ctx.add_route("GET", "/list", handle_list)
    ctx.add_route("GET", "/read", handle_read)
    ctx.add_route("POST", "/write", handle_write)
    ctx.add_route("POST", "/mkdir", handle_mkdir)
    ctx.add_route("POST", "/rename", handle_rename)
    ctx.add_route("DELETE", "/item", handle_delete)
