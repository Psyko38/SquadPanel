window.SquadPanel?.definePlugin("example-starter", {
  themes: [
    {
      id: "terminal-emerald",
      name: "Terminal Emerald (Plugin)",
      base: "dark",
      vars: {
        "--surface-canvas": "#060d0a",
        "--surface-subtle": "#0b1612",
        "--surface-elevated": "#0f1e18",
        "--accent": "#10b981",
        "--accent-hover": "#34d399",
      },
    },
  ],

  badges: [
    {
      collector: "process_count",
      render: (procs) => (typeof procs === "number" ? { text: `${procs} procs`, tone: "ok" } : null),
    },
  ],

  widgets: [
    {
      id: "example-starter-widget",
      title: "Processus Linux (Plugin Exemple)",
      collector: "process_count",
      requireOnline: true,
      render(procs, node, kit, { api }) {
        return kit.bigStat({
          header: `Serveur actif : <strong>${kit.esc(node.name)}</strong>`,
          value: procs ?? "—",
          subtitle: "processus actifs dans /proc",
          action: {
            label: "Tester /ping",
            icon: "zap",
            async onClick({ setOutput }) {
              setOutput("Appel API…");
              try {
                const res = await api("/ping");
                setOutput(res);
                kit.toast(`Ping réussi sur ${node.name}`, "ok", 2000);
              } catch (err) {
                setOutput(`Erreur: ${err.message}`);
                kit.toast(`Erreur ping: ${err.message}`, "danger");
              }
            },
          },
        });
      },
    },
  ],

  pages: [
    {
      id: "example-starter-page",
      label: "Plugin Exemple",
      icon: "zap",
      type: "info",
      title: "Page dédiée injectée par example-starter",
      render: (ctx, kit) =>
        kit.h(
          "div",
          { class: "spk-stack spk-stack-sm" },
          kit.h("p", {
            class: "muted",
            style: { margin: "0" },
            text: "Ce plugin démontre le framework SquadPanel : widget, page, badge serveur, collecteur backend et thème personnalisé sans aucune feuille CSS dédiée.",
          }),
          kit.h("p", {
            class: "muted",
            style: { margin: "0" },
            html: `Serveurs actuellement supervisés : <strong>${ctx.nodes.length}</strong>`,
          })
        ),
    },
  ],
});
