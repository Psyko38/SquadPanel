window.SquadPanel?.definePlugin("disks-smart", {
  widgets: [
    {
      id: "disks-smart-widget",
      title: "Stockage & Partitions",
      collector: "summary",
      render: (s, node, kit) =>
        kit.meterList(
          (s.mounts || []).map((m) => ({
            label: m.mount,
            value: m.percent,
            display: `${m.percent}%`,
            tone: kit.fmt.tone(m.percent, 75, 90),
          })),
          { header: `${kit.esc(node.name)} · ${s.count ?? 0} montage(s)`, max: 100, empty: "Aucun disque détecté." }
        ),
    },
  ],

  pages: [
    {
      id: "disks-smart-page",
      label: "Disques & S.M.A.R.T.",
      icon: "hard-drive",
      type: "tables",
      endpoint: "/overview",
      meta: (d, node) =>
        `${node.name} · ${(d.mounts || []).length} partition(s) · ${(d.devices || []).length} disque(s) · RAID: ${d.raid || "n/a"}`,
      sections: [
        {
          title: "Partitions & Montages",
          rows: (d) => d.mounts || [],
          empty: "Aucune partition montée détectée.",
          columns: [
            { key: "mount", label: "Point de montage", bold: true, mono: true },
            { key: "device", label: "Périphérique", mono: true },
            { key: "fstype", label: "FS", mono: true },
            { key: "used_bytes", label: "Utilisé", mono: true, format: "bytes" },
            { key: "free_bytes", label: "Libre", mono: true, format: "bytes" },
            { key: "total_bytes", label: "Total", mono: true, format: "bytes" },
            {
              key: "percent",
              label: "Usage",
              mono: true,
              badge: (v) => (Number(v) >= 90 ? "danger" : Number(v) >= 75 ? "warn" : "ok"),
              render: (r, kit) => kit.badge(`${r.percent}%`, kit.fmt.tone(r.percent, 75, 90)),
            },
          ],
        },
        {
          title: "Disques physiques, I/O & S.M.A.R.T.",
          rows: (d) => d.devices || [],
          empty: "Aucun périphérique bloc détecté.",
          columns: [
            { key: "name", label: "Disque", bold: true, mono: true },
            { key: "size_bytes", label: "Capacité", mono: true, format: "bytes" },
            { key: "read_bytes", label: "Lu (depuis boot)", mono: true, format: "bytes" },
            { key: "written_bytes", label: "Écrit (depuis boot)", mono: true, format: "bytes" },
            {
              key: "smart",
              label: "S.M.A.R.T.",
              badge: (v) => (v === "PASSED" ? "ok" : v === "FAILED" ? "danger" : "warn"),
            },
          ],
        },
      ],
    },
  ],
});
