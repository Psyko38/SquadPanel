# SquadPanel — AI Agent Guide

**SquadPanel** is a native **Linux multi-server dashboard without Docker**, built with **pure Python 3 stdlib** (zero `pip`, zero Node/npm), compatible with **32-bit and 64-bit Linux**, split into a lean **Core** and a **full-stack Plugin Framework**.

## Architecture

- **Single port, two roots** (`core/server.py`, default `:8080`):
  - `/ui/` (and `/` redirect) — Core web dashboard (`web/`) + plugin frontend assets (`/ui/plugins/<id>/*`).
  - `/api/` — REST JSON telemetry (`/proc` + `/sys`), multi-server aggregation (`/api/cluster/overview`), transparent remote proxy (`/api/nodes/<id>/proxy/<subpath>`), and plugin routes (`/api/plugins/<id>/*`).
- **Plugins (`plugins/<id>/`)**: every feature outside Core is a plugin using `SquadPanel.definePlugin` + `SquadPanel.kit` (`web/kit.js`) and Core `.spk-*` CSS (`web/styles.css`) — zero per-plugin `style.css` needed.

## Hard Constraints

1. **No Docker**, **zero external Python packages** (pure stdlib only), **no frontend build step**.
2. **32-bit & 64-bit Linux** native compatibility.
3. **Multi-server transparent**: plugin frontends must call `ctx.api(...)`, `SquadPanel.nodeApi(...)`, or declarative `endpoint: "/..."` so every feature works seamlessly on remote servers.
4. **Design System (`STYLE_SYSTEM.md` — Graphite & Cobalt)**:
   - 100% Lucide SVG icons (`web/ui.js`), **zero emojis**.
   - **Zero** native `<select>`, `alert()`, `confirm()`, or `prompt()` — use `SquadPanel.kit` / `SquadPanelUI` primitives.
   - Support light + dark themes, 6 accent presets, sortable/scrollable tables, and responsive viewports (`min-width: 0`).

## Workspace Skills (`.agents/skills/`)

Read the relevant `SKILL.md` before starting a task:

| Skill | Path | Use when… |
| --- | --- | --- |
| `squadpanel-plugin-dev` | `.agents/skills/squadpanel-plugin-dev/SKILL.md` | Creating, modifying, or migrating plugins (includes `scaffold_plugin.py` and `validate_plugin.py`) |
| `squadpanel-design-system` | `.agents/skills/squadpanel-design-system/SKILL.md` | Styling UI, adding Lucide icons, building tables/modals/dropdowns, or fixing responsive layouts |
| `squadpanel-core-dev` | `.agents/skills/squadpanel-core-dev/SKILL.md` | Editing `core/`, `squadpanel.py`, `web/app.js`, `web/sdk.js`, `web/kit.js`, or `web/styles.css` |
| `squadpanel-test-debug` | `.agents/skills/squadpanel-test-debug/SKILL.md` | Running tests, validating plugins, hot-reloading vs restarting, or troubleshooting |

## Quick Commands

```bash
# Scaffold a new plugin
python3 .agents/skills/squadpanel-plugin-dev/scripts/scaffold_plugin.py <id> --name "<Name>" --template table

# Validate all plugins (manifests, stdlib imports, JS delimiters, UI rules)
python3 .agents/skills/squadpanel-plugin-dev/scripts/validate_plugin.py --all

# Run full test suite
python3 -m unittest discover -s tests -v
```
