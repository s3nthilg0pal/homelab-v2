import fs from "node:fs";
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
} from "../src/types/status.js";

const PORT = Number(process.env.PORT || 3001);
const DOCKER_SOCKET = process.env.DOCKER_SOCKET || "/var/run/docker.sock";
const BACKUPS_DIR = process.env.BACKUPS_DIR || "/data/backups/daily";
const HOMELAB_DOMAIN = process.env.HOMELAB_DOMAIN || "home.senthil.nz";
const TAILSCALE_IP = process.env.TAILSCALE_IP || "100.97.187.56";
const GITHUB_REPO = process.env.GITHUB_REPO || "s3nthilg0pal/homelab-v2";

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

let cachedStatus: HomelabStatusResponse | null = null;
let cachedStatusAt = 0;
let inflightStatus: Promise<HomelabStatusResponse> | null = null;

let cachedGithubRuns: GitHubRunStatus[] = [];
let cachedGithubAt = 0;
let cachedGithubError: string | undefined;

function dockerGet<T>(socketPath: string, apiPath: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        path: apiPath,
        method: "GET",
        timeout: 3000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          if (!res.statusCode || res.statusCode >= 400) {
            reject(new Error(`Docker API ${res.statusCode}: ${body.slice(0, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(body) as T);
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("Docker socket request timed out"));
    });
    req.on("error", reject);
    req.end();
  });
}

function parseHealthFromStatus(statusText: string): ContainerHealth {
  const lower = statusText.toLowerCase();
  if (lower.includes("(unhealthy)")) return "unhealthy";
  if (lower.includes("(health: starting)")) return "starting";
  if (lower.includes("(healthy)")) return "healthy";
  return "none";
}

async function fetchDockerSnapshot(): Promise<{
  dockerAvailable: boolean;
  dockerError?: string;
  host: HostInfo | null;
  containers: ContainerStatus[];
}> {
  if (!fs.existsSync(DOCKER_SOCKET)) {
    return {
      dockerAvailable: false,
      dockerError: "Docker socket unavailable in this environment",
      host: null,
      containers: [],
    };
  }

  try {
    const [rawContainers, rawInfo] = await Promise.all([
      dockerGet<DockerRawContainer[]>(DOCKER_SOCKET, "/containers/json?all=1"),
      dockerGet<DockerRawInfo>(DOCKER_SOCKET, "/info"),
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
          watchtowerEnabled: c.Labels?.["com.centurylinklabs.watchtower.enable"] === "true",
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
      dockerError: err instanceof Error ? err.message : "Failed to query Docker socket",
      host: null,
      containers: [],
    };
  }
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
    const entries = await fsp.readdir(BACKUPS_DIR, { withFileTypes: true });
    const latestByDb = new Map<string, BackupFileStatus>();

    for (const entry of entries) {
      if (!entry.name.endsWith(".sql.gz")) continue;
      if (entry.name.endsWith("-latest.sql.gz")) continue;

      const fullPath = path.join(BACKUPS_DIR, entry.name);
      const stat = await fsp.stat(fullPath).catch(() => null);
      if (!stat || !stat.isFile()) continue;

      const match = entry.name.match(/^([a-zA-Z0-9_-]+)-\d{8}\.sql\.gz$/);
      const db = match?.[1] ?? entry.name.replace(/\.sql\.gz$/, "");

      const existing = latestByDb.get(db);
      if (!existing || stat.mtimeMs > new Date(existing.updatedAt).getTime()) {
        latestByDb.set(db, {
          db,
          filename: entry.name,
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString(),
        });
      }
    }

    return Array.from(latestByDb.values()).sort((a, b) => a.db.localeCompare(b.db));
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
  ];

  const [docker, probeResults, backups, github] = await Promise.all([
    fetchDockerSnapshot(),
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

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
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

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (reqUrl.pathname === "/health") {
    sendJson(res, 200, { status: "ok", timestamp: new Date().toISOString() });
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
