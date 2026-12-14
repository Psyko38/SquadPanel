window.SquadPanel?.definePlugin("systemd-services", {
  badges: [
    {
      collector: "counts",
      render: (c) =>
        !c.available
          ? null
          : c.failed > 0
            ? { text: `${c.failed} svc failed`, tone: "danger" }
            : { text: `${c.active} svc ok`, tone: "ok" },
    },
  ],

  widgets: [
    {
      id: "systemd-summary-widget",
      title: "Services Systemd",
      collector: "counts",
      render(c, node, kit) {
        if (!c.available) return kit.empty(c.error || "systemd non disponible");
        return kit.kpiGrid(
          [
            { value: c.active, label: "actifs", tone: "ok" },
            { value: c.failed, label: "échoués", tone: c.failed > 0 ? "danger" : "" },
            { value: c.total, label: "total" },
          ],
          { header: kit.esc(node.name) }
        );
      },
    },
  ],

  pages: [
    {
      id: "systemd-services-page",
      label: "Services",
      icon: "activity",
      type: "table",
      endpoint: "/units",
      filters: [
        { type: "search", name: "q", placeholder: "Rechercher un service (ssh, nginx, cron…)" },
        {
          type: "select",
          name: "state",
          value: "all",
          ariaLabel: "Filtrer par état",
          options: [
            { value: "all", label: "Tous les états" },
            { value: "active", label: "Actifs", dot: "online" },
            { value: "failed", label: "En échec", dot: "offline" },
            { value: "inactive", label: "Inactifs" },
          ],
        },
      ],
      checkAvailable: (d) => (!d.available ? d.error || "systemd indisponible" : null),
      rows: (d) => d.units || [],
      meta: (d, node) => `${node.name} · ${d.total} services`,
      columns: [
        { key: "unit", label: "Service", mono: true, bold: true },
        { key: "active", label: "État", badge: (v) => (v === "active" ? "ok" : v === "failed" ? "danger" : "") },
        { key: "sub", label: "Sous-état", mono: true, muted: true },
        { key: "description", label: "Description", muted: true },
      ],
    },
  ],
});
