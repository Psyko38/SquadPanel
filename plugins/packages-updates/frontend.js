window.SquadPanel?.definePlugin("packages-updates", {
  badges: [
    {
      collector: "summary",
      render: (s) => {
        if (!s || !s.count) return null;
        return {
          text: `${s.count} maj${s.security_count ? ` (${s.security_count} séc.)` : ""}`,
          tone: s.security_count > 0 ? "danger" : "warn",
        };
      },
    },
  ],

  widgets: [
    {
      id: "packages-updates-widget",
      title: "Mises à jour Linux",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid(
          [
            { value: s.count ?? 0, label: "paquets", tone: s.count > 0 ? "warn" : "ok" },
            { value: s.security_count ?? 0, label: "sécurité", tone: s.security_count > 0 ? "danger" : "ok" },
            { value: s.manager || "—", label: "gestionnaire" },
          ],
          { header: kit.esc(node.name) }
        ),
    },
  ],

  pages: [
    {
      id: "packages-updates-page",
      label: "Mises à jour",
      icon: "package",
      type: "table",
      endpoint: "/list",
      filters: [
        { type: "search", name: "q", placeholder: "Filtrer un paquet…" },
        {
          type: "select",
          name: "kind",
          value: "",
          options: [
            { value: "", label: "Tous les types" },
            { value: "security", label: "Sécurité" },
            { value: "standard", label: "Standard" },
          ],
        },
        {
          type: "button",
          label: "Rescanner",
          icon: "refresh-cw",
          onClick: async (reload, ctx) => {
            await ctx.api("/list?refresh=1");
            ctx.kit.toast("Liste des paquets mise à jour", "ok", 1800);
            reload();
          },
        },
      ],
      rows: (d) => d.items || [],
      meta: (d, node) =>
        `${node.name} · ${d.manager || "n/a"} · ${d.total ?? 0} mise(s) à jour (${d.security_count ?? 0} sécurité)`,
      empty: "Système à jour (aucun paquet en attente).",
      columns: [
        { key: "name", label: "Paquet", bold: true },
        { key: "current", label: "Actuelle", mono: true },
        { key: "available", label: "Disponible", mono: true },
        { key: "repo", label: "Dépôt", mono: true },
        {
          key: "kind",
          label: "Type",
          badge: (v) => (v === "security" ? "danger" : "accent"),
        },
      ],
    },
  ],
});
