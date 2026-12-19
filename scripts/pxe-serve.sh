#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PXE_DIR="$REPO_DIR/pxe"
CACHE_DIR="$PXE_DIR/.cache"
RUNTIME_DIR="$PXE_DIR/.runtime"
NETBOOT_URL="https://deb.debian.org/debian/dists/trixie/main/installer-amd64/current/images/netboot/netboot.tar.gz"
NETBOOT_TAR="$CACHE_DIR/netboot.tar.gz"
PRESEED_TEMPLATE="$PXE_DIR/preseed.cfg.template"
BOOTSTRAP_SRC="$REPO_DIR/scripts/bootstrap-node.sh"

LAN_IFACE=""
LAN_IP=""
HTTP_PORT="8088"
NODES="homelab-2 homelab-3"
CHECK_ONLY="false"
ADDED_UFW_PORTS=()
HTTP_PID=""

usage() {
  cat <<'EOF'
Usage: sudo ./scripts/pxe-serve.sh [options]

Options:
  --iface <ifname>   LAN network interface to serve ProxyDHCP/TFTP on (auto-detected)
  --ip <ipv4>        Laptop LAN IPv4 address for HTTP preseed server (auto-detected)
  --port <port>      HTTP port for preseed/scripts (default: 8088)
  --nodes "<names>"  Space-separated node hostnames (default: "homelab-2 homelab-3")
  --check            Validate dependencies, files, and dnsmasq syntax without starting
  -h, --help         Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --iface)
      LAN_IFACE="$2"
      shift 2
      ;;
    --ip)
      LAN_IP="$2"
      shift 2
      ;;
    --port)
      HTTP_PORT="$2"
      shift 2
      ;;
    --nodes)
      NODES="$2"
      shift 2
      ;;
    --check)
      CHECK_ONLY="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

cleanup() {
  local rc=$?
  if [ -n "$HTTP_PID" ] && kill -0 "$HTTP_PID" 2>/dev/null; then
    kill "$HTTP_PID" 2>/dev/null || true
    wait "$HTTP_PID" 2>/dev/null || true
  fi
  for rule in "${ADDED_UFW_PORTS[@]}"; do
    ufw delete allow in on "$LAN_IFACE" to any port "${rule%/*}" proto "${rule#*/}" >/dev/null 2>&1 || true
  done
  rm -rf "$RUNTIME_DIR"
  exit "$rc"
}
trap cleanup EXIT INT TERM

for cmd in dnsmasq python3 curl openssl tar; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command '$cmd' not found." >&2
    exit 1
  fi
done

for required in "$PRESEED_TEMPLATE" "$BOOTSTRAP_SRC"; do
  if [ ! -f "$required" ]; then
    echo "ERROR: Missing required file: $required" >&2
    exit 1
  fi
done

for placeholder in __NODE_HOSTNAME__ __PASSWORD_HASH__ __HTTP_URL__ __TS_AUTHKEY__; do
  if ! grep -q "$placeholder" "$PRESEED_TEMPLATE"; then
    echo "ERROR: Placeholder $placeholder missing from $PRESEED_TEMPLATE" >&2
    exit 1
  fi
done

detect_network() {
  if [ -z "$LAN_IFACE" ]; then
    LAN_IFACE="$(ip -4 route show default | awk '!/tailscale|docker|br-|veth/ {print $5; exit}')"
  fi
  if [ -z "$LAN_IFACE" ]; then
    LAN_IFACE="$(ip -o -4 addr show up | awk '!/ (lo|tailscale|docker|br-|veth)/ {print $2; exit}')"
  fi
  if [ -z "$LAN_IP" ] && [ -n "$LAN_IFACE" ]; then
    LAN_IP="$(ip -o -4 addr show dev "$LAN_IFACE" | awk '{split($4, a, "/"); print a[1]; exit}')"
  fi
}

write_dnsmasq_conf() {
  local out_conf="$1"
  local tftp_dir="$2"
  cat > "$out_conf" <<EOF
port=0
interface=${LAN_IFACE}
bind-interfaces
dhcp-range=${LAN_IP},proxy
enable-tftp
tftp-root=${tftp_dir}
dhcp-match=set:efi-x86_64,option:client-arch,7
dhcp-match=set:efi-x86_64,option:client-arch,9
dhcp-match=set:bios,option:client-arch,0
pxe-service=tag:efi-x86_64,X86-64_EFI,"Debian 13 Homelab UEFI",debian-installer/amd64/bootnetx64.efi
pxe-service=tag:bios,x86PC,"Debian 13 Homelab BIOS",pxelinux.0
log-dhcp
EOF
}

detect_network

if [ "$CHECK_ONLY" = "true" ]; then
  if [ -z "$LAN_IFACE" ] || [ -z "$LAN_IP" ]; then
    LAN_IFACE="eth0"
    LAN_IP="127.0.0.1"
  fi
  mkdir -p "$RUNTIME_DIR/tftp"
  write_dnsmasq_conf "$RUNTIME_DIR/dnsmasq.conf" "$RUNTIME_DIR/tftp"
  dnsmasq --test --conf-file="$RUNTIME_DIR/dnsmasq.conf"
  if [ -f "$NETBOOT_TAR" ]; then
    tar -tzf "$NETBOOT_TAR" ./debian-installer/amd64/bootnetx64.efi ./debian-installer/amd64/pxelinux.0 ./debian-installer/amd64/linux ./debian-installer/amd64/initrd.gz >/dev/null
    echo "Cached netboot.tar.gz verified."
  else
    echo "Netboot tarball not cached yet (will download on first live run)."
  fi
  echo "PXE check passed."
  exit 0
fi

if [ "$EUID" -ne 0 ]; then
  echo "Please run as root: sudo ./scripts/pxe-serve.sh" >&2
  exit 1
fi

if [ -z "$LAN_IFACE" ] || [ -z "$LAN_IP" ]; then
  echo "ERROR: Could not detect LAN interface/IPv4. Pass --iface and --ip explicitly." >&2
  exit 1
fi

echo "==> LAN interface: $LAN_IFACE ($LAN_IP)"
echo "==> Target nodes:  $NODES"

mkdir -p "$CACHE_DIR" "$RUNTIME_DIR/tftp" "$RUNTIME_DIR/http"

if [ ! -s "$NETBOOT_TAR" ]; then
  echo "==> Downloading Debian 13 (trixie) netboot archive (~53 MB)..."
  curl -fsSL "$NETBOOT_URL" -o "${NETBOOT_TAR}.tmp"
  mv "${NETBOOT_TAR}.tmp" "$NETBOOT_TAR"
fi

echo "==> Extracting netboot archive into temporary TFTP root..."
tar -xzf "$NETBOOT_TAR" -C "$RUNTIME_DIR/tftp"

echo ""
read -rsp "Enter Linux password for user 'senthil' on new nodes: " NODE_PW1
echo ""
read -rsp "Confirm password: " NODE_PW2
echo ""
if [ -z "$NODE_PW1" ] || [ "$NODE_PW1" != "$NODE_PW2" ]; then
  echo "ERROR: Passwords empty or do not match." >&2
  exit 1
fi
PASSWORD_HASH="$(printf '%s' "$NODE_PW1" | openssl passwd -6 -stdin)"
unset NODE_PW1 NODE_PW2

read -rsp "Enter reusable pre-authorized Tailscale Auth Key (tskey-auth-...): " TS_AUTHKEY
echo ""
if [ -z "$TS_AUTHKEY" ]; then
  echo "ERROR: Tailscale Auth Key cannot be empty." >&2
  exit 1
fi

HTTP_URL="http://${LAN_IP}:${HTTP_PORT}"
cp "$BOOTSTRAP_SRC" "$RUNTIME_DIR/http/bootstrap-node.sh"
chmod 644 "$RUNTIME_DIR/http/bootstrap-node.sh"

# Render per-node preseed files
export PRESEED_TEMPLATE HTTP_URL PASSWORD_HASH TS_AUTHKEY
for node in $NODES; do
  export NODE_NAME="$node"
  python3 - "$RUNTIME_DIR/http/preseed-${node}.cfg" <<'PY'
import os, sys
from pathlib import Path

tpl = Path(os.environ["PRESEED_TEMPLATE"]).read_text()
rendered = (
    tpl.replace("__NODE_HOSTNAME__", os.environ["NODE_NAME"])
       .replace("__PASSWORD_HASH__", os.environ["PASSWORD_HASH"])
       .replace("__HTTP_URL__", os.environ["HTTP_URL"])
       .replace("__TS_AUTHKEY__", os.environ["TS_AUTHKEY"])
)
Path(sys.argv[1]).write_text(rendered)
PY
  chmod 644 "$RUNTIME_DIR/http/preseed-${node}.cfg"
done
unset PASSWORD_HASH TS_AUTHKEY

# Generate UEFI GRUB config (written to both paths Debian GRUB may check)
GRUB_CFG="$RUNTIME_DIR/tftp/debian-installer/amd64/grub/grub.cfg"
GRUB_EFI_CFG="$RUNTIME_DIR/tftp/debian-installer/amd64/grub/x86_64-efi/grub.cfg"
cat > "$GRUB_CFG" <<'EOF'
set default="0"
set timeout=15

insmod part_gpt
insmod part_msdos
insmod efi_gop
insmod efi_uga

menuentry "Boot from local disk (safe default)" {
    exit
}
EOF

for node in $NODES; do
  cat >> "$GRUB_CFG" <<EOF

menuentry "Install ${node} (Debian 13 Unattended - WIPES DISK)" {
    set background_color=black
    linux  /debian-installer/amd64/linux auto=true priority=critical hostname=${node} domain=home.senthil.nz url=${HTTP_URL}/preseed-${node}.cfg --- quiet
    initrd /debian-installer/amd64/initrd.gz
}
EOF
done
cp "$GRUB_CFG" "$GRUB_EFI_CFG"

# Generate Legacy BIOS PXELINUX config (replace symlink before writing)
PXE_DEFAULT="$RUNTIME_DIR/tftp/debian-installer/amd64/pxelinux.cfg/default"
rm -f "$PXE_DEFAULT"
cat > "$PXE_DEFAULT" <<'EOF'
PATH debian-installer/amd64/boot-screens/
DEFAULT local
PROMPT 0
TIMEOUT 150
UI debian-installer/amd64/boot-screens/vesamenu.c32

MENU TITLE Homelab PXE Provisioning (Debian 13)

LABEL local
  MENU LABEL Boot from local disk (safe default)
  MENU DEFAULT
  LOCALBOOT 0
EOF

for node in $NODES; do
  cat >> "$PXE_DEFAULT" <<EOF

LABEL ${node}
  MENU LABEL Install ${node} (Debian 13 Unattended - WIPES DISK)
  KERNEL debian-installer/amd64/linux
  APPEND initrd=debian-installer/amd64/initrd.gz auto=true priority=critical hostname=${node} domain=home.senthil.nz url=${HTTP_URL}/preseed-${node}.cfg --- quiet
EOF
done

write_dnsmasq_conf "$RUNTIME_DIR/dnsmasq.conf" "$RUNTIME_DIR/tftp"
dnsmasq --test --conf-file="$RUNTIME_DIR/dnsmasq.conf"

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  echo "==> UFW is active; adding temporary PXE rules on $LAN_IFACE (cleaned up on exit)..."
  for rule in 67/udp 69/udp 4011/udp "${HTTP_PORT}/tcp"; do
    if ufw allow in on "$LAN_IFACE" to any port "${rule%/*}" proto "${rule#*/}" comment "homelab-pxe-temp" >/dev/null; then
      ADDED_UFW_PORTS+=("$rule")
    fi
  done
fi

echo "==> Starting HTTP preseed server at $HTTP_URL"
python3 -m http.server "$HTTP_PORT" --bind "$LAN_IP" --directory "$RUNTIME_DIR/http" >/dev/null 2>&1 &
HTTP_PID=$!

echo ""
echo "PXE server is LIVE on $LAN_IFACE ($LAN_IP)!"
echo "1. Plug Ethernet into the target bare-metal PC (PXE enabled, Secure Boot OFF)."
echo "2. Press F12 -> Network Boot -> select 'Install homelab-2' (or 'homelab-3')."
echo "3. Press Ctrl+C here once both machines finish installing and appear in Tailscale."
echo ""

dnsmasq --no-daemon --conf-file="$RUNTIME_DIR/dnsmasq.conf"
