/**
 * SquadPanel Frontend Plugin SDK (window.SquadPanel)
 * Exposes lifecycle hooks, multi-node API helpers, Lucide SVG icons, and better-ui primitives.
 */
(function () {
  const boot = window.__SQUADPANEL_BOOT__ || {
    uiRoot: "/ui",
    apiRoot: "/api",
    version: "0.1.0",
    requireAuth: true,
    nodeName: "local",
  };

  const STORAGE_KEY = "squadpanel_api_key";

  const state = {
    boot,
    nodes: [],
    plugins: [],
    selectedNodeId: "local",
    activePage: "overview",
    theme:
      localStorage.getItem("squadpanel_theme") ||
      (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    accent: localStorage.getItem("squadpanel_accent") || "cobalt",
  };

  const registries = {
    widgets: new Map(),
    pages: new Map(),
    nodeBadges: [],
    themes: new Map(),
    listeners: new Map(),
  };

  function getApiKey() {
    return localStorage.getItem(STORAGE_KEY) || "";
  }

  function setApiKey(key) {
    if (key) {
      localStorage.setItem(STORAGE_KEY, key);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  function emit(event, detail) {
    const handlers = registries.listeners.get(event);
    if (!handlers) return;
    for (const fn of handlers) {
      try {
        fn(detail);
      } catch (err) {
        console.error(`[SquadPanel SDK] listener error for '${event}':`, err);
      }
    }
  }

  function on(event, fn) {
    if (!registries.listeners.has(event)) {
      registries.listeners.set(event, new Set());
    }
    registries.listeners.get(event).add(fn);
    return () => off(event, fn);
  }

  function off(event, fn) {
    const set = registries.listeners.get(event);
    if (set) set.delete(fn);
  }

  async function api(subpath, options = {}) {
    const clean = "/" + String(subpath || "").replace(/^\/+/, "");
    const url = `${boot.apiRoot}${clean}`;
    const headers = new Headers(options.headers || {});
    const token = getApiKey();
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (options.body && typeof options.body === "object" && !(options.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
      options = { ...options, body: JSON.stringify(options.body) };
    }
    const resp = await fetch(url, { ...options, headers });
    const text = await resp.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!resp.ok) {
      const err = new Error((data && data.error) || `HTTP ${resp.status}`);
      err.status = resp.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function nodeApi(nodeId, subpath, options = {}) {
    const clean = String(subpath || "").replace(/^\/+/, "");
    if (!nodeId || nodeId === "local") {
      return api(`/${clean}`, options);
    }
    return api(`/nodes/${encodeURIComponent(nodeId)}/proxy/${clean}`, options);
  }

  function registerWidget(def) {
    if (!def || !def.id || typeof def.mount !== "function") {
      throw new Error("registerWidget requires { id, title, mount(el, ctx) }");
    }
    registries.widgets.set(def.id, {
      id: def.id,
      title: def.title || def.id,
      size: def.size || "md",
      pluginId: def.pluginId || null,
      mount: def.mount,
      update: typeof def.update === "function" ? def.update : null,
    });
    emit("registry:widgets", registries.widgets);
  }

  function registerPage(def) {
    if (!def || !def.id || typeof def.mount !== "function") {
      throw new Error("registerPage requires { id, label, mount(el, ctx) }");
    }
    registries.pages.set(def.id, {
      id: def.id,
      label: def.label || def.id,
      icon: def.icon || "puzzle",
      pluginId: def.pluginId || null,
      mount: def.mount,
      update: typeof def.update === "function" ? def.update : null,
    });
    emit("registry:pages", registries.pages);
  }

  function registerNodeBadge(fn) {
    if (typeof fn !== "function") {
      throw new Error("registerNodeBadge requires a function (node) => { text, tone } | null");
    }
    registries.nodeBadges.push(fn);
    emit("registry:badges", registries.nodeBadges);
  }

  function registerTheme(def) {
    if (!def || !def.id || !def.name || !def.vars) {
      throw new Error("registerTheme requires { id, name, vars }");
    }
    registries.themes.set(def.id, def);
    emit("registry:themes", registries.themes);
  }

  function getState() {
    return {
      ...state,
      selectedNode: state.nodes.find((n) => n.id === state.selectedNodeId) || state.nodes[0] || null,
    };
  }

  window.SquadPanel = {
    version: boot.version,
    boot,
    api,
    nodeApi,
    registerWidget,
    registerPage,
    registerNodeBadge,
    registerTheme,
    on,
    off,
    getState,
    ui: window.SquadPanelUI,
    icon: window.SquadPanelUI ? window.SquadPanelUI.icon : () => "",
    _internal: {
      state,
      registries,
      emit,
      getApiKey,
      setApiKey,
    },
  };
})();
