# Style System — SquadDoc frontend

> Extraction du design system réellement implémenté dans `client/` (aucune proposition de changement).
> Sources : `client/src/index.css`, `client/src/components/editor/mermaid.css`, `client/index.html`,
> `client/vite.config.ts`, `client/src/stores/useSettingsStore.ts`, `client/src/stores/useAppStore.ts`
> et l'ensemble des composants `client/src/**/*.tsx`.

---

## 1. Identité & stack

- **Nom du thème** : *Graphite & Cobalt — Minimalisme suisse + surfaces better-ui* (`index.css:5`).
- **Stack** : React 19 + TypeScript, Tailwind CSS v4 (`@import "tailwindcss"`, plugin `@tailwindcss/vite`),
  variante sombre CSS-first `@custom-variant dark (&:where(.dark, .dark *))`, Lucide React pour les icônes,
  Zustand pour les stores. Aucun fichier `tailwind.config.*` : tout est dans le CSS.
- **Langue** : `index.html` est `lang="fr"`, `viewport-fit=cover`.
- **Look général** : surfaces quasi-blanches/gris-anthracite, une seule couleur d'accent remplaçable,
  pilules flottantes (barres d'outils), panneaux translucides avec `backdrop-blur`, ombres fines en `oklch`.

### Classes racines (`client/index.html:8`)
```
bg-white text-neutral-950 dark:bg-[#0B0B0C] dark:text-neutral-100 antialiased
selection:bg-blue-700/18 dark:selection:bg-blue-500/25
```

---

## 2. Thématisation

### Mode clair / sombre (`useAppStore.ts:50-69`)
- Clé `localStorage` : `squaddoc_theme` (`'light' | 'dark'`).
- Par défaut : `prefers-color-scheme: dark` si aucune préférence enregistrée.
- Application : `document.documentElement.classList.toggle('dark', theme === 'dark')`.
- Lors d'un changement de thème, une feuille de style temporaire désactive toutes les transitions
  (`*, *::before, *::after { transition: none !important; }`), retirée au `requestAnimationFrame` suivant.

### Accent global (`useSettingsStore.ts`, `index.css:43-125`)
- Clé `localStorage` : `squaddoc_ai_settings_v1` (contient aussi tous les réglages IA/éditeur).
- `applyAppearanceToDom()` écrit `document.documentElement.dataset.accent`, `.editorFont`, `.editorSize`.
- 6 accents, appliqués en remappant la rampe Tailwind `--color-blue-400 … --color-blue-800` :

| Accent | Clé | `--color-blue-700` (light) | `--accent` light | `--accent` dark | `--accent-hover` dark |
|---|---|---|---|---|---|
| Cobalt (défaut) | `cobalt` | `#1d4ed8` (natif) | `#1d4ed8` | `#3b82f6` | `#60a5fa` |
| Émeraude | `emerald` | `#047857` | `#047857` | `#10b981` | `#34d399` |
| Violet | `violet` | `#6d28d9` | `#6d28d9` | `#8b5cf6` | `#a78bfa` |
| Ambre | `amber` | `#b45309` | `#b45309` | `#f59e0b` | `#fbbf24` |
| Rose | `rose` | `#be123c` | `#be123c` | `#f43f5e` | `#fb7185` |
| Graphite | `graphite` | `#262626` | `#262626` | `#d4d4d4` | `#e5e5e5` |

- Les swatches affichés dans les paramètres utilisent `ACCENT_PRESETS` (`:39-50`) :
  `#1d4ed8`, `#047857`, `#6d28d9`, `#b45309`, `#be123c`, `#404040`.
- **Règle** : tout élément d'accent utilise la rampe `blue-*` (`bg-blue-700`, `text-blue-700`,
  `dark:bg-blue-600`, `dark:text-blue-400`, `focus-visible:outline-blue-700`, `ring-blue-700/35`…)
  pour suivre automatiquement le choix utilisateur. `--accent` / `--accent-soft` sont utilisés par le CSS
  brut (éditeur, blocs LaTeX, Mermaid), `blue-*` par les composants React.

### Apparence de l'éditeur (`index.css:127-139`)
- `data-editor-font="serif"` → `'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Georgia, serif`
- `data-editor-font="mono"` → `ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace`
- `data-editor-size="sm"` → `font-size: 0.9375rem` ; `"lg"` → `1.125rem` (défaut `1rem`).
- `editorWidth` (`narrow|normal|wide`) est persisté mais la largeur est gérée dans `SquadEditor.tsx`.

---

## 3. Tokens CSS (`index.css:6-41`)

| Variable | Clair | Sombre | Rôle |
|---|---|---|---|
| `--surface-canvas` | `#ffffff` | `#0b0b0c` | fond de l'application |
| `--surface-subtle` | `#f7f7f7` | `#111113` | panneaux secondaires, en-têtes de tableau |
| `--surface-elevated` | `#ffffff` | `#161618` | panneaux surélevés, modales |
| `--accent` | `#1d4ed8` | `#3b82f6` | accent courant |
| `--accent-hover` | `#1e40af` | `#60a5fa` | survol de l'accent |
| `--accent-soft` | `color-mix(in oklab, #1d4ed8 8%, transparent)` | `color-mix(in oklab, #3b82f6 14%, transparent)` | fonds teintés, ghost text, sélection |
| `--image-outline` | `oklch(0 0 0 / 0.1)` | `oklch(1 0 0 / 0.1)` | contour 1 px des images/vidéos |

### Ombres (valeurs exactes)
```css
/* clair */
--shadow-border: 0px 0px 0px 1px oklch(0 0 0 / 0.07),
                 0px 1px 2px -1px oklch(0 0 0 / 0.06),
                 0px 2px 4px 0px oklch(0 0 0 / 0.04);
--shadow-border-hover: 0px 0px 0px 1px oklch(0 0 0 / 0.11),
                 0px 2px 4px -1px oklch(0 0 0 / 0.08),
                 0px 4px 8px 0px oklch(0 0 0 / 0.05);
--shadow-elevated: 0px 0px 0px 1px oklch(0 0 0 / 0.08),
                 0px 8px 20px -4px oklch(0 0 0 / 0.12),
                 0px 2px 6px -1px oklch(0 0 0 / 0.06);
/* sombre */
--shadow-border: 0 0 0 1px oklch(1 0 0 / 0.08);
--shadow-border-hover: 0 0 0 1px oklch(1 0 0 / 0.14);
--shadow-elevated: 0 0 0 1px oklch(1 0 0 / 0.1),
                   0 14px 32px -6px oklch(0 0 0 / 0.65);
```

### Utilitaires de surface (`index.css:209-231`)
```css
.surface-card { border: 1px solid transparent; box-shadow: var(--shadow-border);
                transition: box-shadow 150ms ease-out; }
.surface-card-interactive { border: 1px solid transparent; box-shadow: var(--shadow-border);
                transition: box-shadow 150ms ease-out, background-color 150ms ease-out; }
@media (hover: hover) { .surface-card-interactive:hover { box-shadow: var(--shadow-border-hover); } }
.surface-elevated { border: 1px solid transparent; box-shadow: var(--shadow-elevated); }
```
La bordure transparente est intentionnelle : compatibilité `forced-colors`.

### Scrollbars (`index.css:189-206`)
6 × 6 px, track transparent, thumb `oklch(0.55 0 0 / 0.25)` → `/0.45` au survol, radius `9999px`.
`-webkit-tap-highlight-color: transparent` sur `html, body, #root`.

---

## 4. Rampes Tailwind et rôles sémantiques

Fréquence d'usage dans les `className` des `.tsx` (extraction statique) :

| Rôle | Classes clair | Classes sombre |
|---|---|---|
| Accent solide | `bg-blue-700`, `hover:bg-blue-800`, `border-blue-700`, `text-white` | `dark:bg-blue-600`, `dark:hover:bg-blue-500`, `dark:border-blue-500` |
| Accent texte | `text-blue-700`, `hover:text-blue-700` | `dark:text-blue-400` |
| Accent doux | `bg-blue-700/8`, `/10`, `/12`, `bg-blue-700/[0.07]`, `bg-blue-50` | `dark:bg-blue-500/10`, `/12`, `/14`, `/15`, `/18`, `/20`, `/25` |
| Focus | `focus:border-blue-700`, `focus:ring-blue-700/20`, `focus-visible:ring-blue-700/35`, `focus-visible:outline-blue-700` | `dark:focus:border-blue-500`, `dark:focus:ring-blue-500/20`, `dark:focus-visible:ring-blue-500/40`, `dark:focus-visible:outline-blue-500` |
| Texte primaire | `text-neutral-950`, `text-neutral-900` | `dark:text-neutral-100` |
| Texte secondaire | `text-neutral-500`, `text-neutral-600`, `text-neutral-700` | `dark:text-neutral-400`, `dark:text-neutral-300` |
| Texte tertiaire | `text-neutral-400`, `text-zinc-500` | `dark:text-neutral-500` |
| Surface canvas | `bg-white`, `bg-[#F7F7F7]`, `bg-neutral-100` | `dark:bg-[#0B0B0C]`, `dark:bg-[#111113]`, `dark:bg-neutral-800` |
| Surface élevée | `bg-white/90`, `/92`, `/95` + `backdrop-blur-xl` | `dark:bg-[#161618]/90`, `/92`, `/95` |
| Bordures | `border-neutral-200`, `border-neutral-300` | `dark:border-neutral-700`, `dark:border-neutral-800` |
| Succès | `text-emerald-600`, `bg-emerald-500`, `bg-emerald-500/15`, `text-emerald-700` | `dark:text-emerald-400`, `dark:text-emerald-300` |
| Danger | `bg-red-50`, `border-red-200`, `text-red-600/700`, `bg-red-500/15` | `dark:bg-red-950/30`, `dark:border-red-900/50`, `dark:text-red-400` |
| Avertissement | `text-amber-700`, `bg-amber-500/15` (rare) | `dark:text-amber-400` |
| Survol neutre | `hover:bg-neutral-100`, `hover:bg-neutral-900/8`, `/6`, `/[0.03]` | `dark:hover:bg-white/10`, `/8`, `/6`, `/[0.03]`, `dark:hover:bg-neutral-800` |

Classes les plus fréquentes : `flex` (181), `items-center` (191), `h-4`/`w-4` (169/165),
`h-3.5`/`w-3.5` (135), `font-medium` (90), `rounded-full` (90), `text-xs` (81),
`text-blue-700` (58), `rounded-xl` (58), `dark:text-neutral-400` (57),
`text-neutral-500` (54), `transition-colors` (53), `gap-2` (45), `px-3` (44).

---

## 5. Typographie

### Éditeur (`.squaddoc-editor .ProseMirror`, `index.css:264-287`)
- `font-size: 1rem`, `line-height: 1.72`, `min-height: 62vh`, `tab-size: 4`,
  `white-space: pre-wrap`, `overflow-wrap: break-word`, `outline: none`.
- `p` : `margin: 0.45rem 0`, `text-wrap: pretty`.
- Placeholder : `var(--color-neutral-400)` (clair) / `var(--color-neutral-600)` (sombre).
- Titres :

| Élément | Taille | Poids | Letter-spacing | Marges | Line-height |
|---|---|---|---|---|---|
| `h1` | `2rem` | 700 | `-0.025em` | `1.5rem 0 0.75rem` (`0.25rem` si premier) | `1.2` |
| `h2` | `1.45rem` | 600 | `-0.02em` | `1.35rem 0 0.55rem` | `1.28` |
| `h3` | `1.18rem` | 600 | `-0.015em` | `1.15rem 0 0.45rem` | `1.35` |

- Tous les titres : `text-wrap: balance`. Premier `h1` : `margin-top: 0.25rem`.
- Listes : `disc → circle → square`, `ol: decimal`, `padding-left: 1.5rem`, `li { margin: 0.2rem 0 }`,
  marqueurs `var(--color-neutral-500)`.
- `blockquote` : bordure gauche `3px solid var(--accent)`, fond `var(--accent-soft)`,
  radius `0 0.5rem 0.5rem 0`, padding `0.55rem 1rem`, couleur neutral-600/400.
- `pre` : fond `#141416`, texte `neutral-100`, padding `0.95rem 1.1rem`, radius `0.75rem`,
  bordure `1px oklch(1 0 0 / 0.08)`, `font-size: 0.875rem`, `line-height: 1.6`.
- `code` inline : fond `var(--accent-soft)`, couleur `var(--accent)`, radius `0.35rem`, `0.875em`.
- `img` : `max-width: 100%`, radius `0.75rem`, `outline: 1px solid var(--image-outline)` avec
  `outline-offset: -1px`, ombre `0 2px 10px -2px oklch(0 0 0 / 0.08)` (dark `0 4px 16px -4px /0.5`).
- `audio` : pleine largeur, `height: 44px`, radius `9999px`. `video` : `max-height: 480px`, radius `0.75rem`.
- Tableaux : `border-collapse`, `table-layout: fixed`, `font-variant-numeric: tabular-nums`, radius `0.5rem`,
  cellules `border: 1px solid neutral-200` (dark `neutral-800`), padding `0.5rem 0.75rem`, `min-width: 80px`,
  en-têtes `var(--surface-subtle)` + 600 + `0.875rem`.
- Liens : `var(--accent)`, `underline`, `text-underline-offset: 3px`,
  `text-decoration-color: color-mix(in oklab, var(--accent) 45%, transparent)`,
  transition `120ms ease` ; au survol la couleur devient `currentColor`.
- `mark` : `oklch(0.9 0.16 95 / 0.4)` (dark `oklch(0.85 0.15 95 / 0.24)`), radius `0.25rem`.
- `hr` : `1px neutral-200` (dark `neutral-800`), marge `1.75rem 0`.
- Listes de tâches : cases `accent-color: var(--accent)`, `0.95rem`; coché = `line-through opacity 0.55`.
- Coordonnées A1/B2 au survol : `9px`, 600, `tabular-nums`, `neutral-400`, `opacity: 0.65`.

### Interface (Tailwind)
- Échelle dense : `text-[10px]` (badges), `text-[11px]` (méta), `text-xs` (dominant),
  `text-sm`, `text-base` (champs mobile), `text-lg`.
- Poids : `font-medium` (contrôles), `font-semibold` (titres), `font-bold` (logo).
- `tracking-tight` sur les titres/logos, `tabular-nums` sur les nombres, `uppercase tracking-wider` sur les eyebrows.
- `antialiased` global.

---

## 6. Géométrie & interactions

### Rayons
`rounded-md` (badges) · `rounded-lg` (tuiles icônes) · `rounded-xl` (champs, rangées, boutons secondaires)
· `rounded-2xl` (cartes, panneaux, modales) · `rounded-full` (pilules, interrupteurs, pastilles, avatars)
· `rounded-[14px]` (menu contextuel).

### Espacements récurrents
Gaps `1 / 1.5 / 2 / 2.5 / 3` · padding `px-2.5 py-1.5`, `px-3 py-2`, `px-3.5 py-1.5`,
`px-4 py-2`, `p-5`, `p-6` · boutons pilule asymétriques `ps-3 pe-3.5` ·
propriétés logiques `ps-`/`pe-`/`ms-` (RTL-ready).

### Motion (`index.css:233-262`)
```css
@keyframes squaddoc-pop-in {
  from { opacity: 0; transform: translateY(4px) scale(0.98); }
  to   { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes squaddoc-slide-in-right {
  from { opacity: 0; transform: translateX(28px); }
  to   { opacity: 1; transform: translateX(0); } }
.animate-pop-in { animation: squaddoc-pop-in 160ms cubic-bezier(0.2, 0, 0, 1) both; }
.animate-slide-in-right { animation: squaddoc-slide-in-right 300ms cubic-bezier(0.2, 0, 0, 1) both; }
```
- Press : `enabled:active:scale-[0.96]` sur les CTA ; transitions
  `transition-[background-color,transform] duration-150 ease-out`,
  `transition-colors`, `transition-transform duration-150 ease-out`.
- `@media (prefers-reduced-motion: reduce)` : durées d'animation/transition forcées à `0.01ms`,
  `scroll-behavior: auto` (`index.css:685-694`).

### Responsive & accessibilité
- Breakpoints réellement utilisés : `sm:` (640 px) et `md:` (768 px), quelques `lg:` ; pas de `xl:`.
- Mobile : cibles tactiles `h-11 min-w-[46px]` et icônes `[&>svg]:h-5` dans la barre d'outils flottante,
  puis `sm:h-8 sm:min-w-8 sm:[&>svg]:h-4` ; champs `text-base` sur mobile → `sm:text-xs`.
- `overflow-x-auto` + `max-w-[calc(100vw-1rem)]` sur les barres d'outils ;
  `overscroll-contain` sur les listes défilantes.
- `focus-visible:outline-2 focus-visible:outline-blue-700 dark:focus-visible:outline-blue-500`
  ou `focus-visible:ring-2 focus-visible:ring-blue-700/35 dark:focus-visible:ring-blue-500/40`.
- Icônes Lucide décoratives avec `aria-hidden="true"` ; `aria-label` sur les boutons icônes ;
  rôles `dialog`, `switch`, `alert`, `aria-expanded`, `aria-modal`.
- `border: 1px solid transparent` sur les utilitaires de surface pour `forced-colors`.

### Print (`index.css:631-683`, `mermaid.css:1010-1024`)
`@page { margin: 2cm }` · masquage de `aside, header, .pointer-events-none.fixed, .no-print` ·
fond blanc, texte `#111`, `box-shadow: none` · `break-after: avoid` sur les titres,
`break-inside: avoid` sur `pre, blockquote, img, table, .mermaid-card` · liens sans couleur/soulignement.

---

## 7. Styles Mermaid (CSS dédié, `mermaid.css`)

- Carte : `border: 1px solid rgb(0 0 0 / 0.09)`, `radius .75rem`, fond `#fafafa` ;
  sombre `rgb(255 255 255 / 0.1)` / `#141416`. Sélection : `box-shadow: 0 0 0 2px var(--accent)`.
- Topbar : padding `.45rem .65rem`, bordure basse `rgb(0 0 0 / 0.06)`, fond `rgb(0 0 0 / 0.02)`.
- Boutons `.mermaid-action-pill`, `.mermaid-secondary-btn` : `font-size .75rem`, `weight 500`,
  padding `.38rem .65rem`, radius `.5rem`, bordure `rgb(0 0 0 / 0.11)`, fond blanc, texte `#262626` ;
  survol `var(--accent-soft)` + bordure/couleur `var(--accent)` ; `:active { transform: scale(0.96) }`.
- Bouton primaire : fond/bordure `var(--accent)`, texte blanc, `font-weight 600`, survol `var(--accent-hover)`
  (exception `.dark[data-accent="graphite"]` → texte `#111113`).
- Icônes `.mermaid-icon-btn` : `1.75rem²`, radius `.45rem`, hover `rgb(0 0 0 / 0.06)` ;
  variantes `.is-accent`, `.is-danger` (rouge).
- Segmented `.mermaid-segmented` : fond `rgb(0 0 0 / 0.05)`, padding `2px`, radius `.5rem` ;
  actif fond blanc + `var(--accent)` + `box-shadow: 0 1px 2px rgb(0 0 0 / 0.08)`.
- Chips `.mermaid-snippet-chip` / `.mermaid-person-chip` : `radius 9999px`, bordure `rgb(0 0 0 / 0.1)`,
  `font-size .72–.75rem`.
- Grille éditeur : `minmax(0,1fr) minmax(0,1.15fr)` en split, 1 colonne en `≤ 860px`.
- Code : gutter monospace `.76rem/1.55`, textarea `.8rem/1.55`, `tab-size: 2`, hauteur 220–420 px.
- Formulaires `.mermaid-vb-input` : `h-2rem`, radius `.5rem`, bordure `rgb(0 0 0 / 0.12)` ;
  focus `border-color: var(--accent)` + `box-shadow: 0 0 0 2px var(--accent-soft)`.
- Zoom-bar : `position: absolute`, fond `rgb(255 255 255 / 0.9)`, `backdrop-filter: blur(6px)`.
- Erreurs : bordure `rgb(220 38 38 / 0.25)`, fond `rgb(254 242 242 / 0.95)`, texte `#b91c1c` ;
  sombre `rgb(248 113 113 / 0.3)` / `rgb(127 29 29 / 0.28)` / `#fca5a5`.
- Modale plein écran : backdrop `rgb(0 0 0 / 0.55)` + `blur(4px)`, panneau `min(1120px, 100%)` ×
  `min(84vh, 780px)`, radius `.9rem`.

---

## 8. Catalogue des recettes de composants

Toutes les chaînes ci-dessous sont celles réellement présentes dans le code (avec référence `fichier:ligne`).

### 8.1 Shell & navigation

| Recette | `className` exact | Réf. |
|---|---|---|
| Coque app | `flex h-dvh w-full overflow-hidden bg-white text-neutral-950 dark:bg-[#0B0B0C] dark:text-neutral-100` | `App.tsx:740` |
| Zone de lecture | `relative flex-1 overflow-y-auto scroll-pt-20 scroll-pb-28 px-4 pt-20 pb-28 sm:px-10 sm:pt-22` | `App.tsx:857` |
| Pilule flottante | `surface-elevated pointer-events-auto flex items-center gap-1 rounded-full bg-white/90 p-1 backdrop-blur-xl dark:bg-[#161618]/90` | `App.tsx:814` (var. `:754,764,785`) |
| Bouton icône de pilule | `flex h-10 w-10 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-900/8 sm:h-8 sm:w-8 dark:text-neutral-300 dark:hover:bg-white/10` | `App.tsx:769,778,849` |
| Bouton principal (Partager) | `inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full bg-blue-700 px-3 text-xs font-medium text-white shadow-xs transition-[background-color,transform] duration-150 ease-out hover:bg-blue-800 enabled:active:scale-[0.96] sm:h-8 sm:min-w-0 sm:ps-3 sm:pe-3.5 dark:bg-blue-600 dark:hover:bg-blue-500` | `App.tsx:835` |
| Bouton principal (Nouveau doc) | `inline-flex items-center gap-1.5 rounded-full bg-blue-700 ps-3.5 pe-4 py-2 text-sm font-medium text-white shadow-xs transition-[background-color,transform] duration-150 ease-out hover:bg-blue-800 enabled:active:scale-[0.96] dark:bg-blue-600 dark:hover:bg-blue-500` | `App.tsx:934` |
| Bouton secondaire pilule | `surface-card-interactive inline-flex items-center gap-1.5 rounded-full bg-white ps-3 pe-3.5 py-2 text-sm font-medium text-neutral-700 dark:bg-[#161618] dark:text-neutral-200` | `App.tsx:942` |
| Badge Lecture publique | `inline-flex h-10 items-center gap-1.5 rounded-full bg-blue-700/10 px-3 text-xs font-medium text-blue-700 sm:h-8 dark:bg-blue-500/15 dark:text-blue-400` | `App.tsx:822` |
| Titre du document | `min-w-0 flex-1 rounded-lg bg-transparent text-3xl font-bold tracking-[-0.025em] text-neutral-950 placeholder:text-neutral-300 focus-visible:outline-2 focus-visible:outline-blue-700 sm:text-4xl dark:text-neutral-50 dark:placeholder:text-neutral-700 dark:focus-visible:outline-blue-500` | `App.tsx:312` |
| Sidebar | `surface-elevated flex h-full w-66 flex-col overflow-hidden rounded-2xl bg-[#F7F7F7]/92 backdrop-blur-xl dark:bg-[#111113]/92` | `Sidebar.tsx:46` |
| Sidebar (conteneur animé) | `hidden h-dvh shrink-0 overflow-hidden transition-[width] duration-200 ease-out md:block` + `w-72` / `w-0` | `Sidebar.tsx:186-190` |
| Bouton icône sidebar | `flex h-7 w-7 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-900/8 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-100` | `Sidebar.tsx:72,81,90` |
| Recherche sidebar | `surface-card-interactive flex w-full items-center justify-between gap-2 rounded-full bg-white px-3 py-1.5 text-xs text-neutral-500 hover:text-neutral-800 dark:bg-[#161618] dark:text-neutral-400 dark:hover:text-neutral-200` | `Sidebar.tsx:111` |
| Logo marque | `flex h-6 w-6 items-center justify-center rounded-lg bg-blue-700 text-[11px] font-bold tracking-tight text-white dark:bg-blue-600` | `App.tsx:755`, `Sidebar.tsx:50` |
| Label de section | `text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400` | `FolderTree.tsx:673` (var. neutral `RecentDocs.tsx:13`) |
| Ligne dossier (états) | `group flex min-h-[30px] cursor-grab items-center gap-1 rounded-lg py-1 pr-1.5 text-sm transition-colors active:cursor-grabbing` + dragOver `bg-blue-700/12 ring-1 ring-blue-700 dark:bg-blue-500/20 dark:ring-blue-500` · sélection `bg-blue-700/8 ring-1 ring-blue-700/35 dark:bg-blue-500/14 dark:ring-blue-500/40` · repos `hover:bg-neutral-200/60 dark:hover:bg-neutral-800/70` | `FolderTree.tsx:257-263` |
| Ligne document active | `bg-blue-700/10 font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-400` (+ base `gap-1.5`) | `FolderTree.tsx:422-426,804-808` |
| Action au survol | `rounded p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:hover:bg-zinc-700 dark:hover:text-zinc-100` | `FolderTree.tsx:292,300,308` |
| Suppression au survol | `rounded p-1 text-zinc-500 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-500/20 dark:hover:text-red-400` | `FolderTree.tsx:316,457` |
| Zone de dépôt racine | `mt-2 rounded-xl border border-dashed px-3 py-2 text-center text-[11px] font-medium transition-colors` + actif `border-blue-700 bg-blue-700/12 text-blue-700 dark:border-blue-400 dark:bg-blue-500/20 dark:text-blue-300` | `FolderTree.tsx:861-865` |
| Carte vide | `surface-card max-w-sm rounded-2xl bg-[#F7F7F7]/80 p-8 dark:bg-[#111113]` | `App.tsx:920` |
| `<kbd>` | `rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400` | `App.tsx:946` |
| Modale déplacement | `surface-elevated animate-pop-in flex max-h-[80dvh] w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-white/95 backdrop-blur-xl dark:bg-[#161618]/95` | `MoveTargetModal.tsx:90` |
| Option de déplacement | `flex min-h-[38px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors` + actif `bg-blue-700/10 font-medium text-blue-700 dark:bg-blue-500/18 dark:text-blue-400` | `MoveTargetModal.tsx:127-131,151-155` |

Indentation des arborescences en `style={{ paddingLeft: ... }}` : dossier `depth*14+8px`, document `(depth+1)*14+22px` (`FolderTree.tsx:256,421`), cible de déplacement `depth*16+12px` (`MoveTargetModal.tsx:150-151`).

### 8.2 Primitives UI (portails, listes, dialogues)

| Recette | `className` exact | Réf. |
|---|---|---|
| Déclencheur Select | `surface-card-interactive inline-flex items-center justify-between gap-2 rounded-full bg-white text-neutral-800 transition-colors focus-visible:outline-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#161618] dark:text-neutral-200 dark:focus-visible:outline-blue-500` + `px-3 py-1 text-xs` (sm) / `px-3.5 py-1.5 text-xs` | `SelectDropdown.tsx:101-103` |
| Liste Select | `surface-elevated animate-pop-in z-[140] max-h-64 overflow-y-auto overscroll-contain rounded-2xl bg-white/95 p-1.5 backdrop-blur-xl dark:bg-[#161618]/95` | `SelectDropdown.tsx:131` |
| Option Select active | `flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors` + `bg-blue-700/10 font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-400` | `SelectDropdown.tsx:145-149` |
| Option Select inactive | `text-neutral-700 hover:bg-neutral-900/6 dark:text-neutral-200 dark:hover:bg-white/8` | `SelectDropdown.tsx:148` |
| Menu contextuel | `surface-elevated fixed z-50 max-h-[calc(100vh-16px)] min-w-48 overflow-y-auto overscroll-contain rounded-[14px] bg-white/95 p-1.5 backdrop-blur-xl dark:bg-[#161618]/95` | `ContextMenu.tsx:59` |
| Item de menu | `flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-sm transition-colors disabled:opacity-40` + danger `text-red-600 hover:bg-red-500/10 dark:text-red-400` ou neutre `text-neutral-700 hover:bg-neutral-900/7 dark:text-neutral-200 dark:hover:bg-white/10` | `ContextMenu.tsx:74-78` |
| Overlay dialogue | `fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs` | `DialogHost.tsx:108`, `ShortcutsModal.tsx:30`, `SettingsModal.tsx:287`, `ShareModal.tsx:160` |
| Overlay palette | `fixed inset-0 z-[105] flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-xs` | `CommandPalette.tsx:309` |
| Panneau dialogue | `surface-elevated animate-pop-in w-full max-w-sm rounded-2xl bg-white p-5 dark:bg-[#161618]` | `DialogHost.tsx:118` |
| Titre dialogue | `text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-100` | `DialogHost.tsx:123`, `SttModal.tsx:113` |
| Champ dialogue | `mt-4 w-full rounded-xl border border-neutral-300 bg-transparent px-3 py-2 text-base text-neutral-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 sm:text-sm dark:border-neutral-700 dark:text-neutral-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20` | `DialogHost.tsx:150` |
| Bouton primaire dialogue | `rounded-xl px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors` + `bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500` (ou danger `bg-red-600 hover:bg-red-700`) | `DialogHost.tsx:164-168` |
| Résultat palette | `flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left text-sm transition-colors` + actif `bg-blue-700/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400` | `CommandPalette.tsx:366-370,401-405` |
| Groupe palette | `px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400` | `CommandPalette.tsx:354,389` |
| Conteneur toasts | `no-print pointer-events-none fixed right-4 bottom-20 z-[110] flex max-w-xs flex-col gap-2 sm:bottom-6` | `ToastHost.tsx:46` |
| Toast | `surface-elevated animate-pop-in origin-bottom-right pointer-events-auto flex items-center gap-2.5 rounded-xl bg-white/95 px-3.5 py-2.5 text-xs font-medium text-neutral-900 backdrop-blur-xl dark:bg-[#161618]/95 dark:text-neutral-100` | `ToastHost.tsx:52` |
| Ligne raccourci | `flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-xs hover:bg-neutral-900/[0.03] dark:hover:bg-white/[0.03]` | `ShortcutsModal.tsx:68` |
| Tuile icône raccourci | `flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-700/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400` | `ShortcutsModal.tsx:44` |

**Échelle z-index** : `z-20` liste de partage · `z-30` pilules du haut · `z-40` barre d'outils flottante · `z-50` menu contextuel, panneaux latéraux, tiroir sidebar · `z-60` modale plein écran Mermaid (`mermaid.css:969`) · `z-[100]` dialogues · `z-[105]` palette de commandes / STT · `z-[110]` toasts & modale de déplacement · `z-[130]` popup de présence · `z-[140]` SelectDropdown.

**Portails** : `createPortal(..., document.body)` dans SelectDropdown, ContextMenu, CommandPalette, ToastHost, ShortcutsModal, PresenceAvatars et la modale plein écran Mermaid. `DialogHost` est la seule modale rendue en ligne. Positionnement intelligent : SelectDropdown estime 36 px par ligne, hauteur max 260 px, largeur min 168 px, bascule vers le haut si besoin, marge de 8 px aux bords (`SelectDropdown.tsx:53-63`) ; ContextMenu est borné à 8 px (`ContextMenu.tsx:28-30`).

### 8.3 Auth, paramètres, partage, présence, historique

| Recette | `className` exact | Réf. |
|---|---|---|
| Carte Auth | `surface-elevated animate-pop-in relative w-full max-w-sm rounded-2xl bg-white p-6 dark:bg-[#161618]` | `AuthScreen.tsx:40` |
| Champ Auth | `w-full rounded-xl border border-neutral-300 bg-transparent px-3 py-2 text-base outline-none transition-colors focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 sm:text-sm dark:border-neutral-700 dark:focus:border-blue-500 dark:focus:ring-blue-500/20` | `AuthScreen.tsx:70,91` |
| Submit Auth | `flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 py-2.5 text-sm font-medium text-white shadow-xs transition-[background-color,transform] duration-150 ease-out hover:bg-blue-800 enabled:active:scale-[0.96] disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500` | `AuthScreen.tsx:140` |
| Alerte | `rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400` | `AuthScreen.tsx:132`, `SettingsModal.tsx:753`, `GitTreePanel.tsx:187`, `AiChatPanel.tsx:180` |
| Panneau réglages | `surface-elevated animate-pop-in flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white/95 backdrop-blur-xl dark:bg-[#161618]/95` | `SettingsModal.tsx:298` |
| Section rétractable | `surface-card overflow-hidden rounded-2xl bg-[#F7F7F7]/80 dark:bg-[#111113]` | `SettingsModal.tsx:97` |
| En-tête de section | `flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors hover:bg-neutral-900/[0.03] dark:hover:bg-white/[0.03]` | `SettingsModal.tsx:102` |
| Tuile icône | `flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-700/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400` | `SettingsModal.tsx:105` |
| Ligne de réglage | `flex items-start justify-between gap-3 rounded-xl px-2.5 py-2 transition-opacity` + `opacity-45` (désactivé) / `hover:bg-neutral-900/[0.03] dark:hover:bg-white/[0.03]` | `SettingsModal.tsx:148-150` |
| Interrupteur | `relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-40 dark:focus-visible:outline-blue-500` + `bg-blue-700 dark:bg-blue-600` / `bg-neutral-300 dark:bg-neutral-700` ; manette `inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-150 ease-out` + `translate-x-[18px]` / `translate-x-[3px]` | `SettingsModal.tsx:67-75` |
| Segmenté | `inline-flex rounded-full bg-neutral-100 p-0.5 dark:bg-neutral-800/80` · actif `bg-white text-neutral-950 shadow-2xs dark:bg-[#161618] dark:text-neutral-100` · inactif `text-neutral-500 hover:text-neutral-800 dark:text-neutral-400` | `SettingsModal.tsx:343-363`, `SttModal.tsx:152-172`, `AiChatPanel.tsx:132-139` |
| Pastille d'accent | `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-[background-color,transform] duration-150 enabled:active:scale-[0.96]` + actif `bg-blue-700/12 text-blue-700 ring-1 ring-blue-700/40 dark:bg-blue-500/18 dark:text-blue-400 dark:ring-blue-500/40` | `SettingsModal.tsx:391-395` |
| Panneau partage | `surface-elevated animate-pop-in w-full max-w-md rounded-2xl bg-white p-5 dark:bg-[#161618]` | `ShareModal.tsx:171` |
| Rôle de partage actif | `border-blue-700 bg-blue-700/8 font-medium dark:border-blue-500 dark:bg-blue-500/12` (base `flex flex-col items-center gap-1 rounded-xl border p-2.5 text-xs transition-colors`) | `ShareModal.tsx:315-346` |
| Panneau latéral (historique / IA) | `surface-elevated animate-slide-in-right fixed inset-y-3 right-3 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col overflow-hidden rounded-2xl bg-[#F7F7F7]/92 backdrop-blur-xl dark:bg-[#111113]/92` | `GitTreePanel.tsx:146`, `AiChatPanel.tsx:100` |
| Ligne commit | `surface-card min-w-0 flex-1 rounded-full bg-white px-3.5 py-1.5 text-base text-neutral-950 outline-none placeholder:text-neutral-400 focus-visible:ring-2 focus-visible:ring-blue-700/35 sm:text-xs dark:bg-[#161618] dark:text-neutral-100 dark:focus-visible:ring-blue-500/40` | `GitTreePanel.tsx:171` |
| Ligne de diff | ajout `bg-emerald-500/15 text-emerald-700 dark:text-emerald-300` · suppression `bg-red-500/15 text-red-700 line-through dark:text-red-300` · conteneur `max-h-40 overflow-y-auto overscroll-contain rounded-lg bg-[#F7F7F7] p-2 font-mono text-xs dark:bg-[#0B0B0C]` | `GitTreePanel.tsx:268-278` |
| Popup présence | `surface-elevated animate-pop-in z-[130] overflow-hidden rounded-2xl bg-white/95 p-2 backdrop-blur-xl dark:bg-[#161618]/95` | `PresenceAvatars.tsx:122` |
| Avatar empilé | `flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-semibold dark:border-[#161618]` + couleur personnalisée en inline `${peer.color}26` (alpha 15 %) | `PresenceAvatars.tsx:96-100` |

Les sections de paramètres sont **toutes pliées par défaut** (`openSections` initialisé à `false`, `SettingsModal.tsx:182-186`) ; le chevron utilise `transition-transform duration-150` + `rotate-180` et le corps est rendu conditionnellement (pas d'animation de hauteur).

### 8.4 Éditeur & barre d'outils flottante

| Recette | `className` exact | Réf. |
|---|---|---|
| Conteneur éditeur | `squaddoc-editor mx-auto max-w-3xl` | `SquadEditor.tsx:1031` |
| Bulle d'actions IA | `surface-elevated animate-pop-in flex flex-wrap items-center gap-0.5 rounded-xl bg-white/95 p-1 text-xs backdrop-blur-md dark:bg-[#161618]/95` | `SquadEditor.tsx:1050` |
| Bouton bulle IA | `inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-medium text-neutral-700 transition hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 dark:text-neutral-200 dark:hover:bg-blue-950/50 dark:hover:text-blue-400` | `SquadEditor.tsx:1062-1160` |
| Séparateur bulle | `mx-0.5 h-4 w-px bg-neutral-200 dark:bg-neutral-700` | `SquadEditor.tsx:1134` |
| Hôte barre d'outils | `pointer-events-none fixed inset-x-0 bottom-4 z-40 flex flex-col items-center gap-2 px-3 pb-[env(safe-area-inset-bottom)]` | `FloatingToolbar.tsx:374` |
| ToolButton | `flex h-11 min-w-[46px] shrink-0 items-center justify-center rounded-full px-2.5 transition-colors disabled:opacity-40 sm:h-8 sm:min-w-8 sm:px-0 [&>svg]:h-5 [&>svg]:w-5 sm:[&>svg]:h-4 sm:[&>svg]:w-4` + actif `bg-blue-700 text-white shadow-xs dark:bg-blue-600` · danger `text-red-600 hover:bg-red-500/12 dark:text-red-400` · neutre `text-neutral-700 hover:bg-neutral-900/8 dark:text-neutral-200 dark:hover:bg-white/10` | `FloatingToolbar.tsx:158-164` |
| Barre principale | `surface-elevated pointer-events-auto flex max-w-[calc(100vw-1rem)] items-center gap-1.5 overflow-x-auto rounded-full bg-white/92 px-2.5 py-1.5 backdrop-blur-xl sm:gap-1 sm:px-2 dark:bg-[#161618]/92` | `FloatingToolbar.tsx:1092` |
| Sous-barre de catégorie | `surface-elevated animate-pop-in origin-bottom pointer-events-auto flex max-w-[calc(100vw-1rem)] items-center gap-1 overflow-x-auto rounded-full bg-white/95 px-2.5 py-1.5 backdrop-blur-xl sm:gap-0.5 sm:px-2 sm:py-1 dark:bg-[#161618]/95` | `FloatingToolbar.tsx:458,931` |
| Séparateur vertical | `mx-0.5 h-5 w-px bg-neutral-300 dark:bg-neutral-700` (variante tableaux `bg-zinc-300 dark:bg-zinc-700`) | `FloatingToolbar.tsx:655,694,774,867,1124,1205` |
| Pilule de progression | `surface-elevated animate-pop-in origin-bottom pointer-events-auto flex items-center gap-2.5 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-medium text-neutral-800 backdrop-blur-xl dark:bg-[#161618]/95 dark:text-neutral-100` + piste `h-1.5 w-16` / remplissage `h-full rounded-full bg-blue-700 transition-[width] duration-200 dark:bg-blue-500` | `FloatingToolbar.tsx:400,430-445` |
| Chip de formule | `rounded-full px-2.5 py-1 text-xs font-semibold text-neutral-700 hover:bg-blue-700/10 hover:text-blue-700 dark:text-neutral-200 dark:hover:bg-blue-500/15 dark:hover:text-blue-400` | `FloatingToolbar.tsx:1081` |
| Sommaire | `no-print sticky top-20 hidden w-48 shrink-0 self-start ps-4 xl:block` · liste `max-h-[65vh] space-y-0.5 overflow-y-auto overscroll-contain border-l border-neutral-200/80 pl-2.5 dark:border-neutral-800` | `DocumentOutline.tsx:58-64` |
| Modal STT | `surface-elevated animate-pop-in w-full max-w-md rounded-2xl bg-white p-5 dark:bg-[#161618]` (overlay `z-[105]`) | `SttModal.tsx:95,106` |
| Bouton micro | `flex h-14 w-14 items-center justify-center rounded-full text-white shadow-md transition-[background-color,transform] duration-150 ease-out enabled:active:scale-[0.96] disabled:opacity-50` + `bg-red-600 hover:bg-red-700` (enregistrement) / `bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500` | `SttModal.tsx:216-220` |
| Zone d'import | `flex flex-col items-center gap-3 rounded-xl bg-[#F7F7F7] px-4 py-6 dark:bg-[#111113]` | `SttModal.tsx:211,238` |
| Textarea STT | `w-full rounded-xl border border-neutral-300 bg-transparent p-2.5 text-base text-neutral-900 outline-none focus:border-blue-700 sm:text-sm dark:border-neutral-700 dark:text-neutral-100 dark:focus:border-blue-500` | `SttModal.tsx:340` |
| Badge backend | `rounded-full px-2 py-0.5 text-[10px] font-semibold` + `bg-emerald-500/15 text-emerald-700 dark:text-emerald-400` · `bg-blue-700/12 text-blue-700 dark:bg-blue-500/20 dark:text-blue-400` · `bg-amber-500/15 text-amber-700 dark:text-amber-400` | `SttModal.tsx:119-125` |

La barre d'outils applique `onMouseDown={e => e.preventDefault()}` pour préserver la sélection ProseMirror ; le sommaire utilise `scrollIntoView({ behavior: 'smooth', block: 'start' })`.

### 8.5 Chat IA

| Recette | `className` exact | Réf. |
|---|---|---|
| Bulle utilisateur | `ml-6 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed bg-blue-700 text-white dark:bg-blue-600` | `AiChatPanel.tsx:213-217` |
| Bulle assistant | `surface-card mr-3 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed bg-white text-neutral-800 dark:bg-[#161618] dark:text-neutral-100` | `AiChatPanel.tsx:213-217` |
| Prompt rapide | `surface-card-interactive rounded-xl bg-white px-3 py-2 text-left text-xs text-neutral-700 dark:bg-[#161618] dark:text-neutral-200` | `AiChatPanel.tsx:202` |
| Chip copie | `inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-600 transition-colors hover:bg-neutral-200 enabled:active:scale-[0.96] dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700` | `AiChatPanel.tsx:232` |
| Chip Insérer | `inline-flex items-center gap-1 rounded-full bg-blue-700/10 px-2.5 py-1 text-[11px] font-medium text-blue-700 transition-colors hover:bg-blue-700/18 enabled:active:scale-[0.96] dark:bg-blue-500/15 dark:text-blue-400 dark:hover:bg-blue-500/25` | `AiChatPanel.tsx:248` |
| Champ de saisie | `surface-card min-w-0 flex-1 rounded-full bg-white px-3.5 py-2 text-base text-neutral-950 outline-none placeholder:text-neutral-400 focus-visible:ring-2 focus-visible:ring-blue-700/35 sm:text-xs dark:bg-[#161618] dark:text-neutral-100 dark:focus-visible:ring-blue-500/40` | `AiChatPanel.tsx:289` |
| Bouton envoi | `flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-700 text-white shadow-xs transition-[background-color,transform] duration-150 ease-out hover:bg-blue-800 enabled:active:scale-[0.96] disabled:opacity-45 dark:bg-blue-600 dark:hover:bg-blue-500` | `AiChatPanel.tsx:295` |

### 8.6 Mermaid

Les composants Mermaid utilisent des classes CSS dédiées (`mermaid.css`, voir §7) plutôt que des utilitaires Tailwind : `mermaid-icon-btn` (+ `is-accent` / `is-danger`), `mermaid-primary-btn`, `mermaid-secondary-btn`, `mermaid-action-pill`, `mermaid-segmented` / `mermaid-seg-btn is-active`, `mermaid-snippet-chip`, `mermaid-person-chip`, `mermaid-vb-input`, `mermaid-canvas-shell`, `mermaid-zoom-bar`, `mermaid-canvas-viewport` (+ `is-pannable`), `mermaid-svg-stage` (+ `is-stale`, `is-node-clickable`), `mermaid-error-banner`, `mermaid-error-card`, `mermaid-status-pill is-ok|is-error`, `mermaid-fullscreen-backdrop`, `mermaid-fullscreen-modal surface-elevated` (`MermaidNodeView.tsx`, `MermaidSimpleEditor.tsx`).

Le pont thème/accent est dynamique : `getCurrentTheme()` lit la classe `dark` de `documentElement`, `getCurrentAccentHex()` lit `--accent` (fallback `#3b82f6` sombre / `#1d4ed8` clair) et `useDocumentAppearance()` observe `class` et `data-accent` pour redessiner les SVG (`mermaidEngine.ts:997-1014`, `MermaidNodeView.tsx:53-79`). Thème Mermaid sombre : `darkMode: 'true'`, `background: 'transparent'`, `fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif'`, `fontSize: '14px'`.

---

## 9. Comportements transverses

- **Icônes** : exclusivement `lucide-react`, décoratives avec `aria-hidden="true"` ; aucun emoji.
- **Pas de contrôles natifs** : ni `<select>` (toujours `SelectDropdown`), ni `window.confirm` / `window.prompt` (toujours `openConfirm` / `openPrompt` + `showToast`).
- **Focus** : `useModalFocus` (selector `'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'`, filtre `offsetParent !== null`, Tab/Shift+Tab bouclés, focus restauré au démontage) utilisé par Settings, MoveTarget, Share, STT. Échap ferme toutes les surcouches ; les overlays se ferment au clic hors panneau (`e.target === e.currentTarget`).
- **ARIA** : `role="dialog" aria-modal="true" aria-labelledby`, `role="listbox"/"option"`, `role="menu"/"menuitem"`, `role="switch" aria-checked`, `role="toolbar"`, `role="tablist"/"tab"`, `role="alert"`, `aria-live="polite"` pour les toasts.
- **Navigation clavier** : palette avec navigation circulaire (`ArrowDown/Up` modulo), entrée sélectionne ; Mermaid `Tab` = 2 espaces, `Shift+Tab` désindente, `Échap`/`Cmd+Enter` ferment ; arborescence `Suppr`, `Ctrl/Cmd+C/V`.
- **Persistance** (`localStorage`) :

| Clé | Valeur / défaut |
|---|---|
| `squaddoc_theme` | `'light'` \| `'dark'`, sinon `prefers-color-scheme` |
| `squaddoc_ai_settings_v1` | `accentColor:'cobalt'`, `editorFont:'sans'`, `editorFontSize:'md'`, `editorWidth:'normal'`, `translationLang:'en'`, `lfmMaxTokens:4096`, 9 booléens IA à `true` |
| `squaddoc_stt_settings_v1` | `{ modelSize:'tiny', language:'french' }` |
| `squaddoc_spellcheck` | `'true'` \| `'false'` (défaut `false`) |
| `squaddoc_token` | jeton d'authentification |

---

## 10. Écarts observés entre le code et le design system documenté

Constats factuels (aucune correction proposée) :

1. **Hex dupliqués** : les composants écrivent `dark:bg-[#0B0B0C]`, `bg-[#F7F7F7]/92`, `dark:bg-[#111113]`, `dark:bg-[#161618]` au lieu de référencer `--surface-canvas/subtle/elevated`. Les valeurs sont identiques, l'orthographe diffère (`#0B0B0C` vs `#0b0b0c`).
2. **Deux rampes neutres** : `neutral-*` partout, sauf `FolderTree.tsx` et les séparateurs de tableaux qui utilisent `zinc-*` pour les mêmes rôles.
3. **Swatch Graphite** : `#404040` affiché dans les paramètres (`useSettingsStore.ts:49`) vs `--accent`/`blue-700` remappé à `#262626` (`index.css:112,114`).
4. **Cibles tactiles** : seules les `ToolButton` respectent `h-11 min-w-[46px]` ; les pilules du haut sont `h-10` (< 640 px) puis `h-8`, les icônes de sidebar `h-7`, les lignes d'arbre `min-h-[30px]`, les options de déplacement `min-h-[38px]`.
5. **Tailles ad hoc** : `text-[10px]` et `text-[11px]` n'ont pas de token nommé ; alpha `/6`, `/8`, `/12`, `/14`, `/18`, `/92`, `[0.04]` coexistent avec `/10`, `/15`, `/20`.
6. **Focus** : `focus-visible:outline-*` sur la plupart des contrôles, mais `focus:ring-*` sur les champs de dialogue (`DialogHost`, Auth) et `outline-none` sur ProseMirror.
7. **Cohérence des animations** : `animate-pop-in` sur presque toutes les modales, mais pas sur `CommandPalette` ; `DialogHost` n'est ni portalisé ni pourvu de `useModalFocus`.
8. **Ombres** : `shadow-xs` sur les boutons primaires contourne les variables `--shadow-*` calibrées et n'embarque pas la bordure transparente `forced-colors`.
9. **États de survol** : ombres interactives uniquement sous `@media (hover: hover)` ; aucun bloc `@media (forced-colors: active)` explicite, uniquement la bordure transparente des utilitaires `.surface-*`.
10. `red-*` (danger) et `emerald-*` (succès) ne sont pas remappés par `data-accent` : ils restent constants quel que soit l'accent choisi.
