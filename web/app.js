/**
 * SquadPanel Core UI Application
 * Full Graphite & Cobalt (STYLE_SYSTEM.md) integration:
 *  - Collapsible floating translucent sidebar + floating topbar pills
 *  - Portalized SelectDropdown (zero native <select>)
 *  - Command Palette (Cmd/Ctrl+K) with circular keyboard navigation
 *  - Settings Modal with collapsible sections, segmented theme, 6 accent pills, plugin switches
 *  - Slide-over right drawer for server hardware inspection
 *  - ToastHost & ConfirmDialog (zero native alert/confirm)
 */
(function () {
  const SP = window.SquadPanel;
  const UI = window.SquadPanelUI;
  const { icon, esc, toast, createSelectDropdown, openModalOverlay, confirm, createSwitch } = UI;
  const { state, registries, emit, setApiKey } = SP._internal;

  const ACCENT_PRESETS = [
    { id: "cobalt", name: "Cobalt", color: "#1d4ed8" },
    { id: "emerald", name: "Émeraude", color: "#047857" },
    { id: "violet", name: "Violet", color: "#6d28d9" },
    { id: "amber", name: "Ambre", color: "#b45309" },
    { id: "rose", name: "Rose", color: "#be123c" },
    { id: "graphite", name: "Graphite", color: "#404040" },
  ];

  const loadedScripts = new Set();
  const loadedStyles = new Set();
  const mountedWidgets = new Map();
  let mountedPluginPageId = null;
  let pollTimer = null;
  let nodeDropdown = null;
  let authModalRef = null;
  let inspectedNodeId = null;
  let nodesSortKey = null;
  let nodesSortDir = null;

  // ---- Formatters ----

  function fmtBytes(bytes) {
    if (bytes == null || isNaN(bytes)) return "—";
    const units = ["B", "KiB", "MiB", "GiB", "TiB"];
    let val = Number(bytes);
    let idx = 0;
    while (val >= 1024 && idx < units.length - 1) {
      val /= 1024;
      idx++;
    }
    return `${val.toFixed(val >= 100 || idx === 0 ? 0 : 1)} ${units[idx]}`;
  }

  function fmtRate(bps) {
    return `${fmtBytes(bps)}/s`;
  }

  function fmtUptime(sec) {
    if (!sec) return "—";
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (d > 0) return `${d}j ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }

  function barTone(pct) {
    if (pct >= 88) return "danger";
    if (pct >= 70) return "warn";
    return "";
  }

  // ---- Theme & Accent (STYLE_SYSTEM.md §2) ----

  function withoutTransitions(fn) {
    const style = document.createElement("style");
    style.textContent = "*, *::before, *::after { transition: none !important; }";
    document.head.appendChild(style);
    try {
      fn();
    } finally {
      requestAnimationFrame(() => style.remove());
    }
  }

  function applyAccent(accentId) {
    const clean = accentId || "cobalt";
    state.accent = clean;
    localStorage.setItem("squadpanel_accent", clean);
    document.documentElement.dataset.accent = clean;
    emit("accent:change", clean);
  }

  function applyTheme(themeId) {
    state.theme = themeId;
    localStorage.setItem("squadpanel_theme", themeId);
    const root = document.documentElement;

    withoutTransitions(() => {
      for (const def of registries.themes.values()) {
        for (const key of Object.keys(def.vars || {})) {
          root.style.removeProperty(key);
        }
      }

      if (themeId === "dark" || themeId === "light") {
        root.classList.toggle("dark", themeId === "dark");
      } else if (registries.themes.has(themeId)) {
        const def = registries.themes.get(themeId);
        root.classList.toggle("dark", (def.base || "dark") === "dark");
        for (const [k, v] of Object.entries(def.vars || {})) {
          root.style.setProperty(k, v);
        }
      } else {
        root.classList.add("dark");
      }
    });
    emit("theme:change", themeId);
  }

  // ---- Sidebar Collapse ----

  function isMobileViewport() {
    return window.matchMedia && window.matchMedia("(max-width: 900px)").matches;
  }

  function setSidebarCollapsed(collapsed, { persist = true } = {}) {
    const shell = document.getElementById("app-shell");
    const expandBtn = document.getElementById("btn-expand-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    shell.classList.toggle("sidebar-collapsed", collapsed);
    expandBtn.hidden = !collapsed;
    if (backdrop) backdrop.hidden = collapsed || !isMobileViewport();
    if (persist && !isMobileViewport()) {
      localStorage.setItem("squadpanel_sidebar_collapsed", collapsed ? "1" : "0");
    }
  }

  // ---- Navigation ----

  function setPage(pageId) {
    state.activePage = pageId;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.page === pageId);
    });

    const corePages = ["overview", "nodes", "plugins"];
    for (const id of corePages) {
      document.getElementById(`page-${id}`).hidden = id !== pageId;
    }

    const host = document.getElementById("page-plugin-host");
    const titleEl = document.getElementById("page-title");

    if (corePages.includes(pageId)) {
      host.hidden = true;
      mountedPluginPageId = null;
      const titles = {
        overview: "Vue d'ensemble",
        nodes: "Serveurs",
        plugins: "Plugins",
      };
      titleEl.textContent = titles[pageId];
    } else if (registries.pages.has(pageId)) {
      const def = registries.pages.get(pageId);
      host.hidden = false;
      titleEl.textContent = def.label;
      if (mountedPluginPageId !== pageId) {
        host.innerHTML = "";
        mountedPluginPageId = pageId;
        try {
          def.mount(host, SP.getState());
        } catch (err) {
          host.innerHTML = `<div class="plugin-error">Erreur plugin '${esc(pageId)}': ${esc(err.message)}</div>`;
        }
      }
    }

    if (isMobileViewport()) {
      setSidebarCollapsed(true, { persist: false });
    }
    emit("page:change", pageId);
  }

  function renderPluginNav() {
    const wrap = document.getElementById("plugin-nav");
    const list = document.getElementById("plugin-nav-items");
    list.innerHTML = "";
    if (registries.pages.size === 0) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    for (const def of registries.pages.values()) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-item" + (state.activePage === def.id ? " active" : "");
      btn.dataset.page = def.id;
      const iconHtml = /^[a-z0-9-]+$/.test(def.icon || "")
        ? icon(def.icon, 15)
        : icon("puzzle", 15);
      btn.innerHTML = `${iconHtml}<span>${esc(def.label)}</span>`;
      btn.addEventListener("click", () => setPage(def.id));
      list.appendChild(btn);
    }
  }

  // ---- Dynamic Plugin Asset Loader ----

  function loadPluginAssets(plugins) {
    for (const p of plugins) {
      if (!p.enabled || !p.frontend) continue;
      if (p.frontend.style && !loadedStyles.has(p.frontend.style)) {
        loadedStyles.add(p.frontend.style);
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = p.frontend.style;
        document.head.appendChild(link);
      }
      if (p.frontend.script && !loadedScripts.has(p.frontend.script)) {
        loadedScripts.add(p.frontend.script);
        const script = document.createElement("script");
        script.src = p.frontend.script;
        script.defer = true;
        script.onerror = () => console.error(`[SquadPanel] Failed to load plugin script: ${p.frontend.script}`);
        document.head.appendChild(script);
      }
    }
  }

  // ---- Right Slide-Over Server Inspector Drawer (STYLE_SYSTEM.md §8.3) ----

  function openNodeInspector(nodeId) {
    inspectedNodeId = nodeId;
    renderNodeInspector();
  }

  function closeNodeInspector() {
    inspectedNodeId = null;
    const drawer = document.getElementById("node-inspector-drawer");
    drawer.hidden = true;
    drawer.innerHTML = "";
  }

  function renderNodeInspector() {
    const drawer = document.getElementById("node-inspector-drawer");
    if (!inspectedNodeId) {
      drawer.hidden = true;
      return;
    }
    const node = state.nodes.find((n) => n.id === inspectedNodeId);
    if (!node) {
      closeNodeInspector();
      return;
    }

    const info = node.info || {};
    const disks = node.metrics?.disks || [];
    const ifaces = node.metrics?.network?.interfaces || [];

    const disksHtml = disks.length
      ? disks
          .map(
            (d) => `
            <div class="metric-row">
              <div class="metric-head">
                <span class="mono">${esc(d.mount)} <span class="muted">(${esc(d.fstype)})</span></span>
                <span class="metric-val">${fmtBytes(d.used_bytes)} / ${fmtBytes(d.total_bytes)} (${d.percent}%)</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${barTone(d.percent)}" style="width:${d.percent}%"></div></div>
            </div>`
          )
          .join("")
      : `<p class="muted">Aucun disque monté détecté.</p>`;

    const ifacesHtml = ifaces.length
      ? ifaces
          .map(
            (i) =>
              `<div class="metric-head"><span class="mono">${esc(i.name)}</span><span class="mono muted">↓ ${fmtBytes(i.rx_bytes)} · ↑ ${fmtBytes(i.tx_bytes)}</span></div>`
          )
          .join("")
      : `<p class="muted">Aucune interface réseau active.</p>`;

    drawer.innerHTML = `
      <div class="sp-drawer-head">
        <div class="server-name">
          <span class="status-dot ${esc(node.status)}"></span>
          <span>${esc(node.name)}</span>
        </div>
        <button type="button" class="sp-icon-btn" id="btn-close-drawer" aria-label="Fermer">${icon("x", 15)}</button>
      </div>
      <div class="sp-drawer-body">
        <div class="card" style="padding:14px;">
          <div class="kpi-label" style="margin-bottom:8px;">Système</div>
          <dl class="kv-list">
            <dt>Hôte</dt><dd>${esc(info.hostname || "—")}</dd>
            <dt>OS</dt><dd>${esc(info.os || "—")}</dd>
            <dt>Noyau</dt><dd>${esc(info.kernel || "—")}</dd>
            <dt>Arch</dt><dd>${esc(info.arch || "—")} (${esc(info.bits || "?")}-bit)</dd>
            <dt>CPU</dt><dd>${esc(info.cpu_model || "—")}</dd>
            <dt>Python</dt><dd>${esc(info.python_version || "—")}</dd>
            <dt>Uptime</dt><dd>${fmtUptime(info.uptime_seconds)}</dd>
          </dl>
        </div>
        <div class="card" style="padding:14px;">
          <div class="kpi-label" style="margin-bottom:8px;">Stockage</div>
          ${disksHtml}
        </div>
        <div class="card" style="padding:14px;">
          <div class="kpi-label" style="margin-bottom:8px;">Interfaces réseau (cumul)</div>
          ${ifacesHtml}
        </div>
      </div>
    `;
    drawer.hidden = false;
    drawer.querySelector("#btn-close-drawer").addEventListener("click", closeNodeInspector);
  }

  // ---- Rendering: Overview ----

  function renderKpis(nodes) {
    const online = nodes.filter((n) => n.status === "online");
    const avgCpu = online.length
      ? (online.reduce((a, n) => a + (n.metrics?.cpu?.percent || 0), 0) / online.length).toFixed(1)
      : "0.0";
    const totalMem = online.reduce((a, n) => a + (n.metrics?.memory?.total_bytes || 0), 0);
    const usedMem = online.reduce((a, n) => a + (n.metrics?.memory?.used_bytes || 0), 0);
    const totalCores = online.reduce((a, n) => a + (n.metrics?.cpu?.cores || 0), 0);
    const enabledPlugins = state.plugins.filter((p) => p.enabled).length;

    document.getElementById("kpi-strip").innerHTML = `
      <div class="kpi-card surface-card">
        <div class="kpi-label">Serveurs en ligne</div>
        <div class="kpi-value">${online.length} / ${nodes.length}</div>
        <div class="kpi-sub">${totalCores} cœurs CPU cumulés</div>
      </div>
      <div class="kpi-card surface-card">
        <div class="kpi-label">CPU moyen cluster</div>
        <div class="kpi-value">${avgCpu}%</div>
        <div class="kpi-sub">Échantillonnage continu</div>
      </div>
      <div class="kpi-card surface-card">
        <div class="kpi-label">Mémoire agrégée</div>
        <div class="kpi-value">${fmtBytes(usedMem)}</div>
        <div class="kpi-sub">sur ${fmtBytes(totalMem)}</div>
      </div>
      <div class="kpi-card surface-card">
        <div class="kpi-label">Plugins actifs</div>
        <div class="kpi-value">${enabledPlugins}</div>
        <div class="kpi-sub">${state.plugins.length} installé(s) sur ce nœud</div>
      </div>
    `;
  }

  function renderServersGrid(nodes) {
    const grid = document.getElementById("servers-grid");
    grid.innerHTML = "";

    for (const node of nodes) {
      const card = document.createElement("article");
      card.className = "server-card surface-card-interactive" + (node.id === state.selectedNodeId ? " selected" : "");
      card.addEventListener("click", () => {
        selectNode(node.id);
      });

      const info = node.info || {};
      const m = node.metrics || {};
      const cpuPct = m.cpu?.percent ?? 0;
      const memPct = m.memory?.percent ?? 0;
      const rootDisk = (m.disks || []).find((d) => d.mount === "/") || (m.disks || [])[0];
      const diskPct = rootDisk ? rootDisk.percent : 0;

      const badges = [];
      if (node.local) badges.push({ text: "LOCAL", tone: "accent" });
      if (info.arch) badges.push({ text: `${info.arch} (${info.bits || "?"}b)`, tone: "" });
      for (const tag of node.tags || []) {
        if (tag !== "local") badges.push({ text: tag, tone: "" });
      }
      for (const badgeFn of registries.nodeBadges) {
        try {
          const custom = badgeFn(node);
          if (custom && custom.text) badges.push(custom);
        } catch (err) {
          console.error("[SquadPanel] nodeBadge error:", err);
        }
      }

      const badgesHtml = badges
        .map((b) => `<span class="badge ${esc(b.tone || "")}">${esc(b.text)}</span>`)
        .join("");

      const bodyHtml =
        node.status === "online"
          ? `
            <div class="metric-row">
              <div class="metric-head">
                <span>CPU (${m.cpu?.cores || 1}c · load ${(m.cpu?.loadavg || [0])[0]})</span>
                <span class="metric-val">${cpuPct}%</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${barTone(cpuPct)}" style="width:${cpuPct}%"></div></div>
            </div>
            <div class="metric-row">
              <div class="metric-head">
                <span>RAM (${fmtBytes(m.memory?.used_bytes)} / ${fmtBytes(m.memory?.total_bytes)})</span>
                <span class="metric-val">${memPct}%</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${barTone(memPct)}" style="width:${memPct}%"></div></div>
            </div>
            <div class="metric-row">
              <div class="metric-head">
                <span>Disque ${esc(rootDisk ? rootDisk.mount : "/")}</span>
                <span class="metric-val">${rootDisk ? diskPct + "%" : "—"}</span>
              </div>
              <div class="bar-track"><div class="bar-fill ${barTone(diskPct)}" style="width:${diskPct}%"></div></div>
            </div>
            <div class="net-strip">
              <span>↓ ${fmtRate(m.network?.rx_bps || 0)}</span>
              <span>↑ ${fmtRate(m.network?.tx_bps || 0)}</span>
              <span>up ${fmtUptime(m.uptime_seconds)}</span>
            </div>
          `
          : `<div class="plugin-error">${esc(node.error || "Serveur hors ligne")}</div>`;

      card.innerHTML = `
        <div class="server-head">
          <div>
            <div class="server-name">
              <span class="status-dot ${esc(node.status)}"></span>
              <span>${esc(node.name)}</span>
            </div>
            <div class="server-meta">${esc(info.os || node.url)}</div>
          </div>
          <div class="server-head-right">
            <span class="badge">${node.local ? "0 ms" : `${node.latency_ms ?? "—"} ms`}</span>
            <button type="button" class="sp-icon-btn" data-inspect-node="${esc(node.id)}" title="Inspecter le matériel" aria-label="Inspecter ${esc(node.name)}">${icon("info", 14)}</button>
          </div>
        </div>
        <div class="badge-row">${badgesHtml}</div>
        ${bodyHtml}
      `;

      card.querySelector("[data-inspect-node]").addEventListener("click", (e) => {
        e.stopPropagation();
        selectNode(node.id);
        openNodeInspector(node.id);
      });

      grid.appendChild(card);
    }

    // Dashed "+ Ajouter un serveur distant" card (STYLE_SYSTEM.md §8.1)
    const addCard = document.createElement("button");
    addCard.type = "button";
    addCard.className = "server-add-card";
    addCard.innerHTML = `
      <span class="sp-icon-tile">${icon("plus", 18)}</span>
      <span>Ajouter un serveur distant</span>
      <span class="muted">Connecter un autre nœud via son /api</span>
    `;
    addCard.addEventListener("click", openAddNodeModal);
    grid.appendChild(addCard);
  }

  function selectNode(nodeId) {
    state.selectedNodeId = nodeId;
    syncNodeDropdown();
    renderServersGrid(state.nodes);
    if (inspectedNodeId) {
      inspectedNodeId = nodeId;
      renderNodeInspector();
    }
    updatePluginViews();
    const node = state.nodes.find((n) => n.id === nodeId);
    if (node) emit("node:select", node);
  }

  function renderPluginWidgets() {
    const wrap = document.getElementById("plugin-widgets-wrap");
    const grid = document.getElementById("plugin-widgets-grid");
    if (registries.widgets.size === 0) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;

    for (const [id, def] of registries.widgets.entries()) {
      if (!mountedWidgets.has(id)) {
        const card = document.createElement("div");
        card.className = `widget-card surface-card size-${def.size || "md"}`;
        card.innerHTML = `<h3 class="widget-title"><span>${esc(def.title)}</span></h3><div class="widget-body"></div>`;
        const body = card.querySelector(".widget-body");
        grid.appendChild(card);
        mountedWidgets.set(id, { card, body, def });
        try {
          def.mount(body, SP.getState());
        } catch (err) {
          body.innerHTML = `<div class="plugin-error">${esc(err.message)}</div>`;
        }
      }
    }
  }

  function updatePluginViews() {
    const ctx = SP.getState();
    for (const entry of mountedWidgets.values()) {
      if (entry.def.update) {
        try {
          entry.def.update(entry.body, ctx);
        } catch (err) {
          console.error(`[SquadPanel] widget update error (${entry.def.id}):`, err);
        }
      }
    }
    if (mountedPluginPageId && registries.pages.has(mountedPluginPageId)) {
      const page = registries.pages.get(mountedPluginPageId);
      if (page.update) {
        try {
          page.update(document.getElementById("page-plugin-host"), ctx);
        } catch (err) {
          console.error(`[SquadPanel] page update error (${page.id}):`, err);
        }
      }
    }
  }

  // ---- Rendering: Nodes Table (sortable) ----

  function initNodesTableSort() {
    const headRow = document.getElementById("nodes-table-head");
    if (!headRow) return;
    headRow.querySelectorAll("th[data-sort-key]").forEach((th) => {
      const key = th.dataset.sortKey;
      const label = th.textContent.trim();
      th.textContent = "";
      th.setAttribute("aria-sort", "none");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "spk-th-btn";
      btn.title = `Trier par ${label}`;
      btn.innerHTML = `<span>${esc(label)}</span><span data-sort-ico>${icon("chevrons-up-down", 12)}</span>`;
      btn.addEventListener("click", () => {
        if (nodesSortKey !== key) {
          nodesSortKey = key;
          nodesSortDir = "asc";
        } else if (nodesSortDir === "asc") {
          nodesSortDir = "desc";
        } else {
          nodesSortKey = null;
          nodesSortDir = null;
        }
        headRow.querySelectorAll("th[data-sort-key]").forEach((other) => {
          const b = other.querySelector(".spk-th-btn");
          const active = other.dataset.sortKey === nodesSortKey && nodesSortDir;
          b.classList.toggle("is-sorted", Boolean(active));
          other.setAttribute("aria-sort", active ? (nodesSortDir === "asc" ? "ascending" : "descending") : "none");
          b.querySelector("[data-sort-ico]").innerHTML = icon(
            active ? (nodesSortDir === "asc" ? "arrow-up" : "arrow-down") : "chevrons-up-down",
            12
          );
        });
        renderNodesTable(state.nodes);
      });
      th.appendChild(btn);
    });
  }

  function renderNodesTable(nodes) {
    const tbody = document.getElementById("nodes-table-body");
    tbody.innerHTML = "";
    const getters = {
      status: (n) => n.status || "",
      name: (n) => n.name || "",
      url: (n) => `${n.url || ""}${n.api_root || "/api"}`,
      arch: (n) => (n.info ? `${n.info.arch} (${n.info.bits}b)` : ""),
      latency: (n) => (n.local ? 0 : n.latency_ms ?? Number.MAX_SAFE_INTEGER),
      tags: (n) => (n.tags || []).join(", "),
    };
    const list =
      nodesSortKey && nodesSortDir && SP.kit
        ? SP.kit.sortRows(nodes, getters[nodesSortKey], nodesSortDir)
        : nodes;
    for (const n of list) {
      const tr = document.createElement("tr");
      const tags = (n.tags || []).map((t) => `<span class="badge">${esc(t)}</span>`).join(" ");
      tr.innerHTML = `
        <td><span class="status-dot ${esc(n.status)}" style="display:inline-block;margin-right:6px;"></span>${esc(n.status)}</td>
        <td><strong>${esc(n.name)}</strong><div class="muted mono">${esc(n.id)}</div></td>
        <td class="mono">${esc(n.url)}${esc(n.api_root || "/api")}</td>
        <td class="mono">${n.info ? `${esc(n.info.arch)} (${n.info.bits}b)` : "—"}</td>
        <td class="mono">${n.local ? "local" : `${n.latency_ms ?? "—"} ms`}</td>
        <td>${tags || "—"}</td>
        <td class="node-actions-cell"></td>
      `;
      const actionsCell = tr.querySelector(".node-actions-cell");
      const inspectBtn = document.createElement("button");
      inspectBtn.type = "button";
      inspectBtn.className = "btn btn-sm btn-ghost";
      inspectBtn.innerHTML = `${icon("info", 13)}<span>Détails</span>`;
      inspectBtn.addEventListener("click", () => openNodeInspector(n.id));
      actionsCell.appendChild(inspectBtn);

      if (!n.local) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger";
        delBtn.style.marginLeft = "6px";
        delBtn.innerHTML = `${icon("trash-2", 13)}<span>Supprimer</span>`;
        delBtn.addEventListener("click", async () => {
          const ok = await confirm({
            title: "Supprimer le serveur",
            message: `Retirer "${n.name}" de la liste des serveurs supervisés ?`,
            confirmLabel: "Supprimer",
            danger: true,
          });
          if (!ok) return;
          try {
            await SP.api(`/nodes/${encodeURIComponent(n.id)}`, { method: "DELETE" });
            if (state.selectedNodeId === n.id) state.selectedNodeId = "local";
            toast(`Serveur "${n.name}" supprimé`, "ok");
            await refreshCluster();
          } catch (err) {
            toast(`Erreur: ${err.message}`, "danger");
          }
        });
        actionsCell.appendChild(delBtn);
      }
      tbody.appendChild(tr);
    }
  }

  // ---- Rendering: Plugins Grid (with Switch toggles) ----

  async function togglePlugin(pluginId, enable) {
    try {
      await SP.api(`/plugins/${encodeURIComponent(pluginId)}/${enable ? "enable" : "disable"}`, {
        method: "POST",
      });
      toast(`Plugin "${pluginId}" ${enable ? "activé" : "désactivé"} — rechargement…`, "ok");
      setTimeout(() => location.reload(), 400);
    } catch (err) {
      toast(`Erreur plugin: ${err.message}`, "danger");
    }
  }

  function renderPluginsGrid(plugins) {
    const grid = document.getElementById("plugins-grid");
    if (!plugins.length) {
      grid.innerHTML = "";
      const emptyCard = document.createElement("div");
      emptyCard.className = "card card-pad";
      emptyCard.style.display = "flex";
      emptyCard.style.flexWrap = "wrap";
      emptyCard.style.alignItems = "center";
      emptyCard.style.justifyContent = "space-between";
      emptyCard.style.gap = "12px";
      emptyCard.innerHTML = `
        <div>
          <strong style="display:block;margin-bottom:4px;">Aucun plugin installé (Core minimal)</strong>
          <p class="muted" style="margin:0;">Ouvrez le Store pour installer en 1 clic uniquement les fonctionnalités dont vous avez besoin.</p>
        </div>
      `;
      const goStoreBtn = document.createElement("button");
      goStoreBtn.type = "button";
      goStoreBtn.className = "btn btn-primary";
      goStoreBtn.innerHTML = `${icon("store", 14)}<span>Ouvrir le Store</span>`;
      goStoreBtn.addEventListener("click", () => setPluginsTab("store"));
      emptyCard.appendChild(goStoreBtn);
      grid.appendChild(emptyCard);
      return;
    }

    grid.innerHTML = "";
    for (const p of plugins) {
      const card = document.createElement("article");
      card.className = "plugin-card surface-card";
      const caps = (p.capabilities || []).map((c) => `<span class="badge accent">${esc(c)}</span>`).join("");
      const routes = (p.routes || []).length
        ? `<div class="muted mono">Routes: ${esc(p.routes.join(", "))}</div>`
        : "";
      const collectors = (p.collectors || []).length
        ? `<div class="muted mono">Collecteurs: ${esc(p.collectors.join(", "))}</div>`
        : "";

      const hasConfig = p.config && Object.keys(p.config).length > 0;
      card.innerHTML = `
        <div class="plugin-card-head">
          <div>
            <div class="plugin-title">${esc(p.name)} <span class="muted mono">v${esc(p.version)}</span></div>
            <div class="muted mono">${esc(p.id)} · par ${esc(p.author)}</div>
          </div>
          <div class="plugin-switch-slot"></div>
        </div>
        <p class="plugin-desc">${esc(p.description || "Aucune description.")}</p>
        <div class="badge-row">
          <span class="badge ${p.enabled ? "ok" : ""}">${p.enabled ? "Actif" : "Inactif"}</span>
          ${caps}
        </div>
        ${routes}
        ${collectors}
        ${p.error ? `<div class="plugin-error">${esc(p.error)}</div>` : ""}
        <div class="plugin-card-foot"></div>
      `;

      const sw = createSwitch({
        checked: p.enabled,
        ariaLabel: `Activer ${p.name}`,
        onChange: (next) => togglePlugin(p.id, next),
      });
      card.querySelector(".plugin-switch-slot").appendChild(sw);

      const foot = card.querySelector(".plugin-card-foot");
      if (hasConfig) {
        const cfgBtn = document.createElement("button");
        cfgBtn.type = "button";
        cfgBtn.className = "btn btn-sm btn-ghost";
        cfgBtn.innerHTML = `${icon("sliders", 13)}<span>Configurer</span>`;
        cfgBtn.addEventListener("click", () => openPluginConfigModal(p));
        foot.appendChild(cfgBtn);
      }
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-ghost";
      delBtn.innerHTML = `${icon("trash-2", 13)}<span>Désinstaller</span>`;
      delBtn.addEventListener("click", async () => {
        const ok = await confirm({
          title: `Désinstaller ${p.name}`,
          message: `Supprimer définitivement le dossier plugins/${p.id}/ sur ce serveur ?`,
          confirmLabel: "Désinstaller",
          danger: true,
        });
        if (!ok) return;
        try {
          await SP.api(`/plugins/${encodeURIComponent(p.id)}`, { method: "DELETE" });
          toast(`Plugin "${p.id}" désinstallé — rechargement…`, "ok");
          setTimeout(() => location.reload(), 400);
        } catch (err) {
          toast(`Erreur désinstallation: ${err.message}`, "danger");
        }
      });
      foot.appendChild(delBtn);

      grid.appendChild(card);
    }
  }

  function openPluginConfigModal(plugin) {
    const body = document.createElement("div");
    body.className = "sp-modal-body";
    const entries = Object.entries(plugin.config || {});
    const defaults = plugin.default_config || {};
    const values = { ...(plugin.config || {}) };

    for (const [k, v] of entries) {
      const defVal = k in defaults ? defaults[k] : v;
      if (typeof defVal === "boolean") {
        const row = document.createElement("div");
        row.className = "sp-setting-row";
        row.innerHTML = `<div><div class="mono" style="font-size:13px;font-weight:500;">${esc(k)}</div></div>`;
        const sw = createSwitch({
          checked: Boolean(v),
          ariaLabel: k,
          onChange: (next) => {
            values[k] = next;
          },
        });
        row.appendChild(sw);
        body.appendChild(row);
      } else {
        const label = document.createElement("label");
        label.className = "field";
        const inpType = typeof defVal === "number" ? "number" : "text";
        label.innerHTML = `<span class="mono">${esc(k)}</span><input type="${inpType}" value="${esc(v ?? "")}" ${inpType === "number" ? 'step="any"' : ""}>`;
        const input = label.querySelector("input");
        input.addEventListener("input", () => {
          values[k] = inpType === "number" ? Number(input.value) : input.value;
        });
        body.appendChild(label);
      }
    }

    const errEl = document.createElement("p");
    errEl.className = "form-error";
    errEl.hidden = true;
    body.appendChild(errEl);

    const foot = document.createElement("div");
    foot.className = "sp-modal-foot";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost";
    cancelBtn.textContent = "Annuler";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.innerHTML = `${icon("save", 13)}<span>Enregistrer</span>`;
    foot.appendChild(cancelBtn);
    foot.appendChild(saveBtn);

    const modal = openModalOverlay({
      title: `Configuration · ${plugin.name}`,
      bodyEl: body,
      footerEl: foot,
      maxWidth: "md",
    });

    cancelBtn.addEventListener("click", () => modal.close());
    saveBtn.addEventListener("click", async () => {
      errEl.hidden = true;
      try {
        await SP.api(`/plugins/${encodeURIComponent(plugin.id)}/config`, {
          method: "POST",
          body: { config: values },
        });
        modal.close();
        toast(`Configuration de "${plugin.name}" enregistrée`, "ok");
        await refreshCluster();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      }
    });
  }

  function openInstallPluginModal() {
    const form = document.createElement("form");
    form.className = "sp-modal-body";
    form.innerHTML = `
      <p class="sp-muted-text">
        Installez un plugin SquadPanel depuis un lien direct <code>.zip</code> / <code>.tar.gz</code> ou un dépôt GitHub (public ou privé, ex. <code>https://github.com/Psyko38/SquadPanel/tree/main/plugins/mon-plugin</code>).
      </p>
      <label class="field">
        <span>URL du plugin</span>
        <input type="url" name="url" required placeholder="https://github.com/user/squadpanel-plugin ou https://.../plugin.zip">
      </label>
      <label class="field">
        <span>Token GitHub (optionnel — uniquement si vous installez depuis un dépôt privé)</span>
        <input type="password" name="token" placeholder="Laisser vide pour un dépôt public">
      </label>
      <p class="form-error" data-err hidden></p>
    `;

    const foot = document.createElement("div");
    foot.className = "sp-modal-foot";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost";
    cancelBtn.textContent = "Annuler";
    const submitBtn = document.createElement("button");
    submitBtn.type = "button";
    submitBtn.className = "btn btn-primary";
    submitBtn.innerHTML = `${icon("download", 13)}<span>Installer</span>`;
    foot.appendChild(cancelBtn);
    foot.appendChild(submitBtn);

    const modal = openModalOverlay({
      title: "Installer un plugin depuis une URL",
      bodyEl: form,
      footerEl: foot,
      maxWidth: "md",
    });

    cancelBtn.addEventListener("click", () => modal.close());

    async function doInstall() {
      if (!form.reportValidity()) return;
      const errEl = form.querySelector("[data-err]");
      errEl.hidden = true;
      const fd = new FormData(form);
      const url = String(fd.get("url") || "").trim();
      const token = String(fd.get("token") || "").trim();
      submitBtn.disabled = true;
      submitBtn.textContent = "Installation…";
      try {
        const res = await SP.api("/plugins/install", { method: "POST", body: { url, token, force: true } });
        modal.close();
        toast(`Plugin "${res.plugin?.name || "installé"}" prêt — rechargement…`, "ok");
        setTimeout(() => location.reload(), 450);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        submitBtn.disabled = false;
        submitBtn.innerHTML = `${icon("download", 13)}<span>Installer</span>`;
      }
    }

    submitBtn.addEventListener("click", doInstall);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      doInstall();
    });
  }

  async function exportPluginsProfile() {
    try {
      const profile = await SP.api("/plugins/profile");
      const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `squadpanel-plugins-profile.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast("Profil de plugins exporté", "ok");
    } catch (err) {
      toast(`Erreur export: ${err.message}`, "danger");
    }
  }

  function openImportPluginsProfileModal() {
    const form = document.createElement("form");
    form.className = "sp-modal-body";
    form.innerHTML = `
      <p class="sp-muted-text">
        Collez le contenu d'un fichier <code>squadpanel-plugins-profile.json</code> pour répliquer l'état et la configuration des plugins sur ce serveur.
      </p>
      <label class="field">
        <span>JSON du profil</span>
        <textarea name="profile" rows="8" class="mono" required placeholder='{"format":"squadpanel-plugin-profile-v1","enabled":{},"configs":{}}'></textarea>
      </label>
      <p class="form-error" data-err hidden></p>
    `;

    const foot = document.createElement("div");
    foot.className = "sp-modal-foot";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost";
    cancelBtn.textContent = "Annuler";
    const submitBtn = document.createElement("button");
    submitBtn.type = "button";
    submitBtn.className = "btn btn-primary";
    submitBtn.innerHTML = `${icon("upload", 13)}<span>Appliquer</span>`;
    foot.appendChild(cancelBtn);
    foot.appendChild(submitBtn);

    const modal = openModalOverlay({
      title: "Importer un profil de plugins",
      bodyEl: form,
      footerEl: foot,
      maxWidth: "md",
    });

    cancelBtn.addEventListener("click", () => modal.close());
    submitBtn.addEventListener("click", async () => {
      const errEl = form.querySelector("[data-err]");
      errEl.hidden = true;
      try {
        const parsed = JSON.parse(String(new FormData(form).get("profile") || ""));
        const res = await SP.api("/plugins/profile", { method: "POST", body: parsed });
        modal.close();
        toast(`Profil appliqué (${res.applied_states} états, ${res.applied_configs} configs) — rechargement…`, "ok");
        setTimeout(() => location.reload(), 450);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      }
    });
  }

  async function openPairingModal() {
    try {
      const data = await SP.api("/pairing/create", { method: "POST" });
      const body = document.createElement("div");
      body.className = "sp-modal-body";
      body.innerHTML = `
        <p class="sp-muted-text">
          Exécutez l'une de ces commandes sur le serveur Linux distant : il s'enregistrera automatiquement dans ce dashboard (jeton valable 10 min, usage unique).
        </p>
        <div class="pair-cmd-group">
          <div class="pair-cmd-label">Installation + appairage (agent léger <code>--agent-only</code>)</div>
          <div class="pair-cmd-box">
            <code class="mono">${esc(data.install_cmd)}</code>
            <button type="button" class="btn btn-sm btn-ghost" data-copy-install>${icon("copy", 13)}<span>Copier</span></button>
          </div>
        </div>
        <div class="pair-cmd-group">
          <div class="pair-cmd-label">Depuis un SquadPanel déjà présent sur le serveur</div>
          <div class="pair-cmd-box">
            <code class="mono">${esc(data.join_cmd)}</code>
            <button type="button" class="btn btn-sm btn-ghost" data-copy-join>${icon("copy", 13)}<span>Copier</span></button>
          </div>
        </div>
        <div class="muted mono" style="font-size:12px;">Jeton : ${esc(data.token)} · Maître : ${esc(data.master_url)}</div>
      `;

      const foot = document.createElement("div");
      foot.className = "sp-modal-foot";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-primary";
      closeBtn.textContent = "Fermer";
      foot.appendChild(closeBtn);

      const modal = openModalOverlay({
        title: "Appairage serveur en 1 commande",
        bodyEl: body,
        footerEl: foot,
        maxWidth: "md",
      });

      const copyText = async (txt) => {
        try {
          await navigator.clipboard.writeText(txt);
          toast("Commande copiée", "ok", 1600);
        } catch {
          toast("Sélectionnez la commande pour la copier", "info");
        }
      };
      body.querySelector("[data-copy-install]").addEventListener("click", () => copyText(data.install_cmd));
      body.querySelector("[data-copy-join]").addEventListener("click", () => copyText(data.join_cmd));
      closeBtn.addEventListener("click", () => modal.close());
    } catch (err) {
      toast(`Erreur création jeton: ${err.message}`, "danger");
    }
  }

  // ---- Plugin Store (GitHub private/public repo catalog) ----

  let storeCatalog = null;
  let storeCategory = "Tous";
  let storeQuery = "";
  let pluginsTab = "installed";

  function setPluginsTab(tab) {
    pluginsTab = tab;
    const instTab = document.getElementById("tab-plugins-installed");
    const storeTab = document.getElementById("tab-plugins-store");
    const instView = document.getElementById("plugins-installed-view");
    const storeView = document.getElementById("plugins-store-view");
    const isStore = tab === "store";
    instTab.classList.toggle("is-active", !isStore);
    instTab.setAttribute("aria-selected", String(!isStore));
    storeTab.classList.toggle("is-active", isStore);
    storeTab.setAttribute("aria-selected", String(isStore));
    instView.hidden = isStore;
    storeView.hidden = !isStore;
    if (isStore && !storeCatalog) {
      loadStoreCatalog(false);
    }
  }

  async function loadStoreCatalog(refresh = false) {
    const grid = document.getElementById("store-grid");
    const meta = document.getElementById("store-source-meta");
    meta.textContent = "Synchronisation…";
    try {
      storeCatalog = await SP.api(`/store/catalog?refresh=${refresh ? "1" : "0"}`);
      const srcLabel = storeCatalog.source === "github" ? `GitHub · ${storeCatalog.repo}` : `Local · ${storeCatalog.repo}`;
      meta.textContent = srcLabel;
      meta.className = `badge ${storeCatalog.source === "github" ? "ok" : "warn"}`;
      meta.title = storeCatalog.warning || `Branche ${storeCatalog.branch} (auth: ${storeCatalog.auth_source})`;
      renderStoreGrid();
    } catch (err) {
      meta.textContent = "Erreur Store";
      meta.className = "badge danger";
      grid.innerHTML = `<div class="card card-pad"><p class="muted" style="margin:0;">Impossible de charger le catalogue : ${esc(err.message)}</p></div>`;
    }
  }

  function renderStoreGrid() {
    const grid = document.getElementById("store-grid");
    const catsEl = document.getElementById("store-categories");
    const items = storeCatalog?.plugins || [];

    const categories = ["Tous", ...Array.from(new Set(items.map((p) => p.category || "Outils")))];
    catsEl.innerHTML = "";
    for (const cat of categories) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `store-cat-pill${storeCategory === cat ? " is-active" : ""}`;
      btn.textContent = cat;
      btn.addEventListener("click", () => {
        storeCategory = cat;
        renderStoreGrid();
      });
      catsEl.appendChild(btn);
    }

    const q = storeQuery.trim().toLowerCase();
    const filtered = items.filter((p) => {
      if (storeCategory !== "Tous" && (p.category || "Outils") !== storeCategory) return false;
      if (!q) return true;
      return `${p.name} ${p.id} ${p.description} ${p.category}`.toLowerCase().includes(q);
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="card card-pad"><p class="muted" style="margin:0;">Aucun plugin correspondant dans le Store.</p></div>`;
      return;
    }

    grid.innerHTML = "";
    for (const p of filtered) {
      const card = document.createElement("article");
      card.className = "plugin-card surface-card";
      const caps = (p.capabilities || []).map((c) => `<span class="badge">${esc(c)}</span>`).join("");
      const statusBadge = p.update_available
        ? `<span class="badge warn">Mise à jour v${esc(p.version)}</span>`
        : p.installed
        ? `<span class="badge ok">Installé</span>`
        : `<span class="badge accent">Disponible</span>`;

      card.innerHTML = `
        <div class="plugin-card-head">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <span class="store-card-icon">${icon(p.icon || "box", 17)}</span>
            <div style="min-width:0;">
              <div class="plugin-title">${esc(p.name)} <span class="muted mono">v${esc(p.version)}</span></div>
              <div class="muted mono">${esc(p.id)} · ${esc(p.category || "Outils")}</div>
            </div>
          </div>
          ${statusBadge}
        </div>
        <p class="plugin-desc">${esc(p.description || "Aucune description.")}</p>
        <div class="badge-row">${caps}</div>
        <div class="plugin-card-foot"></div>
      `;

      const foot = card.querySelector(".plugin-card-foot");
      const actionBtn = document.createElement("button");
      actionBtn.type = "button";
      actionBtn.className = p.installed && !p.update_available ? "btn btn-sm btn-ghost" : "btn btn-sm btn-primary";
      const lbl = p.update_available ? "Mettre à jour" : p.installed ? "Réinstaller depuis GitHub" : "Installer";
      actionBtn.innerHTML = `${icon("download", 13)}<span>${lbl}</span>`;
      actionBtn.addEventListener("click", async () => {
        actionBtn.disabled = true;
        actionBtn.innerHTML = `${icon("refresh-cw", 13)}<span>Téléchargement…</span>`;
        try {
          await SP.api("/plugins/install", { method: "POST", body: { url: p.url, force: true } });
          toast(`Plugin "${p.name}" installé depuis GitHub — rechargement…`, "ok");
          setTimeout(() => location.reload(), 450);
        } catch (err) {
          toast(`Installation échouée : ${err.message}`, "danger", 5000);
          actionBtn.disabled = false;
          actionBtn.innerHTML = `${icon("download", 13)}<span>${lbl}</span>`;
        }
      });
      foot.appendChild(actionBtn);
      grid.appendChild(card);
    }
  }

  async function openStoreSettingsModal() {
    try {
      const s = await SP.api("/store/settings");
      const form = document.createElement("form");
      form.className = "sp-modal-body";
      form.innerHTML = `
        <p class="sp-muted-text">
          Configurez le dépôt GitHub source du Store. Le dépôt officiel <code>Psyko38/SquadPanel</code> est public (aucun token requis). Mode actuel : <strong>${esc(
            s.auth_source === "config" ? "Token config.json" : s.auth_source === "env/gh" ? "Public + auth locale disponible" : "Public (sans token)"
          )}</strong>.
        </p>
        <label class="field">
          <span>Dépôt GitHub (<code>owner/repo</code>)</span>
          <input type="text" name="repo" required value="${esc(s.repo)}" placeholder="Psyko38/SquadPanel">
        </label>
        <label class="field">
          <span>Branche</span>
          <input type="text" name="branch" required value="${esc(s.branch)}" placeholder="main">
        </label>
        <label class="field">
          <span>Token GitHub (optionnel — uniquement pour un dépôt Store privé)</span>
          <input type="password" name="token" placeholder="${s.has_token ? "•••••••• (laisser vide pour conserver)" : "Optionnel (laisser vide en public)"}">
        </label>
        <p class="form-error" data-err hidden></p>
      `;

      const foot = document.createElement("div");
      foot.className = "sp-modal-foot";
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-ghost";
      cancelBtn.textContent = "Annuler";
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn btn-primary";
      saveBtn.innerHTML = `${icon("save", 13)}<span>Enregistrer</span>`;
      foot.appendChild(cancelBtn);
      foot.appendChild(saveBtn);

      const modal = openModalOverlay({
        title: "Paramètres du Store GitHub",
        bodyEl: form,
        footerEl: foot,
        maxWidth: "md",
      });

      cancelBtn.addEventListener("click", () => modal.close());
      const doSave = async () => {
        if (!form.reportValidity()) return;
        const errEl = form.querySelector("[data-err]");
        errEl.hidden = true;
        const fd = new FormData(form);
        try {
          await SP.api("/store/settings", {
            method: "POST",
            body: {
              repo: String(fd.get("repo") || "").trim(),
              branch: String(fd.get("branch") || "main").trim(),
              token: String(fd.get("token") || "").trim(),
            },
          });
          modal.close();
          toast("Dépôt Store mis à jour", "ok");
          loadStoreCatalog(true);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        }
      };
      saveBtn.addEventListener("click", doSave);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        doSave();
      });
    } catch (err) {
      toast(`Erreur paramètres Store: ${err.message}`, "danger");
    }
  }

  // ---- Portalized Active Node Dropdown ----

  function syncNodeDropdown() {
    if (!state.nodes.some((n) => n.id === state.selectedNodeId)) {
      state.selectedNodeId = "local";
    }
    const opts = state.nodes.map((n) => ({
      value: n.id,
      label: n.name,
      dot: n.status,
    }));
    if (!nodeDropdown) {
      nodeDropdown = createSelectDropdown({
        value: state.selectedNodeId,
        options: opts,
        ariaLabel: "Serveur actif",
        size: "md",
        onChange: (val) => selectNode(val),
      });
      const slot = document.getElementById("active-node-dropdown-slot");
      slot.innerHTML = "";
      slot.appendChild(nodeDropdown.el);
    } else {
      nodeDropdown.setOptions(opts, state.selectedNodeId);
    }
  }

  // ---- Command Palette (⌘K / Ctrl+K, STYLE_SYSTEM.md §8.2) ----

  function openCommandPalette() {
    const prevFocus = document.activeElement;
    const overlay = document.createElement("div");
    overlay.className = "sp-overlay is-palette";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Palette de commandes");

    const panel = document.createElement("div");
    panel.className = "sp-modal surface-elevated max-md";
    panel.innerHTML = `
      <div class="sp-palette-input-wrap">
        ${icon("search", 16)}
        <input type="text" class="sp-palette-input" placeholder="Aller à une page, un serveur ou une action…" autocomplete="off">
        <kbd>Échap</kbd>
      </div>
      <div class="sp-palette-list" role="listbox"></div>
    `;
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    const input = panel.querySelector(".sp-palette-input");
    const listEl = panel.querySelector(".sp-palette-list");

    function buildItems() {
      const items = [
        { group: "Navigation", icon: "layout-dashboard", label: "Vue d'ensemble", run: () => setPage("overview") },
        { group: "Navigation", icon: "server", label: "Serveurs", run: () => setPage("nodes") },
        { group: "Navigation", icon: "puzzle", label: "Plugins installés", run: () => { setPage("plugins"); setPluginsTab("installed"); } },
        { group: "Navigation", icon: "store", label: "Store de plugins (GitHub)", run: () => { setPage("plugins"); setPluginsTab("store"); } },
      ];
      for (const p of registries.pages.values()) {
        items.push({
          group: "Plugins",
          icon: /^[a-z0-9-]+$/.test(p.icon || "") ? p.icon : "puzzle",
          label: p.label,
          run: () => setPage(p.id),
        });
      }
      for (const n of state.nodes) {
        items.push({
          group: "Serveurs",
          icon: "server",
          label: `${n.name} (${n.status})`,
          run: () => {
            selectNode(n.id);
            openNodeInspector(n.id);
          },
        });
      }
      items.push(
        { group: "Actions", icon: "plus", label: "Ajouter un serveur distant", run: () => openAddNodeModal() },
        { group: "Actions", icon: "settings", label: "Ouvrir les paramètres", run: () => openSettingsModal() },
        {
          group: "Actions",
          icon: state.theme === "dark" ? "sun" : "moon",
          label: state.theme === "dark" ? "Passer en thème clair" : "Passer en thème sombre",
          run: () => applyTheme(state.theme === "dark" ? "light" : "dark"),
        },
        { group: "Actions", icon: "refresh-cw", label: "Rafraîchir le cluster", run: () => refreshCluster() }
      );
      return items;
    }

    const allItems = buildItems();
    let filtered = allItems;
    let activeIdx = 0;

    function close() {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
    }

    function render() {
      const q = input.value.trim().toLowerCase();
      filtered = q
        ? allItems.filter((it) => it.label.toLowerCase().includes(q) || it.group.toLowerCase().includes(q))
        : allItems;
      if (activeIdx >= filtered.length) activeIdx = 0;

      listEl.innerHTML = "";
      if (!filtered.length) {
        listEl.innerHTML = `<div class="muted" style="padding:14px;text-align:center;">Aucun résultat.</div>`;
        return;
      }

      let lastGroup = null;
      filtered.forEach((it, idx) => {
        if (it.group !== lastGroup) {
          lastGroup = it.group;
          const g = document.createElement("div");
          g.className = "sp-palette-group";
          g.textContent = it.group;
          listEl.appendChild(g);
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `sp-palette-item${idx === activeIdx ? " is-active" : ""}`;
        btn.innerHTML = `<span class="sp-palette-item-left">${icon(it.icon, 14)}<span>${esc(it.label)}</span></span>`;
        btn.addEventListener("mouseenter", () => {
          activeIdx = idx;
          listEl.querySelectorAll(".sp-palette-item").forEach((el, i) => el.classList.toggle("is-active", i === idx));
        });
        btn.addEventListener("click", () => {
          close();
          it.run();
        });
        listEl.appendChild(btn);
      });
    }

    function onKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filtered.length) {
          activeIdx = (activeIdx + 1) % filtered.length;
          render();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filtered.length) {
          activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
          render();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (filtered[activeIdx]) {
          const item = filtered[activeIdx];
          close();
          item.run();
        }
      }
    }

    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) close();
    });
    input.addEventListener("input", () => {
      activeIdx = 0;
      render();
    });
    document.addEventListener("keydown", onKey);
    render();
    input.focus();
  }

  // ---- Settings Modal (STYLE_SYSTEM.md §8.3: collapsible sections, segmented, accent pills, switches) ----

  function createCollapsibleSection({ iconName, title, subtitle, buildBody }) {
    const sec = document.createElement("div");
    sec.className = "sp-settings-section surface-card";

    const head = document.createElement("button");
    head.type = "button";
    head.className = "sp-settings-sec-head";
    head.setAttribute("aria-expanded", "false");
    head.innerHTML = `
      <span class="sp-settings-sec-left">
        <span class="sp-icon-tile">${icon(iconName, 15)}</span>
        <span>
          <div class="sp-settings-sec-title">${esc(title)}</div>
          <div class="sp-settings-sec-sub">${esc(subtitle)}</div>
        </span>
      </span>
      <span class="sp-chevron">${icon("chevron-down", 15)}</span>
    `;

    let bodyNode = null;
    head.addEventListener("click", () => {
      const open = sec.classList.toggle("is-open");
      head.setAttribute("aria-expanded", String(open));
      if (open) {
        bodyNode = document.createElement("div");
        bodyNode.className = "sp-settings-sec-body";
        buildBody(bodyNode);
        sec.appendChild(bodyNode);
      } else if (bodyNode) {
        bodyNode.remove();
        bodyNode = null;
      }
    });

    sec.appendChild(head);
    return sec;
  }

  function openSettingsModal() {
    const body = document.createElement("div");
    body.className = "sp-modal-body";

    // Section 1: Apparence (all collapsed by default per STYLE_SYSTEM.md §8.3)
    body.appendChild(
      createCollapsibleSection({
        iconName: "palette",
        title: "Apparence",
        subtitle: "Mode clair/sombre et couleur d'accent",
        buildBody(container) {
          // Segmented Theme Control
          const themeRow = document.createElement("div");
          themeRow.className = "sp-setting-row";
          themeRow.innerHTML = `
            <div>
              <div class="sp-setting-label">Thème</div>
              <div class="sp-setting-desc">Graphite & Cobalt — clair ou sombre</div>
            </div>
            <div class="sp-segmented" role="tablist">
              <button type="button" class="sp-seg-btn${state.theme === "light" ? " is-active" : ""}" data-set-theme="light">${icon("sun", 13)}<span>Clair</span></button>
              <button type="button" class="sp-seg-btn${state.theme === "dark" ? " is-active" : ""}" data-set-theme="dark">${icon("moon", 13)}<span>Sombre</span></button>
            </div>
          `;
          themeRow.querySelectorAll("[data-set-theme]").forEach((btn) => {
            btn.addEventListener("click", () => {
              applyTheme(btn.dataset.setTheme);
              themeRow.querySelectorAll("[data-set-theme]").forEach((b) =>
                b.classList.toggle("is-active", b.dataset.setTheme === state.theme)
              );
            });
          });
          container.appendChild(themeRow);

          // 6 Accent Pills
          const accentRow = document.createElement("div");
          accentRow.className = "sp-setting-row";
          accentRow.style.flexDirection = "column";
          accentRow.style.alignItems = "stretch";
          accentRow.innerHTML = `
            <div>
              <div class="sp-setting-label">Couleur d'accent</div>
              <div class="sp-setting-desc">Remappe l'accent global sur toute l'interface</div>
            </div>
            <div class="sp-accent-pills"></div>
          `;
          const pillsWrap = accentRow.querySelector(".sp-accent-pills");
          ACCENT_PRESETS.forEach((preset) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `sp-accent-pill${state.accent === preset.id ? " is-active" : ""}`;
            btn.innerHTML = `<span class="sp-accent-dot" style="background:${preset.color}"></span><span>${esc(preset.name)}</span>`;
            btn.addEventListener("click", () => {
              applyAccent(preset.id);
              pillsWrap.querySelectorAll(".sp-accent-pill").forEach((el) => el.classList.remove("is-active"));
              btn.classList.add("is-active");
            });
            pillsWrap.appendChild(btn);
          });
          container.appendChild(accentRow);

          // Plugin custom themes if registered
          if (registries.themes.size > 0) {
            const ptRow = document.createElement("div");
            ptRow.className = "sp-setting-row";
            ptRow.innerHTML = `<div><div class="sp-setting-label">Thèmes Plugins</div><div class="sp-setting-desc">Surcharges enregistrées par les plugins</div></div>`;
            const wrap = document.createElement("div");
            wrap.className = "sp-accent-pills";
            for (const def of registries.themes.values()) {
              const b = document.createElement("button");
              b.type = "button";
              b.className = `sp-accent-pill${state.theme === def.id ? " is-active" : ""}`;
              b.textContent = def.name;
              b.addEventListener("click", () => applyTheme(def.id));
              wrap.appendChild(b);
            }
            ptRow.appendChild(wrap);
            container.appendChild(ptRow);
          }
        },
      })
    );

    // Section 2: Plugins
    body.appendChild(
      createCollapsibleSection({
        iconName: "puzzle",
        title: "Plugins",
        subtitle: `${state.plugins.filter((p) => p.enabled).length} actif(s) sur ${state.plugins.length}`,
        buildBody(container) {
          for (const p of state.plugins) {
            const row = document.createElement("div");
            row.className = "sp-setting-row";
            row.innerHTML = `
              <div>
                <div class="sp-setting-label">${esc(p.name)}</div>
                <div class="sp-setting-desc">${esc(p.id)} · v${esc(p.version)}</div>
              </div>
            `;
            row.appendChild(
              createSwitch({
                checked: p.enabled,
                ariaLabel: `Activer ${p.name}`,
                onChange: (next) => togglePlugin(p.id, next),
              })
            );
            container.appendChild(row);
          }
        },
      })
    );

    // Section 3: Sécurité & Racines
    body.appendChild(
      createCollapsibleSection({
        iconName: "shield",
        title: "Sécurité & API",
        subtitle: `UI ${SP.boot.uiRoot} · API ${SP.boot.apiRoot}`,
        buildBody(container) {
          const row = document.createElement("div");
          row.className = "sp-setting-row";
          row.innerHTML = `
            <div>
              <div class="sp-setting-label">Clé API (Bearer token)</div>
              <div class="sp-setting-desc">Authentification pour ${esc(SP.boot.apiRoot)}/*</div>
            </div>
          `;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn btn-sm";
          btn.innerHTML = `${icon("key", 13)}<span>Modifier</span>`;
          btn.addEventListener("click", () => {
            modal.close();
            openAuthModal();
          });
          row.appendChild(btn);
          container.appendChild(row);
        },
      })
    );

    const modal = openModalOverlay({
      title: "Paramètres",
      bodyEl: body,
      maxWidth: "xl",
    });
  }

  // ---- Add Node Modal & Auth Modal (STYLE_SYSTEM.md §8.2 & §8.3) ----

  function openAddNodeModal() {
    const form = document.createElement("form");
    form.className = "sp-modal-body";
    form.innerHTML = `
      <label class="field">
        <span>Nom du serveur</span>
        <input type="text" name="name" required placeholder="ex: prod-eu-02">
      </label>
      <label class="field">
        <span>URL du serveur (protocole + hôte + port)</span>
        <input type="url" name="url" required placeholder="http://192.168.1.25:8080">
      </label>
      <div class="field-row">
        <label class="field">
          <span>Racine API</span>
          <input type="text" name="api_root" value="/api" placeholder="/api">
        </label>
        <label class="field">
          <span>Tags (virgules)</span>
          <input type="text" name="tags" placeholder="prod, arm32, eu">
        </label>
      </div>
      <label class="field">
        <span>Clé API du serveur distant</span>
        <input type="password" name="api_key" placeholder="sp_...">
      </label>
      <p class="form-error" data-err hidden></p>
    `;

    const foot = document.createElement("div");
    foot.className = "sp-modal-foot";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost";
    cancelBtn.textContent = "Annuler";

    const submitBtn = document.createElement("button");
    submitBtn.type = "button";
    submitBtn.className = "btn btn-primary";
    submitBtn.textContent = "Ajouter";
    foot.append(cancelBtn, submitBtn);

    const modal = openModalOverlay({
      title: "Ajouter un serveur SquadPanel",
      bodyEl: form,
      footerEl: foot,
      maxWidth: "md",
    });

    cancelBtn.addEventListener("click", () => modal.close());

    async function doSubmit() {
      if (!form.reportValidity()) return;
      const fd = new FormData(form);
      const errEl = form.querySelector("[data-err]");
      errEl.hidden = true;
      try {
        await SP.api("/nodes", {
          method: "POST",
          body: {
            name: fd.get("name"),
            url: fd.get("url"),
            api_root: fd.get("api_root") || "/api",
            api_key: fd.get("api_key") || "",
            tags: fd.get("tags") || "",
          },
        });
        modal.close();
        toast(`Serveur "${fd.get("name")}" ajouté`, "ok");
        await refreshCluster();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      }
    }

    submitBtn.addEventListener("click", doSubmit);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      doSubmit();
    });
  }

  function openAuthModal() {
    if (authModalRef) return;
    const form = document.createElement("form");
    form.className = "sp-modal-body";
    form.innerHTML = `
      <p class="sp-muted-text">
        Entrez la clé API affichée au démarrage de SquadPanel (ou dans <code>config.json</code>) pour déverrouiller ce panneau.
      </p>
      <label class="field">
        <span>Clé API (Bearer token)</span>
        <input type="password" name="api_key" required placeholder="sp_...">
      </label>
      <p class="form-error" data-err hidden></p>
    `;

    const foot = document.createElement("div");
    foot.className = "sp-modal-foot";
    const submitBtn = document.createElement("button");
    submitBtn.type = "button";
    submitBtn.className = "btn btn-primary";
    submitBtn.textContent = "Déverrouiller";
    foot.appendChild(submitBtn);

    authModalRef = openModalOverlay({
      title: "Authentification API",
      bodyEl: form,
      footerEl: foot,
      maxWidth: "sm",
      onClose: () => {
        authModalRef = null;
      },
    });

    async function doUnlock() {
      if (!form.reportValidity()) return;
      const key = String(new FormData(form).get("api_key") || "").trim();
      const errEl = form.querySelector("[data-err]");
      errEl.hidden = true;
      setApiKey(key);
      try {
        await SP.api("/auth/check");
        authModalRef.close();
        toast("Authentification réussie", "ok");
        await refreshCluster();
      } catch {
        setApiKey("");
        errEl.textContent = "Clé API invalide.";
        errEl.hidden = false;
      }
    }

    submitBtn.addEventListener("click", doUnlock);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      doUnlock();
    });
  }

  // ---- Data Polling ----

  async function refreshCluster() {
    const liveEl = document.getElementById("live-status");
    const liveText = document.getElementById("live-status-text");
    try {
      const [overview, pluginsRes] = await Promise.all([
        SP.api("/cluster/overview"),
        SP.api("/plugins"),
      ]);

      state.nodes = overview.nodes || [];
      state.plugins = pluginsRes.plugins || [];

      document.getElementById("nav-nodes-count").textContent = String(state.nodes.length);
      document.getElementById("nav-plugins-count").textContent = String(
        state.plugins.filter((p) => p.enabled).length
      );
      document.getElementById("cluster-updated-at").textContent =
        `Mis à jour à ${new Date().toLocaleTimeString("fr-FR")}`;

      liveEl.classList.remove("offline");
      liveText.textContent = "En ligne";

      loadPluginAssets(state.plugins);
      syncNodeDropdown();
      renderKpis(state.nodes);
      renderServersGrid(state.nodes);
      if (inspectedNodeId) renderNodeInspector();
      renderNodesTable(state.nodes);
      renderPluginsGrid(state.plugins);
      renderPluginWidgets();
      updatePluginViews();
      emit("cluster:update", SP.getState());
    } catch (err) {
      liveEl.classList.add("offline");
      liveText.textContent = err.status === 401 ? "Auth requise" : "Hors ligne";
      if (err.status === 401) {
        openAuthModal();
      }
    }
  }

  // ---- Bootstrap ----

  function mountStaticIcons() {
    document.getElementById("btn-open-settings").innerHTML = icon("settings", 15);
    document.getElementById("btn-collapse-sidebar").innerHTML = icon("panel-left", 15);
    document.getElementById("btn-expand-sidebar").innerHTML = icon("panel-left", 15);
    document.getElementById("search-pill-icon").innerHTML = icon("search", 13);
    document.getElementById("btn-auth-key").innerHTML = icon("key", 14);
    document.getElementById("btn-refresh").innerHTML = icon("refresh-cw", 14);
    document.getElementById("btn-add-node-top").innerHTML = `${icon("plus", 14)}<span>Serveur</span>`;
    document.getElementById("btn-pair-node").innerHTML = `${icon("link", 14)}<span>Appairer 1-clic</span>`;
    document.getElementById("btn-add-node-page").innerHTML = `${icon("plus", 14)}<span>Ajouter un serveur</span>`;
    document.getElementById("btn-install-plugin").innerHTML = `${icon("link", 13)}<span>Installer par URL</span>`;
    document.getElementById("btn-export-plugins-profile").innerHTML = `${icon("download", 13)}<span>Exporter</span>`;
    document.getElementById("btn-import-plugins-profile").innerHTML = `${icon("upload", 13)}<span>Importer</span>`;
    document.getElementById("btn-reload-plugins").innerHTML = `${icon("refresh-cw", 13)}<span>Recharger</span>`;
    document.getElementById("tab-plugins-installed").innerHTML = `${icon("puzzle", 14)}<span>Installés</span>`;
    document.getElementById("tab-plugins-store").innerHTML = `${icon("store", 14)}<span>Store</span>`;
    document.getElementById("store-search-icon").innerHTML = icon("search", 14);
    document.getElementById("btn-store-settings").innerHTML = `${icon("settings", 13)}<span>Dépôt GitHub</span>`;
    document.getElementById("btn-store-refresh").innerHTML = `${icon("refresh-cw", 13)}<span>Synchroniser</span>`;

    document.querySelectorAll("[data-nav-icon]").forEach((slot) => {
      slot.innerHTML = icon(slot.dataset.navIcon, 15);
    });
  }

  function init() {
    mountStaticIcons();

    document.getElementById("chip-ui-root").textContent = SP.boot.uiRoot;
    document.getElementById("chip-api-root").textContent = SP.boot.apiRoot;

    applyTheme(state.theme);
    applyAccent(state.accent);

    initNodesTableSort();

    if (isMobileViewport() || localStorage.getItem("squadpanel_sidebar_collapsed") === "1") {
      setSidebarCollapsed(true, { persist: false });
    }

    const backdrop = document.getElementById("sidebar-backdrop");
    if (backdrop) {
      backdrop.addEventListener("click", () => setSidebarCollapsed(true, { persist: false }));
    }
    window.addEventListener("resize", () => {
      const shell = document.getElementById("app-shell");
      if (backdrop) backdrop.hidden = shell.classList.contains("sidebar-collapsed") || !isMobileViewport();
    });

    document.getElementById("btn-collapse-sidebar").addEventListener("click", () => setSidebarCollapsed(true));
    document.getElementById("btn-expand-sidebar").addEventListener("click", () => setSidebarCollapsed(false));
    document.getElementById("btn-open-settings").addEventListener("click", openSettingsModal);
    document.getElementById("btn-open-palette").addEventListener("click", openCommandPalette);
    document.getElementById("btn-auth-key").addEventListener("click", openAuthModal);
    document.getElementById("btn-add-node-top").addEventListener("click", openAddNodeModal);
    document.getElementById("btn-pair-node").addEventListener("click", openPairingModal);
    document.getElementById("btn-add-node-page").addEventListener("click", openAddNodeModal);
    document.getElementById("btn-install-plugin").addEventListener("click", openInstallPluginModal);
    document.getElementById("btn-export-plugins-profile").addEventListener("click", exportPluginsProfile);
    document.getElementById("btn-import-plugins-profile").addEventListener("click", openImportPluginsProfileModal);
    document.getElementById("tab-plugins-installed").addEventListener("click", () => setPluginsTab("installed"));
    document.getElementById("tab-plugins-store").addEventListener("click", () => setPluginsTab("store"));
    document.getElementById("btn-store-settings").addEventListener("click", openStoreSettingsModal);
    document.getElementById("btn-store-refresh").addEventListener("click", () => loadStoreCatalog(true));
    document.getElementById("store-search").addEventListener("input", (e) => {
      storeQuery = e.target.value || "";
      renderStoreGrid();
    });

    document.getElementById("btn-refresh").addEventListener("click", async () => {
      await refreshCluster();
      toast("Cluster actualisé", "info", 1800);
    });

    document.getElementById("btn-reload-plugins").addEventListener("click", async () => {
      try {
        await SP.api("/plugins/reload", { method: "POST" });
        toast("Plugins rechargés", "ok");
        setTimeout(() => location.reload(), 350);
      } catch (err) {
        toast(`Erreur reload: ${err.message}`, "danger");
      }
    });

    document.querySelectorAll("#core-nav .nav-item").forEach((btn) => {
      btn.addEventListener("click", () => setPage(btn.dataset.page));
    });

    // Global keyboard shortcuts (Cmd/Ctrl+K for Command Palette, Escape closes drawer)
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCommandPalette();
      } else if (e.key === "Escape" && inspectedNodeId && !document.querySelector(".sp-overlay")) {
        closeNodeInspector();
      }
    });

    SP.on("registry:widgets", () => {
      renderPluginWidgets();
      updatePluginViews();
    });
    SP.on("registry:pages", () => renderPluginNav());
    SP.on("registry:badges", () => renderServersGrid(state.nodes));

    refreshCluster();
    pollTimer = setInterval(refreshCluster, 3000);
    window.addEventListener("beforeunload", () => clearInterval(pollTimer));
  }

  document.addEventListener("DOMContentLoaded", init);
})();
