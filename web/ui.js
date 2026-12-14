/**
 * SquadPanel UI Primitives — Faithful implementation of STYLE_SYSTEM.md
 * - Zero emojis: 100% Lucide-style 24x24 SVG icons (aria-hidden="true")
 * - Zero native <select> / alert() / confirm(): custom portalized SelectDropdown, ConfirmDialog, ToastHost
 * - Focus trapping (useModalFocus behavior) & keyboard navigation
 */
(function () {
  const ICON_PATHS = {
    "layout-dashboard":
      '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
    server:
      '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
    puzzle:
      '<path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.315 8.685a.98.98 0 0 1 .837-.276c.47.07.802.48.968.925a2.501 2.501 0 1 0 3.214-3.214c-.446-.166-.855-.497-.925-.968a.979.979 0 0 1 .276-.837l1.61-1.61a2.404 2.404 0 0 1 1.705-.707 2.402 2.402 0 0 1 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/>',
    search:
      '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    settings:
      '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    "panel-left":
      '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
    plus:
      '<path d="M5 12h14"/><path d="M12 5v14"/>',
    "refresh-cw":
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    key:
      '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
    x:
      '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    check:
      '<path d="M20 6 9 17l-5-5"/>',
    "chevron-down":
      '<path d="m6 9 6 6 6-6"/>',
    "chevron-right":
      '<path d="m9 18 6-6-6-6"/>',
    cpu:
      '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/>',
    activity:
      '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
    terminal:
      '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
    "file-text":
      '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    network:
      '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
    thermometer:
      '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
    clock:
      '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    "sticky-note":
      '<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/>',
    zap:
      '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    "trash-2":
      '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    sun:
      '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    moon:
      '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    palette:
      '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
    shield:
      '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    sliders:
      '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
    "hard-drive":
      '<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
    "check-circle":
      '<path d="M21.801 10A10 10 0 1 1 17 3.335"/><path d="m9 11 3 3L22 4"/>',
    "alert-circle":
      '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
    info:
      '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    box:
      '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    folder:
      '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    "folder-plus":
      '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    file:
      '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    "file-code":
      '<path d="M10 12.5 8 15l2 2.5"/><path d="m14 12.5 2 2.5-2 2.5"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/>',
    "arrow-up":
      '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    "arrow-down":
      '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    "chevrons-up-down":
      '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    copy:
      '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    "wrap-text":
      '<line x1="3" x2="21" y1="6" y2="6"/><path d="M3 12h15a3 3 0 1 1 0 6h-4"/><polyline points="16 16 14 18 16 20"/><line x1="3" x2="10" y1="18" y2="18"/>',
    "arrow-down-to-line":
      '<path d="M12 17V3"/><path d="m6 11 6 6 6-6"/><path d="M19 21H5"/>',
    "maximize-2":
      '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
    "minimize-2":
      '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
    "clipboard-paste":
      '<path d="M15 2H9a1 1 0 0 0-1 1v2c0 .6.4 1 1 1h6c.6 0 1-.4 1-1V3c0-.6-.4-1-1-1Z"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2M16 4h2a2 2 0 0 1 2 2v2M11 14h10"/><path d="m17 10 4 4-4 4"/>',
    save:
      '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
    pencil:
      '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
    download:
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    "file-plus":
      '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 18v-6"/>',
    link:
      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    upload:
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
    package:
      '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    lock:
      '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    users:
      '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    play:
      '<polygon points="6 3 20 12 6 21 6 3"/>',
    bell:
      '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    globe:
      '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    "bar-chart-2":
      '<line x1="18" x2="18" y1="20" y2="10"/><line x1="12" x2="12" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="14"/>',
    flame:
      '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    store:
      '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>',
  };

  function icon(name, size = 16, cls = "") {
    const body = ICON_PATHS[name] || ICON_PATHS.box;
    return `<svg class="sp-icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function esc(s) {
    const el = document.createElement("span");
    el.textContent = String(s ?? "");
    return el.innerHTML;
  }

  // ---- ToastHost (STYLE_SYSTEM.md §8.2) ----

  function ensureToastHost() {
    let host = document.getElementById("sp-toast-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "sp-toast-host";
      host.className = "sp-toast-host";
      host.setAttribute("aria-live", "polite");
      host.setAttribute("aria-atomic", "false");
      document.body.appendChild(host);
    }
    return host;
  }

  function toast(message, tone = "info", duration = 3200) {
    const host = ensureToastHost();
    const item = document.createElement("div");
    item.className = `sp-toast surface-elevated animate-pop-in is-${tone}`;
    const iconName = tone === "ok" ? "check-circle" : tone === "danger" ? "alert-circle" : "info";
    item.innerHTML = `<span class="sp-toast-icon">${icon(iconName, 15)}</span><span>${esc(message)}</span>`;
    host.appendChild(item);
    setTimeout(() => {
      item.style.opacity = "0";
      item.style.transform = "translateY(4px) scale(0.97)";
      item.style.transition = "opacity 160ms ease, transform 160ms ease";
      setTimeout(() => item.remove(), 170);
    }, duration);
  }

  // ---- Portalized SelectDropdown (STYLE_SYSTEM.md §8.2 & §9) ----

  let activeDropdownCleanup = null;

  function closeActiveDropdown() {
    if (activeDropdownCleanup) {
      activeDropdownCleanup();
      activeDropdownCleanup = null;
    }
  }

  function createSelectDropdown({
    value = "",
    options = [],
    onChange = () => {},
    ariaLabel = "Sélectionner",
    size = "md",
    prefixIcon = "",
  }) {
    let currentVal = value;
    let currentOptions = options;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = `sp-select-trigger surface-card-interactive size-${size}`;
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", ariaLabel);

    function renderTrigger() {
      const selected = currentOptions.find((o) => String(o.value) === String(currentVal)) || currentOptions[0];
      const label = selected ? selected.label : "—";
      const dot = selected?.dot ? `<span class="status-dot ${esc(selected.dot)}"></span>` : "";
      const pfx = prefixIcon ? `<span class="sp-select-pfx">${icon(prefixIcon, 14)}</span>` : "";
      trigger.innerHTML = `
        <span class="sp-select-label">${pfx}${dot}<span class="sp-select-text">${esc(label)}</span></span>
        <span class="sp-select-chev">${icon("chevron-down", 13)}</span>
      `;
    }

    function open() {
      closeActiveDropdown();
      trigger.setAttribute("aria-expanded", "true");

      const menu = document.createElement("div");
      menu.className = "sp-select-menu surface-elevated animate-pop-in";
      menu.setAttribute("role", "listbox");
      menu.setAttribute("aria-label", ariaLabel);

      currentOptions.forEach((opt) => {
        const isSelected = String(opt.value) === String(currentVal);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `sp-select-option${isSelected ? " is-selected" : ""}`;
        btn.setAttribute("role", "option");
        btn.setAttribute("aria-selected", String(isSelected));
        const dot = opt.dot ? `<span class="status-dot ${esc(opt.dot)}"></span>` : "";
        btn.innerHTML = `
          <span class="sp-select-opt-left">${dot}<span>${esc(opt.label)}</span></span>
          ${isSelected ? `<span class="sp-select-check">${icon("check", 13)}</span>` : ""}
        `;
        btn.addEventListener("click", () => {
          currentVal = opt.value;
          renderTrigger();
          closeActiveDropdown();
          onChange(opt.value, opt);
        });
        menu.appendChild(btn);
      });

      document.body.appendChild(menu);

      // Smart positioning (STYLE_SYSTEM.md §8.2: min 168px, max 260px, 8px edge margin, flip up if needed)
      const rect = trigger.getBoundingClientRect();
      const estHeight = Math.min(260, currentOptions.length * 34 + 14);
      const width = Math.max(172, rect.width);
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const openUp = spaceBelow < estHeight && rect.top > estHeight;
      const top = openUp ? Math.max(8, rect.top - estHeight - 6) : Math.min(window.innerHeight - estHeight - 8, rect.bottom + 6);
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));

      menu.style.minWidth = `${width}px`;
      menu.style.top = `${top}px`;
      menu.style.left = `${left}px`;

      const onDocMouseDown = (e) => {
        if (!menu.contains(e.target) && !trigger.contains(e.target)) {
          closeActiveDropdown();
        }
      };
      const onKeyDown = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          closeActiveDropdown();
          trigger.focus();
        }
      };
      const onScrollOrResize = () => closeActiveDropdown();

      setTimeout(() => {
        document.addEventListener("mousedown", onDocMouseDown);
        document.addEventListener("keydown", onKeyDown);
        window.addEventListener("resize", onScrollOrResize);
      }, 0);

      activeDropdownCleanup = () => {
        trigger.setAttribute("aria-expanded", "false");
        menu.remove();
        document.removeEventListener("mousedown", onDocMouseDown);
        document.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("resize", onScrollOrResize);
      };
    }

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      if (trigger.getAttribute("aria-expanded") === "true") {
        closeActiveDropdown();
      } else {
        open();
      }
    });

    renderTrigger();

    return {
      el: trigger,
      getValue: () => currentVal,
      setValue(nextVal) {
        currentVal = nextVal;
        renderTrigger();
      },
      setOptions(nextOpts, nextVal) {
        currentOptions = nextOpts;
        if (nextVal !== undefined) currentVal = nextVal;
        renderTrigger();
      },
    };
  }

  // ---- Focus Trap & Modal Backdrop Helper (STYLE_SYSTEM.md §9) ----

  const FOCUSABLE =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function openModalOverlay({ title, bodyEl, footerEl, maxWidth = "sm", onClose }) {
    const prevFocus = document.activeElement;
    const overlay = document.createElement("div");
    overlay.className = "sp-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const panel = document.createElement("div");
    panel.className = `sp-modal surface-elevated animate-pop-in max-${maxWidth}`;

    if (title) {
      const head = document.createElement("div");
      head.className = "sp-modal-head";
      head.innerHTML = `<h3 class="sp-modal-title">${esc(title)}</h3>`;
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "sp-icon-btn";
      closeBtn.setAttribute("aria-label", "Fermer");
      closeBtn.innerHTML = icon("x", 15);
      closeBtn.addEventListener("click", close);
      head.appendChild(closeBtn);
      panel.appendChild(head);
    }

    if (bodyEl) panel.appendChild(bodyEl);
    if (footerEl) panel.appendChild(footerEl);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    function onKeyDown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === "Tab") {
        const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) close();
    });
    document.addEventListener("keydown", onKeyDown);

    const firstFocusable = [...panel.querySelectorAll(FOCUSABLE)].find((el) => el.offsetParent !== null);
    if (firstFocusable) firstFocusable.focus();

    function close() {
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
      if (onClose) onClose();
    }

    return { overlay, panel, close };
  }

  function confirmDialog({ title = "Confirmation", message = "", confirmLabel = "Confirmer", danger = false }) {
    return new Promise((resolve) => {
      let settled = false;
      const body = document.createElement("div");
      body.className = "sp-modal-body";
      body.innerHTML = `<p class="sp-muted-text">${esc(message)}</p>`;

      const foot = document.createElement("div");
      foot.className = "sp-modal-foot";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-ghost";
      cancelBtn.textContent = "Annuler";

      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = danger ? "btn btn-danger-solid" : "btn btn-primary";
      okBtn.textContent = confirmLabel;

      foot.append(cancelBtn, okBtn);

      const modal = openModalOverlay({
        title,
        bodyEl: body,
        footerEl: foot,
        maxWidth: "sm",
        onClose: () => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        },
      });

      cancelBtn.addEventListener("click", () => {
        settled = true;
        modal.close();
        resolve(false);
      });
      okBtn.addEventListener("click", () => {
        settled = true;
        modal.close();
        resolve(true);
      });
    });
  }

  // ---- Switch helper (STYLE_SYSTEM.md §8.3) ----

  function createSwitch({ checked = false, disabled = false, ariaLabel = "", onChange = () => {} }) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `sp-switch${checked ? " is-on" : ""}`;
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-checked", String(Boolean(checked)));
    if (ariaLabel) btn.setAttribute("aria-label", ariaLabel);
    btn.disabled = disabled;
    btn.innerHTML = `<span class="sp-switch-thumb"></span>`;
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("aria-checked") !== "true";
      btn.setAttribute("aria-checked", String(next));
      btn.classList.toggle("is-on", next);
      onChange(next, btn);
    });
    return btn;
  }

  window.SquadPanelUI = {
    icon,
    esc,
    toast,
    createSelectDropdown,
    openModalOverlay,
    confirm: confirmDialog,
    createSwitch,
    closeActiveDropdown,
  };
})();
