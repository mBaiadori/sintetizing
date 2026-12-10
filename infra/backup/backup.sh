#!/usr/bin/env bash
set -euo pipefail

# Backup imutável (append-only) dos volumes Docker do Sintetize para Backblaze B2 ou Storage Box.
# Requer `rclone` configurado na VPS (ex.: remote `b2-backup` com Object Lock no bucket).
# Uso:
#   RCLONE_REMOTE=b2-backup:sintetize-backups /opt/sintetize/infra/backup/backup.sh

RCLONE_REMOTE="${RCLONE_REMOTE:?Defina RCLONE_REMOTE (ex: b2-backup:sintetize-backups)}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-docker}"
RELAY_VOLUME="${RELAY_VOLUME:-${COMPOSE_PROJECT}_relay_data}"
MEDIA_VOLUME="${MEDIA_VOLUME:-${COMPOSE_PROJECT}_media_data}"
DATE_TAG="$(date -u +%Y-%m-%d_%H-%M-%S)"

RELAY_PATH="$(docker volume inspect --format '{{ .Mountpoint }}' "${RELAY_VOLUME}")"
MEDIA_PATH="$(docker volume inspect --format '{{ .Mountpoint }}' "${MEDIA_VOLUME}")"

TMP_STAGE="$(mktemp -d)"
trap 'rm -rf "${TMP_STAGE}"' EXIT

# Snapshot consistente dos dados do relay (events.jsonl, vapid.json, push-subscriptions.json)
mkdir -p "${TMP_STAGE}/relay"
cp -a "${RELAY_PATH}/." "${TMP_STAGE}/relay/"
tar -C "${TMP_STAGE}/relay" -czf "${TMP_STAGE}/relay-${DATE_TAG}.tar.gz" .

echo "[backup] Enviando snapshot do relay (${DATE_TAG})..."
rclone copy "${TMP_STAGE}/relay-${DATE_TAG}.tar.gz" "${RCLONE_REMOTE}/relay/"

# Mídias são endereçadas por SHA-256 (imutáveis): `copy` nunca deleta objetos antigos
echo "[backup] Copiando mídias novas (append-only, sem --delete)..."
rclone copy "${MEDIA_PATH}" "${RCLONE_REMOTE}/media/"

echo "[backup] Concluído em $(date -u +%Y-%m-%dT%H:%M:%SZ)"
