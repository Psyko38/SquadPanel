window.SquadPanel?.definePlugin("firewall-security", {
  widgets: [
    {
      id: "firewall-security-widget",
      title: "Pare-feu & Fail2ban",
      collector: "summary",
      render: (s, node, kit) =>
        kit.chipList(
          [
            s.ufw ? "ufw présent" : null,
            s.nft ? "nftables présent" : null,
            s.fail2ban ? "fail2ban présent" : null,
          ].filter(Boolean),
          { header: kit.esc(node.name), empty: "Aucun outil pare-feu détecté.", tone: "ok" }
        ),
    },
  ],

  pages: [
    {
      id: "firewall-security-page",
      label: "Pare-feu",
      icon: "flame",
      type: "tables",
      endpoint: "/status",
      meta: (d, node) => {
        const fw = d.firewall || {};
        const f2b = d.fail2ban || {};
        const fwState = fw.active ? "actif" : fw.note || "inactif";
        return `${node.name} · ${fw.backend || "aucun"} (${fwState}) · Fail2ban: ${f2b.banned_count ?? 0} bannie(s)`;
      },
      sections: [
        {
          title: "Règles Pare-feu",
          rows: (d) => d.firewall?.rules || [],
          empty: "Aucune règle lisible (exécutez SquadPanel avec les permissions adaptées ou vérifiez ufw/nftables).",
          columns: [
            { key: "num", label: "#", mono: true },
            { key: "target", label: "Port / Cible", bold: true, mono: true },
            {
              key: "action",
              label: "Action",
              badge: (v) =>
                String(v).startsWith("ALLOW")
                  ? "ok"
                  : String(v).startsWith("DENY") || String(v).startsWith("REJECT")
                  ? "danger"
                  : "warn",
            },
            { key: "source", label: "Source", mono: true },
          ],
        },
        {
          title: "Fail2ban (Jails & IP bannies)",
          rows: (d) => d.fail2ban?.jails || [],
          empty: "Aucune jail Fail2ban active ou détectée.",
          columns: [
            { key: "jail", label: "Jail", bold: true },
            {
              key: "banned",
              label: "Bannies",
              mono: true,
              badge: (v) => (Number(v) > 0 ? "danger" : "ok"),
            },
            { key: "ips", label: "Adresses IP", mono: true },
          ],
        },
      ],
    },
  ],
});
