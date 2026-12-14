/**
 * SquadPanel Plugin Framework (window.SquadPanelKit / SquadPanel.kit / SquadPanel.definePlugin)
 *
 * Pre-built STYLE_SYSTEM.md components, formatters, and declarative page/widget builders
 * so plugins require zero custom CSS and minimal code on disk.
 */
(function () {
  const SP = window.SquadPanel;
  const UI = window.SquadPanelUI;
  if (!SP || !UI) return;

  const { esc, icon, toast, confirm, createSelectDropdown, createSwitch, openModalOverlay } = UI;

  // ---- Shared Formatters ----

  const fmt = {
    bytes(bytes) {
      if (bytes == null || Number.isNaN(Number(bytes))) return "—";
      const n = Number(bytes);
      if (n === 0) return "0 B";
      const units = ["B", "KiB", "MiB", "GiB", "TiB"];
      let v = n;
      let i = 0;
      while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i++;
      }
      return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
    },

    date(ts, style = "full") {
      if (!ts) return "—";
      const d = new Date(Number(ts) * 1000);
      if (style === "short") {
        return d.toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });
      }
      return d.toLocaleString("fr-FR");
    },

    tone(val, warn = 65, danger = 80) {
      if (val >= danger) return "danger";
      if (val >= warn) return "warn";
      return "ok";
    },
  };

  // ---- Lightweight DOM Builder ----

  function appendChild(parent, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) {
      for (const c of child) appendChild(parent, c);
    } else if (child instanceof Node) {
      parent.appendChild(child);
    } else {
      parent.appendChild(document.createTextNode(String(child)));
    }
  }

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === "class" || k === "className") el.className = v;
        else if (k === "html") el.innerHTML = v;
        else if (k === "text") el.textContent = String(v);
        else if (k === "dataset") Object.assign(el.dataset, v);
        else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
        else if (k.startsWith("on") && typeof v === "function") {
          el.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          el.setAttribute(k, "");
        } else {
          el.setAttribute(k, String(v));
        }
      }
    }
    appendChild(el, children);
    return el;
  }

  function mountContent(target, content) {
    target.innerHTML = "";
    if (content == null) return;
    if (typeof content === "string") {
      target.innerHTML = content;
    } else {
      appendChild(target, content);
    }
  }

  // ---- Pre-styled UI Components ----

  function badge(text, tone = "") {
    return h("span", { class: tone ? `badge ${tone}` : "badge", text });
  }

  function btn({ label = "", icon: iconName = "", variant = "", size = "", title = "", disabled = false, type = "button", onClick } = {}) {
    const cls = ["btn"];
    if (variant) cls.push(`btn-${variant}`);
    if (size) cls.push(`btn-${size}`);
    const el = h("button", {
      type,
      class: cls.join(" "),
      title: title || undefined,
      disabled,
      onClick,
    });
    if (iconName) el.insertAdjacentHTML("beforeend", icon(iconName, size === "sm" ? 12 : 13));
    if (label) el.appendChild(h("span", { text: label }));
    return el;
  }

  function iconBtn({ icon: iconName, size = 13, title = "", ariaLabel = "", danger = false, onClick } = {}) {
    return h("button", {
      type: "button",
      class: danger ? "sp-icon-btn spk-icon-danger" : "sp-icon-btn",
      title: title || ariaLabel || undefined,
      "aria-label": ariaLabel || title || iconName,
      html: icon(iconName, size),
      onClick,
    });
  }

  function empty(message, { icon: iconName = "" } = {}) {
    if (!iconName) {
      return h("p", { class: "muted", style: { margin: "0" }, text: message });
    }
    return h(
      "div",
      { class: "spk-empty" },
      h("span", { class: "sp-icon-tile", html: icon(iconName, 18) }),
      h("p", { class: "muted", style: { margin: "0" }, text: message })
    );
  }

  function card(content, { pad = true, title = "", subtitle = "", className = "" } = {}) {
    const cls = ["card"];
    if (pad) cls.push("spk-card-pad");
    if (className) cls.push(className);
    const el = h("div", { class: cls.join(" ") });
    if (title) el.appendChild(h("h2", { class: "spk-card-title", text: title }));
    if (subtitle) el.appendChild(h("p", { class: "spk-card-subtitle", text: subtitle }));
    if (typeof content === "string") el.insertAdjacentHTML("beforeend", content);
    else appendChild(el, content);
    return el;
  }

  function sectionHeader(header) {
    if (!header) return null;
    if (header instanceof Node) return header;
    return h("div", { class: "spk-card-subtitle", html: header });
  }

  function kpiGrid(items, { header = "" } = {}) {
    const wrap = h("div");
    const head = sectionHeader(header);
    if (head) wrap.appendChild(head);
    const grid = h("div", { class: "spk-kpi-grid" });
    for (const item of items || []) {
      grid.appendChild(
        h(
          "div",
          { class: "spk-kpi-tile" },
          h("span", { class: item.tone ? `spk-kpi-num ${item.tone}` : "spk-kpi-num", text: item.value ?? "—" }),
          h("span", { class: "muted", text: item.label || "" })
        )
      );
    }
    wrap.appendChild(grid);
    return wrap;
  }

  function bigStat({ header = "", value = "—", subtitle = "", action = null } = {}) {
    const wrap = h("div");
    const left = h("div");
    if (header) left.appendChild(h("div", { class: "muted", html: header }));
    left.appendChild(h("div", { class: "spk-big-num", text: value }));
    if (subtitle) left.appendChild(h("div", { class: "muted", text: subtitle }));

    const row = h("div", { class: "spk-big-stat" }, left);
    let outEl = null;
    if (action) {
      const actionBtn = btn({
        label: action.label,
        icon: action.icon,
        size: action.size || "sm",
        variant: action.variant || "",
        onClick: () => action.onClick && action.onClick({ setOutput }),
      });
      row.appendChild(actionBtn);
      outEl = h("pre", { class: "spk-code-view is-inline", hidden: true });
    }
    function setOutput(text) {
      if (!outEl) return;
      outEl.hidden = false;
      outEl.textContent = typeof text === "string" ? text : JSON.stringify(text, null, 2);
    }
    wrap.appendChild(row);
    if (outEl) wrap.appendChild(outEl);
    return wrap;
  }

  function miniList(rows, { header = "", empty: emptyMsg = "Aucune donnée." } = {}) {
    const wrap = h("div");
    const head = sectionHeader(header);
    if (head) wrap.appendChild(head);
    if (!rows || !rows.length) {
      wrap.appendChild(empty(emptyMsg));
      return wrap;
    }
    const list = h("div", { class: "spk-mini-list" });
    for (const r of rows) {
      const left = h("span", { class: "mono" }, h("strong", { text: r.title ?? "" }));
      if (r.meta) {
        left.appendChild(document.createTextNode(" "));
        left.appendChild(h("span", { class: "muted", text: r.meta }));
      }
      list.appendChild(
        h("div", { class: "spk-mini-row" }, left, h("span", { class: "mono", text: r.value ?? "" }))
      );
    }
    wrap.appendChild(list);
    return wrap;
  }

  function meterList(items, { header = "", max = 100, empty: emptyMsg = "Aucune donnée." } = {}) {
    const wrap = h("div");
    const head = sectionHeader(header);
    if (head) wrap.appendChild(head);
    if (!items || !items.length) {
      wrap.appendChild(empty(emptyMsg));
      return wrap;
    }
    const list = h("div", { class: "spk-stack spk-stack-sm" });
    for (const item of items) {
      const pct = Math.min(100, Math.max(5, Math.round(((item.value || 0) / max) * 100)));
      const tone = item.tone && item.tone !== "ok" ? item.tone : "";
      list.appendChild(
        h(
          "div",
          { class: "metric-row" },
          h(
            "div",
            { class: "metric-head" },
            h("span", { class: "mono", text: item.label ?? "" }),
            h("span", { class: "metric-val", text: item.valueText ?? String(item.value ?? "") })
          ),
          h("div", { class: "bar-track" }, h("div", { class: tone ? `bar-fill ${tone}` : "bar-fill", style: { width: `${pct}%` } }))
        )
      );
    }
    wrap.appendChild(list);
    return wrap;
  }

  function chipList(chips, { header = "", empty: emptyMsg = "Aucun élément.", tone = "accent" } = {}) {
    const wrap = h("div");
    const head = sectionHeader(header);
    if (head) wrap.appendChild(head);
    const list = h("div", { class: "spk-chips" });
    if (!chips || !chips.length) {
      list.appendChild(h("span", { class: "muted", text: emptyMsg }));
    } else {
      for (const c of chips) {
        if (typeof c === "object" && c !== null) {
          list.appendChild(badge(c.text, c.tone ?? tone));
        } else {
          list.appendChild(badge(String(c), tone));
        }
      }
    }
    wrap.appendChild(list);
    return wrap;
  }

  function breadcrumbs(items, onNavigate) {
    const el = h("div", { class: "spk-breadcrumbs surface-card" });
    function update(list) {
      el.innerHTML = "";
      (list || []).forEach((c, idx) => {
        if (idx > 0) {
          el.appendChild(h("span", { class: "spk-crumb-sep", html: icon("chevron-right", 12) }));
        }
        el.appendChild(
          h("button", {
            type: "button",
            class: idx === list.length - 1 ? "spk-crumb is-current" : "spk-crumb",
            text: c.label,
            onClick: () => onNavigate && onNavigate(c.path, c),
          })
        );
      });
    }
    if (items) update(items);
    return { el, update };
  }

  function codeView(initialText = "", { inline = false } = {}) {
    const pre = h("pre", { class: inline ? "spk-code-view is-inline" : "spk-code-view", text: initialText });
    const el = inline ? pre : card(pre, { pad: false });
    return {
      el,
      pre,
      set(text, { scrollBottom = false } = {}) {
        pre.textContent = text ?? "";
        if (scrollBottom) pre.scrollTop = pre.scrollHeight;
      },
    };
  }

  function parseLogLine(raw, idx) {
    const line = String(raw ?? "");
    let ts = "";
    let unit = "";
    let msg = line;

    // 1. Standard syslog / journalctl short format: "Dec 14 13:20:01 host unit[pid]: message"
    const mSyslog = line.match(
      /^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+\S+\s+([^\s:]+?)(?:\[\d+\])?:\s*(.*)$/
    );
    // 2. ISO-8601 format: "2026-12-14T13:20:01+01:00 host unit[pid]: message"
    const mIso = !mSyslog
      ? line.match(
          /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+\S+\s+([^\s:]+?)(?:\[\d+\])?:\s*(.*)$/
        )
      : null;

    if (mSyslog) {
      ts = mSyslog[1];
      unit = mSyslog[2];
      msg = mSyslog[3];
    } else if (mIso) {
      ts = mIso[1].replace("T", " ").slice(5, 19);
      unit = mIso[2];
      msg = mIso[3];
    }

    const probe = `${unit} ${msg}`.toLowerCase();
    let level = "info";
    if (/\b(emerg|alert|crit|critical|err|error|fail|failed|fatal|panic|segfault|denied|refused|exception|traceback)\b/.test(probe)) {
      level = "err";
    } else if (/\b(warn|warning|deprecated|retry|timeout|slow|unreachable|invalid)\b/.test(probe)) {
      level = "warn";
    } else if (/\b(started|listening|ready|succeeded|active|connected|reloaded|completed)\b/.test(probe)) {
      level = "ok";
    }

    return { num: idx + 1, ts, unit, msg, level, raw: line };
  }

  function highlightEscaped(text, query) {
    if (!query) return esc(text);
    const lower = text.toLowerCase();
    const q = query.toLowerCase();
    let out = "";
    let pos = 0;
    let hit = lower.indexOf(q, pos);
    while (hit !== -1) {
      out += esc(text.slice(pos, hit));
      out += `<mark class="spk-log-hl">${esc(text.slice(hit, hit + q.length))}</mark>`;
      pos = hit + q.length;
      hit = lower.indexOf(q, pos);
    }
    out += esc(text.slice(pos));
    return out;
  }

  function logView({ empty: emptyMsg = "Aucune entrée correspondante." } = {}) {
    let parsed = [];
    let levelFilter = "all";
    let textFilter = "";
    let wrapLines = true;
    let statusMessage = "Chargement des journaux…";

    const statsEl = h("div", { class: "spk-log-stats" });
    const filterInput = h("input", {
      type: "search",
      class: "spk-log-filter",
      placeholder: "Filtrer dans les logs affichés…",
    });
    const wrapBtn = h("button", {
      type: "button",
      class: "spk-log-tool-btn is-active",
      title: "Retour à la ligne",
      html: `${icon("wrap-text", 12)}<span>Retour ligne</span>`,
    });
    const bottomBtn = h("button", {
      type: "button",
      class: "spk-log-tool-btn",
      title: "Aller en bas",
      html: `${icon("arrow-down-to-line", 12)}<span>Bas</span>`,
    });
    const copyBtn = h("button", {
      type: "button",
      class: "spk-log-tool-btn",
      title: "Copier les lignes visibles",
      html: `${icon("copy", 12)}<span>Copier</span>`,
    });

    const listEl = h("div", { class: "spk-log-list" });
    const shell = h(
      "div",
      { class: "spk-log-shell" },
      h("div", { class: "spk-log-bar" }, statsEl, h("div", { class: "spk-log-tools" }, filterInput, wrapBtn, bottomBtn, copyBtn)),
      listEl
    );
    const el = card(shell, { pad: false });

    function getFiltered() {
      const q = textFilter.trim().toLowerCase();
      return parsed.filter((r) => {
        if (levelFilter !== "all" && r.level !== levelFilter) return false;
        if (q && !r.raw.toLowerCase().includes(q)) return false;
        return true;
      });
    }

    function renderStats() {
      statsEl.innerHTML = "";
      let errCount = 0;
      let warnCount = 0;
      for (const r of parsed) {
        if (r.level === "err") errCount++;
        else if (r.level === "warn") warnCount++;
      }

      const mkChip = (id, label, cls) => {
        const b = h("button", {
          type: "button",
          class: `spk-log-chip ${cls}${levelFilter === id ? " is-active" : ""}`,
          style: {
            cursor: "pointer",
            border: levelFilter === id ? "1px solid var(--accent)" : "1px solid transparent",
          },
          text: label,
          onClick() {
            levelFilter = levelFilter === id ? "all" : id;
            render(false);
          },
        });
        return b;
      };

      statsEl.appendChild(mkChip("all", `${parsed.length} lignes`, ""));
      if (errCount > 0) statsEl.appendChild(mkChip("err", `${errCount} err`, "is-err"));
      if (warnCount > 0) statsEl.appendChild(mkChip("warn", `${warnCount} warn`, "is-warn"));
    }

    function render(scrollBottom = false) {
      renderStats();
      listEl.classList.toggle("is-nowrap", !wrapLines);
      listEl.innerHTML = "";

      if (statusMessage) {
        listEl.appendChild(h("div", { class: "spk-log-empty", text: statusMessage }));
        return;
      }

      const items = getFiltered();
      if (!items.length) {
        listEl.appendChild(h("div", { class: "spk-log-empty", text: emptyMsg }));
        return;
      }

      const frag = document.createDocumentFragment();
      const q = textFilter.trim();
      const labels = { err: "ERR", warn: "WARN", ok: "OK", info: "INFO" };

      for (const item of items) {
        const row = h("div", { class: `spk-log-row lvl-${item.level}` });
        row.appendChild(h("span", { class: "spk-log-ln", text: item.num }));
        row.appendChild(h("span", { class: "spk-log-ts", text: item.ts || "—" }));
        row.appendChild(h("span", { class: `spk-log-lvl lvl-${item.level}`, text: labels[item.level] }));
        if (item.unit) {
          row.appendChild(h("span", { class: "spk-log-unit", title: item.unit, html: highlightEscaped(item.unit, q) }));
        } else {
          row.appendChild(h("span", { class: "spk-log-ts", text: "·" }));
        }
        row.appendChild(h("span", { class: "spk-log-msg", html: highlightEscaped(item.msg, q) }));
        frag.appendChild(row);
      }

      listEl.appendChild(frag);
      if (scrollBottom) listEl.scrollTop = listEl.scrollHeight;
    }

    filterInput.addEventListener("input", () => {
      textFilter = filterInput.value;
      render(false);
    });
    wrapBtn.addEventListener("click", () => {
      wrapLines = !wrapLines;
      wrapBtn.classList.toggle("is-active", wrapLines);
      listEl.classList.toggle("is-nowrap", !wrapLines);
    });
    bottomBtn.addEventListener("click", () => {
      listEl.scrollTop = listEl.scrollHeight;
    });
    copyBtn.addEventListener("click", async () => {
      const txt = getFiltered().map((r) => r.raw).join("\n");
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        toast("Logs copiés dans le presse-papiers", "ok", 1800);
      } catch {
        toast("Copie impossible dans ce navigateur", "warn", 2000);
      }
    });

    render(false);

    return {
      el,
      setLines(lines, { scrollBottom = true } = {}) {
        statusMessage = "";
        parsed = (lines || []).map((l, i) => parseLogLine(l, i));
        render(scrollBottom);
      },
      setMessage(msg) {
        parsed = [];
        statusMessage = msg || emptyMsg;
        render(false);
      },
    };
  }

  function sortRows(rows, getter, dir) {
    if (!dir) return rows.slice();
    const mult = dir === "asc" ? 1 : -1;
    return rows
      .map((row, idx) => ({ row, idx, val: getter(row) }))
      .sort((a, b) => {
        const av = a.val;
        const bv = b.val;
        const aNull = av == null || av === "";
        const bNull = bv == null || bv === "";
        if (aNull && bNull) return a.idx - b.idx;
        if (aNull) return 1;
        if (bNull) return -1;
        if (typeof av === "number" && typeof bv === "number") {
          return (av - bv) * mult || a.idx - b.idx;
        }
        return String(av).localeCompare(String(bv), "fr", { numeric: true, sensitivity: "base" }) * mult || a.idx - b.idx;
      })
      .map((x) => x.row);
  }

  function formatCellValue(raw, col) {
    if (col.format === "bytes") return fmt.bytes(raw);
    if (col.format === "date") return fmt.date(raw, "full");
    if (col.format === "shortDate") return fmt.date(raw, "short");
    return raw == null ? "—" : String(raw);
  }

  function table({ columns = [], rows = [], empty: emptyMsg = "Aucune donnée.", rowClass = null, compact = false } = {}) {
    let rawRows = [];
    let sortColIdx = -1;
    let sortDir = null; // null | "asc" | "desc"

    const theadRow = h("tr");
    const thButtons = [];

    columns.forEach((col, idx) => {
      const sortable = col.sortable !== false && !(col.key && col.key.startsWith("_"));
      const th = h("th", { class: col.align === "right" ? "spk-align-right" : undefined });
      if (sortable) {
        const iconSlot = h("span", { html: icon("chevrons-up-down", 12) });
        const b = h(
          "button",
          {
            type: "button",
            class: "spk-th-btn",
            title: `Trier par ${col.label || col.key || ""}`,
            onClick() {
              if (sortColIdx !== idx) {
                sortColIdx = idx;
                sortDir = "asc";
              } else if (sortDir === "asc") {
                sortDir = "desc";
              } else {
                sortColIdx = -1;
                sortDir = null;
              }
              updateSortHeaders();
              renderBody();
            },
          },
          h("span", { text: col.label || col.key || "" }),
          iconSlot
        );
        th.setAttribute("aria-sort", "none");
        th.appendChild(b);
        thButtons.push({ idx, th, b, iconSlot });
      } else {
        th.textContent = col.label || col.key || "";
      }
      theadRow.appendChild(th);
    });

    const tbody = h("tbody");
    const wrap = card(
      h("div", { class: compact ? "table-wrap is-compact" : "table-wrap" }, h("table", { class: "data-table" }, h("thead", null, theadRow), tbody)),
      { pad: false }
    );

    function updateSortHeaders() {
      for (const item of thButtons) {
        const active = item.idx === sortColIdx && sortDir;
        item.b.classList.toggle("is-sorted", Boolean(active));
        item.th.setAttribute("aria-sort", active ? (sortDir === "asc" ? "ascending" : "descending") : "none");
        item.iconSlot.innerHTML = icon(
          active ? (sortDir === "asc" ? "arrow-up" : "arrow-down") : "chevrons-up-down",
          12
        );
      }
    }

    function renderBody() {
      tbody.innerHTML = "";
      let list = rawRows;
      if (sortColIdx >= 0 && sortDir) {
        const col = columns[sortColIdx];
        const getter = typeof col.sortValue === "function" ? col.sortValue : (r) => r[col.key];
        list = sortRows(rawRows, getter, sortDir);
      }
      if (!list.length) {
        tbody.appendChild(
          h("tr", null, h("td", { colspan: Math.max(1, columns.length), class: "spk-empty-inline", text: emptyMsg }))
        );
        return;
      }
      for (const row of list) {
        const tr = h("tr", { class: rowClass ? rowClass(row) || undefined : undefined });
        for (const col of columns) {
          const tdCls = [];
          if (col.mono) tdCls.push("mono");
          if (col.muted) tdCls.push("muted");
          if (col.truncate) tdCls.push("spk-truncate");
          if (col.align === "right") tdCls.push("spk-align-right");
          if (col.cellClass) tdCls.push(col.cellClass);
          const td = h("td", { class: tdCls.length ? tdCls.join(" ") : undefined });

          if (typeof col.render === "function") {
            const out = col.render(row, kit);
            if (typeof out === "string") td.innerHTML = out;
            else appendChild(td, out);
          } else {
            const raw = row[col.key];
            const text = formatCellValue(raw, col);
            if (col.badge) {
              const tone = typeof col.badge === "function" ? col.badge(raw, row) : col.badge === true ? "" : col.badge;
              td.appendChild(badge(text, tone || ""));
            } else if (col.bold) {
              td.appendChild(h("strong", { text }));
            } else {
              td.textContent = text;
            }
          }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
    }

    function setRows(nextRows) {
      rawRows = Array.isArray(nextRows) ? nextRows : [];
      renderBody();
    }

    setRows(rows);
    return { el: wrap, tbody, setRows };
  }

  function toolbar({ controls = [], onRefresh = null, refreshLabel = "Actualiser", showMeta = true } = {}) {
    const bar = h("div", { class: "spk-toolbar" });
    const left = h("div", { class: "spk-toolbar-group" });
    const right = h("div", { class: "spk-toolbar-group is-end" });
    bar.append(left, right);

    const getters = new Map();
    const refs = new Map();

    for (const ctrl of controls) {
      const host = ctrl.align === "end" ? right : left;

      if (ctrl.type === "search" || ctrl.type === "text") {
        const input = h("input", {
          type: ctrl.type === "search" ? "search" : "text",
          class: ctrl.compact ? "sp-input-pill spk-input-compact" : "sp-input-pill spk-input-grow",
          placeholder: ctrl.placeholder || "",
          value: ctrl.value || "",
        });
        if (ctrl.type === "search") {
          let t = null;
          input.addEventListener("input", () => {
            clearTimeout(t);
            t = setTimeout(() => {
              if (ctrl.onChange) ctrl.onChange(input.value);
              else if (onRefresh) onRefresh();
            }, ctrl.debounce ?? 220);
          });
        } else {
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              if (ctrl.onChange) ctrl.onChange(input.value);
              else if (onRefresh) onRefresh();
            }
          });
        }
        host.appendChild(input);
        if (ctrl.name) {
          getters.set(ctrl.name, () => input.value.trim());
          refs.set(ctrl.name, input);
        }
      } else if (ctrl.type === "select") {
        const dd = createSelectDropdown({
          value: ctrl.value ?? "",
          ariaLabel: ctrl.ariaLabel || ctrl.name || "Filtre",
          options: ctrl.options || [],
          onChange: (val) => {
            if (ctrl.onChange) ctrl.onChange(val);
            else if (onRefresh) onRefresh();
          },
        });
        host.appendChild(dd.el);
        if (ctrl.name) {
          getters.set(ctrl.name, () => dd.getValue());
          refs.set(ctrl.name, dd);
        }
      } else if (ctrl.type === "switch") {
        let current = Boolean(ctrl.checked);
        const sw = createSwitch({
          checked: current,
          ariaLabel: ctrl.ariaLabel || ctrl.label || ctrl.name,
          onChange: (next) => {
            current = next;
            if (ctrl.onChange) ctrl.onChange(next);
            else if (onRefresh) onRefresh();
          },
        });
        const label = h("label", { class: "spk-toggle" }, ctrl.label ? h("span", { text: ctrl.label }) : null, sw);
        host.appendChild(label);
        if (ctrl.name) {
          getters.set(ctrl.name, () => current);
          refs.set(ctrl.name, sw);
        }
      } else if (ctrl.type === "button") {
        const b = btn(ctrl);
        host.appendChild(b);
        if (ctrl.name) refs.set(ctrl.name, b);
      } else if (ctrl.type === "custom" && ctrl.el) {
        host.appendChild(ctrl.el);
        if (ctrl.name) refs.set(ctrl.name, ctrl.el);
      }
    }

    if (onRefresh) {
      const refBtn = btn({
        label: refreshLabel,
        icon: "refresh-cw",
        variant: "primary",
        onClick: onRefresh,
      });
      left.appendChild(refBtn);
      refs.set("_refresh", refBtn);
    }

    const metaEl = showMeta ? h("span", { class: "spk-meta" }) : null;
    if (metaEl) left.appendChild(metaEl);

    if (!right.childNodes.length) right.remove();

    return {
      el: bar,
      values() {
        const out = {};
        for (const [k, fn] of getters.entries()) out[k] = fn();
        return out;
      },
      setMeta(text) {
        if (metaEl) metaEl.textContent = text || "";
      },
      get(name) {
        return refs.get(name);
      },
    };
  }

  function formCard({ title = "", fields = [], submitLabel = "Enregistrer", submitIcon = "plus", onSubmit } = {}) {
    const titleEl = h("h2", { class: "spk-card-title", text: title });
    const form = h("form", { class: "card spk-card-pad spk-form" });
    if (title) form.appendChild(titleEl);

    const selectResetters = [];
    for (const f of fields) {
      if (f.type === "select") {
        const initVal = f.value ?? f.options?.[0]?.value ?? "";
        const hidden = h("input", { type: "hidden", name: f.name, value: initVal });
        const dd = UI().createSelectDropdown({
          value: initVal,
          options: f.options || [],
          ariaLabel: f.label || f.name,
          size: "md",
          onChange(val) {
            hidden.value = val;
          },
        });
        selectResetters.push(() => {
          hidden.value = initVal;
          dd.setValue(initVal);
        });
        form.appendChild(h("div", { class: "field" }, h("span", { text: f.label || f.name }), dd.el, hidden));
        continue;
      }
      const input =
        f.type === "textarea"
          ? h("textarea", {
              name: f.name,
              rows: f.rows || 4,
              required: Boolean(f.required),
              placeholder: f.placeholder || "",
              text: f.value || "",
            })
          : h("input", {
              type: f.type || "text",
              name: f.name,
              required: Boolean(f.required),
              placeholder: f.placeholder || "",
              value: f.value || "",
            });
      form.appendChild(h("label", { class: "field" }, h("span", { text: f.label || f.name }), input));
    }

    form.appendChild(
      h("div", { class: "spk-form-foot" }, btn({ type: "submit", label: submitLabel, icon: submitIcon, variant: "primary" }))
    );

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!onSubmit) return;
      const values = Object.fromEntries(new FormData(form).entries());
      await onSubmit(values, form);
    });

    return {
      el: form,
      setTitle(next) {
        titleEl.textContent = next;
      },
      reset() {
        form.reset();
        selectResetters.forEach((fn) => fn());
      },
    };
  }

  function promptModal({ title, label, initial = "", placeholder = "", submitLabel = "Valider", onSubmit }) {
    const errEl = h("p", { class: "form-error", hidden: true });
    const input = h("input", { type: "text", name: "value", required: true, value: initial, placeholder });
    const form = h(
      "form",
      { class: "sp-modal-body" },
      h("label", { class: "field" }, h("span", { text: label }), input),
      errEl
    );

    const cancelBtn = btn({ label: "Annuler", variant: "ghost" });
    const okBtn = btn({ label: submitLabel, variant: "primary" });
    const foot = h("div", { class: "sp-modal-foot" }, cancelBtn, okBtn);

    const modal = openModalOverlay({ title, bodyEl: form, footerEl: foot, maxWidth: "sm" });
    cancelBtn.addEventListener("click", () => modal.close());

    async function run() {
      if (!form.reportValidity()) return;
      errEl.hidden = true;
      try {
        await onSubmit(input.value.trim());
        modal.close();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      }
    }

    okBtn.addEventListener("click", run);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      run();
    });
    return modal;
  }

  const kit = {
    fmt,
    h,
    esc,
    icon,
    toast,
    confirm,
    badge,
    btn,
    iconBtn,
    empty,
    card,
    kpiGrid,
    bigStat,
    miniList,
    meterList,
    chipList,
    breadcrumbs,
    codeView,
    logView,
    sortRows,
    table,
    toolbar,
    formCard,
    promptModal,
  };

  // ---- High-Level Declarative Plugin Definition ----

  function bindActiveNodeListener(el, pageId, fn) {
    const unsub = SP.on("node:select", () => {
      if (!el.isConnected) {
        unsub();
        return;
      }
      if (SP.getState().activePage === pageId) fn(SP.getState().selectedNode);
    });
    return unsub;
  }

  function buildQueryUrl(endpoint, params) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params || {})) {
      if (v !== undefined && v !== null) sp.set(k, String(v));
    }
    const qs = sp.toString();
    return qs ? `${endpoint}?${qs}` : endpoint;
  }

  function definePlugin(pluginId, spec) {
    if (!pluginId || !spec) throw new Error("definePlugin(pluginId, spec) requires an id and spec");

    function scopedApi(subpath, options = {}, nodeOverride = null) {
      const node = nodeOverride || SP.getState().selectedNode;
      if (!node) return Promise.reject(new Error("Aucun serveur sélectionné"));
      const clean = "/" + String(subpath || "").replace(/^\/+/, "");
      return SP.nodeApi(node.id, `/plugins/${pluginId}${clean}`, options);
    }

    function readCollector(node, collector) {
      if (!node || !collector) return null;
      return node.metrics?.plugins?.[pluginId]?.[collector] ?? null;
    }

    // 1. Themes
    for (const theme of spec.themes || []) {
      SP.registerTheme(theme);
    }

    // 2. Node Badges
    for (const b of spec.badges || []) {
      if (typeof b === "function") {
        SP.registerNodeBadge(b);
      } else {
        SP.registerNodeBadge((node) => {
          const data = b.collector ? readCollector(node, b.collector) : node;
          if (b.collector && data == null) return null;
          return b.render(data, node, kit);
        });
      }
    }

    // 3. Widgets
    for (const w of spec.widgets || []) {
      const renderWidget = (el, ctx) => {
        const node = ctx.selectedNode;
        if (w.requireOnline && (!node || node.status !== "online")) {
          mountContent(el, empty(w.offlineText || "Sélectionnez un serveur en ligne."));
          return;
        }
        const data = w.collector ? readCollector(node, w.collector) : node;
        if (!node || (w.collector && data == null)) {
          mountContent(el, empty(w.waitText || "En attente…"));
          return;
        }
        const res = w.render(data, node, kit, {
          el,
          api: (subpath, opts) => scopedApi(subpath, opts, node),
        });
        if (res !== undefined) mountContent(el, res);
      };

      SP.registerWidget({
        id: w.id,
        title: w.title,
        size: w.size || "md",
        pluginId,
        mount: renderWidget,
        update: renderWidget,
      });
    }

    // 4. Pages
    for (const p of spec.pages || []) {
      SP.registerPage({
        id: p.id,
        label: p.label,
        icon: p.icon || "puzzle",
        pluginId,
        mount(el, initialState) {
          const pageCtx = {
            ...initialState,
            pluginId,
            kit,
            ui: UI,
            icon,
            node: () => SP.getState().selectedNode,
            api: (subpath, opts) => scopedApi(subpath, opts),
            onNodeChange: (fn) => bindActiveNodeListener(el, p.id, fn),
          };

          if (p.type === "table") {
            mountTablePage(el, p, pageCtx);
          } else if (p.type === "tables") {
            mountMultiTablePage(el, p, pageCtx);
          } else if (p.type === "logs") {
            mountLogsPage(el, p, pageCtx);
          } else if (p.type === "info") {
            mountContent(el, card(p.render(pageCtx, kit), { title: p.title || p.label }));
          } else if (typeof p.mount === "function") {
            p.mount(el, pageCtx);
          }
        },
      });
    }
  }

  function mountTablePage(el, p, ctx) {
    const tbl = table({ columns: p.columns || [], empty: p.empty || "Aucun résultat." });
    const bar = toolbar({
      controls: p.filters || [],
      refreshLabel: p.refreshLabel || "Actualiser",
      onRefresh: () => load(),
    });
    el.append(bar.el, tbl.el);

    async function load() {
      const node = ctx.node();
      if (!node) return;
      bar.setMeta(`Chargement (${node.name})…`);
      const params = { ...(p.params || {}), ...bar.values() };
      try {
        const data = await ctx.api(buildQueryUrl(p.endpoint, params));
        if (p.checkAvailable) {
          const err = p.checkAvailable(data);
          if (err) {
            bar.setMeta(err);
            tbl.setRows([]);
            return;
          }
        }
        bar.setMeta(p.meta ? p.meta(data, node) : node.name);
        tbl.setRows(p.rows ? p.rows(data) : data.items || []);
      } catch (err) {
        bar.setMeta(`Erreur: ${err.message}`);
        tbl.setRows([]);
      }
    }

    ctx.onNodeChange(load);
    load();
  }

  function mountMultiTablePage(el, p, ctx) {
    const bar = toolbar({
      controls: p.filters || [],
      refreshLabel: p.refreshLabel || "Actualiser",
      onRefresh: () => load(),
    });
    const stack = h("div", { class: "spk-stack spk-stack-lg" });
    const sections = (p.sections || []).map((sec) => {
      const tbl = table({ columns: sec.columns || [], empty: sec.empty || "Aucune donnée.", compact: true });
      stack.appendChild(
        h("div", null, h("div", { class: "section-head" }, h("h2", { text: sec.title })), tbl.el)
      );
      return { sec, tbl };
    });
    el.append(bar.el, stack);

    async function load() {
      const node = ctx.node();
      if (!node) return;
      bar.setMeta(`Chargement (${node.name})…`);
      const params = { ...(p.params || {}), ...bar.values() };
      try {
        const data = await ctx.api(buildQueryUrl(p.endpoint, params));
        bar.setMeta(p.meta ? p.meta(data, node) : node.name);
        for (const { sec, tbl } of sections) {
          tbl.setRows(sec.rows(data));
        }
      } catch (err) {
        bar.setMeta(`Erreur: ${err.message}`);
      }
    }

    ctx.onNodeChange(load);
    load();
  }

  function mountLogsPage(el, p, ctx) {
    const viewer = logView({ empty: p.empty || "Aucune entrée correspondante." });
    const bar = toolbar({
      controls: p.filters || [],
      refreshLabel: p.refreshLabel || "Charger",
      onRefresh: () => load(),
    });
    el.append(bar.el, viewer.el);

    async function load() {
      const node = ctx.node();
      if (!node) return;
      bar.setMeta(`Lecture (${node.name})…`);
      const params = { ...(p.params || {}), ...bar.values() };
      try {
        const data = await ctx.api(buildQueryUrl(p.endpoint, params));
        if (data.error) {
          bar.setMeta(p.errorMeta ? p.errorMeta(data, node) : `${node.name} · erreur`);
          viewer.setMessage(data.error);
          return;
        }
        const lines = p.lines ? p.lines(data) : data.lines || [];
        bar.setMeta(p.meta ? p.meta(data, node, lines) : `${node.name} · ${lines.length} lignes`);
        viewer.setLines(lines, { scrollBottom: true });
      } catch (err) {
        bar.setMeta(`Erreur: ${err.message}`);
        viewer.setMessage(`Erreur API: ${err.message}`);
      }
    }

    ctx.onNodeChange(load);
    load();
  }

  window.SquadPanelKit = kit;
  SP.kit = kit;
  SP.definePlugin = definePlugin;
})();
