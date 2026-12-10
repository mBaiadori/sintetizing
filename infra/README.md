# Infraestrutura VPS Tudo-em-Um (Docker + Caddy + Tailscale + Backup)

Esta pasta empacota o Sintetize (`@sintetizing/web`, `@sintetizing/network` e `@sintetizing/media-worker`) em containers Docker isolados atrás do Caddy com HTTPS automático.

## 1. Preparação inicial da VPS (Ubuntu 24.04)

Acesse a VPS via SSH pela primeira vez e rode como `root`:

```bash
apt update && apt upgrade -y
apt install -y unattended-upgrades curl git rclone
dpkg-reconfigure -plow unattended-upgrades

# Docker + Docker Compose plugin
curl -fsSL https://get.docker.com | sh

# Tailscale (para acesso SSH privado sem expor porta 22 na internet)
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up
```

Depois de testar `ssh root@<IP_TAILSCALE>` do seu computador:

1. Ative o firewall da VPS liberando apenas `80/tcp` e `443/tcp` (e `443/udp` opcional para HTTP/3), **removendo a porta `22` da internet pública** (ou liberando SSH somente na interface `tailscale0` via `ufw allow in on tailscale0 to any port 22`).
2. Aponte o DNS (`A` / `AAAA`) do domínio (ex.: `sintetize.app`) para o IP da VPS.

## 2. Subir o Sintetize

```bash
git clone <URL_DO_REPOSITORIO> /opt/sintetize
cd /opt/sintetize/infra/docker

cp .env.example .env
# Edite o .env (SITE_ADDRESS, ALLOWED_ORIGINS, ADMIN_TOKEN)
nano .env

docker compose up -d --build
```

Verifique saúde dos serviços:

```bash
docker compose ps
curl -fsS https://sintetize.app/health
curl -fsS https://sintetize.app/media/health
```

## 3. Backup imutável (Backblaze B2 com Object Lock)

1. Crie um bucket no Backblaze B2 com **Object Lock** ativado (ex.: retenção de 30–90 dias).
2. Crie uma Application Key no B2 **sem permissão de deletar** (`writeFiles` + `readFiles` + `listBuckets`, sem `deleteFiles`).
3. Na VPS, configure o remote `b2-backup` com `rclone config` e torne o script executável:

```bash
chmod +x /opt/sintetize/infra/backup/backup.sh
```

4. Teste manualmente e agende no `crontab -e` para rodar diariamente às 03:30 UTC:

```cron
30 3 * * * RCLONE_REMOTE=b2-backup:seu-bucket-sintetize /opt/sintetize/infra/backup/backup.sh >> /var/log/sintetize-backup.log 2>&1
```
