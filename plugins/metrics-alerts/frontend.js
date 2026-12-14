window.SquadPanel?.definePlugin("metrics-alerts", {
  badges: [
    {
      collector: "summary",
      render: (s) =>
        s && s.active_alerts > 0
          ? { text: `${s.active_alerts} alerte${s.active_alerts > 1 ? "s" : ""}`, tone: "danger" }
          : null,
    },
  ],

  widgets: [
    {
      id: "metrics-alerts-widget",
      title: "Historique & Alertes",
      collector: "summary",
      render: (s, node, kit) =>
        kit.kpiGrid(
          [
            { value: s.active_alerts ?? 0, label: "alertes", tone: s.active_alerts > 0 ? "danger" : "ok" },
            { value: s.rules_count ?? 0, label: "règles", tone: "accent" },
            { value: s.samples ?? 0, label: "points SQLite" },
          ],
          { header: kit.esc(node.name) }
        ),
    },
  ],

  pages: [
    {
      id: "metrics-alerts-page",
      label: "Historique & Alertes",
      icon: "bar-chart-2",
      mount(el, ctx) {
        const { kit } = ctx;
        const { h, toast, confirm } = kit;
        let currentRange = "1h";

        function buildSvgChart(samples, key, { title, unit, color, maxFixed = null }) {
          const vals = samples.map((s) => Number(s[key] || 0));
          const last = vals.length ? vals[vals.length - 1] : 0;
          const peak = vals.length ? Math.max(...vals) : 0;
          const maxY = maxFixed !== null ? maxFixed : Math.max(10, peak * 1.15);
          const W = 400;
          const H = 120;
          const pad = 8;
          let pathD = "";
          let areaD = "";

          if (vals.length >= 2) {
            const pts = vals.map((v, i) => {
              const x = pad + (i / (vals.length - 1)) * (W - pad * 2);
              const y = H - pad - (Math.min(maxY, Math.max(0, v)) / maxY) * (H - pad * 2);
              return [x.toFixed(1), y.toFixed(1)];
            });
            pathD = `M ${pts.map((p) => p.join(" ")).join(" L ")}`;
            areaD = `${pathD} L ${pts[pts.length - 1][0]} ${H - pad} L ${pts[0][0]} ${H - pad} Z`;
          } else if (vals.length === 1) {
            const y = (H - pad - (Math.min(maxY, Math.max(0, vals[0])) / maxY) * (H - pad * 2)).toFixed(1);
            pathD = `M ${pad} ${y} L ${W - pad} ${y}`;
            areaD = `${pathD} L ${W - pad} ${H - pad} L ${pad} ${H - pad} Z`;
          }

          const svg = `
            <svg class="spk-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
              <line x1="${pad}" y1="${H * 0.25}" x2="${W - pad}" y2="${H * 0.25}" stroke="var(--border)" stroke-dasharray="3 3" />
              <line x1="${pad}" y1="${H * 0.5}" x2="${W - pad}" y2="${H * 0.5}" stroke="var(--border)" stroke-dasharray="3 3" />
              <line x1="${pad}" y1="${H * 0.75}" x2="${W - pad}" y2="${H * 0.75}" stroke="var(--border)" stroke-dasharray="3 3" />
              ${areaD ? `<path d="${areaD}" fill="${color}" fill-opacity="0.14" />` : ""}
              ${pathD ? `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />` : ""}
            </svg>
          `;

          return kit.card(
            h(
              "div",
              { class: "spk-chart-card" },
              h(
                "div",
                { class: "spk-chart-head" },
                h("strong", { text: title }),
                h("span", { class: "mono", text: `${last.toFixed(1)}${unit} · pic ${peak.toFixed(1)}${unit}` })
              ),
              h("div", { html: svg })
            )
          );
        }

        const chartsWrap = h("div", { class: "spk-charts-grid" });
        const rulesTable = kit.table({
          compact: true,
          empty: "Aucune règle d'alerte configurée.",
          columns: [
            { key: "label", label: "Règle", bold: true },
            { key: "metric", label: "Métrique", mono: true },
            {
              key: "threshold",
              label: "Condition",
              mono: true,
              render: (r) => h("span", { class: "mono", text: `${r.op} ${r.threshold}` }),
            },
            {
              key: "actions",
              label: "Actions",
              sortable: false,
              render: (r) =>
                kit.iconBtn({
                  icon: "trash-2",
                  title: "Supprimer la règle",
                  danger: true,
                  async onClick() {
                    const ok = await confirm({
                      title: "Supprimer la règle",
                      message: `Supprimer la règle « ${r.label} » ?`,
                      confirmLabel: "Supprimer",
                      danger: true,
                    });
                    if (!ok) return;
                    await ctx.api(`/rules?id=${encodeURIComponent(r.id)}`, { method: "DELETE" });
                    toast("Règle supprimée", "ok");
                    loadAll();
                  },
                }),
            },
          ],
        });

        const eventsTable = kit.table({
          compact: true,
          empty: "Aucune alerte déclenchée récemment.",
          columns: [
            { key: "ts", label: "Date", mono: true, format: "date-short" },
            { key: "label", label: "Alerte", bold: true },
            { key: "message", label: "Détail", mono: true },
            { key: "webhook", label: "Webhook", mono: true },
          ],
        });

        const addRuleForm = kit.formCard({
          title: "Ajouter une règle d'alerte",
          submitLabel: "Ajouter la règle",
          submitIcon: "bell",
          fields: [
            { name: "label", label: "Libellé", placeholder: "Ex: CPU critique", required: true },
            {
              name: "metric",
              label: "Métrique",
              type: "select",
              value: "cpu_pct",
              options: [
                { value: "cpu_pct", label: "CPU (%)" },
                { value: "ram_pct", label: "RAM (%)" },
                { value: "disk_pct", label: "Disque / (%)" },
                { value: "load1", label: "Load 1m" },
                { value: "net_rx_kib", label: "Réseau RX (KiB/s)" },
                { value: "net_tx_kib", label: "Réseau TX (KiB/s)" },
              ],
            },
            {
              name: "op",
              label: "Condition",
              type: "select",
              value: ">",
              options: [
                { value: ">", label: "Supérieur à (>)" },
                { value: "<", label: "Inférieur à (<)" },
              ],
            },
            { name: "threshold", label: "Seuil", type: "number", value: "85", required: true },
          ],
          async onSubmit(values) {
            await ctx.api("/rules", {
              method: "POST",
              body: {
                label: values.label,
                metric: values.metric,
                op: values.op,
                threshold: Number(values.threshold),
              },
            });
            toast("Règle d'alerte ajoutée", "ok");
            addRuleForm.reset();
            loadAll();
          },
        });

        const tb = kit.toolbar({
          controls: [
            {
              type: "select",
              name: "range",
              value: currentRange,
              options: [
                { value: "1h", label: "Dernière heure" },
                { value: "6h", label: "6 heures" },
                { value: "24h", label: "24 heures" },
                { value: "7d", label: "7 jours" },
              ],
              onChange: (val) => {
                currentRange = val;
                loadAll();
              },
            },
            {
              type: "button",
              label: "Tester Webhook",
              icon: "bell",
              onClick: async () => {
                try {
                  const r = await ctx.api("/test-webhook", { method: "POST", body: {} });
                  toast(`Webhook OK (${r.detail})`, "ok");
                } catch (err) {
                  toast(`Webhook : ${err.message} (configurez webhook_url dans Plugins → Configurer)`, "danger", 4500);
                }
              },
            },
          ],
          onRefresh: () => loadAll(),
        });

        const stack = h(
          "div",
          { class: "spk-stack" },
          tb.el,
          chartsWrap,
          kit.card(rulesTable.el, { title: "Règles d'alerte actives", pad: true }),
          addRuleForm.el,
          kit.card(eventsTable.el, { title: "Journal des alertes", pad: true })
        );
        el.appendChild(stack);

        async function loadAll() {
          const node = ctx.node();
          if (!node) return;
          try {
            const [seriesRes, rulesRes, eventsRes] = await Promise.all([
              ctx.api(`/series?range=${encodeURIComponent(currentRange)}`),
              ctx.api("/rules"),
              ctx.api("/events"),
            ]);
            const samples = seriesRes.samples || [];
            tb.setMeta(
              `${node.name} · ${samples.length} points (${currentRange}) · ${
                seriesRes.webhook_configured ? "Webhook actif" : "Webhook non configuré"
              }`
            );
            chartsWrap.innerHTML = "";
            chartsWrap.appendChild(buildSvgChart(samples, "cpu_pct", { title: "CPU", unit: "%", color: "#3b82f6", maxFixed: 100 }));
            chartsWrap.appendChild(buildSvgChart(samples, "ram_pct", { title: "Mémoire RAM", unit: "%", color: "#22c55e", maxFixed: 100 }));
            chartsWrap.appendChild(buildSvgChart(samples, "disk_pct", { title: "Disque /", unit: "%", color: "#eab308", maxFixed: 100 }));
            chartsWrap.appendChild(buildSvgChart(samples, "net_rx_kib", { title: "Réseau RX", unit: " KiB/s", color: "#a855f7" }));
            rulesTable.setRows(rulesRes.rules || []);
            eventsTable.setRows(eventsRes.events || []);
          } catch (err) {
            tb.setMeta(`Erreur : ${err.message}`);
          }
        }

        ctx.onNodeChange(loadAll);
        loadAll();
      },
    },
  ],
});
