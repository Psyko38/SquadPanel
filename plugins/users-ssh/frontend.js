window.SquadPanel?.definePlugin("users-ssh", {
  widgets: [
    {
      id: "users-ssh-widget",
      title: "Sessions & Clés SSH",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid(
          [
            { value: s.sessions ?? 0, label: "sessions actives", tone: "ok" },
            { value: s.ssh_keys ?? 0, label: "clés SSH", tone: "accent" },
          ],
          { header: kit.esc(node.name) }
        ),
    },
  ],

  pages: [
    {
      id: "users-ssh-page",
      label: "Utilisateurs & SSH",
      icon: "users",
      mount(el, ctx) {
        const { kit } = ctx;
        const { h, toast, confirm } = kit;

        const sessionsTbl = kit.table({
          compact: true,
          empty: "Aucune session interactive active.",
          columns: [
            { key: "user", label: "Utilisateur", bold: true },
            { key: "tty", label: "TTY", mono: true },
            { key: "since", label: "Connecté depuis", mono: true },
            { key: "from", label: "Origine", mono: true },
          ],
        });

        const keysTbl = kit.table({
          compact: true,
          empty: "Aucune clé publique trouvée dans ~/.ssh/authorized_keys.",
          columns: [
            { key: "type", label: "Type", mono: true },
            { key: "comment", label: "Commentaire", bold: true },
            { key: "preview", label: "Clé", mono: true },
            { key: "fingerprint", label: "Empreinte", mono: true },
            {
              key: "actions",
              label: "Actions",
              sortable: false,
              render: (r) =>
                kit.iconBtn({
                  icon: "trash-2",
                  title: "Révoquer cette clé SSH",
                  danger: true,
                  async onClick() {
                    const ok = await confirm({
                      title: "Révoquer la clé SSH",
                      message: `Retirer la clé « ${r.comment} » (${r.fingerprint}) de authorized_keys ?`,
                      confirmLabel: "Révoquer",
                      danger: true,
                    });
                    if (!ok) return;
                    await ctx.api(`/ssh-keys?id=${encodeURIComponent(r.id)}`, { method: "DELETE" });
                    toast("Clé SSH révoquée", "ok");
                    load();
                  },
                }),
            },
          ],
        });

        const historyTbl = kit.table({
          compact: true,
          empty: "Historique indisponible.",
          columns: [
            { key: "user", label: "Utilisateur", bold: true },
            { key: "tty", label: "TTY", mono: true },
            { key: "host", label: "Hôte / IP", mono: true },
            { key: "detail", label: "Date / Durée", mono: true },
          ],
        });

        const addKeyForm = kit.formCard({
          title: "Ajouter une clé publique SSH (~/.ssh/authorized_keys)",
          submitLabel: "Autoriser la clé",
          submitIcon: "key",
          fields: [
            { name: "key", label: "Clé publique (ssh-ed25519 / ssh-rsa…)", placeholder: "ssh-ed25519 AAAA... user@host", required: true },
          ],
          async onSubmit(vals) {
            await ctx.api("/ssh-keys", { method: "POST", body: { key: vals.key } });
            toast("Clé SSH ajoutée", "ok");
            addKeyForm.reset();
            load();
          },
        });

        const tb = kit.toolbar({ onRefresh: () => load() });

        el.appendChild(
          h(
            "div",
            { class: "spk-stack" },
            tb.el,
            kit.card(sessionsTbl.el, { title: "Sessions actives", pad: true }),
            kit.card(keysTbl.el, { title: "Clés SSH autorisées", pad: true }),
            addKeyForm.el,
            kit.card(historyTbl.el, { title: "Dernières connexions (last)", pad: true })
          )
        );

        async function load() {
          const node = ctx.node();
          if (!node) return;
          try {
            const data = await ctx.api("/overview");
            sessionsTbl.setRows(data.sessions || []);
            keysTbl.setRows(data.ssh_keys || []);
            historyTbl.setRows(data.history || []);
            tb.setMeta(
              `${node.name} · ${(data.sessions || []).length} session(s) · ${(data.ssh_keys || []).length} clé(s) · ${data.authorized_keys_path || ""}`
            );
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
