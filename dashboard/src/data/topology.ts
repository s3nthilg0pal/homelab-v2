import type { Edge, Node } from "@xyflow/react";

export type FlowScenarioId =
  | "all"
  | "deploy"
  | "wud"
  | "tailscale"
  | "tunnel"
  | "backup";

export interface FlowScenario {
  id: FlowScenarioId;
  label: string;
  description: string;
  accentClass: string;
}

export const FLOW_SCENARIOS: FlowScenario[] = [
  {
    id: "all",
    label: "All Flows",
    description: "Click any node or select a flow to inspect animated traffic & labels",
    accentClass: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  },
  {
    id: "tailscale",
    label: "Tailscale HTTPS",
    description: "Private access from your devices over Tailscale MagicDNS to Caddy DNS-01 TLS",
    accentClass: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  },
  {
    id: "tunnel",
    label: "Public Tunnel",
    description: "Apple Shortcuts & public traffic via Cloudflare Edge -> pi-home tunnel -> Caddy",
    accentClass: "border-violet-500/40 bg-violet-500/15 text-violet-300",
  },
  {
    id: "deploy",
    label: "Git Push Deploy",
    description: "Push to homelab-v2 main -> GitHub Actions (tag:ci) -> Tailscale SSH -> Compose",
    accentClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  {
    id: "wud",
    label: "Auto Image Pull",
    description: "App CI pushes :main to GHCR -> WUD polls every 5m and updates labeled apps",
    accentClass: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
  },
  {
    id: "backup",
    label: "DB & Backups",
    description: "APIs -> PostgreSQL 17 -> pg-backup daily rotating dumps on /srv/homelab/data/backups",
    accentClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
];

export type NodeKind =
  | "host"
  | "client"
  | "cloud"
  | "proxy"
  | "app"
  | "database"
  | "infra"
  | "tunnel";

export interface HomelabNodeData extends Record<string, unknown> {
  title: string;
  subtitle: string;
  kind: NodeKind;
  iconKey: string;
  containerName?: string;
  probeId?: string;
  url?: string;
  internalPort?: string;
  hostAddress?: string;
  specs?: string;
  description: string;
  tags: string[];
  flows: FlowScenarioId[];
  links?: Array<{ label: string; url: string }>;
}

export interface HomelabEdgeData extends Record<string, unknown> {
  flows: FlowScenarioId[];
  color: string;
  labelText?: string;
  secondary?: boolean;
}

export type HomelabNode = Node<HomelabNodeData>;
export type HomelabEdge = Edge<HomelabEdgeData>;

export const INITIAL_NODES: HomelabNode[] = [
  // Column 1: Clients & Git Source
  {
    id: "client-tailscale",
    type: "externalNode",
    position: { x: 0, y: 45 },
    data: {
      title: "Tailscale Devices",
      subtitle: "Laptop, iPhone, iPad",
      kind: "client",
      iconKey: "laptop",
      description:
        "Your personal devices connected to the tailnet. Reach homelab via `ssh homelab` (no key files) and private HTTPS `*.home.senthil.nz`.",
      tags: ["Tailscale", "MagicDNS", "SSH"],
      flows: ["all", "tailscale"],
    },
  },
  {
    id: "client-public",
    type: "externalNode",
    position: { x: 0, y: 215 },
    data: {
      title: "Apple Shortcuts & Web",
      subtitle: "Public internet (no Tailscale)",
      kind: "client",
      iconKey: "smartphone",
      description:
        "Public HTTPS clients such as iOS Apple Shortcuts reaching `https://gym-api.senthil.nz` even when Tailscale is disconnected.",
      tags: ["Public HTTPS", "Apple Shortcuts"],
      flows: ["all", "tunnel"],
    },
  },
  {
    id: "github-repos",
    type: "externalNode",
    position: { x: 0, y: 675 },
    data: {
      title: "GitHub Repositories",
      subtitle: "homelab-v2 + 3 app repos",
      kind: "cloud",
      iconKey: "git",
      description:
        "Source of truth for Compose config (`s3nthilg0pal/homelab-v2`) and application builds (`gym-api`, `senthil-api`, `movie-grabber`).",
      tags: ["GitOps", "Source"],
      flows: ["all", "deploy", "wud"],
      links: [{ label: "homelab-v2 on GitHub", url: "https://github.com/s3nthilg0pal/homelab-v2" }],
    },
  },

  // Column 2: Cloud, CI, Mesh & Raspberry Pi
  {
    id: "tailscale-mesh",
    type: "externalNode",
    position: { x: 310, y: 45 },
    data: {
      title: "Tailscale Mesh",
      subtitle: "WireGuard · MagicDNS · SSH",
      kind: "cloud",
      iconKey: "network",
      description:
        "Zero-config encrypted mesh connecting your devices, GitHub CI (`tag:ci`), `pi` (`100.102.178.41`), `home-pc` (`100.87.239.103`), `homelab` (`100.97.187.56`), `homelab-2` (`100.89.156.94`), and `homelab-3` (`100.80.47.27`).",
      tags: ["100.x.y.z", "ACLs", "tag:homelab"],
      flows: ["all", "tailscale", "deploy", "tunnel"],
    },
  },
  {
    id: "cloudflare-dns",
    type: "externalNode",
    position: { x: 310, y: 215 },
    data: {
      title: "Cloudflare DNS & Edge",
      subtitle: "*.home.senthil.nz + Tunnel Edge",
      kind: "cloud",
      iconKey: "cloud",
      description:
        "Hosts DNS-only records for `*.home.senthil.nz -> 100.97.187.56`, solves DNS-01 challenges for Caddy, and terminates public edge traffic for `pi-home`.",
      tags: ["DNS-01", "Zero Trust", "Edge"],
      flows: ["all", "tailscale", "tunnel"],
    },
  },
  {
    id: "host-pi",
    type: "hostGroup",
    position: { x: 310, y: 365 },
    style: { width: 270, height: 238 },
    data: {
      title: "pi",
      subtitle: "100.102.178.41 · arm64",
      kind: "host",
      iconKey: "cpu",
      hostAddress: "100.102.178.41",
      specs: "cloudflared 2026.10.5 · LAN 192.168.0.44",
      description:
        "Existing Raspberry Pi on your network running the `pi-home` Cloudflare Tunnel. Bridges public `gym-api.senthil.nz` traffic over Tailscale to `homelab`.",
      tags: ["arm64", "Tailscale", "pi-home"],
      flows: ["all", "tunnel"],
    },
  },
  {
    id: "pi-home",
    type: "serviceNode",
    parentId: "host-pi",
    extent: "parent",
    position: { x: 26, y: 58 },
    data: {
      title: "pi-home Tunnel",
      subtitle: "gym-api.senthil.nz -> homelab",
      kind: "tunnel",
      iconKey: "radio",
      probeId: "public-gym-tunnel",
      url: "https://gym-api.senthil.nz/health",
      description:
        "Cloudflare Tunnel daemon on `pi` routing `https://gym-api.senthil.nz` over Tailscale (`HTTPS`) to `https://gym.home.senthil.nz` on `homelab`.",
      tags: ["cloudflared", "Live Probed"],
      flows: ["all", "tunnel"],
      links: [{ label: "Public Gym API", url: "https://gym-api.senthil.nz/health" }],
    },
  },
  {
    id: "pi-apps",
    type: "serviceNode",
    parentId: "host-pi",
    extent: "parent",
    position: { x: 26, y: 148 },
    data: {
      title: "Other Pi Tunnel Routes",
      subtitle: "blinko · analytics · paper · fitness",
      kind: "app",
      iconKey: "boxes",
      description:
        "Existing public applications routed through `pi-home` (`blinko.senthil.nz`, `analytics.senthil.nz`, `year-calendar.senthil.nz`, `paper.senthil.nz`, `fitness.senthil.nz`).",
      tags: ["pi-home", "Published Apps"],
      flows: ["all", "tunnel"],
    },
  },
  {
    id: "github-actions",
    type: "externalNode",
    position: { x: 310, y: 635 },
    data: {
      title: "GitHub Actions",
      subtitle: "deploy.yml · OAuth tag:ci",
      kind: "cloud",
      iconKey: "workflow",
      description:
        "Triggered on pushes to `main` (`compose.yml`, `Caddyfile`, `caddy/**`, `dashboard/**`, `scripts/**`). Validates YAML/bash and deploys over Tailscale SSH.",
      tags: ["CI/CD", "tag:ci", "Auto-deploy"],
      flows: ["all", "deploy"],
      links: [
        {
          label: "Actions Runs",
          url: "https://github.com/s3nthilg0pal/homelab-v2/actions",
        },
      ],
    },
  },
  {
    id: "ghcr",
    type: "externalNode",
    position: { x: 310, y: 760 },
    data: {
      title: "GHCR Registry",
      subtitle: "ghcr.io/s3nthilg0pal/*",
      kind: "cloud",
      iconKey: "package",
      description:
        "GitHub Container Registry storing built Docker images for `gym-api:main`, `movie-grabber:main`, and `senthil-api`.",
      tags: ["OCI Images", ":main"],
      flows: ["all", "wud"],
    },
  },

  // Columns 3–5: Machine homelab (bare-metal Debian 13)
  {
    id: "host-homelab",
    type: "hostGroup",
    position: { x: 680, y: 20 },
    style: { width: 880, height: 825 },
    data: {
      title: "homelab",
      subtitle: "Bare-Metal Debian 13 · 100.97.187.56",
      kind: "host",
      iconKey: "server",
      hostAddress: "100.97.187.56",
      specs: "HP EliteDesk · UFW Tailscale-only · /srv/homelab",
      description:
        "Primary bare-metal Debian host running the entire Docker Compose stack. Only Caddy binds `${TAILSCALE_IP}:80/443`; all app and DB ports stay private.",
      tags: ["Debian 13", "Docker Compose", "tag:homelab"],
      flows: ["all", "tailscale", "deploy", "wud", "backup", "tunnel"],
    },
  },
  // Sub-col A: Auth, Ingress & Updater
  {
    id: "authelia",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 28, y: 72 },
    data: {
      title: "authelia",
      subtitle: "auth.home.senthil.nz · SSO",
      kind: "proxy",
      iconKey: "shield",
      containerName: "authelia",
      url: "https://auth.home.senthil.nz",
      internalPort: "9091",
      description:
        "Authelia v4.39 SSO & 2FA/Passkey portal wired into Caddy `forward_auth`. Protects `dash.home.senthil.nz` and any future Tailscale web UIs.",
      tags: ["SSO", "2FA / Passkeys", "forward_auth"],
      flows: ["all", "tailscale", "deploy"],
      links: [
        { label: "Authelia Portal", url: "https://auth.home.senthil.nz" },
        { label: "2FA & Passkey Settings", url: "https://auth.home.senthil.nz/settings/security" },
      ],
    },
  },
  {
    id: "caddy",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 28, y: 235 },
    data: {
      title: "caddy",
      subtitle: "Reverse Proxy · DNS-01 TLS",
      kind: "proxy",
      iconKey: "shield",
      containerName: "caddy",
      internalPort: "80, 443 (Tailscale IP)",
      description:
        "Custom xcaddy build with `caddy-dns/cloudflare`. Terminates automatic Let's Encrypt HTTPS strictly on `100.97.187.56` with zero LAN exposure.",
      tags: ["TLS", "Cloudflare DNS-01"],
      flows: ["all", "tailscale", "tunnel", "deploy"],
    },
  },
  {
    id: "wud",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 28, y: 710 },
    data: {
      title: "wud",
      subtitle: "wud.home.senthil.nz · 5m Updater",
      kind: "infra",
      iconKey: "refresh",
      containerName: "wud",
      url: "https://wud.home.senthil.nz",
      internalPort: "3000",
      description:
        "Runs `ghcr.io/getwud/wud:9.10.1` in strict opt-in mode (`wud.watch=true`): auto-updates `homelab` `:main` apps every 5m with healthcheck rollback, and monitors `home-pc` media stack (`homepc` watcher over read-only Podman socket proxy) alongside Podman `podman-auto-update.timer`. Web UI protected by Authelia OIDC SSO.",
      tags: ["Opt-in", "5m cron", "Authelia OIDC"],
      flows: ["all", "wud", "tailscale"],
      links: [{ label: "Open WUD UI", url: "https://wud.home.senthil.nz" }],
    },
  },
  // Sub-col B: Applications
  {
    id: "homelab-dashboard",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 315, y: 72 },
    data: {
      title: "homelab-dashboard",
      subtitle: "dash.home.senthil.nz",
      kind: "app",
      iconKey: "layout",
      containerName: "homelab-dashboard",
      url: "https://dash.home.senthil.nz",
      internalPort: "3001",
      description:
        "This live topology dashboard built with React Flow, TypeScript, Tailwind CSS, and shadcn/ui. Protected by Authelia SSO (`forward_auth`) + proxy secret, runs as non-root `node`, queries read-only `docker-socket-proxy`, and reads backup metadata JSON only.",
      tags: ["React Flow", "Authelia SSO", "Read-Only Proxy"],
      flows: ["all", "tailscale", "deploy"],
      links: [{ label: "Open Dashboard", url: "https://dash.home.senthil.nz" }],
    },
  },
  {
    id: "gym-api",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 315, y: 204 },
    data: {
      title: "gym-api",
      subtitle: "gym.home.senthil.nz",
      kind: "app",
      iconKey: "dumbbell",
      containerName: "gym-api",
      probeId: "gym-api",
      url: "https://gym.home.senthil.nz/health",
      internalPort: "8080",
      description:
        "Go/Gin API tracking gym visits, streaks, goals, and milestones. Reached privately via Caddy and publicly at `https://gym-api.senthil.nz` via `pi-home`.",
      tags: [":main", "WUD", "Public + Private"],
      flows: ["all", "tailscale", "tunnel", "wud", "backup"],
      links: [
        { label: "Private Health", url: "https://gym.home.senthil.nz/health" },
        { label: "Public Tunnel Health", url: "https://gym-api.senthil.nz/health" },
      ],
    },
  },
  {
    id: "senthilindex-api",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 315, y: 336 },
    data: {
      title: "senthilindex-api",
      subtitle: "senthil.home.senthil.nz",
      kind: "app",
      iconKey: "bookmark",
      containerName: "senthilindex-api",
      probeId: "senthilindex-api",
      url: "https://senthil.home.senthil.nz/healthz",
      internalPort: "8080",
      description:
        ".NET FastEndpoints API storing links in PostgreSQL 17. Currently pinned via `SENTHILINDEX_TAG` SHA until CI publishes `:main`.",
      tags: ["ASP.NET", "Postgres 17"],
      flows: ["all", "tailscale", "wud", "backup"],
      links: [{ label: "Health Check", url: "https://senthil.home.senthil.nz/healthz" }],
    },
  },
  {
    id: "movie-grabber-api",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 315, y: 468 },
    data: {
      title: "movie-grabber-api",
      subtitle: "movies.home.senthil.nz",
      kind: "app",
      iconKey: "film",
      containerName: "movie-grabber-api",
      probeId: "movie-grabber-api",
      url: "https://movies.home.senthil.nz/health",
      internalPort: "3000",
      description: "Node.js API service auto-updated from `:main` by WUD.",
      tags: [":main", "WUD"],
      flows: ["all", "tailscale", "wud"],
      links: [{ label: "Health Check", url: "https://movies.home.senthil.nz/health" }],
    },
  },
  // Sub-col C: Database & Daily Backups
  {
    id: "postgres",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 625, y: 255 },
    data: {
      title: "postgres",
      subtitle: "PostgreSQL 17 · Internal",
      kind: "database",
      iconKey: "database",
      containerName: "postgres",
      internalPort: "5432 (internal only)",
      description:
        "PostgreSQL 17 Alpine hosting `gym` (13 tables) and `senthilindex` (2 tables) on the isolated `homelab` bridge network with zero host ports.",
      tags: ["Postgres 17", "No Host Ports"],
      flows: ["all", "backup"],
    },
  },
  {
    id: "pg-backup",
    type: "serviceNode",
    parentId: "host-homelab",
    extent: "parent",
    position: { x: 625, y: 425 },
    data: {
      title: "pg-backup",
      subtitle: "@daily Rotating Dumps",
      kind: "infra",
      iconKey: "archive",
      containerName: "pg-backup",
      description:
        "Runs `prodrigestivill/postgres-backup-local:17-alpine` at `@daily` (`Pacific/Auckland`), keeping 14 daily / 8 weekly / 6 monthly archives in `/srv/homelab/data/backups`.",
      tags: ["Daily", "14d/8w/6m"],
      flows: ["all", "backup"],
    },
  },

  // Column 6: Remote hosts (home-pc, homelab-2, homelab-3)
  {
    id: "host-home-pc",
    type: "hostGroup",
    position: { x: 1620, y: 20 },
    style: { width: 270, height: 310 },
    data: {
      title: "home-pc",
      subtitle: "Bazzite Linux · 100.87.239.103",
      kind: "host",
      iconKey: "server",
      hostAddress: "100.87.239.103",
      specs: "Podman Quadlets · LAN 192.168.0.163",
      description:
        "Bazzite Linux desktop running `s3nthilg0pal/quadlet-media-setup` via rootless Podman Quadlets, proxied under `*.home.senthil.nz` through `homelab`'s Caddy over Tailscale.",
      tags: ["Bazzite", "Quadlets", "Tailscale"],
      flows: ["all", "tailscale"],
    },
  },
  {
    id: "home-pc-media",
    type: "serviceNode",
    parentId: "host-home-pc",
    extent: "parent",
    position: { x: 26, y: 66 },
    data: {
      title: "Media Stack",
      subtitle: "Jellyfin · Seerr · *arr · qBit",
      kind: "app",
      iconKey: "film",
      probeId: "home-pc-jellyfin",
      url: "https://jellyfin.home.senthil.nz",
      description:
        "8 Podman Quadlet media services on `home-pc`: Jellyfin & Seerr (direct TLS for native TV/iOS apps) plus Sonarr, Radarr, Prowlarr, Bazarr, Subgen, and qBittorrent (Authelia SSO protected).",
      tags: ["Quadlets", "8 Services", "GPU"],
      flows: ["all", "tailscale"],
      links: [
        { label: "Jellyfin", url: "https://jellyfin.home.senthil.nz" },
        { label: "Seerr", url: "https://seerr.home.senthil.nz" },
        { label: "Sonarr", url: "https://sonarr.home.senthil.nz" },
        { label: "Radarr", url: "https://radarr.home.senthil.nz" },
        { label: "Prowlarr", url: "https://prowlarr.home.senthil.nz" },
        { label: "Bazarr", url: "https://bazarr.home.senthil.nz" },
        { label: "Subgen", url: "https://subgen.home.senthil.nz" },
        { label: "qBittorrent", url: "https://qbittorrent.home.senthil.nz" },
      ],
    },
  },
  {
    id: "home-pc-observability",
    type: "serviceNode",
    parentId: "host-home-pc",
    extent: "parent",
    position: { x: 26, y: 186 },
    data: {
      title: "Observability",
      subtitle: "Prometheus · Exporters",
      kind: "infra",
      iconKey: "database",
      probeId: "home-pc-prometheus",
      url: "https://prometheus.home.senthil.nz",
      description:
        "Prometheus and exporters monitoring `home-pc` media libraries, Synology NAS SNMP, and service uptime behind Authelia SSO.",
      tags: ["Authelia SSO", "Metrics"],
      flows: ["all", "tailscale"],
      links: [{ label: "Prometheus", url: "https://prometheus.home.senthil.nz" }],
    },
  },
  {
    id: "host-homelab-2",
    type: "hostGroup",
    position: { x: 1620, y: 360 },
    style: { width: 270, height: 215 },
    data: {
      title: "homelab-2",
      subtitle: "Bare-Metal Debian 13 · 100.89.156.94",
      kind: "host",
      iconKey: "server",
      hostAddress: "100.89.156.94",
      specs: "HP G2 Mini · UFW Tailscale-only · /srv/homelab",
      description:
        "Bare-metal Debian 13 node provisioned via PXE with Docker Engine, Tailscale SSH (`tag:homelab`), strict Tailscale-only UFW, and read-only `docker-socket-proxy` on `:2375`.",
      tags: ["Debian 13", "Docker", "tag:homelab"],
      flows: ["all", "tailscale"],
    },
  },
  {
    id: "homelab-2-docker",
    type: "serviceNode",
    parentId: "host-homelab-2",
    extent: "parent",
    position: { x: 26, y: 66 },
    data: {
      title: "Docker Engine",
      subtitle: "100.89.156.94:2375 (RO)",
      kind: "infra",
      iconKey: "boxes",
      internalPort: "2375 (Tailscale RO)",
      description:
        "Read-only `docker-socket-proxy` (`POST=0`) bound strictly to Tailscale IP `100.89.156.94:2375` so `homelab-dashboard` can monitor host & container telemetry.",
      tags: ["Debian 13", "Socket Proxy", "tag:homelab"],
      flows: ["all", "tailscale"],
    },
  },
  {
    id: "host-homelab-3",
    type: "hostGroup",
    position: { x: 1620, y: 605 },
    style: { width: 270, height: 215 },
    data: {
      title: "homelab-3",
      subtitle: "Bare-Metal Debian 13 · 100.80.47.27",
      kind: "host",
      iconKey: "server",
      hostAddress: "100.80.47.27",
      specs: "HP G2 Mini · UFW Tailscale-only · /srv/homelab",
      description:
        "Bare-metal Debian 13 node provisioned via PXE with Docker Engine, Tailscale SSH (`tag:homelab`), strict Tailscale-only UFW, and read-only `docker-socket-proxy` on `:2375`.",
      tags: ["Debian 13", "Docker", "tag:homelab"],
      flows: ["all", "tailscale"],
    },
  },
  {
    id: "homelab-3-docker",
    type: "serviceNode",
    parentId: "host-homelab-3",
    extent: "parent",
    position: { x: 26, y: 66 },
    data: {
      title: "Docker Engine",
      subtitle: "100.80.47.27:2375 (RO)",
      kind: "infra",
      iconKey: "boxes",
      internalPort: "2375 (Tailscale RO)",
      description:
        "Read-only `docker-socket-proxy` (`POST=0`) bound strictly to Tailscale IP `100.80.47.27:2375` so `homelab-dashboard` can monitor host & container telemetry.",
      tags: ["Debian 13", "Socket Proxy", "tag:homelab"],
      flows: ["all", "tailscale"],
    },
  },
];

const C = {
  tailscale: "#38bdf8",
  tunnel: "#a78bfa",
  deploy: "#f59e0b",
  wud: "#22d3ee",
  backup: "#34d399",
};

export const INITIAL_EDGES: HomelabEdge[] = [
  // Private Tailscale HTTPS flow
  {
    id: "e-client-ts-mesh",
    source: "client-tailscale",
    target: "tailscale-mesh",
    type: "default",
    data: { flows: ["all", "tailscale"], color: C.tailscale, labelText: "WireGuard / SSH" },
  },
  {
    id: "e-ts-mesh-caddy",
    source: "tailscale-mesh",
    target: "caddy",
    type: "default",
    data: { flows: ["all", "tailscale"], color: C.tailscale, labelText: "*.home.senthil.nz" },
  },
  {
    id: "e-cf-caddy-dns01",
    source: "cloudflare-dns",
    target: "caddy",
    type: "default",
    data: { flows: ["all", "tailscale"], color: C.tailscale, labelText: "DNS-01 ACME" },
  },
  {
    id: "e-caddy-authelia",
    source: "caddy",
    sourceHandle: "top-source",
    target: "authelia",
    targetHandle: "bottom-target",
    type: "default",
    data: { flows: ["all", "tailscale"], color: C.tailscale, labelText: "forward_auth" },
  },
  {
    id: "e-caddy-dash",
    source: "caddy",
    target: "homelab-dashboard",
    type: "default",
    data: { flows: ["all", "tailscale"], color: C.tailscale, labelText: "dash :3001" },
  },
  {
    id: "e-caddy-gym",
    source: "caddy",
    target: "gym-api",
    type: "default",
    data: { flows: ["all", "tailscale", "tunnel"], color: C.tailscale, labelText: "gym :8080" },
  },
  {
    id: "e-caddy-senthil",
    source: "caddy",
    target: "senthilindex-api",
    type: "default",
    data: { flows: ["all", "tailscale"], color: C.tailscale, labelText: "senthil :8080" },
  },
  {
    id: "e-caddy-movies",
    source: "caddy",
    target: "movie-grabber-api",
    type: "default",
    data: { flows: ["all", "tailscale"], color: C.tailscale, labelText: "movies :3000" },
  },
  {
    id: "e-caddy-homepc-media",
    source: "caddy",
    target: "home-pc-media",
    type: "default",
    data: {
      flows: ["all", "tailscale"],
      color: C.tailscale,
      labelText: "media (Tailscale)",
      secondary: true,
    },
  },
  {
    id: "e-caddy-homepc-obs",
    source: "caddy",
    target: "home-pc-observability",
    type: "default",
    data: {
      flows: ["all", "tailscale"],
      color: C.tailscale,
      labelText: "prometheus",
      secondary: true,
    },
  },
  {
    id: "e-dash-homelab2",
    source: "homelab-dashboard",
    target: "homelab-2-docker",
    type: "default",
    data: {
      flows: ["all", "tailscale"],
      color: C.tailscale,
      labelText: "Tailscale :2375 (RO)",
      secondary: true,
    },
  },
  {
    id: "e-dash-homelab3",
    source: "homelab-dashboard",
    target: "homelab-3-docker",
    type: "default",
    data: {
      flows: ["all", "tailscale"],
      color: C.tailscale,
      labelText: "Tailscale :2375 (RO)",
      secondary: true,
    },
  },

  // Public Cloudflare Tunnel flow
  {
    id: "e-public-cf",
    source: "client-public",
    target: "cloudflare-dns",
    type: "default",
    data: { flows: ["all", "tunnel"], color: C.tunnel, labelText: "gym-api.senthil.nz" },
  },
  {
    id: "e-cf-pihome",
    source: "cloudflare-dns",
    sourceHandle: "bottom",
    target: "pi-home",
    targetHandle: "top",
    type: "default",
    data: { flows: ["all", "tunnel"], color: C.tunnel, labelText: "Tunnel" },
  },
  {
    id: "e-pihome-piapps",
    source: "pi-home",
    sourceHandle: "bottom",
    target: "pi-apps",
    targetHandle: "top",
    type: "default",
    data: { flows: ["all", "tunnel"], color: C.tunnel, labelText: "Pi apps" },
  },
  {
    id: "e-pihome-caddy",
    source: "pi-home",
    target: "caddy",
    type: "default",
    data: { flows: ["all", "tunnel"], color: C.tunnel, labelText: "Tailscale HTTPS" },
  },

  // Git Push Deploy flow
  {
    id: "e-repos-gha",
    source: "github-repos",
    target: "github-actions",
    type: "default",
    data: { flows: ["all", "deploy"], color: C.deploy, labelText: "push main" },
  },
  {
    id: "e-gha-homelab",
    source: "github-actions",
    target: "host-homelab",
    type: "default",
    data: {
      flows: ["all", "deploy"],
      color: C.deploy,
      labelText: "Tailscale SSH (tag:ci)",
    },
  },

  // WUD auto image update flow
  {
    id: "e-repos-ghcr",
    source: "github-repos",
    target: "ghcr",
    type: "default",
    data: { flows: ["all", "wud"], color: C.wud, labelText: "CI :main" },
  },
  {
    id: "e-ghcr-wud",
    source: "ghcr",
    target: "wud",
    type: "default",
    data: { flows: ["all", "wud"], color: C.wud, labelText: "5m poll" },
  },
  {
    id: "e-wud-gym",
    source: "wud",
    target: "gym-api",
    type: "default",
    data: {
      flows: ["all", "wud"],
      color: C.wud,
      labelText: "auto-update",
      secondary: true,
    },
  },
  {
    id: "e-wud-movies",
    source: "wud",
    target: "movie-grabber-api",
    type: "default",
    data: {
      flows: ["all", "wud"],
      color: C.wud,
      labelText: "auto-update",
      secondary: true,
    },
  },

  // Database & daily backup flow
  {
    id: "e-gym-pg",
    source: "gym-api",
    target: "postgres",
    type: "default",
    data: { flows: ["all", "backup"], color: C.backup, labelText: ":5432/gym" },
  },
  {
    id: "e-senthil-pg",
    source: "senthilindex-api",
    target: "postgres",
    type: "default",
    data: { flows: ["all", "backup"], color: C.backup, labelText: ":5432/senthilindex" },
  },
  {
    id: "e-pgbackup-pg",
    source: "pg-backup",
    sourceHandle: "top-source",
    target: "postgres",
    targetHandle: "bottom-target",
    type: "default",
    data: { flows: ["all", "backup"], color: C.backup, labelText: "@daily pg_dump" },
  },
];
