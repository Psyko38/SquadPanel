---
name: squadpanel-test-debug
description: >-
  Test, validate, hot-reload, and troubleshoot SquadPanel Core and plugins
  (API endpoints, multi-server proxy, frontend JS syntax, live PTY/shell issues,
  and unit tests). Use when debugging errors, verifying changes, or adding
  regression tests in SquadPanel.
---

# SquadPanel Testing & Debugging Runbook

## 1. Standard Verification Commands

Run from the repository root:

```bash
# Full end-to-end unit & integration test suite (spawns ephemeral dual-node servers)
python3 -m unittest discover -s tests -v

# Run a single test method quickly
python3 -m unittest tests.test_core.TestSquadPanelCore.<test_name> -v

# Validate all plugins (manifests, Python stdlib/syntax, JS delimiters, UI rules)
python3 .agents/skills/squadpanel-plugin-dev/scripts/validate_plugin.py --all
```

## 2. Writing Tests (`tests/test_core.py`)

`TestSquadPanelCore` boots two real HTTP SquadPanel instances (`self.node_a` and `self.node_b`) on ephemeral localhost ports with auth enabled and `node_b` registered on `node_a`.

- Use `self._req(port, path, method=..., body=..., token=...)` to test both local routes (`/api/plugins/<id>/...`) and remote proxied routes (`/api/nodes/<remote_id>/proxy/plugins/<id>/...`).
- Always test query-string forwarding, error status codes (`400`/`403`/`404`), and cleanup of created resources/sessions.
- When adding a built-in plugin, update any expected plugin count assertions in `tests/test_core.py`.

## 3. Live Reload vs Process Restart

| What changed | How to apply to a running `squadpanel.py` |
| --- | --- |
| `web/*.js`, `web/styles.css`, `web/index.html` | Browser hard reload (`Ctrl+F5`) only |
| `plugins/<id>/frontend.js` | Browser hard reload (`Ctrl+F5`) (or `Plugins -> Recharger` if manifest changed) |
| `plugins/<id>/backend.py` or `plugin.json` | `POST /api/plugins/reload` (UI: `Plugins -> Recharger`) + `Ctrl+F5` |
| `core/*.py` or `squadpanel.py` | **Restart** `python3 squadpanel.py` (hot-reload does NOT reload Core modules in memory!) |

## 4. Common Failure Modes & Quick Fixes

- **`'PluginRequest' object has no attribute 'param'`** on a live server after pulling updates:
  The user hot-reloaded plugins without restarting `python3 squadpanel.py`, so old `core/plugins.py` is still in memory. Restart `squadpanel.py` (and for critical plugins, guard fallback access on `req.query`).
- **Remote plugin route fails with 404 or missing query params**:
  Ensure frontend uses `ctx.api("/path?a=1")` or `SquadPanel.nodeApi(nodeId, "/plugins/<id>/path?a=1")` instead of `fetch("/api/plugins/...")`.
- **Blank plugin page or JS not loading**:
  Run `validate_plugin.py <id>` to catch unmatched braces/quotes; check browser DevTools console and `GET /api/plugins` for `error` field on the manifest.
- **ConnectionResetError spam**:
  Core silences expected peer resets in `core/server.py`; if a custom streaming/long-poll handler triggers broken pipes, catch `(BrokenPipeError, ConnectionResetError)` cleanly.
- **Slow `/api/cluster/overview`**:
  Check plugin collectors (`ctx.add_collector`) — never run slow subprocesses (> 100 ms) synchronously inside a collector without caching or short timeouts.
