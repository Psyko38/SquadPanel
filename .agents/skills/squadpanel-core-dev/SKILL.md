---
name: squadpanel-core-dev
description: >-
  Modify or extend SquadPanel Core (dual-root HTTP/1.1 server, Linux /proc & /sys
  telemetry, multi-server node registry & transparent proxy, plugin loader, or
  Core web shell). Use when asked to change core/, squadpanel.py, web/app.js,
  web/sdk.js, web/kit.js, or web/styles.css.
---

# SquadPanel Core Development

Keep Core **lean, dependency-free, and rock-solid**. Feature-specific functionality belongs in `plugins/`, not in Core.

## Core Architecture Map

| File | Responsibility |
| --- | --- |
| `squadpanel.py` | CLI entrypoint (`--host`, `--port`, `--name`, `--config`, `--no-auth`, `--verbose`) |
| `core/config.py` | `config.json` load/save, auto-generated `sp_...` Bearer API key, node list |
| `core/telemetry.py` | Pure-Linux `/proc` + `/sys` + `os.statvfs` telemetry (32-bit & 64-bit safe, no external deps) |
| `core/nodes.py` | Local + remote server registry, parallel `/api/cluster/overview`, transparent HTTP proxy with query-string forwarding and loopback bypass |
| `core/plugins.py` | `PluginManager`, `PluginContext`, `PluginRequest`, route matching, collector execution, hot-reload, enable/disable |
| `core/server.py` | Single-port dual-root `ThreadingHTTPServer` (`/ui/` + `/api/`), auth middleware, silent client-disconnect handling |
| `web/index.html` | App shell loading `ui.js` -> `sdk.js` -> `kit.js` -> `app.js` |
| `web/ui.js` | `SquadPanelUI`: Lucide icons, `SelectDropdown`, `ToastHost`, `ConfirmDialog`, switches, modal focus trap |
| `web/sdk.js` | `window.SquadPanel`: `api`, `nodeApi`, `registerWidget`, `registerPage`, `registerNodeBadge`, `registerTheme`, event bus |
| `web/kit.js` | `window.SquadPanelKit` (`SquadPanel.kit` & `SquadPanel.definePlugin`): declarative plugin framework |
| `web/app.js` | Core views (`Vue d'ensemble`, `Serveurs`, `Plugins`), polling loop, command palette, theme/accent switcher |

## Hard Engineering Rules

1. **Zero external dependencies**: Pure Python 3 stdlib only; no `pip`, no Docker, no Node/bundler build step.
2. **32-bit & 64-bit Linux compatibility**: Never assume 64-bit pointer sizes, `/usr/bin` tool availability, or non-standard `/proc` layouts. Check `struct.calcsize("P") * 8` or `platform.machine()` when arch matters.
3. **Dual-root contract on one port**:
   - `/` redirects to `/ui/`.
   - `/ui/` serves Core static assets and `/ui/plugins/<id>/*` (with strict path traversal protection).
   - `/api/` serves REST JSON (`Authorization: Bearer <api_key>` when `require_auth` is true, except `/api/health`).
4. **Multi-server proxy contract**:
   - `/api/nodes/<id>/proxy/<subpath>` MUST preserve HTTP method, query string, JSON/raw body, and status code.
   - Local node requests (`id == "local"`) must bypass HTTP loopback and dispatch locally.
5. **Network resilience**:
   - Suppress noisy `ConnectionResetError` / `BrokenPipeError` tracebacks when browsers cancel keep-alive or polling connections.
   - Keep remote fetches bounded with explicit timeouts so an offline node never stalls `/api/cluster/overview`.
6. **Backwards compatibility for plugins**:
   - Do not break `SquadPanel.definePlugin`, `SquadPanel.kit`, `SquadPanel.register*`, or `PluginContext` / `PluginRequest` methods used by existing plugins.

## Verification Checklist

After any Core edit:
1. Run `python3 -m unittest discover -s tests -v`.
2. Run `python3 .agents/skills/squadpanel-plugin-dev/scripts/validate_plugin.py --all`.
3. Note that Core Python changes (`core/*.py`, `squadpanel.py`) require restarting a running `python3 squadpanel.py` process (whereas `plugins/*` can hot-reload via `POST /api/plugins/reload` and `web/*` only need a browser `Ctrl+F5`).
