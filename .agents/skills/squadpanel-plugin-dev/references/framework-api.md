# SquadPanel Plugin Framework API Reference

## 1. Manifest (`plugins/<id>/plugin.json`)

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "description": "Concise summary shown in Plugins view.",
  "author": "Author",
  "enabled": true,
  "backend": "backend.py",
  "frontend": {
    "script": "frontend.js"
  },
  "capabilities": ["routes", "collectors", "widgets", "pages"],
  "config": {}
}
```

- `id` MUST match the folder name (`[a-z0-9-]+`).
- `frontend.style` is optional and discouraged; Core CSS already ships `.spk-*` classes.

## 2. Backend API (`backend.py`)

Expose `def register(ctx):`.

### `PluginContext` (`ctx`)
- `ctx.plugin_id: str`
- `ctx.plugin_dir: Path` — directory containing `plugin.json`
- `ctx.data_dir: Path` — persistent writable directory (`data/plugins/<id>/`)
- `ctx.get_config() -> dict` — returns `"config"` block from `plugin.json`
- `ctx.log(message: str)` — logs with `[plugin:<id>]` prefix
- `ctx.add_route(method: str, path: str, handler)` — mounts at `/api/plugins/<id><path>` (`method`: `"GET"`, `"POST"`, `"PUT"`, `"DELETE"`, `"PATCH"`, or `"*"`)
- `ctx.add_collector(name: str, fn)` — attaches `fn()` output under `/api/metrics` -> `plugins.<id>.<name>`
- `ctx.read_json(filename: str, default=None)` — reads JSON file from `ctx.data_dir`
- `ctx.write_json(filename: str, data)` — atomically writes JSON file to `ctx.data_dir`

### `PluginRequest` (`req`)
- `req.method: str`, `req.path: str`, `req.subpath: str`
- `req.query: dict[str, list[str]]`
- `req.headers: dict[str, str]`
- `req.body: bytes`
- `req.param(name: str, default: str = "") -> str` — first stripped query value
- `req.int_param(name: str, default: int = 0, min_val=None, max_val=None) -> int`
- `req.json() -> Any` — parses `req.body` as JSON (or `{}` if empty)

### Route Handler Return Values
- `dict` or `list` -> `200 OK` JSON
- `(status_code: int, payload)` -> custom HTTP status JSON (e.g. `(400, {"error": "invalid"})`)
- `(status_code: int, content_type: str, body: bytes | str)` -> raw response (e.g. file downloads)

## 3. Frontend API (`frontend.js`)

Call `window.SquadPanel?.definePlugin(pluginId, spec)`:

```js
window.SquadPanel?.definePlugin("my-plugin", {
  themes: [{ id: "my-theme", name: "My Theme", vars: { "--accent": "..." } }],
  badges: [
    {
      collector: "summary",
      render: (data, node) => ({ text: `${data.count} ok`, tone: "ok" }), // or null
    },
  ],
  widgets: [
    {
      id: "my-plugin-widget",
      title: "Widget Title",
      collector: "summary", // optional: reads node.metrics.plugins[pluginId].summary
      render: (data, node, kit) => kit.kpiGrid([...]),
    },
  ],
  pages: [ /* declarative or custom mount */ ],
});
```

### Page Declarations

#### A. Declarative Table (`type: "table"`)
```js
{
  id: "my-page",
  label: "My Page",
  icon: "box",
  type: "table",
  endpoint: "/items", // auto-proxied to active node
  filters: [
    { type: "search", name: "q", placeholder: "Rechercher…", debounce: 250 },
    { type: "select", name: "state", options: [{ value: "", label: "Tous" }], value: "" },
    { type: "switch", name: "all", label: "Tout afficher", checked: false },
    { type: "button", label: "Action", icon: "plus", variant: "primary", onClick: (reload, ctx) => {} },
  ],
  rows: (data) => data.items || [],
  meta: (data, node) => `${node.name} · ${(data.items || []).length} lignes`,
  empty: "Aucun résultat.",
  columns: [
    { key: "name", label: "Nom", bold: true },
    { key: "size", label: "Taille", mono: true, format: "bytes" },
    { key: "mtime", label: "Modifié", mono: true, format: "date-short" },
    { key: "state", label: "État", badge: (v, row) => (v === "ok" ? "ok" : "warn") },
    { key: "custom", label: "Détail", sortValue: (row) => row.score, render: (row, kit) => kit.h("span", { text: row.x }) },
    { key: "actions", label: "Actions", sortable: false, render: (row, kit, reload) => kit.iconBtn(...) },
  ],
}
```
Supported `column.format` values: `"bytes"`, `"date"`, `"date-short"`.
Sorting is enabled on every column by default (`sortable: false` opts out; `sortValue(row)` customizes sort key).

#### B. Multi-Table (`type: "tables"`)
Same as `"table"`, replacing `rows`/`columns` with:
```js
sections: [
  { title: "Section 1", rows: (d) => d.a || [], columns: [...], empty: "Vide." },
  { title: "Section 2", rows: (d) => d.b || [], columns: [...], empty: "Vide." },
]
```

#### C. Structured Logs (`type: "logs"`)
```js
{
  id: "my-logs",
  label: "Logs",
  icon: "file-text",
  type: "logs",
  endpoint: "/logs",
  filters: [...],
  lines: (d) => d.lines || [], // array of strings or single newline-joined string
  meta: (d, node) => `${node.name}`,
  empty: "Aucune entrée.",
}
```

#### D. Custom Page (`mount(el, ctx)`)
`ctx` provides:
- `ctx.pluginId` — plugin ID
- `ctx.kit` — `SquadPanel.kit`
- `ctx.sp` — `window.SquadPanel`
- `ctx.node()` — active node object (`{ id, name, online, metrics, info, ... }`)
- `ctx.api(subpath, options = {}, nodeOverride = null)` — calls `/plugins/<id><subpath>` on the active node
- `ctx.onNodeChange(fn)` — subscribes to active-node switches (auto-unsubscribes when leaving page)

## 4. `SquadPanel.kit` Components & Helpers

- **Formatting**: `kit.fmt.bytes(n)`, `kit.fmt.date(ts, "full"|"short")`, `kit.fmt.tone(val, warn, danger)`
- **DOM**: `kit.h(tag, props, ...children)` (supports `class`, `text`, `html`, `style`, `onClick`, `dataset`, attrs), `kit.esc(str)`
- **Primitives**: `kit.badge(text, tone)`, `kit.btn({ label, icon, variant, size, title, disabled, type, onClick })`, `kit.iconBtn({ icon, size, title, ariaLabel, danger, onClick })`, `kit.empty(msg, { icon })`, `kit.card(content, { pad, title, subtitle, className })`
- **Widgets**: `kit.kpiGrid(items, { header })`, `kit.bigStat({ header, value, subtitle, action })`, `kit.miniList(rows, { header, empty })`, `kit.meterList(items, { header, max, empty })`, `kit.chipList(chips, { header, empty, tone })`
- **Page Widgets**: `kit.toolbar(...)`, `kit.table({ columns, rows, empty, rowClass, compact })` (returns `{ el, setRows }`), `kit.logView({ empty })` (returns `{ el, setLines }`), `kit.codeView(text, { inline })`, `kit.breadcrumbs(items, onNavigate)`, `kit.formCard({ title, fields, submitLabel, submitIcon, onSubmit })`, `kit.promptModal({ title, label, initial, placeholder, submitLabel, onSubmit })`, `kit.sortRows(rows, getter, dir)`
- **Feedback & Icons**: `kit.toast(msg, tone, duration)`, `kit.confirm({ title, message, confirmText, cancelText, danger })`, `kit.icon(name, size)`

Tones: `""` (neutral), `"accent"`, `"ok"`, `"warn"`, `"danger"`.
