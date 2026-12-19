import crypto from "node:crypto";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  BackupFileStatus,
  ContainerHealth,
  ContainerStatus,
  GitHubRunStatus,
  HomelabStatusResponse,
  HostInfo,
  ProbeResult,
  RemoteNodeStatus,
} from "../src/types/status.js";

const PORT = Number(process.env.PORT || 3001);
const DOCKER_PROXY_URL = (process.env.DOCKER_PROXY_URL || "").replace(/\/+$/, "");
const BACKUP_META_FILE = process.env.BACKUP_META_FILE || "/data/backup-meta/latest.json";
const HOMELAB_DOMAIN = process.env.HOMELAB_DOMAIN || "home.senthil.nz";
const TAILSCALE_IP = process.env.TAILSCALE_IP || "100.97.187.56";
const HOME_PC_TAILSCALE_IP = process.env.HOME_PC_TAILSCALE_IP || "100.87.239.103";
const HOMELAB_2_TAILSCALE_IP = process.env.HOMELAB_2_TAILSCALE_IP || "100.89.156.94";
const HOMELAB_3_TAILSCALE_IP = process.env.HOMELAB_3_TAILSCALE_IP || "100.80.47.27";
const GITHUB_REPO = process.env.GITHUB_REPO || "s3nthilg0pal/homelab-v2";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const DASH_AUTH_MODE = (process.env.DASH_AUTH_MODE || "forward_auth").trim().toLowerCase();
const DASH_AUTH_USER = process.env.DASH_AUTH_USER || "senthil";
const DASH_AUTH_HASH = (process.env.DASH_AUTH_HASH || "").trim();
const DASH_PROXY_SECRET = (process.env.DASH_PROXY_SECRET || "").trim();
const HASH_PATTERN = /^([0-9a-f]{32}):([0-9a-f]{128})$/;

const STATUS_CACHE_TTL_MS = 15_000;
const GITHUB_CACHE_TTL_MS = 120_000;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "../dist");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

interface DockerRawContainer {
  Id?: string;
  Names?: string[];
  Image?: string;
  State?: string;
  Status?: string;
  Created?: number;
  Labels?: Record<string, string>;
  NetworkSettings?: {
    Networks?: Record<string, unknown>;
  };
}

interface DockerRawInfo {
  Name?: string;
  NCPU?: number;
  MemTotal?: number;
  ServerVersion?: string;
  OperatingSystem?: string;
  ContainersRunning?: number;
  Containers?: number;
}

interface GitHubRunsPayload {
  workflow_runs?: Array<{
    id?: number;
    name?: string;
    status?: string;
    conclusion?: string | null;
    event?: string;
    head_sha?: string;
    head_commit?: { message?: string };
    created_at?: string;
    updated_at?: string;
    html_url?: string;
  }>;
}

interface BackupMetaPayload {
  updatedAt?: unknown;
  backups?: unknown;
}

let cachedStatus: HomelabStatusResponse | null = null;
let cachedStatusAt = 0;
let inflightStatus: Promise<HomelabStatusResponse> | null = null;

let cachedGithubRuns: GitHubRunStatus[] = [];
let cachedGithubAt = 0;
let cachedGithubError: string | undefined;

type AuthCheckResult = "ok" | "unauthorized" | "unconfigured";

function timingSafeEqualUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyBasicAuth(req: http.IncomingMessage): AuthCheckResult {
  const parsedHash = HASH_PATTERN.exec(DASH_AUTH_HASH);
  if (!parsedHash) {
    return IS_PRODUCTION ? "unconfigured" : "ok";
  }

  const header = req.headers.authorization;
  if (!header || !header.startsWith("Basic ")) {
    return "unauthorized";
  }

  let decoded: string;
  try {
    decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
  } catch {
    return "unauthorized";
  }

  const colonIndex = decoded.indexOf(":");
  if (colonIndex === -1) {
    return "unauthorized";
  }

  const user = decoded.slice(0, colonIndex);
  const password = decoded.slice(colonIndex + 1);

  if (!timingSafeEqualUtf8(user, DASH_AUTH_USER)) {
    return "unauthorized";
  }

  const [, saltHex, expectedHex] = parsedHash;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const derivedBuf = crypto.scryptSync(password, saltHex, 64);

  if (derivedBuf.length !== expectedBuf.length) {
    return "unauthorized";
  }

  return crypto.timingSafeEqual(derivedBuf, expectedBuf) ? "ok" : "unauthorized";
}

function verifyForwardAuth(req: http.IncomingMessage): AuthCheckResult {
  if (DASH_PROXY_SECRET.length < 32) {
    return IS_PRODUCTION ? "unconfigured" : "ok";
  }

  const proxySecret = req.headers["x-auth-proxy-secret"];
  const remoteUser = req.headers["remote-user"];
  if (typeof proxySecret !== "string" || typeof remoteUser !== "string") {
    return "unauthorized";
  }

  if (
    !timingSafeEqualUtf8(proxySecret, DASH_PROXY_SECRET) ||
    !timingSafeEqualUtf8(remoteUser, DASH_AUTH_USER)
  ) {
    return "unauthorized";
  }

  return "ok";
}

function verifyAuth(req: http.IncomingMessage): AuthCheckResult {
  if (DASH_AUTH_MODE === "basic") {
    return verifyBasicAuth(req);
  }
  return verifyForwardAuth(req);
}

async function dockerProxyGet<T>(apiPath: string, baseUrl = DOCKER_PROXY_URL): Promise<T> {
  const res = await fetch(`${baseUrl}${apiPath}`, {
    method: "GET",
    signal: AbortSignal.timeout(3000),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Docker proxy ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

function parseHealthFromStatus(statusText: string): ContainerHealth {
  const lower = statusText.toLowerCase();
  if (lower.includes("(unhealthy)")) return "unhealthy";
  if (lower.includes("(health: starting)")) return "starting";
  if (lower.includes("(healthy)")) return "healthy";
  return "none";
}

async function fetchDockerSnapshot(proxyUrl = DOCKER_PROXY_URL): Promise<{
  dockerAvailable: boolean;
  dockerError?: string;
  host: HostInfo | null;
  containers: ContainerStatus[];
}> {
  if (!proxyUrl) {
    return {
      dockerAvailable: false,
      dockerError: "Docker proxy URL not configured in this environment",
      host: null,
      containers: [],
    };
  }

  try {
    const [rawContainers, rawInfo] = await Promise.all([
      dockerProxyGet<DockerRawContainer[]>("/containers/json?all=1", proxyUrl),
      dockerProxyGet<DockerRawInfo>("/info", proxyUrl),
    ]);

    const containers: ContainerStatus[] = rawContainers
      .map((c) => {
        const name = (c.Names?.[0] ?? "unknown").replace(/^\//, "");
        const status = c.Status ?? "";
        return {
          id: (c.Id ?? "").slice(0, 12),
          name,
          image: c.Image ?? "",
          state: c.State ?? "unknown",
          status,
          health: parseHealthFromStatus(status),
          created: c.Created ?? 0,
          networks: Object.keys(c.NetworkSettings?.Networks ?? {}),
          autoUpdateEnabled:
            c.Labels?.["wud.watch"] === "true" &&
            c.Labels?.["wud.trigger.docker.local.enabled"] === "true",
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const host: HostInfo = {
      hostName: rawInfo.Name ?? "homelab",
      cpus: rawInfo.NCPU ?? 0,
      memTotalBytes: rawInfo.MemTotal ?? 0,
      dockerVersion: rawInfo.ServerVersion ?? "",
      os: rawInfo.OperatingSystem ?? "",
      containersRunning: rawInfo.ContainersRunning ?? 0,
      containersTotal: rawInfo.Containers ?? containers.length,
    };

    return { dockerAvailable: true, host, containers };
  } catch (err) {
    return {
      dockerAvailable: false,
      dockerError: err instanceof Error ? err.message : "Failed to query Docker socket proxy",
      host: null,
      containers: [],
    };
  }
}

async function fetchRemoteNode(
  id: string,
  name: string,
  tailscaleIp: string,
): Promise<RemoteNodeStatus> {
  const snap = await fetchDockerSnapshot(`http://${tailscaleIp}:2375`);
  return {
    id,
    name,
    tailscaleIp,
    online: snap.dockerAvailable,
    error: snap.dockerError,
    host: snap.host,
    containers: snap.containers,
  };
}

async function probeHttp(id: string, url: string): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(3000),
      headers: { "User-Agent": "homelab-dashboard/1.0" },
    });
    return {
      id,
      url,
      ok: res.ok,
      statusCode: res.status,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      id,
      url,
      ok: false,
      statusCode: null,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : "Probe failed",
    };
  }
}

async function fetchBackups(): Promise<BackupFileStatus[]> {
  try {
    const raw = await fsp.readFile(BACKUP_META_FILE, "utf8");
    const parsed = JSON.parse(raw) as BackupMetaPayload;
    if (!Array.isArray(parsed.backups)) {
      return [];
    }

    const result: BackupFileStatus[] = [];
    for (const item of parsed.backups) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (
        typeof entry.db === "string" &&
        typeof entry.filename === "string" &&
        typeof entry.sizeBytes === "number" &&
        typeof entry.updatedAt === "string"
      ) {
        result.push({
          db: entry.db,
          filename: entry.filename,
          sizeBytes: entry.sizeBytes,
          updatedAt: entry.updatedAt,
        });
      }
    }

    return result.sort((a, b) => a.db.localeCompare(b.db));
  } catch {
    return [];
  }
}

async function fetchGithubRuns(force = false): Promise<{
  runs: GitHubRunStatus[];
  fetchedAt: string | null;
  error?: string;
}> {
  const now = Date.now();
  if (!force && cachedGithubAt > 0 && now - cachedGithubAt < GITHUB_CACHE_TTL_MS) {
    return {
      runs: cachedGithubRuns,
      fetchedAt: new Date(cachedGithubAt).toISOString(),
      error: cachedGithubError,
    };
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/actions/runs?per_page=5`,
      {
        signal: AbortSignal.timeout(4000),
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "homelab-dashboard/1.0",
        },
      },
    );
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status}`);
    }
    const data = (await res.json()) as GitHubRunsPayload;
    cachedGithubRuns = (data.workflow_runs ?? []).map((run) => ({
      id: run.id ?? 0,
      name: run.name ?? "Workflow",
      status: run.status ?? "unknown",
      conclusion: run.conclusion ?? null,
      event: run.event ?? "push",
      headSha: (run.head_sha ?? "").slice(0, 7),
      commitMessage: (run.head_commit?.message ?? "").split("\n")[0] || "Workflow run",
      createdAt: run.created_at ?? "",
      updatedAt: run.updated_at ?? "",
      htmlUrl: run.html_url ?? `https://github.com/${GITHUB_REPO}/actions`,
    }));
    cachedGithubAt = Date.now();
    cachedGithubError = undefined;
  } catch (err) {
    cachedGithubError = err instanceof Error ? err.message : "Failed to fetch GitHub Actions";
    if (cachedGithubAt === 0) {
      cachedGithubAt = Date.now();
    }
  }

  return {
    runs: cachedGithubRuns,
    fetchedAt: cachedGithubAt ? new Date(cachedGithubAt).toISOString() : null,
    error: cachedGithubError,
  };
}

async function collectStatus(force = false): Promise<HomelabStatusResponse> {
  const probeTargets: Array<[string, string]> = [
    ["gym-api", "http://gym-api:8080/health"],
    ["senthilindex-api", "http://senthilindex-api:8080/healthz"],
    ["movie-grabber-api", "http://movie-grabber-api:3000/health"],
    ["public-gym-tunnel", "https://gym-api.senthil.nz/health"],
    ["home-pc-jellyfin", `http://${HOME_PC_TAILSCALE_IP}:8096/health`],
    ["home-pc-prometheus", `http://${HOME_PC_TAILSCALE_IP}:9090/-/healthy`],
  ];

  const [docker, remoteNodes, probeResults, backups, github] = await Promise.all([
    fetchDockerSnapshot(),
    Promise.all([
      fetchRemoteNode("host-homelab-2", "homelab-2", HOMELAB_2_TAILSCALE_IP),
      fetchRemoteNode("host-homelab-3", "homelab-3", HOMELAB_3_TAILSCALE_IP),
    ]),
    Promise.all(probeTargets.map(([id, url]) => probeHttp(id, url))),
    fetchBackups(),
    fetchGithubRuns(force),
  ]);

  const probes: Record<string, ProbeResult> = {};
  for (const probe of probeResults) {
    probes[probe.id] = probe;
  }

  return {
    generatedAt: new Date().toISOString(),
    domain: HOMELAB_DOMAIN,
    tailscaleIp: TAILSCALE_IP,
    githubRepo: GITHUB_REPO,
    dockerAvailable: docker.dockerAvailable,
    dockerError: docker.dockerError,
    host: docker.host,
    containers: docker.containers,
    remoteNodes,
    probes,
    backups,
    githubRuns: github.runs,
    githubFetchedAt: github.fetchedAt,
    githubError: github.error,
  };
}

async function getStatus(force = false): Promise<HomelabStatusResponse> {
  const now = Date.now();
  if (!force && cachedStatus && now - cachedStatusAt < STATUS_CACHE_TTL_MS) {
    return cachedStatus;
  }
  if (!inflightStatus) {
    inflightStatus = collectStatus(force)
      .then((res) => {
        cachedStatus = res;
        cachedStatusAt = Date.now();
        return res;
      })
      .finally(() => {
        inflightStatus = null;
      });
  }
  return inflightStatus;
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(json);
}

async function serveStatic(reqPath: string, res: http.ServerResponse): Promise<void> {
  const normalized = reqPath === "/" ? "/index.html" : reqPath;
  const target = path.resolve(DIST_DIR, `.${normalized}`);

  let fileToServe = target;
  if (!target.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const exists = await fsp
    .stat(fileToServe)
    .then((s) => s.isFile())
    .catch(() => false);

  if (!exists) {
    fileToServe = path.join(DIST_DIR, "index.html");
  }

  try {
    const content = await fsp.readFile(fileToServe);
    const ext = path.extname(fileToServe);
    const mime = MIME_TYPES[ext] ?? "application/octet-stream";
    const isImmutable = fileToServe.includes(`${path.sep}assets${path.sep}`);
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": isImmutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

if (!IS_PRODUCTION) {
  if (DASH_AUTH_MODE === "basic" && !HASH_PATTERN.test(DASH_AUTH_HASH)) {
    console.warn(
      "WARN: DASH_AUTH_HASH is not set; running local non-production preview without authentication.",
    );
  } else if (DASH_AUTH_MODE !== "basic" && DASH_PROXY_SECRET.length < 32) {
    console.warn(
      "WARN: DASH_PROXY_SECRET is not set; running local non-production preview without forward_auth check.",
    );
  }
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (reqUrl.pathname === "/health") {
    sendJson(res, 200, { status: "ok", timestamp: new Date().toISOString() });
    return;
  }

  const authResult = verifyAuth(req);
  if (authResult === "unconfigured") {
    sendJson(res, 503, {
      error:
        DASH_AUTH_MODE === "basic"
          ? "Dashboard authentication is not configured. Set DASH_AUTH_HASH in .env."
          : "Dashboard proxy authentication is not configured. Set DASH_PROXY_SECRET in .env.",
    });
    return;
  }
  if (authResult === "unauthorized") {
    sendJson(
      res,
      401,
      { error: "Authentication required" },
      DASH_AUTH_MODE === "basic"
        ? { "WWW-Authenticate": 'Basic realm="Homelab Dashboard", charset="UTF-8"' }
        : {},
    );
    return;
  }

  if (reqUrl.pathname === "/api/status") {
    try {
      const force = reqUrl.searchParams.get("refresh") === "1";
      const status = await getStatus(force);
      sendJson(res, 200, status);
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : "Failed to collect status",
      });
    }
    return;
  }

  if (reqUrl.pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  await serveStatic(reqUrl.pathname, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`homelab-dashboard listening on http://0.0.0.0:${PORT}`);
});
