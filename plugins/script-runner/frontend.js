window.SquadPanel?.definePlugin("script-runner", {
  widgets: [
    {
      id: "script-runner-widget",
      title: "Scripts rapides",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid([{ value: s.count ?? 0, label: "scripts prêts", tone: "accent" }], {
          header: kit.esc(node.name),
        }),
    },
  ],

  pages: [
    {
      id: "script-runner-page",
      label: "Scripts",
      icon: "play",
      mount(el, ctx) {
        const { kit, sp } = ctx;
        const { h, toast, confirm } = kit;

        const outHead = h("div", { class: "muted mono", text: "Sélectionnez un script pour l'exécuter." });
        const outView = kit.codeView("");

        async function runOnActive(script) {
          const node = ctx.node();
          if (!node) return;
          outHead.textContent = `Exécution de « ${script.name} » sur ${node.name}…`;
          outView.setText("Exécution en cours…");
          try {
            const res = await ctx.api("/run", { method: "POST", body: { id: script.id, command: script.command } });
            outHead.textContent = `${node.name} · ${script.name} · code ${res.returncode} · ${res.duration_ms} ms`;
            outView.setText(res.output || "(aucune sortie)");
            toast(`Terminé sur ${node.name} (code ${res.returncode})`, res.ok ? "ok" : "danger", 2200);
          } catch (err) {
            outHead.textContent = `Erreur sur ${node.name}`;
            outView.setText(err.message);
            toast(`Erreur : ${err.message}`, "danger");
          }
        }

        async function runOnCluster(script) {
          const onlineNodes = (sp.getState().nodes || []).filter((n) => n.status === "online");
          if (!onlineNodes.length) {
            toast("Aucun serveur en ligne", "danger");
            return;
          }
          const ok = await confirm({
            title: `Exécuter sur tout le cluster (${onlineNodes.length})`,
            message: `Lancer « ${script.name} » (${script.command}) en parallèle sur ${onlineNodes.map((n) => n.name).join(", ")} ?`,
            confirmLabel: "Exécuter partout",
          });
          if (!ok) return;

          outHead.textContent = `Exécution cluster de « ${script.name} » sur ${onlineNodes.length} serveur(s)…`;
          outView.setText("Exécution parallèle en cours…");

          const results = await Promise.all(
            onlineNodes.map(async (n) => {
              try {
                const res = await sp.nodeApi(n.id, "/plugins/script-runner/run", {
                  method: "POST",
                  body: { command: script.command },
                });
                return `=== ${n.name} [OK code=${res.returncode} · ${res.duration_ms}ms] ===\n${res.output || "(vide)"}`;
              } catch (err) {
                return `=== ${n.name} [ERREUR] ===\n${err.message}`;
              }
            })
          );
          outHead.textContent = `Cluster · ${script.name} · ${onlineNodes.length} serveur(s)`;
          outView.setText(results.join("\n\n"));
          toast(`Exécution terminée sur ${onlineNodes.length} serveur(s)`, "ok");
        }

        const tbl = kit.table({
          empty: "Aucun script enregistré.",
          columns: [
            { key: "name", label: "Nom", bold: true },
            { key: "command", label: "Commande", mono: true },
            { key: "description", label: "Description" },
            {
              key: "actions",
              label: "Exécution",
              sortable: false,
              render: (r) =>
                h(
                  "div",
                  { class: "spk-row-actions" },
                  kit.btn({
                    label: "Lancer",
                    icon: "play",
                    variant: "primary",
                    size: "sm",
                    onClick: () => runOnActive(r),
                  }),
                  kit.btn({
                    label: "Cluster",
                    icon: "server",
                    size: "sm",
                    title: "Exécuter en parallèle sur tous les serveurs en ligne",
                    onClick: () => runOnCluster(r),
                  }),
                  kit.iconBtn({
                    icon: "trash-2",
                    title: "Supprimer",
                    danger: true,
                    async onClick() {
                      const ok = await confirm({
                        title: "Supprimer le script",
                        message: `Supprimer « ${r.name} » ?`,
                        confirmLabel: "Supprimer",
                        danger: true,
                      });
                      if (!ok) return;
                      await ctx.api(`/scripts?id=${encodeURIComponent(r.id)}`, { method: "DELETE" });
                      toast("Script supprimé", "ok");
                      load();
                    },
                  })
                ),
            },
          ],
        });

        const tb = kit.toolbar({ onRefresh: () => load() });
        const addForm = kit.formCard({
          title: "Nouveau script favori",
          submitLabel: "Enregistrer",
          submitIcon: "plus",
          fields: [
            { name: "name", label: "Nom", placeholder: "Ex: Redémarrer Nginx", required: true },
            { name: "command", label: "Commande shell", placeholder: "Ex: df -h && free -h", required: true },
            { name: "description", label: "Description", placeholder: "Optionnel" },
          ],
          async onSubmit(vals) {
            await ctx.api("/scripts", { method: "POST", body: vals });
            toast(`Script "${vals.name}" enregistré`, "ok");
            addForm.reset();
            load();
          },
        });

        el.appendChild(
          h(
            "div",
            { class: "spk-stack" },
            tb.el,
            kit.card(tbl.el, { pad: false }),
            kit.card(h("div", { class: "spk-stack" }, outHead, outView.el), { title: "Sortie d'exécution" }),
            addForm.el
          )
        );

        async function load() {
          const node = ctx.node();
          if (!node) return;
          try {
            const data = await ctx.api("/scripts");
            tbl.setRows(data.scripts || []);
            tb.setMeta(`${node.name} · ${(data.scripts || []).length} script(s)`);
          } catch (err) {
            tb.setMeta(`Erreur : ${err.message}`);
          }
        }

        ctx.onNodeChange(load);
        load();
      },
    },
  ],
});
