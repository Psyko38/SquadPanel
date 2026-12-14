# SquadPanel UI Primitives & `.spk-*` Reference

## Built-in Lucide Icons (`web/ui.js`)

Pass any of these names to `kit.icon(name, size)` or `SquadPanel.icon(name, size)`:

- **Navigation & Layout**: `layout-dashboard`, `server`, `puzzle`, `search`, `settings`, `panel-left`, `maximize-2`, `minimize-2`, `chevron-down`, `chevron-right`, `arrow-up`, `arrow-down`, `chevrons-up-down`, `arrow-down-to-line`
- **Actions**: `plus`, `refresh-cw`, `x`, `check`, `trash-2`, `copy`, `clipboard-paste`, `save`, `pencil`, `download`, `upload`, `link`, `play`, `wrap-text`, `sliders`
- **System & Plugins**: `cpu`, `activity`, `terminal`, `file-text`, `network`, `thermometer`, `clock`, `sticky-note`, `zap`, `hard-drive`, `shield`, `key`, `box`, `folder`, `folder-plus`, `file`, `file-code`, `file-plus`, `package`, `lock`, `users`, `bell`, `globe`, `bar-chart-2`, `flame`
- **Status & Theme**: `check-circle`, `alert-circle`, `info`, `sun`, `moon`, `palette`

## Key Core CSS Classes (`web/styles.css`)

- **Surfaces & Cards**: `.card`, `.card-pad`, `.surface-elevated`, `.table-wrap`, `.table-wrap.is-compact`
- **Layout Helpers**: `.spk-stack`, `.spk-row`, `.spk-row-actions`, `.spk-toolbar`, `.spk-toolbar-meta`, `.spk-section-head`, `.spk-split`
- **KPI & Data Widgets**: `.spk-kpis`, `.spk-kpi`, `.spk-big-stat`, `.spk-mini-list`, `.spk-meters`, `.spk-chips`
- **Badges & Buttons**: `.badge`, `.badge.ok`, `.badge.warn`, `.badge.danger`, `.badge.accent`, `.btn`, `.btn-primary`, `.btn-ghost`, `.btn-danger`, `.btn-sm`, `.icon-btn`
- **Structured Dark Viewers**:
  - `.spk-code` / `.spk-code-inline` (code/output blocks)
  - `.spk-log-shell`, `.spk-log-bar`, `.spk-log-body`, `.spk-log-row` (structured log viewer with severity badges)
  - `.spk-term-shell`, `.spk-term-bar`, `.spk-term-stage`, `.spk-term-canvas`, `.spk-term-keys` (interactive PTY terminal)
- **Sorting**: `.spk-th-btn` (inside sticky `<thead>` headers)

## Key Semantic Tokens

| Token | Purpose |
| --- | --- |
| `--bg`, `--surface`, `--surface-2` | Page canvas, card surface, elevated/hover surface |
| `--border`, `--border-strong` | Hairline borders (`oklch`) |
| `--text`, `--text-secondary`, `--text-tertiary` | Primary, muted, and subtle labels |
| `--accent`, `--accent-soft` | Active accent preset (6 presets supported) |
| `--ok`, `--warn`, `--danger` | Semantic status colors |
| `--font-sans`, `--font-mono` | Inter / JetBrains Mono stacks |
