# Guide de déploiement Home Lab — Atelier (Proxmox + Docker + Cloudflare Tunnel)

Ce guide permet de mettre **Atelier** en ligne derrière votre `cloudflared` existant et votre pare-feu **Protectli**, sans ouvrir de port entrant.

---

## 1. Préparer le projet sur votre VM Docker

Copiez (ou clonez) ce dépôt dans un dossier dédié sur votre VM (par exemple `/opt/atelier`), puis créez le fichier `.env` :

```bash
cd /opt/atelier
cp .env.example .env
```

Générez un secret JWT robuste :

```bash
openssl rand -hex 32
```

Éditez `.env` avec vos valeurs :

```env
PORT=3000
NODE_ENV=production
DATA_DIR=/data
JWT_SECRET=<collez-la-chaine-generee-ci-dessus>
SIGNUP_CODE=ESIEA-SPRINT-2026
APP_ORIGIN=https://atelier.tondomaine.fr
CLOUDFLARED_NETWORK=<nom-du-reseau-docker-cloudflared>
```

> **Conseil** : `SIGNUP_CODE` protège l'inscription publique. Partagez ce code uniquement à vos coéquipiers (en plus du lien d'invitation du projet).

---

## 2. Trouver le nom exact du réseau Docker de `cloudflared`

Sur la VM Docker :

```bash
docker network ls
```

Repérez le réseau auquel votre conteneur `cloudflared` est attaché. Pour le vérifier à coup sûr :

```bash
docker inspect <nom-conteneur-cloudflared> --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}'
```

Renseignez ce nom dans `CLOUDFLARED_NETWORK` dans votre fichier `.env`.

> **Si `cloudflared` tourne en `network_mode: host`** : décommentez `ports: - "127.0.0.1:3000:3000"` dans `docker-compose.yml`, retirez le bloc `networks:` et pointez le tunnel vers `http://127.0.0.1:3000`.

---

## 3. Lancer le conteneur Docker

```bash
docker compose up -d --build
```

Vérifiez le démarrage et le healthcheck :

```bash
docker compose ps
docker compose logs -f atelier
```

Vous devez voir le statut `healthy` et la ligne :

```text
[Atelier] Serveur démarré sur http://0.0.0.0:3000 (production)
[Atelier] Protection SIGNUP_CODE active à l'inscription.
```

---

## 4. Configurer Cloudflare Tunnel (Zero Trust)

1. Dans **Cloudflare Zero Trust** → **Networks** → **Tunnels**, ouvrez votre tunnel.
2. Onglet **Public Hostname** → **Add a public hostname** :
   - **Subdomain** : `atelier` (ou le nom souhaité)
   - **Domain** : `tondomaine.fr`
   - **Service Type** : `HTTP`
   - **URL** : `atelier:3000` (le nom du conteneur Docker sur le réseau partagé)
3. **Éviter le double login (Bypass Cloudflare Access)** :
   - Si vous avez une application Cloudflare Access wildcard (`*.tondomaine.fr`), créez une règle spécifique pour `atelier.tondomaine.fr` avec l'action **Bypass** (Include → *Everyone*).
   - L'authentification se fait alors uniquement dans **Atelier** (cookie `HttpOnly` + `Secure` grâce à `trust proxy`, et WebSockets `wss://` nativement stables).
4. **Vérifier les WebSockets** : dans le tableau de bord Cloudflare DNS / Network, assurez-vous que l'option **WebSockets** est bien activée (*On* par défaut sur Cloudflare).

Testez l'accès :

```text
https://atelier.tondomaine.fr/api/health
```

Doit retourner : `{"status":"ok","app":"Atelier","version":"0.1.0","db":"ok"}`.

---

## 5. Sauvegardes automatiques & Plan B

### Sauvegarde quotidienne à chaud (SQLite `VACUUM INTO`)

Rendez le script exécutable et testez-le :

```bash
chmod +x /opt/atelier/scripts/backup-sqlite.sh
/opt/atelier/scripts/backup-sqlite.sh
```

Ajoutez-le dans `crontab -e` (tous les jours à 2h00, rétention 14 jours) :

```cron
0 2 * * * /opt/atelier/scripts/backup-sqlite.sh >> /var/log/atelier-backup.log 2>&1
```

### Restauration d'une sauvegarde

```bash
docker compose stop atelier
cp ./backups/atelier-YYYY-MM-DD_HHMM.db ./data/atelier.db
rm -f ./data/atelier.db-wal ./data/atelier.db-shm
docker compose start atelier
```

### Plan B anti-coupure réseau

Depuis l'application (menu **Paramètres** du projet), exportez à tout moment une sauvegarde complète au format **`.json`**. Elle contient les tâches, notes, tableaux blancs et journaux, et peut être réimportée instantanément dans une autre instance locale ou VPS d'Atelier.

---

## 6. Mettre à jour l'application

```bash
cd /opt/atelier
git pull   # ou copiez les nouveaux fichiers
docker compose up -d --build
```

Vos données restent intactes dans `./data/atelier.db`.
