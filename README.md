# SquadPanel Core

Dashboard serveur Linux **sans Docker**, **sans dépendance externe** (Python 3 stdlib pur), compatible **Linux 32-bit (`i686`, `armv7l`/`armhf`) et 64-bit (`x86_64`, `aarch64`)**, extensible par **plugins full-stack**.

## Architecture : 2 racines sur le même port

Un seul processus écoute sur un seul port (par défaut `:8080`) et expose deux racines distinctes :

| Racine | Rôle |
| --- | --- |
| `/ui/` (et `/` -> redirection) | Interface web du Core + assets statiques des plugins (`/ui/plugins/<id>/*`) |
| `/api/` | API REST JSON (métriques Linux `/proc`, multi-serveurs, proxy distant, routes plugins `/api/plugins/<id>/*`) |

### Pourquoi une API dédiée ?

Chaque serveur Linux fait tourner le même **SquadPanel Core**. Depuis l'interface `/ui/` de n'importe quel serveur, vous pouvez ajouter d'autres serveurs (URL + clé API Bearer) : le Core agrège en parallèle leurs `/api/snapshot` via `/api/cluster/overview` et proxifie les requêtes `/api/nodes/<id>/proxy/...` (y compris vers les plugins installés sur les serveurs distants).

## Installation tout-en-un en 1 commande (Core minimal, sans Docker)

`install.sh` installe automatiquement les prérequis (`python3`, `curl`, `tar`, `ca-certificates` via `apt` / `dnf` / `pacman` / `apk` / `zypper`) et déploie **uniquement SquadPanel Core (0 plugin préinstallé)** — tu installes ensuite tes plugins en 1 clic depuis **Plugins → Store** dans l'UI :

```bash
# Installation minimale Core seul (0 plugin par défaut, aucun token requis)
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash

# Optionnel : préinstaller une sélection de plugins ou tous les plugins
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash -s -- --plugins "web-shell,file-explorer,metrics-alerts"
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash -s -- --all-plugins

# Installation utilisateur sans root (~/.local/share/squadpanel + systemd --user)
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | bash -s -- --user

# Mode agent léger (API uniquement) + appairage 1-clic vers le dashboard maître
curl -fsSL https://raw.githubusercontent.com/Psyko38/SquadPanel/main/install.sh | sudo bash -s -- \
  --agent-only --join http://<master-ip>:8080 --token <pair_token>

# Mise à jour manuelle du Core (sans toucher aux plugins ni à config.json)
sudo bash /opt/squadpanel/install.sh --update
# (Un timer systemd `squadpanel-update.timer` vérifie automatiquement toutes les 6h ;
#  passez `--no-auto-update` ou `--update-interval 1d` à l'installation pour personnaliser.)

# Désinstallation propre
sudo bash /opt/squadpanel/uninstall.sh
```

## Démarrage manuel

```bash
python3 squadpanel.py
```

Options utiles :

```bash
python3 squadpanel.py --host 0.0.0.0 --port 8080 --name prod-eu-01
python3 squadpanel.py --no-auth                      # Désactive la clé API (réseau local / dev)
python3 squadpanel.py --agent-only                   # Expose uniquement /api/ (sans /ui/)
python3 squadpanel.py --tls-cert cert.pem --tls-key key.pem  # HTTPS natif via ssl stdlib
python3 squadpanel.py --join http://master:8080 --token pair_...  # Appairage automatique
```

Au premier lancement, `config.json` est généré automatiquement avec une clé API aléatoire (`sp_...`) affichée dans le terminal.

- **UI** : `http://<ip>:8080/ui/`
- **API** : `http://<ip>:8080/api/health`

## Déploiement natif (systemd, sans Docker)

```bash
sudo cp -r . /opt/SquadPanel
sudo cp deploy/squadpanel.service /etc/systemd/system/squadpanel.service
sudo systemctl daemon-reload
sudo systemctl enable --now squadpanel
```

## Endpoints API Core

Tous les endpoints (sauf `/api/health`) attendent `Authorization: Bearer <api_key>` lorsque `require_auth` est actif.

- `GET /api/health` — État du service (public)
- `GET /api/info` — OS, noyau, arch (`32-bit` / `64-bit`), CPU, uptime
- `GET /api/metrics` — CPU %, loadavg, RAM/Swap, disques, réseau RX/TX + collecteurs plugins
- `GET /api/snapshot` — `info` + `metrics` + `plugins` en un seul appel
- `GET /api/cluster/overview` — Vue agrégée en parallèle du nœud local + tous les serveurs distants
- `GET /api/nodes` / `POST /api/nodes` / `DELETE /api/nodes/<id>` — Gestion des serveurs distants
- `ANY /api/nodes/<id>/proxy/<subpath>` — Proxy transparent vers l'API d'un serveur distant
- `GET /api/plugins` / `POST /api/plugins/reload` / `POST /api/plugins/<id>/enable|disable` — Gestion des plugins
- `POST /api/plugins/install` / `DELETE /api/plugins/<id>` — Installer un plugin par URL (`.zip`, `.tar.gz`, GitHub) ou désinstaller
- `GET|POST /api/plugins/<id>/config` & `GET|POST /api/plugins/profile` — Configuration persistante et synchronisation de profil plugins
- `POST /api/pairing/create` & `POST /api/pairing/claim` — Appairage multi-serveurs en 1 commande (jeton à usage unique)

## Plugins

Voir [PLUGINS.md](PLUGINS.md) pour créer des plugins backend + frontend (widgets, pages, thèmes, badges, routes API et collecteurs de métriques).
