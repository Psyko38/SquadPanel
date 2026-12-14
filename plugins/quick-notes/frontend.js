window.SquadPanel?.definePlugin("quick-notes", {
  widgets: [
    {
      id: "quick-notes-widget",
      title: "Dernière note serveur",
      collector: "summary",
      render(summary, node, kit) {
        if (!summary.latest) {
          return kit.h("p", {
            class: "muted",
            style: { margin: "0" },
            html: `Aucune note enregistrée sur <strong>${kit.esc(node.name)}</strong>. Ouvrez l'onglet <strong>Notes</strong> pour en ajouter.`,
          });
        }
        return kit.h(
          "div",
          { class: "spk-stack spk-stack-sm" },
          kit.h(
            "div",
            { class: "spk-row spk-row-between" },
            kit.h("strong", { text: summary.latest.title }),
            kit.badge(`${summary.count} note(s)`)
          ),
          kit.h("p", { class: "spk-note-body", text: summary.latest.body || "—" })
        );
      },
    },
  ],

  pages: [
    {
      id: "quick-notes-page",
      label: "Notes",
      icon: "sticky-note",
      mount(el, ctx) {
        const { kit } = ctx;
        const listEl = kit.h("div", { class: "spk-stack" });

        const form = kit.formCard({
          title: "Nouvelle note",
          submitLabel: "Enregistrer",
          submitIcon: "plus",
          fields: [
            { name: "title", label: "Titre", required: true, placeholder: "ex: Procédure de redémarrage Nginx" },
            { name: "body", label: "Contenu", type: "textarea", rows: 4, placeholder: "Commandes, ports, rappels…" },
          ],
          async onSubmit(values) {
            try {
              await ctx.api("/items", { method: "POST", body: values });
              form.reset();
              kit.toast("Note enregistrée", "ok");
              load();
            } catch (err) {
              kit.toast(`Erreur: ${err.message}`, "danger");
            }
          },
        });

        el.appendChild(kit.h("div", { class: "spk-split-aside" }, form.el, listEl));

        async function load() {
          const node = ctx.node();
          if (!node) return;
          form.setTitle(`Nouvelle note sur ${node.name}`);
          try {
            const data = await ctx.api("/items");
            const notes = data.notes || [];
            listEl.innerHTML = "";
            if (!notes.length) {
              listEl.appendChild(kit.card(kit.empty("Aucune note sur ce serveur.")));
              return;
            }
            for (const n of notes) {
              const delBtn = kit.btn({
                label: "Supprimer",
                icon: "trash-2",
                variant: "danger",
                size: "sm",
                async onClick() {
                  const ok = await kit.confirm({
                    title: "Supprimer la note",
                    message: "Cette note sera définitivement supprimée de ce serveur.",
                    confirmLabel: "Supprimer",
                    danger: true,
                  });
                  if (!ok) return;
                  await ctx.api(`/items?id=${encodeURIComponent(n.id)}`, { method: "DELETE" });
                  kit.toast("Note supprimée", "ok");
                  load();
                },
              });
              listEl.appendChild(
                kit.card([
                  kit.h(
                    "div",
                    { class: "spk-row spk-row-between", style: { marginBottom: "8px", alignItems: "flex-start" } },
                    kit.h(
                      "div",
                      null,
                      kit.h("strong", { text: n.title }),
                      kit.h("div", { class: "muted mono", text: kit.fmt.date(n.created_at) })
                    ),
                    delBtn
                  ),
                  kit.h("pre", { class: "spk-note-body", text: n.body || "" }),
                ])
              );
            }
          } catch (err) {
            listEl.innerHTML = `<div class="plugin-error">${kit.esc(err.message)}</div>`;
          }
        }

        ctx.onNodeChange(load);
        load();
      },
    },
  ],
});
