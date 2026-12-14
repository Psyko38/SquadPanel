<div align="center">

# SquadPanel

**Dashboard serveur Linux natif, multi-serveurs et extensible par plugins — sans Docker, sans dépendance externe.**

![Python 3.9+ stdlib](https://img.shields.io/badge/Python-3.9%2B%20stdlib%20pur-3b82f6?style=flat-square)
![Linux 32 & 64-bit](https://img.shields.io/badge/Linux-32--bit%20%26%2064--bit-22c55e?style=flat-square)
![Zero Docker](https://img.shields.io/badge/Docker-Aucun-18181b?style=flat-square)
![Plugins Store](https://img.shields.io/badge/Store-17%20plugins%20officiels-6366f1?style=flat-square)

</div>

---

## Philosophie

**SquadPanel** sépare strictement un **Core minimal** (télémétrie Linux `/proc` & `/sys`, gestion multi-serveurs et proxy API transparent) d'un **écosystème de plugins full-stack** installables en 1 clic depuis l'interface web.

- **Zéro Docker, zéro `pip`, zéro Node/npm** : tourne sur Python 3 stdlib pur, de la petite machine ARM/x86 **32-bit** au serveur **64-bit** de production.
- **Installation minimale par défaut (`0` plugin)** : seul le Core est déployé ; vous activez uniquement les fonctionnalités utiles depuis **Plugins → Store**.
- **Un seul port, deux racines** : `/ui/` pour le tableau de bord et `/api/` pour l'API JSON multi-serveurs.
- **Auto-update intégré** : un timer `systemd` vérifie les mises à jour du Core automatiquement sans jamais écraser vos plugins ni votre configuration.
- **Design System Graphite & Cobalt** : modes clair/sombre, 6 accents, palette de commandes `⌘K`/`Ctrl+K`, tableaux triables et responsive mobile/desktop.

---

## Installation rapide (1 commande)

`install.sh` installe automatiquement les prérequis manquants (`python3`, `curl`, `tar`, `ca-certificates` via `apt`, `dnf`, `yum`, `pacman`, `apk` ou `zypper`), déploie le **Core minimal**, crée le service `systemd` et active l'auto-update :

```bash
# Installation système (recommandé — /opt/squadpanel + service systemd)
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash
```

### Variantes utiles

```bash
# Installation sans root (~/.local/share/squadpanel + systemd --user)
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | bash -s -- --user

# Préinstaller une sélection de plugins (ou --all-plugins)
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash -s -- \
  --plugins "web-shell,file-explorer,metrics-alerts"

# Mode agent léger (API uniquement, sans UI) + appairage 1-clic vers le dashboard maître
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash -s -- \
  --agent-only --join http://<master-ip>:8080 --token <pair_token>

# Désactiver l'auto-update ou changer sa fréquence (défaut : 6h)
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash -s -- --update-interval 1d
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash -s -- --no-auto-update
```

### Mise à jour & Désinstallation

```bash
# Mettre à jour manuellement le Core (conserve plugins/, config.json et data/)
sudo bash /opt/squadpanel/install.sh --update

# Désinstaller proprement (ajouter --purge-data pour supprimer config.json et data/)
sudo bash /opt/squadpanel/uninstall.sh
```

---

## Architecture : 2 racines sur un seul port

Un seul processus Python écoute sur un seul port (par défaut `:8080`) :

```text
                    http://<serveur>:8080
                             │
        ┌────────────────────┴────────────────────┐
        ▼                                         ▼
      /ui/                                      /api/
  • Interface Core (web/)                   • Télémétrie Linux (/proc, /sys)
  • Assets plugins (/ui/plugins/<id>/*)     • Agrégation cluster (/api/cluster/overview)
  • Design System Graphite & Cobalt         • Proxy transparent (/api/nodes/<id>/proxy/*)
                                            • Routes plugins (/api/plugins/<id>/*)
                                            • Store & appairage (/api/store/*, /api/pairing/*)
```

### Multi-serveurs & Appairage 1-clic

Chaque serveur exécute le même **SquadPanel Core** (ou en mode allégé `--agent-only`).
Depuis le tableau de bord principal :

1. Ouvrez **Serveurs → Appairer 1-clic**.
2. Copiez la commande générée (jeton à usage unique valable 10 minutes).
3. Collez-la sur le serveur distant : il s'installe et s'enregistre automatiquement dans votre cluster.

Tous les plugins installés sur les serveurs distants fonctionnent de manière transparente via le proxy `/api/nodes/<id>/proxy/...` (y compris l'explorateur de fichiers, les logs et le terminal PTY).

---

## Store de plugins officiels

Ouvrez **Plugins → Store** dans l'interface pour installer, mettre à jour, configurer ou désinstaller n'importe quel plugin en 1 clic (ou par URL `.zip` / `.tar.gz` / GitHub) :

| Catégorie | Plugin | Description |
| --- | --- | --- |
| **Système** | `processes` | Liste des processus Linux, filtres, tri CPU/RAM et signaux (`SIGTERM`/`SIGKILL`) |
| **Système** | `systemd-services` | État des unités `systemd`, filtres et contrôle des services |
| **Système** | `journal-logs` | Visionneuse structurée `journalctl` (niveaux colorés, recherche, wrap, copie) |
| **Système** | `disks-smart` | Partitions, montages, I/O `/proc/diskstats`, RAID `/proc/mdstat` et santé S.M.A.R.T. |
| **Système** | `packages-updates` | Mises à jour système en attente (`apt`, `dnf`, `pacman`, `apk`) + compteur sécurité |
| **Système** | `sensors-temp` | Capteurs matériels et températures (`/sys/class/hwmon` & `thermal`) |
| **Système** | `cron-timers` | Tâches `cron` et timers `systemd` |
| **Supervision** | `metrics-alerts` | Historique `sqlite3` (1h/6h/24h/7j), courbes SVG, règles d'alerte & Webhooks Discord/Slack/ntfy |
| **Réseau** | `ports-network` | Ports en écoute TCP/UDP et connexions actives |
| **Réseau** | `ssl-domains` | Découverte Nginx/Caddy/Apache et suivi d'expiration des certificats TLS/SSL |
| **Sécurité** | `firewall-security` | Règles `ufw` / `nftables` / `iptables` et jails / IP bannies `fail2ban` |
| **Sécurité** | `users-ssh` | Sessions actives (`who`), historique (`last`) et gestion `~/.ssh/authorized_keys` |
| **Outils** | `web-shell` | Vrai terminal Linux PTY (émulateur VT100/TrueColor/TUI compatible `htop`, `btop`, `vim`, `opencode`, `tmux`) |
| **Outils** | `file-explorer` | Explorateur de fichiers distant, création, renommage, suppression et éditeur de code intégré |
| **Outils** | `script-runner` | Bibliothèque de scripts favoris lançables sur 1 serveur ou **en parallèle sur tout le cluster** |
| **Outils** | `quick-notes` | Bloc-notes persistant par serveur (runbooks, procédures) |
| **Développement** | `example-starter` | Plugin modèle minimal démontrant routes, collecteurs, widgets et pages |

> **Synchronisation de flotte** : utilisez **Plugins → Exporter / Importer** pour répliquer l'état et la configuration de vos plugins d'un serveur à un autre.

---

## Démarrage manuel & Options CLI

```bash
python3 squadpanel.py [options]
```

| Option | Description |
| --- | --- |
| `--host <ip>` | Adresse d'écoute (défaut `0.0.0.0`) |
| `--port <port>` | Port unique partagé par `/ui` et `/api` (défaut `8080`) |
| `--name <nom>` | Nom affiché du serveur dans le cluster |
| `--config <fichier>` | Chemin personnalisé vers `config.json` |
| `--agent-only` | Expose uniquement `/api/` (désactive `/ui/`) |
| `--no-auth` | Désactive l'authentification par clé Bearer (dev / LAN de confiance) |
| `--tls-cert <pem>` / `--tls-key <pem>` | Active HTTPS natif via `ssl` stdlib |
| `--join <url> --token <tok>` | Appairage automatique vers un serveur maître |
| `--verbose` | Active les logs HTTP détaillés |

Au premier lancement, `config.json` (`chmod 600`) est généré avec une clé API aléatoire (`sp_...`) affichée dans le terminal.

---

## Référence rapide de l'API Core

Tous les endpoints (sauf `/api/health` et `/api/pairing/claim`) attendent `Authorization: Bearer <api_key>` lorsque `require_auth` est actif.

| Méthode & Route | Rôle |
| --- | --- |
| `GET /api/health` | État du service et mode (`agent_only`, `require_auth`) |
| `GET /api/info` | OS, noyau, architecture (`32-bit`/`64-bit`), CPU, uptime |
| `GET /api/metrics` | CPU %, loadavg, RAM/Swap, disques, réseau RX/TX + collecteurs plugins |
| `GET /api/snapshot` | `info` + `metrics` + `plugins` en un seul appel |
| `GET /api/cluster/overview` | Agrégation parallèle du serveur local et des serveurs distants |
| `GET / POST / DELETE /api/nodes` | Gestion du registre de serveurs distants |
| `ANY /api/nodes/<id>/proxy/<subpath>` | Proxy transparent vers l'API d'un serveur distant |
| `POST /api/pairing/create` & `/claim` | Appairage 1-clic par jeton éphémère à usage unique |
| `GET /api/plugins` & `POST /api/plugins/reload` | Liste et rechargement à chaud des plugins |
| `POST /api/plugins/install` & `DELETE /api/plugins/<id>` | Installation par URL (`.zip`, `.tar.gz`, GitHub) et désinstallation |
| `GET / POST /api/plugins/<id>/config` | Configuration persistante par plugin (`config_override.json`) |
| `GET / POST /api/plugins/profile` | Export / import de profil de plugins |
| `GET /api/store/catalog` & `/api/store/settings` | Catalogue Store GitHub et paramètres de dépôt |

---

## Développement de plugins & Agents IA

SquadPanel embarque un **Plugin Framework déclaratif** (`SquadPanel.definePlugin` + `SquadPanel.kit` + classes `.spk-*`) : créer un plugin complet ne nécessite **aucun fichier CSS** et fonctionne automatiquement en multi-serveurs.

- Guide complet : **[PLUGINS.md](PLUGINS.md)**
- Design system : **[STYLE_SYSTEM.md](STYLE_SYSTEM.md)**
- Guide & Skills pour agents IA (Antigravity, OpenCode, Claude Code, Codex…) : **[AGENTS.md](AGENTS.md)** et `.agents/skills/`

```bash
# Générer un nouveau plugin en 1 commande
python3 .agents/skills/squadpanel-plugin-dev/scripts/scaffold_plugin.py mon-plugin --name "Mon Plugin" --template table

# Valider tous les plugins (manifestes, stdlib Python, syntaxe JS, règles UI)
python3 .agents/skills/squadpanel-plugin-dev/scripts/validate_plugin.py --all

# Régénérer le catalogue du Store après ajout d'un plugin
python3 store/build_catalog.py
```

---

## Tests

```bash
python3 -m unittest discover -s tests -v
```
