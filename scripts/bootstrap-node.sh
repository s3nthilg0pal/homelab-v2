#!/usr/bin/env bash
set -euo pipefail

if [ "$EUID" -ne 0 ]; then
  echo "Please run as root (e.g. sudo TS_AUTHKEY=... NODE_HOSTNAME=homelab-2 ./scripts/bootstrap-node.sh)" >&2
  exit 1
fi

TARGET_USER="${TARGET_USER:-${SUDO_USER:-senthil}}"
NODE_HOSTNAME="${NODE_HOSTNAME:-$(hostname -s)}"
AUTHKEY_FILE="/root/.tailscale-authkey"

if [ -z "${TS_AUTHKEY:-}" ] && [ -s "$AUTHKEY_FILE" ]; then
  TS_AUTHKEY="$(tr -d '\r\n' < "$AUTHKEY_FILE")"
fi

if [ -z "${TS_AUTHKEY:-}" ]; then
  echo "ERROR: TS_AUTHKEY not provided via environment or $AUTHKEY_FILE" >&2
  exit 1
fi

if [ -n "$NODE_HOSTNAME" ] && [ "$(hostname -s)" != "$NODE_HOSTNAME" ]; then
  hostnamectl set-hostname "$NODE_HOSTNAME" || hostname "$NODE_HOSTNAME"
fi

echo "==> Bootstrapping node: $NODE_HOSTNAME (user: $TARGET_USER)"

report_progress() {
  local stage="$1"
  local detail="$2"
  local ts_ip="${3:-}"
  if [ -n "${PXE_PROGRESS_URL:-}" ] && command -v curl >/dev/null 2>&1; then
    local payload
    payload="$(printf '{"node":"%s","stage":"%s","detail":"%s","tailscaleIp":"%s"}' "$NODE_HOSTNAME" "$stage" "$detail" "$ts_ip")"
    curl -fsS --max-time 2 -H "Content-Type: application/json" -d "$payload" "$PXE_PROGRESS_URL" >/dev/null 2>&1 || true
  fi
}

echo "==> Setting timezone to Pacific/Auckland"
timedatectl set-timezone Pacific/Auckland

echo "==> Waiting for network and DNS resolution"
for i in $(seq 1 30); do
  if getent hosts download.docker.com >/dev/null 2>&1 || curl -fsSI --max-time 3 https://download.docker.com >/dev/null 2>&1; then
    break
  fi
  echo "Waiting for network/DNS ($i/30)..."
  sleep 2
done

report_progress "packages" "Installing base packages & unattended-upgrades"
echo "==> Installing base packages"
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  ca-certificates \
  curl \
  gnupg \
  git \
  sudo \
  ufw \
  unattended-upgrades

echo "==> Enabling unattended-upgrades"
systemctl enable --now unattended-upgrades

report_progress "docker" "Installing Docker Engine & Compose plugin"
echo "==> Installing Docker Engine and Compose plugin"
install -m 0755 -d /etc/apt/keyrings
if [ ! -f /etc/apt/keyrings/docker.asc ]; then
  curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi

# shellcheck disable=SC1091
. /etc/os-release
CODENAME="${VERSION_CODENAME:-trixie}"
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
  usermod -aG sudo,docker "$TARGET_USER"
fi

report_progress "tailscale" "Installing Tailscale & joining tailnet"
echo "==> Installing Tailscale"
if ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi
systemctl enable --now tailscaled

echo "==> Configuring sysctl, Docker boot order, and sleep inhibit"
cat <<'EOF' > /etc/sysctl.d/99-homelab.conf
net.ipv4.ip_nonlocal_bind = 1
EOF
sysctl --system >/dev/null

mkdir -p /etc/systemd/system/docker.service.d
cat <<'EOF' > /etc/systemd/system/docker.service.d/10-tailscale.conf
[Unit]
After=tailscaled.service
Wants=tailscaled.service
EOF
systemctl daemon-reload
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
systemctl enable --now docker

echo "==> Joining Tailscale unattended as $NODE_HOSTNAME (tag:homelab)"
tailscale up --ssh --authkey="$TS_AUTHKEY" --hostname="$NODE_HOSTNAME" --advertise-tags=tag:homelab
unset TS_AUTHKEY
rm -f "$AUTHKEY_FILE"

TS_IP="$(tailscale ip -4 | head -n 1 || true)"
if [ -z "$TS_IP" ]; then
  echo "ERROR: Tailscale IPv4 address not assigned" >&2
  exit 1
fi
echo "==> Assigned Tailscale IPv4: $TS_IP"

report_progress "firewall" "Locking UFW firewall to Tailscale-only" "$TS_IP"
echo "==> Configuring UFW firewall (strictly Tailscale-only)"
ufw default deny incoming
ufw default allow outgoing
ufw allow in on tailscale0
ufw --force enable

report_progress "socket_proxy" "Starting read-only docker-socket-proxy" "$TS_IP"
echo "==> Deploying read-only docker-socket-proxy bound to ${TS_IP}:2375"
mkdir -p /srv/homelab/socket-proxy
cat <<EOF > /srv/homelab/socket-proxy/compose.yml
services:
  docker-socket-proxy:
    image: tecnativa/docker-socket-proxy:latest
    container_name: docker-socket-proxy
    restart: unless-stopped
    ports:
      - "${TS_IP}:2375:2375"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    environment:
      LOG_LEVEL: warning
      POST: "0"
      CONTAINERS: "1"
      IMAGES: "1"
      INFO: "1"
      VERSION: "1"
      EVENTS: "1"
      PING: "1"
      ALLOW_START: "0"
      ALLOW_STOP: "0"
      ALLOW_RESTARTS: "0"
      AUTH: "0"
      BUILD: "0"
      COMMIT: "0"
      CONFIGS: "0"
      DISTRIBUTION: "0"
      EXEC: "0"
      NETWORKS: "0"
      NODES: "0"
      PLUGINS: "0"
      SECRETS: "0"
      SERVICES: "0"
      SESSION: "0"
      SWARM: "0"
      SYSTEM: "0"
      TASKS: "0"
      VOLUMES: "0"
    security_opt:
      - no-new-privileges:true
EOF

if id "$TARGET_USER" >/dev/null 2>&1; then
  chown -R "$TARGET_USER:$TARGET_USER" /srv/homelab
fi

docker compose -f /srv/homelab/socket-proxy/compose.yml up -d

report_progress "ready" "Node online & ready (Docker + Tailscale SSH + UFW)" "$TS_IP"
echo "==> Node $NODE_HOSTNAME bootstrap complete! Tailscale IP: $TS_IP"
