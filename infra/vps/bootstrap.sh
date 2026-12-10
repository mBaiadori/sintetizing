#!/usr/bin/env bash
set -euo pipefail

# Bootstrap idempotente para VPS Ubuntu 24.04 (Contabo, Hetzner, Hostinger, etc.)
# Uso como root na VPS nova:
#   bash infra/vps/bootstrap.sh

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Execute este script como root."
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

echo "[1/5] Atualizando sistema e ativando patches automáticos..."
apt-get update -y
apt-get upgrade -y
apt-get install -y unattended-upgrades curl git rclone ufw ca-certificates gnupg

dpkg-reconfigure -f noninteractive unattended-upgrades

echo "[2/5] Instalando Docker + Compose..."
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

echo "[3/5] Instalando Tailscale..."
if ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi
systemctl enable --now tailscaled

echo "[4/5] Configurando firewall UFW (mantendo 22 temporário até validar Tailscale)..."
ufw --force default deny incoming
ufw --force default allow outgoing
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw allow in on tailscale0 to any port 22 proto tcp
ufw allow 22/tcp
ufw --force enable

echo "[5/5] Criando diretório /opt/sintetize..."
mkdir -p /opt/sintetize

echo ""
echo "Bootstrap concluído!"
echo "Próximos passos:"
echo "  1) Rode: tailscale up"
echo "  2) Teste entrar via Tailscale do seu Mac: ssh root@<IP_TAILSCALE>"
echo "  3) Depois de confirmar o acesso, feche a porta 22 pública:"
echo "       ufw delete allow 22/tcp"
