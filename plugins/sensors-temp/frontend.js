window.SquadPanel?.definePlugin("sensors-temp", {
  badges: [
    {
      collector: "temps",
      render: (data, _node, kit) =>
        typeof data.max_celsius === "number"
          ? { text: `${data.max_celsius.toFixed(0)}°C`, tone: kit.fmt.tone(data.max_celsius) }
          : null,
    },
  ],

  widgets: [
    {
      id: "sensors-temp-widget",
      title: "Températures",
      collector: "temps",
      waitText: "En attente des capteurs…",
      render(data, node, kit) {
        const sensors = data.sensors || [];
        if (!sensors.length) {
          return kit.empty(`Aucune sonde thermique exposée sur ${node.name} (VM / cloud).`);
        }
        return kit.meterList(
          sensors.slice(0, 6).map((s) => ({
            label: s.label,
            value: s.celsius,
            valueText: `${s.celsius.toFixed(1)}°C`,
            tone: kit.fmt.tone(s.celsius),
          })),
          { header: `${kit.esc(node.name)} · max <strong>${data.max_celsius}°C</strong>` }
        );
      },
    },
  ],
});
