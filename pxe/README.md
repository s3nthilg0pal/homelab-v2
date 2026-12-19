# Unattended Bare-Metal PXE Provisioning

Replicates the bare-metal Debian 13 (`trixie`) + Docker + Tailscale + UFW setup onto new machines (`homelab-2`, `homelab-3`) over Ethernet with **no USB stick**.

Uses your laptop as an on-demand **ProxyDHCP + TFTP + HTTP** server (`scripts/pxe-serve.sh`), so your router's DHCP server stays untouched.

---

## Step 1 — Create a temporary Tailscale Auth Key
1. Open **Tailscale Admin Console → Settings → Keys → Generate auth key**.
2. Enable **Reusable** and **Pre-authorized**, add tag **`tag:homelab`**, and set a short expiration (e.g., 1 day).
3. Copy the `tskey-auth-...` key.

## Step 2 — Start the PXE server on this laptop
Connect this laptop to the same LAN (Ethernet recommended, Wi-Fi works if on the same subnet without client isolation) and run:

```bash
sudo ./scripts/pxe-serve.sh
```

You'll be prompted (without echoing) for:
1. Local password for user `senthil` on the new machines.
2. The `tskey-auth-...` key.

Once running, open **`http://localhost:8088`** in your browser for the live dark-mode provisioning UI (5-step progress bars for `homelab-2` & `homelab-3`, Tailscale IPs, one-click SSH copy, and live PXE feed).

## Step 3 — Network-boot the 2 bare-metal machines
On each target machine (`homelab-2`, then `homelab-3`):
1. Ensure **Ethernet is plugged in**, **Network/PXE Boot is enabled** in BIOS, and **Secure Boot is OFF** (Debian's raw netboot GRUB/kernel may fail Secure Boot checks if Microsoft-only keys are enforced).
2. Power on and press the boot menu key (usually **F12** or **F9** on HP).
3. Select **Network / IPv4 PXE Boot**.
4. In the dark-themed PXE boot menu, choose **`[WIPE] Install homelab-2 — Debian 13 + Docker + Tailscale`** on the first box and **`[WIPE] Install homelab-3 ...`** on the second (the Debian installer also runs in dark mode; defaulting to `[SAFE] Boot from local disk` after 15s prevents accidental re-wiping on reboot).

## Step 4 — Verify & stop the PXE server
After ~5–8 minutes (OS install + reboot + first-boot Docker/Tailscale bootstrap):
1. Verify Tailscale SSH from your laptop:
   ```bash
   ssh senthil@homelab-2
   ssh senthil@homelab-3
   ```
2. Verify the read-only `docker-socket-proxy` on each node from `homelab`:
   ```bash
   docker exec wud curl -fsS http://<node-tailscale-ip>:2375/version
   ```
3. Press **`Ctrl+C`** in the `pxe-serve.sh` terminal — this stops the HTTP/TFTP/ProxyDHCP daemons, removes any temporary UFW rules, and deletes `pxe/.runtime/` (wiping all rendered auth keys/hashes).
