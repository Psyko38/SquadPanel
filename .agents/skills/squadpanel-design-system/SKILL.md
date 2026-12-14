---
name: squadpanel-design-system
description: >-
  Apply and preserve SquadPanel's Graphite & Cobalt design system (STYLE_SYSTEM.md)
  across Core UI and plugins. Use whenever styling components, adding icons,
  fixing responsive layouts, building tables/modals/dropdowns/log viewers, or
  reviewing UI changes in web/ or plugins/.
---

# SquadPanel Design System (Graphite & Cobalt)

SquadPanel strictly implements `STYLE_SYSTEM.md` (**Graphite & Cobalt — Minimalisme suisse + surfaces better-ui**). Read `STYLE_SYSTEM.md` for deep token specifications and [UI Primitives Reference](./references/ui-primitives.md) for ready-to-use icons and `.spk-*` classes.

## Non-Negotiable UI Rules

1. **Zero emojis anywhere in UI** — use Lucide 24×24 SVG icons via `SquadPanel.icon(name, size)` or `kit.icon(name, size)` (`web/ui.js`).
2. **Zero native browser popups or `<select>`**:
   - Use `SquadPanelUI.SelectDropdown` (or `type: "select"` in `kit.toolbar` / declarative page filters) — never `<select>`.
   - Use `kit.confirm(...)` — never `window.confirm()`.
   - Use `kit.toast(msg, tone)` — never `window.alert()`.
   - Use `kit.promptModal(...)` or `SquadPanelUI.openModalOverlay(...)` — never `window.prompt()`.
3. **Theme & Accent Compatibility**:
   - Support both light and dark modes (`[data-theme="dark"]`) and all 6 accent presets via CSS custom properties (`--bg`, `--surface`, `--surface-2`, `--border`, `--text`, `--text-secondary`, `--text-tertiary`, `--accent`, `--ok`, `--warn`, `--danger`).
   - Only code editors, log viewers, and terminal canvases intentionally stay dark (`#141416` with `#f4f4f5` text).
4. **Tables & Scrollability**:
   - Wrap tables in `.table-wrap` (scrollable X+Y with `position: sticky; top: 0` headers) or use `kit.table(...)` which provides clickable column sorting (`asc` -> `desc` -> `none`), `aria-sort`, and scrollable containers automatically.
   - Use `tabular-nums` / monospace (`mono: true` or `.mono`) for numbers, PIDs, ports, byte sizes, and timestamps.
5. **Responsive Safety**:
   - Always include `min-width: 0` on CSS Grid / Flex children that contain tables, `<pre>`, or long paths so grids never blow out on narrow viewports (`<= 1024px`, `<= 900px`, `<= 768px`).
   - Let toolbars wrap cleanly (`flex-wrap: wrap`) and test narrow widths when modifying `web/styles.css`.
6. **Zero Per-Plugin CSS by Default**:
   - Use `.spk-*` utility/layout classes from `web/styles.css` rather than creating `plugins/<id>/style.css`. If a genuinely reusable UI pattern is missing, add a `.spk-*` rule to `web/styles.css` and expose a builder in `web/kit.js` so all plugins benefit.

## Adding New Icons

When a needed Lucide icon is not in `ICON_PATHS` (`web/ui.js`):
1. Check [UI Primitives Reference](./references/ui-primitives.md) first to avoid duplicates.
2. Add the 24×24 stroke-only SVG inner markup under its kebab-case Lucide name in `ICON_PATHS` inside `web/ui.js`.
3. Never inline raw emojis or custom unstyled SVGs in plugin files.
