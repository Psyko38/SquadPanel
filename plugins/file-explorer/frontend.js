window.SquadPanel?.definePlugin("file-explorer", {
  pages: [
    {
      id: "file-explorer-page",
      label: "Fichiers",
      icon: "folder",
      mount(el, ctx) {
        const { kit } = ctx;
        const { h, fmt, toast, confirm, btn, iconBtn, promptModal } = kit;
        const CODE_EXTS = new Set([
          "py", "js", "ts", "tsx", "jsx", "json", "css", "html", "sh", "bash", "yml", "yaml",
          "toml", "ini", "conf", "cfg", "md", "rs", "go", "c", "h", "cpp", "service", "env",
        ]);

        let currentPath = "";
        let parentPath = null;
        let showHidden = false;
        let entries = [];
        let openFile = null;

        function fileIcon(entry) {
          if (entry.is_dir) return kit.icon("folder", 15, "spk-tone-accent");
          const ext = (entry.name.split(".").pop() || "").toLowerCase();
          return kit.icon(CODE_EXTS.has(ext) ? "file-code" : "file", 15, CODE_EXTS.has(ext) ? "spk-tone-ok" : "spk-tone-muted");
        }

        const crumbs = kit.breadcrumbs([], (path) => loadDir(path));
        const metaEl = h("span", { class: "spk-meta" });
        const jumpInput = h("input", { type: "text", class: "sp-input-pill spk-input-grow mono", placeholder: "/chemin/vers/dossier" });
        const filterInput = h("input", {
          type: "search",
          class: "sp-input-pill spk-input-compact",
          placeholder: "Filtrer ce dossier…",
          onInput: () => renderTable(),
        });
        const hiddenSw = ctx.ui.createSwitch({
          checked: showHidden,
          ariaLabel: "Afficher les fichiers cachés",
          onChange: (v) => {
            showHidden = v;
            loadDir(currentPath);
          },
        });
        const jumpForm = h(
          "form",
          { class: "spk-row", onSubmit: (e) => { e.preventDefault(); loadDir(jumpInput.value.trim()); } },
          jumpInput,
          filterInput,
          h("label", { class: "spk-toggle" }, h("span", { text: "Cachés" }), hiddenSw),
          metaEl
        );

        const bar = kit.toolbar({
          showMeta: false,
          controls: [
            { type: "button", name: "up", label: "Parent", icon: "arrow-up", size: "sm", title: "Dossier parent", onClick: () => parentPath && loadDir(parentPath) },
            { type: "custom", el: crumbs.el },
            { type: "button", align: "end", label: "Fichier", icon: "file-plus", size: "sm", onClick: promptNewFile },
            { type: "button", align: "end", label: "Dossier", icon: "folder-plus", size: "sm", onClick: promptMkdir },
            { type: "button", align: "end", label: "Actualiser", icon: "refresh-cw", variant: "primary", size: "sm", onClick: () => loadDir(currentPath) },
          ],
        });
        bar.el.style.marginBottom = "0";

        const tbl = kit.table({
          empty: "Dossier vide ou aucun résultat.",
          rowClass: (item) => (openFile && openFile.path === item.path ? "spk-row-selected" : ""),
          columns: [
            {
              key: "name",
              label: "Nom",
              render: (item) =>
                h(
                  "button",
                  { type: "button", class: "spk-entry-btn", onClick: () => (item.is_dir ? loadDir(item.path) : loadFile(item.path)) },
                  h("span", { html: fileIcon(item) }),
                  h("span", { class: "spk-entry-label", text: item.name }),
                  item.is_symlink ? kit.badge("lien") : null
                ),
            },
            {
              key: "size",
              label: "Taille",
              mono: true,
              muted: true,
              sortValue: (i) => (i.is_dir ? -1 : i.size ?? 0),
              render: (i) => (i.is_dir ? "—" : fmt.bytes(i.size)),
            },
            { key: "mode", label: "Droits", mono: true, muted: true },
            { key: "mtime", label: "Modifié", mono: true, muted: true, format: "shortDate" },
            {
              key: "_actions",
              label: "Actions",
              align: "right",
              render: (item) =>
                h(
                  "div",
                  { class: "spk-row-actions" },
                  iconBtn({ icon: "pencil", title: "Renommer", ariaLabel: `Renommer ${item.name}`, onClick: (e) => { e.stopPropagation(); promptRename(item); } }),
                  iconBtn({ icon: "trash-2", title: "Supprimer", ariaLabel: `Supprimer ${item.name}`, danger: true, onClick: (e) => { e.stopPropagation(); handleDelete(item); } })
                ),
            },
          ],
        });

        const previewEl = h("div", { class: "card spk-panel-sticky", hidden: true });
        const splitEl = h("div", { class: "spk-split" }, tbl.el, previewEl);
        el.appendChild(h("div", { class: "spk-stack" }, bar.el, jumpForm, splitEl));

        function renderTable() {
          const q = filterInput.value.trim().toLowerCase();
          tbl.setRows(q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : entries);
        }

        function closePreview() {
          openFile = null;
          previewEl.hidden = true;
          previewEl.innerHTML = "";
          splitEl.classList.remove("is-open");
          renderTable();
        }

        function renderPreview() {
          if (!openFile) return closePreview();
          splitEl.classList.add("is-open");
          previewEl.hidden = false;
          previewEl.innerHTML = "";

          const metaText = `${fmt.bytes(openFile.size)}${openFile.truncated ? " · tronqué" : ""}${!openFile.writable ? " · lecture seule" : ""}`;
          const editor = !openFile.is_binary
            ? h("textarea", { class: "spk-code-editor", spellcheck: "false", readonly: !openFile.writable })
            : null;
          const saveBtn = openFile.writable && editor
            ? btn({ label: "Enregistrer", icon: "save", variant: "primary", size: "sm", disabled: true, onClick: () => saveFile(editor, saveBtn) })
            : null;
          const dlBtn = !openFile.is_binary
            ? btn({
                label: "Télécharger",
                icon: "download",
                size: "sm",
                onClick() {
                  const url = URL.createObjectURL(new Blob([editor ? editor.value : openFile.content || ""], { type: "text/plain;charset=utf-8" }));
                  h("a", { href: url, download: openFile.name }).click();
                  URL.revokeObjectURL(url);
                },
              })
            : null;

          previewEl.append(
            h(
              "div",
              { class: "spk-panel-head" },
              h("div", { class: "spk-panel-title-wrap" }, h("strong", { text: openFile.name }), h("span", { class: "muted mono", text: metaText })),
              h("div", { class: "spk-panel-actions" }, dlBtn, saveBtn, iconBtn({ icon: "x", size: 14, ariaLabel: "Fermer", onClick: closePreview }))
            ),
            editor || kit.empty(`Fichier binaire (${fmt.bytes(openFile.size)}) — aperçu texte non disponible.`, { icon: "file" })
          );

          if (editor) {
            editor.value = openFile.content || "";
            editor.addEventListener("input", () => { if (saveBtn) saveBtn.disabled = editor.value === openFile.content; });
            editor.addEventListener("keydown", (e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && openFile.writable) {
                e.preventDefault();
                saveFile(editor, saveBtn);
              }
            });
          }
        }

        async function saveFile(editor, saveBtn) {
          if (!openFile) return;
          saveBtn.disabled = true;
          try {
            const res = await ctx.api("/write", { method: "POST", body: { path: openFile.path, content: editor.value } });
            openFile.content = editor.value;
            openFile.size = res.size;
            toast(`Enregistré : ${openFile.name}`, "ok");
            loadDir(currentPath);
          } catch (err) {
            saveBtn.disabled = false;
            toast(`Erreur sauvegarde : ${err.message}`, "danger");
          }
        }

        async function loadFile(path) {
          try {
            openFile = await ctx.api(`/read?path=${encodeURIComponent(path)}`);
            renderPreview();
            renderTable();
          } catch (err) {
            toast(`Lecture impossible : ${err.message}`, "danger");
          }
        }

        async function loadDir(path = "") {
          const node = ctx.node();
          if (!node) return;
          metaEl.textContent = `Lecture (${node.name})…`;
          const qs = new URLSearchParams({ show_hidden: showHidden ? "1" : "0" });
          if (path) qs.set("path", path);
          try {
            const data = await ctx.api(`/list?${qs}`);
            currentPath = data.path;
            parentPath = data.parent;
            entries = data.entries || [];
            jumpInput.value = currentPath;
            bar.get("up").disabled = !parentPath;
            metaEl.textContent = `${node.name} · ${data.total} élément(s)`;
            crumbs.update(data.breadcrumbs);
            renderTable();
          } catch (err) {
            metaEl.textContent = `Erreur: ${err.message}`;
            toast(err.message, "danger");
          }
        }

        function promptMkdir() {
          promptModal({
            title: "Nouveau dossier",
            label: `Créer dans ${currentPath}`,
            placeholder: "ex: backups",
            submitLabel: "Créer",
            async onSubmit(name) {
              await ctx.api("/mkdir", { method: "POST", body: { path: currentPath, name } });
              toast(`Dossier "${name}" créé`, "ok");
              await loadDir(currentPath);
            },
          });
        }

        function promptNewFile() {
          promptModal({
            title: "Nouveau fichier",
            label: `Créer dans ${currentPath}`,
            placeholder: "ex: notes.conf",
            submitLabel: "Créer",
            async onSubmit(name) {
              const fullPath = `${currentPath.replace(/\/+$/, "")}/${name}`;
              await ctx.api("/write", { method: "POST", body: { path: fullPath, content: "" } });
              toast(`Fichier "${name}" créé`, "ok");
              await loadDir(currentPath);
              await loadFile(fullPath);
            },
          });
        }

        function promptRename(item) {
          promptModal({
            title: "Renommer",
            label: `Nouveau nom pour "${item.name}"`,
            initial: item.name,
            submitLabel: "Renommer",
            async onSubmit(newName) {
              await ctx.api("/rename", { method: "POST", body: { path: item.path, new_name: newName } });
              if (openFile && openFile.path === item.path) closePreview();
              toast(`Renommé en "${newName}"`, "ok");
              await loadDir(currentPath);
            },
          });
        }

        async function handleDelete(item) {
          const node = ctx.node();
          if (!node) return;
          const ok = await confirm({
            title: item.is_dir ? "Supprimer le dossier" : "Supprimer le fichier",
            message: item.is_dir
              ? `Supprimer définitivement le dossier "${item.name}" et tout son contenu sur ${node.name} ?`
              : `Supprimer définitivement "${item.name}" sur ${node.name} ?`,
            confirmLabel: "Supprimer",
            danger: true,
          });
          if (!ok) return;
          try {
            await ctx.api(`/item?path=${encodeURIComponent(item.path)}${item.is_dir ? "&recursive=1" : ""}`, { method: "DELETE" });
            if (openFile && openFile.path === item.path) closePreview();
            toast(`Supprimé : ${item.name}`, "ok");
            await loadDir(currentPath);
          } catch (err) {
            toast(`Suppression impossible : ${err.message}`, "danger");
          }
        }

        ctx.onNodeChange(() => {
          closePreview();
          loadDir("");
        });
        loadDir("");
      },
    },
  ],
});
