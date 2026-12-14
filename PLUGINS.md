# Guide de développement de plugins — SquadPanel Framework

Chaque plugin est un dossier dans `plugins/<plugin_id>/` contenant `plugin.json`, plus optionnellement `backend.py` et `frontend.js`.

Grâce au **Plugin Framework intégré au Core** (`SquadPanel.definePlugin` + `SquadPanel.kit` + classes `.spk-*` dans `styles.css`), un plugin complet **n'a pas besoin de fichier `style.css`** et hérite automatiquement du design system Graphite & Cobalt (clair/sombre, 6 accents, multi-serveurs transparent).

```text
plugins/
└── mon-plugin/
    ├── plugin.json     # Manifeste obligatoire
    ├── backend.py      # Optionnel : routes API + collecteurs de métriques
    └── frontend.js     # Optionnel : déclaration via SquadPanel.definePlugin(...)
```

*(Un fichier `style.css` reste optionnel si un plugin a vraiment besoin de règles CSS spécifiques.)*

## 1. Manifeste (`plugin.json`)

```json
{
  "id": "mon-plugin",
  "name": "Mon Plugin",
  "version": "1.0.0",
  "description": "Ajoute des fonctionnalités au dashboard.",
  "author": "Moi",
  "enabled": true,
  "backend": "backend.py",
  "frontend": {
    "script": "frontend.js"
  },
  "capabilities": ["routes", "collectors", "widgets", "pages"]
}
```

## 2. Backend (`backend.py`)

Exposez une fonction `register(ctx)` :

```python
def register(ctx):
    # Ajoute une valeur dans /api/metrics -> plugins.<id>.summary
    ctx.add_collector("summary", lambda: {"ok": True, "count": 42})

    # Monte GET /api/plugins/<id>/items
    def list_items(req):
        q = req.param("q")
        limit = req.int_param("limit", 50, min_val=1, max_val=200)
        saved = ctx.read_json("items.json", [])
        return {"items": saved[:limit], "query": q}

    ctx.add_route("GET", "/items", list_items)
```

Helpers disponibles :
- `req.param(name, default="")` et `req.int_param(name, default=0, min_val=None, max_val=None)`
- `req.json()` pour le corps JSON
- `ctx.read_json(filename, default)` et `ctx.write_json(filename, data)` (stockés dans `ctx.data_dir`)
- `ctx.get_config()` (bloc `"config"` du manifeste), `ctx.log("message")`, `ctx.plugin_dir`

## 3. Frontend (`frontend.js`) — Framework déclaratif (`definePlugin` + `kit`)

Déclarez vos thèmes, badges serveur, widgets et pages en un seul appel `SquadPanel.definePlugin(pluginId, spec)` :

```js
window.SquadPanel?.definePlugin("mon-plugin", {
  badges: [
    {
      collector: "summary",
      render: (s) => ({ text: `${s.count} items`, tone: "ok" }),
    },
  ],

  widgets: [
    {
      id: "mon-plugin-widget",
      title: "Mon résumé",
      collector: "summary", // lit automatiquement node.metrics.plugins["mon-plugin"].summary
      render: (s, node, kit) =>
        kit.kpiGrid([{ value: s.count, label: "éléments", tone: "ok" }], {
          header: kit.esc(node.name),
        }),
    },
  ],

  pages: [
    {
      id: "mon-plugin-page",
      label: "Mon Plugin",
      icon: "box",
      type: "table", // Templates intégrés : "table", "tables", "logs", "info", ou mount(el, ctx)
      endpoint: "/items", // Appelé automatiquement via SP.nodeApi sur le serveur actif !
      filters: [
        { type: "search", name: "q", placeholder: "Rechercher…" },
      ],
      rows: (d) => d.items || [],
      meta: (d, node) => `${node.name} · ${(d.items || []).length} élément(s)`,
      columns: [
        { key: "name", label: "Nom", bold: true },
        { key: "size", label: "Taille", mono: true, format: "bytes" },
        { key: "status", label: "État", badge: (v) => (v === "ok" ? "ok" : "warn") },
      ],
    },
  ],
});
```

### Templates de pages intégrés (`type`)
- **`"table"`** : barre d'outils (`search`, `text`, `select`, `switch`, `button`), bouton Actualiser, méta et tableau déclaratif avec auto-rafraîchissement au changement de serveur.
- **`"tables"`** : plusieurs tableaux empilés (`sections: [{ title, rows, columns, empty }]`), idéal pour des pages type Cron/Timers.
- **`"logs"`** : barre d'outils + visionneuse sombre `#141416` avec auto-scroll en bas.
- **`"info"`** : carte d'information prête à l'emploi.
- **`mount(el, ctx)`** : mode personnalisé libre avec `ctx.kit`, `ctx.api(subpath, opts)` (auto-scopé au plugin + serveur sélectionné), `ctx.node()`, et `ctx.onNodeChange(fn)` (nettoyé automatiquement).

### Composants pré-stylés (`SquadPanel.kit`)
- **Formatage** : `kit.fmt.bytes(n)`, `kit.fmt.date(ts, "full"|"short")`, `kit.fmt.tone(val, warn, danger)`
- **Widgets** : `kit.kpiGrid(...)`, `kit.bigStat(...)`, `kit.miniList(...)`, `kit.meterList(...)`, `kit.chipList(...)`
- **Pages & UI** : `kit.toolbar(...)`, `kit.table(...)`, `kit.codeView(...)`, `kit.breadcrumbs(...)`, `kit.formCard(...)`, `kit.promptModal(...)`, `kit.card(...)`, `kit.empty(...)`, `kit.badge(...)`, `kit.btn(...)`, `kit.iconBtn(...)`, `kit.h(tag, props, ...children)`
- **Interactions** : `kit.toast(msg, tone)`, `kit.confirm({ title, message, danger })`, `kit.icon(name, size)`

*(Les primitives bas niveau `SquadPanel.registerWidget`, `registerPage`, `registerNodeBadge`, `registerTheme` et `nodeApi` restent 100% compatibles.)*

Consultez les plugins existants dans `plugins/` (ex. `plugins/processes/`, `plugins/journal-logs/`, `plugins/file-explorer/`).
