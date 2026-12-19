#!/usr/bin/env bash
set -euo pipefail

if [ "$EUID" -ne 0 ]; then
  echo "Please run as root (e.g. sudo ./scripts/bootstrap.sh)" >&2
  exit 1
fi

TARGET_USER="${SUDO_USER:-senthil}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Setting timezone to Pacific/Auckland"
timedatectl set-timezone Pacific/Auckland

echo "==> Installing base packages"
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  ca-certificates \
  curl \
  gnupg \
  git \
  ufw \
  unattended-upgrades

echo "==> Enabling unattended-upgrades"
systemctl enable --now unattended-upgrades

echo "==> Installing Docker Engine and Compose plugin"
install -m 0755 -d /etc/apt/keyrings
if [ ! -f /etc/apt/keyrings/docker.asc ]; then
  curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi

# shellcheck disable=SC1091
. /etc/os-release
CODENAME="${VERSION_CODENAME:-bookworm}"
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian ${CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  docker-ce \
  docker-ce-cli \
  containerd.io \
  docker-buildx-plugin \
  docker-compose-plugin

if id "$TARGET_USER" >/dev/null 2>&1; then
  usermod -aG docker "$TARGET_USER"
fi

echo "==> Installing Tailscale"
if ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi
systemctl enable --now tailscaled

echo "==> Allowing non-local IP bind so Caddy can bind TAILSCALE_IP cleanly on boot"
cat <<'EOF' > /etc/sysctl.d/99-homelab.conf
net.ipv4.ip_nonlocal_bind = 1
EOF
sysctl --system >/dev/null

echo "==> Ordering Docker startup after tailscaled"
mkdir -p /etc/systemd/system/docker.service.d
cat <<'EOF' > /etc/systemd/system/docker.service.d/10-tailscale.conf
[Unit]
After=tailscaled.service
Wants=tailscaled.service
EOF
systemctl daemon-reload
systemctl enable --now docker

echo "==> Bringing up Tailscale SSH (approve the login URL if prompted)"
tailscale up --ssh --hostname=homelab

echo "==> Configuring UFW firewall (Tailscale-only ingress + temporary LAN SSH)"
ufw default deny incoming
ufw default allow outgoing
ufw allow in on tailscale0
ufw limit 22/tcp
ufw --force enable

echo "==> Creating data directories under $REPO_DIR/data"
mkdir -p \
  "$REPO_DIR/data/postgres" \
  "$REPO_DIR/data/backups" \
  "$REPO_DIR/data/backup-meta" \
  "$REPO_DIR/data/authelia" \
  "$REPO_DIR/data/caddy/data" \
  "$REPO_DIR/data/caddy/config"

if id "$TARGET_USER" >/dev/null 2>&1; then
  chown -R "$TARGET_USER:$TARGET_USER" "$REPO_DIR/data"
fi

TS_IP="$(tailscale ip -4 | head -n 1 || true)"

cat <<EOF

Bootstrap complete!
Detected Tailscale IPv4: ${TS_IP:-<not detected>}

Next steps:
1. Test Tailscale SSH from your laptop:
     ssh homelab
   Once confirmed, you can optionally close LAN port 22:
     sudo ufw delete limit 22/tcp
2. Point *.home.<your-domain> A record (DNS only / grey cloud) in Cloudflare to ${TS_IP:-<TAILSCALE_IP>}.
3. Copy .env.example to .env (chmod 600 .env) and fill in your secrets and TAILSCALE_IP=${TS_IP:-<TAILSCALE_IP>}.
4. Follow README.md to restore PostgreSQL dumps and run: docker compose up -d --build
EOF
