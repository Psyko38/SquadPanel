#!/usr/bin/env python3
"""Validate one or all SquadPanel plugins against framework, stdlib, and UI rules."""

from __future__ import annotations

import argparse
import ast
import json
from pathlib import Path
import re
import sys


REPO_ROOT = Path(__file__).resolve().parents[4]
PLUGINS_DIR = REPO_ROOT / "plugins"
STDLIB_NAMES = set(getattr(sys, "stdlib_module_names", ())) | {"__future__"}
EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u26FF\u2700-\u27BF]")


def _check_js_delimiters(source: str) -> str | None:
    stack: list[str] = []
    pairs = {")": "(", "]": "[", "}": "{"}
    i, n = 0, len(source)
    while i < n:
        c = source[i]
        nxt = source[i + 1] if i + 1 < n else ""
        if c == "/" and nxt == "/":
            i = source.find("\n", i)
            if i == -1:
                break
        elif c == "/" and nxt == "*":
            end = source.find("*/", i + 2)
            if end == -1:
                return "Unclosed block comment"
            i = end + 2
        elif c in ('"', "'", "`"):
            q = c
            i += 1
            while i < n:
                if source[i] == "\\":
                    i += 2
                    continue
                if q == "`" and source[i] == "$" and i + 1 < n and source[i + 1] == "{":
                    stack.append("${")
                    i += 2
                    break
                if source[i] == q:
                    i += 1
                    break
                i += 1
            continue
        elif c in "([{":
            stack.append(c)
            i += 1
        elif c in ")]}":
            if c == "}" and stack and stack[-1] == "${":
                stack.pop()
                i += 1
                while i < n:
                    if source[i] == "\\":
                        i += 2
                        continue
                    if source[i] == "$" and i + 1 < n and source[i + 1] == "{":
                        stack.append("${")
                        i += 2
                        break
                    if source[i] == "`":
                        i += 1
                        break
                    i += 1
                continue
            if not stack or stack[-1] != pairs[c]:
                return f"Mismatched delimiter '{c}' at char {i}"
            stack.pop()
            i += 1
        else:
            i += 1
    if stack:
        return f"Unclosed delimiters: {stack[-5:]}"
    return None


def validate_plugin(plugin_dir: Path) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []

    manifest_path = plugin_dir / "plugin.json"
    if not manifest_path.is_file():
        return [f"{plugin_dir.name}: missing plugin.json"], warnings

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        return [f"{plugin_dir.name}: invalid plugin.json ({exc})"], warnings

    pid = manifest.get("id")
    if pid != plugin_dir.name:
        errors.append(f"{plugin_dir.name}: manifest id '{pid}' does not match directory name")
    for req_key in ("id", "name", "version"):
        if not manifest.get(req_key):
            errors.append(f"{plugin_dir.name}: missing required manifest field '{req_key}'")

    # Check backend.py
    backend_rel = manifest.get("backend")
    if backend_rel:
        backend_path = plugin_dir / backend_rel
        if not backend_path.is_file():
            errors.append(f"{plugin_dir.name}: missing backend file '{backend_rel}'")
        else:
            src = backend_path.read_text(encoding="utf-8")
            try:
                tree = ast.parse(src, filename=str(backend_path))
            except SyntaxError as exc:
                errors.append(f"{plugin_dir.name}: backend syntax error: {exc}")
                tree = None

            if tree is not None:
                has_register = any(
                    isinstance(node, ast.FunctionDef) and node.name == "register"
                    for node in tree.body
                )
                if not has_register:
                    errors.append(f"{plugin_dir.name}: backend.py must define top-level def register(ctx)")

                local_modules = {p.stem for p in plugin_dir.glob("*.py")} | {"core"}
                for node in ast.walk(tree):
                    if isinstance(node, ast.Import):
                        for alias in node.names:
                            top = alias.name.split(".")[0]
                            if top not in STDLIB_NAMES and top not in local_modules:
                                errors.append(f"{plugin_dir.name}: non-stdlib import '{top}' in {backend_rel}")
                    elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                        top = node.module.split(".")[0]
                        if top not in STDLIB_NAMES and top not in local_modules:
                            errors.append(f"{plugin_dir.name}: non-stdlib import '{top}' in {backend_rel}")

    # Check frontend
    frontend = manifest.get("frontend") or {}
    if frontend.get("style") or (plugin_dir / "style.css").exists():
        warnings.append(f"{plugin_dir.name}: uses custom CSS; prefer Core .spk-* classes unless strictly necessary")

    script_rel = frontend.get("script")
    if script_rel:
        script_path = plugin_dir / script_rel
        if not script_path.is_file():
            errors.append(f"{plugin_dir.name}: missing frontend script '{script_rel}'")
        else:
            js = script_path.read_text(encoding="utf-8")
            delim_err = _check_js_delimiters(js)
            if delim_err:
                errors.append(f"{plugin_dir.name}: {script_rel}: {delim_err}")
            if "definePlugin" not in js and "SquadPanel.register" not in js:
                warnings.append(f"{plugin_dir.name}: {script_rel} does not call SquadPanel.definePlugin")
            if re.search(r"\bwindow\.(alert|confirm|prompt)\s*\(", js) or re.search(r"(?<!\.)\b(alert|prompt)\s*\(", js) or re.search(r"(?<!\.)\bconfirm\s*\(\s*['\"`]", js):
                warnings.append(f"{plugin_dir.name}: avoid native alert()/confirm()/prompt(); use kit.confirm/toast/promptModal")
            if "<select" in js.lower():
                errors.append(f"{plugin_dir.name}: native <select> found in {script_rel}; use kit/SelectDropdown")
            if EMOJI_RE.search(js) and plugin_dir.name != "web-shell":
                warnings.append(f"{plugin_dir.name}: emoji character detected in {script_rel}; use Lucide kit.icon()")

    return errors, warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate SquadPanel plugins.")
    parser.add_argument("plugin_id", nargs="?", help="Single plugin ID to validate")
    parser.add_argument("--all", action="store_true", help="Validate all plugins under plugins/")
    args = parser.parse_args()

    if args.all or not args.plugin_id:
        dirs = sorted(p for p in PLUGINS_DIR.iterdir() if p.is_dir() and not p.name.startswith("."))
    else:
        target = PLUGINS_DIR / args.plugin_id
        if not target.is_dir():
            print(f"Error: plugin directory not found: {target}", file=sys.stderr)
            return 2
        dirs = [target]

    total_errors = 0
    total_warnings = 0
    for d in dirs:
        errs, warns = validate_plugin(d)
        total_errors += len(errs)
        total_warnings += len(warns)
        status = "FAIL" if errs else ("WARN" if warns else "OK")
        print(f"[{status}] {d.name}")
        for w in warns:
            print(f"  warning: {w}")
        for e in errs:
            print(f"  ERROR:   {e}")

    print(f"\nValidated {len(dirs)} plugin(s): {total_errors} error(s), {total_warnings} warning(s)")
    return 1 if total_errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
