#!/usr/bin/env python3
"""Scaffold a new SquadPanel plugin adhering to the Plugin Framework & Design System."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys


REPO_ROOT = Path(__file__).resolve().parents[4]
PLUGINS_DIR = REPO_ROOT / "plugins"


def _backend_source(plugin_id: str, template: str) -> str:
    if template == "logs":
        return f'''"""Backend for SquadPanel plugin: {plugin_id}."""

from __future__ import annotations

import time


def register(ctx):
    ctx.add_collector("summary", lambda: {{"status": "ok"}})

    def get_logs(req):
        lines = req.int_param("lines", 100, min_val=10, max_val=1000)
        q = req.param("q").lower()
        sample = [
            f"{{time.strftime('%Y-%m-%d %H:%M:%S')}} {plugin_id} INFO Plugin {plugin_id} ready",
        ]
        if q:
            sample = [ln for ln in sample if q in ln.lower()]
        return {{"lines": sample[-lines:]}}

    ctx.add_route("GET", "/logs", get_logs)
'''
    if template == "tables":
        return f'''"""Backend for SquadPanel plugin: {plugin_id}."""

from __future__ import annotations


def register(ctx):
    ctx.add_collector("summary", lambda: {{"primary": 0, "secondary": 0}})

    def list_sections(req):
        return {{"primary": [], "secondary": []}}

    ctx.add_route("GET", "/sections", list_sections)
'''
    return f'''"""Backend for SquadPanel plugin: {plugin_id}."""

from __future__ import annotations


def register(ctx):
    ctx.add_collector("summary", lambda: {{"count": 0}})

    def list_items(req):
        q = req.param("q").lower()
        items = []
        if q:
            items = [it for it in items if q in str(it.get("name", "")).lower()]
        return {{"items": items}}

    ctx.add_route("GET", "/items", list_items)
'''


def _frontend_source(plugin_id: str, display_name: str, icon: str, template: str) -> str:
    if template == "logs":
        return f'''window.SquadPanel?.definePlugin("{plugin_id}", {{
  pages: [
    {{
      id: "{plugin_id}-page",
      label: "{display_name}",
      icon: "{icon}",
      type: "logs",
      endpoint: "/logs",
      filters: [
        {{ type: "search", name: "q", placeholder: "Filtrer les logs…" }},
        {{
          type: "select",
          name: "lines",
          value: "100",
          options: [
            {{ value: "50", label: "50 lignes" }},
            {{ value: "100", label: "100 lignes" }},
            {{ value: "300", label: "300 lignes" }},
          ],
        }},
      ],
      lines: (d) => d.lines || [],
      meta: (d, node) => `${{node.name}} · ${{(d.lines || []).length}} ligne(s)`,
      empty: "Aucune entrée de log.",
    }},
  ],
}});
'''
    if template == "tables":
        return f'''window.SquadPanel?.definePlugin("{plugin_id}", {{
  pages: [
    {{
      id: "{plugin_id}-page",
      label: "{display_name}",
      icon: "{icon}",
      type: "tables",
      endpoint: "/sections",
      meta: (d, node) => `${{node.name}}`,
      sections: [
        {{
          title: "Section 1",
          rows: (d) => d.primary || [],
          empty: "Aucune entrée.",
          columns: [
            {{ key: "name", label: "Nom", bold: true }},
            {{ key: "status", label: "État", badge: (v) => (v === "ok" ? "ok" : "warn") }},
          ],
        }},
        {{
          title: "Section 2",
          rows: (d) => d.secondary || [],
          empty: "Aucune entrée.",
          columns: [
            {{ key: "name", label: "Nom", bold: true }},
            {{ key: "detail", label: "Détail", mono: true }},
          ],
        }},
      ],
    }},
  ],
}});
'''
    if template == "custom":
        return f'''window.SquadPanel?.definePlugin("{plugin_id}", {{
  widgets: [
    {{
      id: "{plugin_id}-widget",
      title: "{display_name}",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid([{{ value: s.count ?? 0, label: "éléments", tone: "accent" }}], {{
          header: kit.esc(node.name),
        }}),
    }},
  ],

  pages: [
    {{
      id: "{plugin_id}-page",
      label: "{display_name}",
      icon: "{icon}",
      mount(el, ctx) {{
        const {{ kit }} = ctx;
        const body = kit.h("div", {{ class: "spk-stack" }});
        el.appendChild(kit.card(body, {{ title: "{display_name}" }}));

        async function load() {{
          const node = ctx.node();
          if (!node) return;
          body.innerHTML = "";
          try {{
            const data = await ctx.api("/items");
            const items = data.items || [];
            if (!items.length) {{
              body.appendChild(kit.empty(`Aucune donnée sur ${{node.name}}.`, {{ icon: "{icon}" }}));
              return;
            }}
            body.appendChild(kit.miniList(items.map((x) => ({{ primary: x.name, right: x.value }}))));
          }} catch (err) {{
            body.appendChild(kit.empty(`Erreur : ${{err.message}}`, {{ icon: "alert-circle" }}));
          }}
        }}

        ctx.onNodeChange(load);
        load();
      }},
    }},
  ],
}});
'''
    return f'''window.SquadPanel?.definePlugin("{plugin_id}", {{
  badges: [
    {{
      collector: "summary",
      render: (s) => (s && s.count > 0 ? {{ text: `${{s.count}} items`, tone: "ok" }} : null),
    }},
  ],

  widgets: [
    {{
      id: "{plugin_id}-widget",
      title: "{display_name}",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid([{{ value: s.count ?? 0, label: "éléments", tone: "ok" }}], {{
          header: kit.esc(node.name),
        }}),
    }},
  ],

  pages: [
    {{
      id: "{plugin_id}-page",
      label: "{display_name}",
      icon: "{icon}",
      type: "table",
      endpoint: "/items",
      filters: [{{ type: "search", name: "q", placeholder: "Rechercher…" }}],
      rows: (d) => d.items || [],
      meta: (d, node) => `${{node.name}} · ${{(d.items || []).length}} élément(s)`,
      empty: "Aucun élément trouvé.",
      columns: [
        {{ key: "name", label: "Nom", bold: true }},
        {{ key: "status", label: "État", badge: (v) => (v === "ok" ? "ok" : "warn") }},
      ],
    }},
  ],
}});
'''


def main() -> int:
    parser = argparse.ArgumentParser(description="Scaffold a new SquadPanel plugin.")
    parser.add_argument("plugin_id", help="Lowercase hyphenated plugin ID (e.g. disk-smart)")
    parser.add_argument("--name", required=True, help="Human-readable plugin display name")
    parser.add_argument("--description", default="Plugin SquadPanel.", help="Short plugin description")
    parser.add_argument("--author", default="SquadPanel", help="Plugin author")
    parser.add_argument("--icon", default="box", help="Lucide icon name from web/ui.js")
    parser.add_argument(
        "--template",
        choices=("table", "tables", "logs", "custom"),
        default="table",
        help="Frontend page template type",
    )
    parser.add_argument("--force", action="store_true", help="Overwrite existing plugin directory")
    args = parser.parse_args()

    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,48}", args.plugin_id):
        print("Error: plugin_id must match ^[a-z0-9][a-z0-9-]{1,48}$", file=sys.stderr)
        return 2

    target = PLUGINS_DIR / args.plugin_id
    if target.exists() and not args.force:
        print(f"Error: {target} already exists (use --force to overwrite)", file=sys.stderr)
        return 1

    target.mkdir(parents=True, exist_ok=True)
    manifest = {
        "id": args.plugin_id,
        "name": args.name,
        "version": "1.0.0",
        "description": args.description,
        "author": args.author,
        "enabled": True,
        "backend": "backend.py",
        "frontend": {"script": "frontend.js"},
        "capabilities": ["routes", "collectors", "widgets", "pages"],
    }
    (target / "plugin.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (target / "backend.py").write_text(_backend_source(args.plugin_id, args.template), encoding="utf-8")
    (target / "frontend.js").write_text(
        _frontend_source(args.plugin_id, args.name, args.icon, args.template),
        encoding="utf-8",
    )
    print(f"Created plugin at {target}")
    print("Next: implement logic, then run validate_plugin.py and unit tests.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
