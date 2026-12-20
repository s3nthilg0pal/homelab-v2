# Homelab Agent Guide (`AGENTS.md`)

Instructions for coding agents managing services in `homelab-v2`.

---

## 1. Environment Overview

- **Target server:** Single bare-metal Debian host `homelab`
  - **SSH:** `ssh senthil@homelab` (Tailscale SSH, Tailscale IP `100.97.187.56`)
  - **Repo path on server:** `/srv/homelab`
- **DNS & TLS:** Wildcard `*.home.senthil.nz` → `100.97.187.56` in Cloudflare DNS (DNS-only). `caddy` terminates HTTPS privately on `${TAILSCALE_IP}` using Cloudflare DNS-01 (`Caddyfile`).
- **Docker Compose stack (`compose.yml`):**
  - Infrastructure (do not auto-update): `caddy`, `authelia` (`auth.home.senthil.nz`), `postgres` (`postgres:17-alpine`), `pg-backup` (`prodrigestivill/postgres-backup-local:17-alpine`), `docker-socket-proxy` (`tecnativa/docker-socket-proxy:latest`), `wud` (`ghcr.io/getwud/wud:9.10.1`, `wud.home.senthil.nz`)
  - Apps: `gym-api`, `senthilindex-api`, `movie-grabber-api`, `homelab-dashboard` (`dash.home.senthil.nz`)
- **Proxied `home-pc` (`100.87.239.103`, Bazzite Quadlets):** `jellyfin`, `seerr`, and `qbittorrent` (direct HTTPS for native apps/logins), plus `sonarr`, `radarr`, `prowlarr`, `bazarr`, `subgen`, and `prometheus` behind Authelia SSO (`*.home.senthil.nz`).
- **Public access (optional per app):** Handled externally by the `pi-home` Cloudflare Tunnel running on `pi` (reaches `homelab` over Tailscale).
- **Legacy IaC (`archive/`):** Read-only historical Terraform/Ansible/mise files from the retired Proxmox setup. Do not modify or use `archive/`.

---

## 2. Hard Rules

1. **Never commit or print secrets:** Never commit `.env`, `data/`, `*.dump`, `*.sql`, or `*.sql.gz`. Never echo, log, or print real tokens, passwords, or `.env` values to terminal output or user replies.
2. **Never expose app or DB host ports:** App containers and `postgres` must not declare `ports:`. Only `caddy` binds `${TAILSCALE_IP}:80` and `${TAILSCALE_IP}:443` so all services stay isolated from the LAN.
3. **Opt-in WUD only:** Never add `wud.watch=true` or `wud.trigger.docker.local.enabled=true` to `postgres`, `pg-backup`, `caddy`, `authelia`, `docker-socket-proxy`, `homelab-dashboard`, or `wud`. Only add them to app containers using mutable tags like `:main`.
4. **URL-safe DB passwords:** Whenever a database password is interpolated into a connection URL (such as `DATABASE_URL`), generate strictly alphanumeric passwords (`A-Za-z0-9`) to avoid URL-encoding issues (`@ : / ? # %`).
5. **Least-privilege Docker & backup access:** Never mount `/var/run/docker.sock` or `./data/backups` directly into web/dashboard apps. Use the restricted read-only `docker-socket-proxy` (`POST=0`) on an `internal: true` network and expose only non-sensitive metadata (`./data/backup-meta/latest.json`).
6. **Dashboard, WUD & SSO access control:** Keep `authelia` (`auth.home.senthil.nz`), `homelab-dashboard` (`dash.home.senthil.nz`), and `wud` (`wud.home.senthil.nz`) behind authentication (`forward_auth` + `DASH_PROXY_SECRET` / Authelia OIDC SSO) and strictly Tailscale-only — never route them through public Cloudflare tunnels (`pi-home`). Protect any new browser web UIs in `Caddyfile` with `import authelia_auth` and add a rule in `authelia/configuration.yml`.
7. **Validate before applying:**
   - Local YAML & placement check: `python3 -c "import yaml; yaml.safe_load(open('compose.yml')); yaml.safe_load(open('nodes.yml'))"` and `python3 scripts/place.py validate`
   - If `scripts/**` changed: `bash -n scripts/bootstrap.sh scripts/init-dbs.sh scripts/pg-backup-hooks/write-metadata` and `python3 -m unittest discover -s scripts -p "test_*.py"`
   - On `homelab`: `docker compose config --quiet`

---

## 3. Procedure: Add a New App

Follow these steps in order:

### Step 0 — Choose the Target Machine
Run the placement tool ([`scripts/place.py`](./scripts/place.py)) against [`nodes.yml`](./nodes.yml) to pick the best node (`homelab`, `homelab-2`, `homelab-3`, etc.):

```bash
python3 scripts/place.py recommend --name myapp-api --ram 256 --cpu 0.25
# Or if it requires local Postgres on homelab:
python3 scripts/place.py recommend --name myapp-api --ram 256 --require postgres
```

Record the new workload's node and resource budget under `workloads:` in [`nodes.yml`](./nodes.yml).

### Step 1 — Add the service to `compose.yml`
Add a block under `services:` on the internal `homelab` network with `no-new-privileges:true`, a `healthcheck`, and (if tracking `:main`) the WUD opt-in labels:

```yaml
  myapp-api:
    image: ghcr.io/s3nthilg0pal/myapp:main
    container_name: myapp-api
    restart: unless-stopped
    # depends_on:
    #   postgres:
    #     condition: service_healthy
    environment:
      PORT: "8080"
      # MYAPP_API_KEY: ${MYAPP_API_KEY:?Set MYAPP_API_KEY in .env}
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8080/health"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s
    labels:
      - "wud.watch=true"
      - "wud.watch.digest=true"
      - "wud.trigger.docker.local.enabled=true"
    security_opt:
      - no-new-privileges:true
    networks:
      - homelab
```

### Step 2 — Add secrets (if needed)
1. Add placeholder keys to `.env.example` (never real values).
2. Add the real keys/passwords to `/srv/homelab/.env` on `homelab` (ensure `chmod 600 /srv/homelab/.env`, without printing values).

### Step 3 — Provision PostgreSQL 17 DB & backups (if needed)
1. In `compose.yml`, append the new DB name to `pg-backup`'s `POSTGRES_DB` comma-separated list (e.g. `gym,senthilindex,myapp`).
2. In `scripts/init-dbs.sh` (for fresh disaster-recovery boots), add a `create_role_and_db` call and add the corresponding env vars to `postgres` in `compose.yml`.
3. Create the role and database on the live `postgres` container (without printing passwords):
   ```bash
   ssh senthil@homelab 'cd /srv/homelab && docker compose exec -T postgres psql -U postgres -v ON_ERROR_STOP=1 ...'
   ```

### Step 4 — Add a route in `Caddyfile`
Add a matcher and `handle` block inside the existing `*.{$HOMELAB_DOMAIN}` wildcard block (which already shares one Cloudflare DNS-01 wildcard certificate):

```caddyfile
	@myapp host myapp.{$HOMELAB_DOMAIN}
	handle @myapp {
		# import authelia_auth  # uncomment for browser web UIs and add to authelia/configuration.yml
		reverse_proxy myapp-api:8080
	}
```

### Step 5 — Validate, commit, and push
```bash
python3 -c "import yaml; d = yaml.safe_load(open('compose.yml')); print('Services:', list(d['services'].keys()))"
git add compose.yml Caddyfile .env.example scripts/init-dbs.sh
git commit -m "Add myapp-api service"
git push origin main
```

### Step 6 — Deploy to `homelab` (Automatic on Push)
Pushing changes to `compose.yml`, `Caddyfile`, `caddy/**`, `dashboard/**`, or `scripts/**` on `main` automatically triggers [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml), which validates the config in CI, connects over Tailscale SSH (`tag:ci`), pulls `/srv/homelab`, runs `docker compose up -d --build --remove-orphans`, and reloads Caddy.

Monitor the deployment instead of manually SSHing:
```bash
gh run list --limit 3
gh run watch
```
*(You can also trigger a deploy manually with `gh workflow run deploy.yml`. If the GHCR package is private, confirm `docker manifest inspect <image>` succeeds on `homelab`; if `unauthorized`, ask the user to run `docker login ghcr.io` on `homelab` and configure `WUD_REGISTRY_GHCR_*` credentials for WUD.)*

### Step 7 — Verify
1. Confirm `docker compose ps` shows the new container `healthy`.
2. Wait ~30–60s for Caddy's initial Let's Encrypt DNS-01 certificate for the new subdomain, then test:
   ```bash
   curl -fsS https://myapp.home.senthil.nz/health
   ```
3. If a Postgres database was added, run a manual backup check:
   ```bash
   ssh senthil@homelab 'cd /srv/homelab && docker compose exec -T pg-backup /backup.sh && ls -lh /srv/homelab/data/backups/daily/'
   ```

### Step 8 — Optional public access (non-Tailscale clients)
Only if the user asks for public access without Tailscale:
- Have the user add a Public Hostname route in Cloudflare Zero Trust (`pi-home` tunnel on `pi`) pointing to:
  - **Service Type:** `HTTPS`
  - **URL:** `myapp.home.senthil.nz`
  - **Additional application settings → TLS → Origin Server Name:** `myapp.home.senthil.nz`
  - **Additional application settings → HTTP Settings → HTTP Host Header:** `myapp.home.senthil.nz`

---

## 4. Updating or Removing an App

- **Code/image updates (`:main` apps):** WUD polls GHCR every 5 minutes (with digest tracking and healthcheck rollback) and updates labeled apps automatically. To force an immediate update:
  ```bash
  ssh senthil@homelab 'cd /srv/homelab && docker compose pull <service> && docker compose up -d <service>'
  ```
- **Pinned image tags:** `senthilindex-api` uses `SENTHILINDEX_TAG` from `.env` (currently pinned to a commit SHA until `ghcr.io/s3nthilg0pal/senthil-api:main` is published; update `SENTHILINDEX_TAG=main` in `/srv/homelab/.env` once CI publishes `:main`).
- **Removing an app:** Remove its block from `compose.yml`, `Caddyfile`, and `.env.example`, then commit and push to `main` — GitHub Actions automatically runs `docker compose up -d --remove-orphans` and reloads Caddy. **Never drop a Postgres database without explicit user confirmation.**

---

## 5. Troubleshooting Notes

- **`curl: (35) ... tlsv1 alert internal error` right after adding a subdomain:** Normal for ~30–60 seconds while Caddy solves the Cloudflare DNS-01 challenge. Check progress with `ssh senthil@homelab 'cd /srv/homelab && docker compose logs --tail=30 caddy'`.
- **Docker/Caddy boot order:** `homelab` has `net.ipv4.ip_nonlocal_bind = 1` and `docker.service` ordered after `tailscaled.service` so binding `${TAILSCALE_IP}` works across reboots.
