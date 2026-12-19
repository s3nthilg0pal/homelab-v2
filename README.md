# Homelab

Single-host bare-metal Debian homelab managed with Docker Compose, Caddy, and Tailscale.

## Architecture

- **Host:** One bare-metal Debian server (`homelab`) — no Proxmox, Terraform, or Ansible.
- **Access:** [Tailscale](https://tailscale.com/) (`ssh homelab` via Tailscale SSH, no SSH key files) + **Caddy** with **Cloudflare DNS-01** TLS bound strictly to `${TAILSCALE_IP}` (no open router ports, no LAN exposure).
- **Database & Backups:** `postgres:17-alpine` on an isolated Docker bridge network (`homelab`) + `pg-backup` (`prodrigestivill/postgres-backup-local:17-alpine`) running daily rotating `pg_dump` backups to `./data/backups` and writing metadata-only JSON to `./data/backup-meta/latest.json`.
- **Apps:** `gym-api`, `senthilindex-api` (no Ollama), `movie-grabber-api`, and `homelab-dashboard` (`dash.home.senthil.nz`, Tailscale-only + Authelia SSO via `auth.home.senthil.nz`, querying read-only `docker-socket-proxy` on an `internal: true` network).
- **Auto-deploys:** `wud` (`ghcr.io/getwud/wud:9.10.1`, `wud.home.senthil.nz`, Tailscale-only + Authelia OIDC SSO) in strict opt-in mode (`WUD_WATCHER_LOCAL_WATCHBYDEFAULT=false`), polling GHCR every 5 minutes with digest tracking, image pruning, and healthcheck rollback for labeled app containers only.

> Legacy Terraform, Ansible, and `mise.toml` files from the previous multi-VM setup live in [`archive/`](./archive) until cutover is complete.

---

## 1. Fresh Server Setup

Install minimal Debian (Debian 12 or 13 netinst, **SSH server** + **standard system utilities**, user `senthil`, hostname `homelab`).

Then clone this repo and run the one-time bootstrap script:

```bash
sudo apt update && sudo apt install -y git curl
sudo mkdir -p /srv/homelab && sudo chown "$USER:$USER" /srv/homelab
git clone https://github.com/s3nthilg0pal/homelab-v2.git /srv/homelab
cd /srv/homelab
sudo ./scripts/bootstrap.sh
```

Log out and back in (or verify `ssh homelab` over Tailscale from your laptop) so your user's `docker` group membership applies. Once `ssh homelab` works, you can optionally close LAN SSH:

```bash
sudo ufw delete limit 22/tcp
```

---

## 2. Cloudflare DNS & `.env`

1. In **Cloudflare DNS**, create a wildcard `A` record (for example `*.home` → `<TAILSCALE_IP>` from `tailscale ip -4`) with **Proxy status: DNS only (grey cloud)**.
2. Create a scoped Cloudflare API Token with **`Zone:Zone:Read`** and **`Zone:DNS:Edit`** for that zone.
3. Create `.env` on the server:

```bash
cd /srv/homelab
cp .env.example .env
chmod 600 .env
```

Fill in `HOMELAB_DOMAIN`, `TAILSCALE_IP`, `CLOUDFLARE_API_TOKEN`, database passwords, API keys, `AUTHELIA_*` secrets, `WUD_*` secrets, and `DASH_PROXY_SECRET`. Also create `/srv/homelab/data/authelia/users_database.yml` (`chmod 600`) from `authelia/users_database.yml.example` with an Argon2id hash generated via `docker compose exec authelia authelia crypto hash generate argon2`. Save a copy of `.env`, `users_database.yml`, and `/srv/homelab/data/authelia/oidc/` in your password manager.

> **Security:** Keep `auth.home.senthil.nz`, `dash.home.senthil.nz`, and `wud.home.senthil.nz` Tailscale-only; never expose them through public Cloudflare Tunnel routes. When enrolling 2FA/Passkeys at `https://auth.home.senthil.nz/settings/security`, read the one-time confirmation link via `docker exec authelia tail -n 30 /data/notification.txt`.

> **Note:** Keep `GYM_DB_PASSWORD` URL-safe (letters/digits/`-`/`_`/`.`, avoiding `@ : / ? # %`) because `DATABASE_URL` interpolates it directly.

If any GHCR images are private, authenticate Docker once and configure `WUD_REGISTRY_GHCR_*` credentials for `wud` in `compose.yml` / `.env`:

```bash
docker login ghcr.io
```

---

## 3. Restore PostgreSQL 17 Dumps (Cutover)

Start `postgres` first so `scripts/init-dbs.sh` initializes the `gym` and `senthilindex` databases and roles:

```bash
cd /srv/homelab
docker compose up -d postgres
docker compose exec postgres pg_isready -U postgres
```

Copy your `.dump` files from your backup machine (`~/homelab-db-backups/.../*.dump`) to `homelab:/tmp/`, then restore:

```bash
docker compose exec -T postgres pg_restore -U postgres -d gym --no-owner --role=gym_api --clean --if-exists < /tmp/gym.dump
docker compose exec -T postgres pg_restore -U postgres -d senthilindex --no-owner --role=senthilindex_api --clean --if-exists < /tmp/senthilindex.dump
rm -f /tmp/gym.dump /tmp/senthilindex.dump
```

Verify tables in `psql`:

```bash
docker compose exec postgres psql -U postgres -d gym -c "\dt"
docker compose exec postgres psql -U postgres -d senthilindex -c "\dt"
```

---

## 4. Start & Verify Full Stack

Build Caddy (with the Cloudflare DNS plugin) and start all services:

```bash
cd /srv/homelab
docker compose up -d --build
docker compose ps
```

Verification checks:
- **Container health:** `docker compose ps` shows `postgres`, `gym-api`, `senthilindex-api`, and `movie-grabber-api` as `healthy`.
- **`senthilindex-api` boot check:** `docker compose logs senthilindex-api` shows clean startup without Ollama settings.
- **HTTPS over Tailscale:**
  ```bash
  curl -fsS "https://gym.${HOMELAB_DOMAIN}/health"
  curl -fsS "https://senthil.${HOMELAB_DOMAIN}/healthz"
  curl -fsS "https://movies.${HOMELAB_DOMAIN}/health"
  ```
- **Manual backup drill:**
  ```bash
  docker compose exec pg-backup /backup.sh
  ls -lh /srv/homelab/data/backups/
  ```

---

## Day-to-Day Operations

```bash
# View container status & logs
docker compose ps
docker compose logs -f gym-api senthilindex-api movie-grabber-api caddy

# Apply config or Caddyfile changes
git pull
docker compose up -d --build

# Force immediate image pull (WUD also checks every 5 minutes)
docker compose pull gym-api senthilindex-api movie-grabber-api
docker compose up -d
```

### Automated Deploys (GitHub Actions + Tailscale)

Pushes to `main` affecting `compose.yml`, `Caddyfile`, `caddy/**`, or `scripts/**` trigger [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml), which connects over Tailscale SSH and updates `/srv/homelab` automatically.

One-time setup requirements:
- **GitHub Actions secrets:** `TS_OAUTH_CLIENT_ID` and `TS_OAUTH_SECRET` (OAuth client with `Auth Keys` write scope, tagged `tag:ci`).
- **Tailscale:** Tag `homelab` as `tag:homelab` and allow `tag:ci` → `tag:homelab` in ACLs and Tailscale SSH (`users: ["senthil"]`).

### Disaster Recovery (~15 Minutes)

1. Install minimal Debian on a spare machine and clone this repository to `/srv/homelab`.
2. Run `sudo ./scripts/bootstrap.sh`, update the Cloudflare DNS `A` record to the new machine's Tailscale IP, and restore `.env` from your password manager.
3. Restore the latest `pg-backup` dumps from `/srv/homelab/data/backups/` (or offsite copy) into `postgres`, then run `docker compose up -d --build`.
