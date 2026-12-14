window.SquadPanel?.definePlugin("cron-timers", {
  pages: [
    {
      id: "cron-timers-page",
      label: "Tâches Cron",
      icon: "clock",
      type: "tables",
      endpoint: "/list",
      meta: (d, node) => `${node.name} · ${(d.timers || []).length} timers · ${(d.crons || []).length} crons`,
      sections: [
        {
          title: "Systemd Timers",
          rows: (d) => d.timers || [],
          empty: "Aucun timer systemd trouvé.",
          columns: [
            { key: "unit", label: "Timer", mono: true, bold: true },
            { key: "activates", label: "Active", mono: true },
            { key: "timing", label: "Prochaine / Dernière exécution", mono: true, muted: true },
          ],
        },
        {
          title: "Crontabs système (/etc/crontab & /etc/cron.d)",
          rows: (d) => d.crons || [],
          empty: "Aucune tâche cron système détectée.",
          columns: [
            { key: "schedule", label: "Planning", mono: true, badge: "accent" },
            { key: "user", label: "User", mono: true },
            { key: "command", label: "Commande", mono: true },
            { key: "source", label: "Source", mono: true, muted: true },
          ],
        },
      ],
    },
  ],
});
