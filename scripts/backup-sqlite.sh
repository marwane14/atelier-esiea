#!/usr/bin/env bash
set -euo pipefail

# Sauvegarde cohérente à chaud de la base SQLite d'Atelier (VACUUM INTO)
# Utilisation conseillée via cron :
#   0 2 * * * /chemin/vers/atelier/scripts/backup-sqlite.sh >> /var/log/atelier-backup.log 2>&1

CONTAINER_NAME="${CONTAINER_NAME:-atelier}"
BACKUP_DIR="${BACKUP_DIR:-$(cd "$(dirname "$0")/.." && pwd)/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y-%m-%d_%H%M)"
TARGET_FILE="${BACKUP_DIR}/atelier-${STAMP}.db"

mkdir -p "${BACKUP_DIR}"

echo "[$(date -Is)] Sauvegarde de ${CONTAINER_NAME} vers ${TARGET_FILE}..."

docker exec "${CONTAINER_NAME}" node -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('/data/atelier.db');
db.exec(\"VACUUM INTO '/data/.backup-tmp.db'\");
db.close();
"

docker cp "${CONTAINER_NAME}:/data/.backup-tmp.db" "${TARGET_FILE}"
docker exec "${CONTAINER_NAME}" rm -f /data/.backup-tmp.db

find "${BACKUP_DIR}" -name 'atelier-*.db' -type f -mtime +"${RETENTION_DAYS}" -delete

echo "[$(date -Is)] Sauvegarde terminée ($(du -h "${TARGET_FILE}" | cut -f1))."
