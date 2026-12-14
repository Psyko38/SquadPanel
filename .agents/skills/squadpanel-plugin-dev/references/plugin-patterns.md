# SquadPanel Plugin Blueprints

Reference existing plugins in `plugins/` for production examples:
- Declarative table + widget + badge: `plugins/processes/`, `plugins/ports-network/`, `plugins/systemd-services/`
- Multi-table: `plugins/cron-timers/`
- Structured log viewer: `plugins/journal-logs/`
- Meter widget + simple table: `plugins/sensors-temp/`
- Persistent CRUD notes (`ctx.read_json`/`ctx.write_json` + `formCard`): `plugins/quick-notes/`
- Split master/detail custom UI + editor + modal: `plugins/file-explorer/`
- Interactive Linux PTY + Canvas: `plugins/web-shell/`

## Pattern 1: Read-only Linux Metric + Table Plugin

`backend.py`:
```python
from __future__ import annotations
import shutil, subprocess

def _collect():
    if not shutil.which("mytool"):
        return {"available": False, "items": []}
    proc = subprocess.run(["mytool", "--json"], capture_output=True, text=True, timeout=4)
    # parse stdout safely...
    return {"available": True, "items": []}

def register(ctx):
    ctx.add_collector("summary", lambda: {"count": len(_collect()["items"])})
    ctx.add_route("GET", "/items", lambda req: _collect())
```

`frontend.js`:
```js
window.SquadPanel?.definePlugin("my-tool", {
  badges: [
    {
      collector: "summary",
      render: (s) => (s && s.count ? { text: `${s.count} items`, tone: "ok" } : null),
    },
  ],
  widgets: [
    {
      id: "my-tool-widget",
      title: "My Tool",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid([{ value: s.count ?? 0, label: "actifs", tone: "ok" }], {
          header: kit.esc(node.name),
        }),
    },
  ],
  pages: [
    {
      id: "my-tool-page",
      label: "My Tool",
      icon: "activity",
      type: "table",
      endpoint: "/items",
      filters: [{ type: "search", name: "q", placeholder: "Filtrer…" }],
      rows: (d) => d.items || [],
      meta: (d, node) => `${node.name} · ${(d.items || []).length} élément(s)`,
      columns: [
        { key: "name", label: "Nom", bold: true },
        { key: "status", label: "État", badge: (v) => (v === "ok" ? "ok" : "warn") },
      ],
    },
  ],
});
```

## Pattern 2: Persistent CRUD Plugin (`ctx.read_json` / `ctx.write_json`)

`backend.py`:
```python
from __future__ import annotations
import time, uuid

STORE = "records.json"

def register(ctx):
    def load():
        data = ctx.read_json(STORE, [])
        return data if isinstance(data, list) else []

    ctx.add_collector("summary", lambda: {"count": len(load())})
    ctx.add_route("GET", "/records", lambda req: {"records": load()})

    def create(req):
        body = req.json()
        title = str(body.get("title", "")).strip()
        if not title:
            return (400, {"error": "title is required"})
        items = load()
        rec = {"id": uuid.uuid4().hex[:10], "title": title, "created_at": int(time.time())}
        items.insert(0, rec)
        ctx.write_json(STORE, items)
        return (201, rec)

    def delete(req):
        rid = req.param("id")
        items = [r for r in load() if r.get("id") != rid]
        ctx.write_json(STORE, items)
        return {"deleted": rid}

    ctx.add_route("POST", "/records", create)
    ctx.add_route("DELETE", "/records", delete)
```

## Pattern 3: Actionable Row Buttons in a Table

```js
{
  key: "actions",
  label: "Actions",
  sortable: false,
  render: (row, kit, reload) =>
    kit.h(
      "div",
      { class: "spk-row-actions" },
      kit.iconBtn({
        icon: "trash-2",
        title: "Supprimer",
        danger: true,
        async onClick() {
          const ok = await kit.confirm({
            title: "Supprimer l'élément",
            message: `Supprimer « ${row.name} » ?`,
            confirmText: "Supprimer",
            danger: true,
          });
          if (!ok) return;
          await ctx.api(`/records?id=${encodeURIComponent(row.id)}`, { method: "DELETE" });
          kit.toast("Élément supprimé", "ok");
          reload();
        },
      })
    ),
}
```
