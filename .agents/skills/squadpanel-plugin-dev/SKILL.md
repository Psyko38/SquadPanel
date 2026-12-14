---
name: squadpanel-plugin-dev
description: >-
  Create, modify, or migrate SquadPanel plugins (backend Python + frontend JS)
  using the built-in SquadPanel Plugin Framework (definePlugin, SquadPanel.kit,
  and Core .spk-* styles). Use whenever asked to add a new feature, page, widget,
  node badge, theme, collector, or API endpoint to SquadPanel, or to edit an
  existing plugin under plugins/.
---

# SquadPanel Plugin Development

All non-core features in SquadPanel live as full-stack plugins in `plugins/<plugin-id>/`.

## Hard Constraints

- **Pure Python 3 stdlib only** in `backend.py` — zero `pip` packages, zero Docker, zero Node/npm.
- **Native 32-bit & 64-bit Linux** compatibility (`/proc`, `/sys`, stdlib, or safe optional CLI calls with `shutil.which` + timeouts + graceful fallbacks).
- **Zero per-plugin `style.css`** unless strictly unavoidable — reuse Core `.spk-*` classes and `SquadPanel.kit` components.
- **Multi-server first**: every frontend API call MUST go through `ctx.api(...)` or `SquadPanel.nodeApi(nodeId, ...)` (or declarative `endpoint: "/..."` on template pages), never hardcoded local URLs.
- **Design system**: 100% Lucide SVG icons from `web/ui.js`, zero emojis, zero native `<select>`, `alert()`, `confirm()`, or `prompt()`.

## Workflow

### 1. Choose the right structure

Pick the lightest page mode that fits the feature:

- `type: "table"` — single filterable/sortable/scrollable table backed by a JSON endpoint (e.g. `plugins/processes/`, `plugins/ports-network/`).
- `type: "tables"` — multiple stacked tables from one endpoint (e.g. `plugins/cron-timers/`).
- `type: "logs"` — structured log viewer with severity chips, search highlight, wrap & copy (e.g. `plugins/journal-logs/`).
- `type: "info"` — simple info card.
- `mount(el, ctx)` — custom interactive page (editors, forms, split views, canvas, etc. — e.g. `plugins/quick-notes/`, `plugins/file-explorer/`, `plugins/web-shell/`).

Read the exact API signatures and patterns when needed:
- [Framework API Reference](./references/framework-api.md)
- [Plugin Blueprints & Patterns](./references/plugin-patterns.md)

### 2. Scaffold or create the plugin

Option A — scaffold automatically with the bundled script:

```bash
python3 .agents/skills/squadpanel-plugin-dev/scripts/scaffold_plugin.py <plugin-id> \
  --name "<Display Name>" \
  --description "<Short description>" \
  --template table \
  --icon box
```

(`--template` accepts `table`, `tables`, `logs`, `custom`.)

Option B — create `plugins/<plugin-id>/` manually with:
- `plugin.json`: manifest (`id`, `name`, `version`, `description`, `enabled`, `backend`, `frontend.script`, `capabilities`, optional `config`).
- `backend.py`: defines `def register(ctx):` registering `ctx.add_collector(...)` and `ctx.add_route(method, path, handler)`.
- `frontend.js`: calls `window.SquadPanel?.definePlugin("<plugin-id>", { badges, widgets, pages, themes })`.

### 3. Implement backend safely

- Read query params with `req.param(name, default="")` and `req.int_param(name, default=0, min_val=..., max_val=...)`.
- Parse JSON request bodies with `req.json()`.
- Persist plugin state with `ctx.read_json("file.json", default)` and `ctx.write_json("file.json", data)` (stored in `ctx.data_dir`).
- Keep collectors fast (< 50 ms) and exception-safe — `/api/metrics` and `/api/cluster/overview` call them on every poll.
- Validate paths and user inputs; return `(status_code, {"error": "..."})` tuples on client errors (`400`, `403`, `404`).
- If spawning external Linux tools (`systemctl`, `ss`, `journalctl`, etc.), always use `subprocess.run([...], capture_output=True, text=True, timeout=...)` without `shell=True`, and handle `FileNotFoundError` cleanly.

### 4. Implement frontend with `definePlugin` + `kit`

- Use `ctx.kit` helpers (`kpiGrid`, `bigStat`, `miniList`, `meterList`, `chipList`, `toolbar`, `table`, `logView`, `codeView`, `formCard`, `promptModal`, `card`, `badge`, `btn`, `iconBtn`, `empty`, `toast`, `confirm`, `icon`, `fmt`).
- For custom `mount(el, ctx)` pages:
  - Subscribe to server switching via `ctx.onNodeChange(() => ...)` (auto-cleaned on unmount).
  - Clean up timers, `ResizeObserver`, or window listeners on `SquadPanel.on("page:change", ...)`.
- If you need an icon not present in `web/ui.js`, either pick a close existing icon from `web/ui.js` or add the 24×24 Lucide path to `ICON_PATHS` in `web/ui.js`.

### 5. Validate & Test

1. Run the plugin validator:
   ```bash
   python3 .agents/skills/squadpanel-plugin-dev/scripts/validate_plugin.py <plugin-id>
   ```
2. Add or update end-to-end tests in `tests/test_core.py` covering the new plugin routes and collector (both local and proxied via `/api/nodes/<id>/proxy/...` if relevant).
3. Run the full test suite:
   ```bash
   python3 -m unittest discover -s tests -v
   ```
4. Reload plugins live via `POST /api/plugins/reload` (or UI `Plugins -> Recharger`) + browser `Ctrl+F5`.
