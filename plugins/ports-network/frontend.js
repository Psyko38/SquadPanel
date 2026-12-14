window.SquadPanel?.definePlugin("ports-network", {
  badges: [
    {
      collector: "summary",
      render: (s) => ({ text: `${s.listening_count} ports`, tone: "" }),
    },
  ],

  widgets: [
    {
      id: "ports-summary-widget",
      title: "Ports en écoute",
      collector: "summary",
      render(s, node, kit) {
        return kit.chipList(
          (s.ports || []).map((p) => `:${p}`),
          {
            header: `${kit.esc(node.name)} · <strong>${s.established}</strong> établies · ${s.time_wait} TIME_WAIT`,
            empty: "Aucun port en écoute",
          }
        );
      },
    },
  ],

  pages: [
    {
      id: "ports-network-page",
      label: "Ports & Réseau",
      icon: "network",
      type: "table",
      endpoint: "/sockets",
      filters: [
        {
          type: "select",
          name: "proto",
          value: "all",
          ariaLabel: "Protocole",
          options: [
            { value: "all", label: "Tous protocoles" },
            { value: "tcp", label: "TCP (IPv4)" },
            { value: "tcp6", label: "TCP (IPv6)" },
            { value: "udp", label: "UDP (IPv4)" },
            { value: "udp6", label: "UDP (IPv6)" },
          ],
        },
      ],
      rows: (d) => d.listening || [],
      meta: (d, node) => `${node.name} · ${d.listening_count} en écoute · ${d.established} établies`,
      columns: [
        { key: "proto", label: "Protocole", render: (r, kit) => kit.badge(r.proto.toUpperCase()) },
        { key: "address", label: "Adresse locale", mono: true },
        { key: "port", label: "Port", mono: true, render: (r, kit) => kit.h("strong", { text: `:${r.port}` }) },
        { key: "state", label: "État", badge: "ok" },
      ],
    },
  ],
});
