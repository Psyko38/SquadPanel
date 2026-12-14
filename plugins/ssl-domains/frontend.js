window.SquadPanel?.definePlugin("ssl-domains", {
  widgets: [
    {
      id: "ssl-domains-widget",
      title: "Domaines & SSL",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid(
          [
            { value: s.proxy_sites ?? 0, label: "reverse proxy", tone: "accent" },
            { value: s.watched ?? 0, label: "surveillés", tone: "ok" },
          ],
          { header: kit.esc(node.name) }
        ),
    },
  ],

  pages: [
    {
      id: "ssl-domains-page",
      label: "Proxy & SSL",
      icon: "lock",
      mount(el, ctx) {
        const { kit } = ctx;
        const { h, toast } = kit;
        let lastChecked = false;

        const tbl = kit.table({
          empty: "Aucun site Nginx/Caddy/Apache ni domaine surveillé. Ajoutez un domaine ci-dessous.",
          columns: [
            { key: "host", label: "Domaine", bold: true, mono: true },
            { key: "port", label: "Port", mono: true },
            { key: "source", label: "Source", mono: true },
            {
              key: "days_left",
              label: "Expiration SSL",
              mono: true,
              render: (r) => {
                if (r.days_left !== null && r.days_left !== undefined) {
                  const tone = r.days_left <= 14 ? "danger" : r.days_left <= 30 ? "warn" : "ok";
                  return kit.badge(`${r.days_left} j (${r.expires})`, tone);
                }
                return kit.badge(r.error ? `Erreur: ${r.error}` : r.status, r.error ? "danger" : "");
              },
            },
            { key: "issuer", label: "Émetteur" },
            {
              key: "actions",
              label: "Actions",
              sortable: false,
              render: (r) =>
                r.removable
                  ? kit.iconBtn({
                      icon: "trash-2",
                      title: "Retirer",
                      danger: true,
                      async onClick() {
                        await ctx.api(`/domains?host=${encodeURIComponent(r.host)}`, { method: "DELETE" });
                        toast(`Domaine "${r.host}" retiré`, "ok");
                        load(lastChecked);
                      },
                    })
                  : h("span", { class: "muted", text: "auto" }),
            },
          ],
        });

        const tb = kit.toolbar({
          controls: [
            {
              type: "button",
              label: "Vérifier les certificats TLS",
              icon: "shield",
              variant: "primary",
              onClick: () => load(true),
            },
          ],
          onRefresh: () => load(lastChecked),
        });

        const addForm = kit.formCard({
          title: "Surveiller un domaine HTTPS",
          submitLabel: "Ajouter",
          submitIcon: "plus",
          fields: [
            { name: "host", label: "Domaine (ou domaine:port)", placeholder: "ex: example.com", required: true },
          ],
          async onSubmit(vals) {
            await ctx.api("/domains", { method: "POST", body: { host: vals.host } });
            toast(`Domaine "${vals.host}" ajouté`, "ok");
            addForm.reset();
            load(true);
          },
        });

        el.appendChild(h("div", { class: "spk-stack" }, tb.el, kit.card(tbl.el, { pad: false }), addForm.el));

        async function load(check = false) {
          const node = ctx.node();
          if (!node) return;
          lastChecked = check;
          tb.setMeta(check ? `Vérification TLS en cours sur ${node.name}…` : `Chargement sur ${node.name}…`);
          try {
            const data = await ctx.api(`/domains?check=${check ? "1" : "0"}`);
            tbl.setRows(data.items || []);
            tb.setMeta(`${node.name} · ${(data.items || []).length} domaine(s)${check ? " · TLS vérifié" : ""}`);
          } catch (err) {
            tb.setMeta(`Erreur : ${err.message}`);
          }
        }

        ctx.onNodeChange(() => load(false));
        load(false);
      },
    },
  ],
});
