window.SquadPanel?.definePlugin("journal-logs", {
  pages: [
    {
      id: "journal-logs-page",
      label: "Logs",
      icon: "file-text",
      type: "logs",
      endpoint: "/tail",
      filters: [
        { type: "text", name: "unit", placeholder: "Unité systemd (optionnel, ex: ssh, nginx)" },
        {
          type: "select",
          name: "priority",
          value: "",
          ariaLabel: "Sévérité",
          options: [
            { value: "", label: "Toutes sévérités" },
            { value: "err", label: "Erreurs (err+)", dot: "offline" },
            { value: "warning", label: "Avertissements", dot: "error" },
            { value: "info", label: "Info+" },
          ],
        },
        {
          type: "select",
          name: "lines",
          value: "100",
          ariaLabel: "Nombre de lignes",
          options: [
            { value: "50", label: "50 lignes" },
            { value: "100", label: "100 lignes" },
            { value: "250", label: "250 lignes" },
          ],
        },
      ],
      errorMeta: (d, node) => `${node.name} · ${d.source}`,
      meta: (d, node, lines) => `${node.name} · ${d.source} (${lines.length} lignes)`,
    },
  ],
});
