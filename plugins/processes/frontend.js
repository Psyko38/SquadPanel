window.SquadPanel?.definePlugin("processes", {
  widgets: [
    {
      id: "processes-top-mem",
      title: "Top Processus (RAM)",
      collector: "summary",
      waitText: "En attente des données processus…",
      render(summary, node, kit) {
        return kit.miniList(
          (summary.top_mem || []).map((p) => ({
            title: p.name,
            meta: `#${p.pid} · ${p.user}`,
            value: kit.fmt.bytes(p.rss_bytes),
          })),
          { header: `${kit.esc(node.name)} — <strong>${summary.total}</strong> processus (${summary.running} en exécution)` }
        );
      },
    },
  ],

  pages: [
    {
      id: "processes-page",
      label: "Processus",
      icon: "cpu",
      type: "table",
      endpoint: "/list",
      params: { limit: 80 },
      filters: [
        { type: "search", name: "q", placeholder: "Filtrer par nom, PID, user, commande…" },
        {
          type: "select",
          name: "sort",
          value: "mem",
          ariaLabel: "Trier les processus",
          options: [
            { value: "mem", label: "Trier : RAM" },
            { value: "threads", label: "Trier : Threads" },
            { value: "name", label: "Trier : Nom" },
            { value: "pid", label: "Trier : PID" },
          ],
        },
      ],
      rows: (d) => d.processes || [],
      meta: (d, node) => `${node.name} · ${d.total} processus`,
      columns: [
        { key: "pid", label: "PID", mono: true },
        { key: "name", label: "Nom", bold: true },
        { key: "user", label: "User", mono: true },
        { key: "state", label: "État", badge: (v) => (v === "R" ? "ok" : "") },
        { key: "threads", label: "Threads", mono: true },
        { key: "rss_bytes", label: "RAM (RSS)", mono: true, format: "bytes" },
        { key: "cmdline", label: "Commande", mono: true, muted: true, truncate: true },
      ],
    },
  ],
});
