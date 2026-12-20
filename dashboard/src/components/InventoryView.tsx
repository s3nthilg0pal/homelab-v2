import { useState, type ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  ExternalLink,
  Server,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn, formatBytes, formatRelativeTime } from "@/lib/utils";
import type { ContainerStatus, HomelabStatusResponse, ProbeResult } from "@/types/status";

interface InventoryViewProps {
  status: HomelabStatusResponse | null;
  onJumpToHost?: (hostId: string) => void;
}

interface HostEntry {
  id: string;
  name: string;
  role: string;
  tailscaleIp: string;
  accentColor: string;
  online: boolean;
  statusText: string;
  metricBadge: string;
  specs: Array<{ label: string; value: string }>;
  containers?: ContainerStatus[];
  routes?: Array<{ name: string; detail: string; url?: string }>;
  probes: ProbeResult[];
}

function StatusIndicator({ ok }: { ok: boolean }) {
  return (
    <span
      className={cn(
        "inline-block h-2.5 w-2.5 shrink-0 rounded-full",
        ok
          ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
          : "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.75)]",
      )}
    />
  );
}

function ContainerTable({ containers }: { containers: ContainerStatus[] }) {
  if (containers.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">No container telemetry available.</p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-background/50">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="px-3 py-2 font-medium">Container</th>
            <th className="px-3 py-2 font-medium">Image</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Updates</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {containers.map((c) => (
            <tr key={c.id} className="hover:bg-accent/30">
              <td className="px-3 py-2 font-mono font-medium text-zinc-100">{c.name}</td>
              <td className="px-3 py-2 font-mono text-[11px] text-zinc-400">{c.image}</td>
              <td className="px-3 py-2">
                <Badge
                  variant={
                    c.health === "healthy" ||
                    (c.health === "none" && c.state === "running")
                      ? "success"
                      : c.state === "running"
                        ? "warning"
                        : "destructive"
                  }
                >
                  {c.status}
                </Badge>
              </td>
              <td className="px-3 py-2 text-zinc-300">
                {c.autoUpdateEnabled ? "WUD (5m)" : "GitOps / Pinned"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AccordionCard({
  expanded,
  onToggle,
  header,
  children,
}: {
  expanded: boolean;
  onToggle: () => void;
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="overflow-hidden border-zinc-800/90 bg-card/90">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-zinc-900/60 cursor-pointer"
      >
        <div className="min-w-0 flex-1">{header}</div>
        <div className="shrink-0 text-zinc-400">
          {expanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </div>
      </button>
      {expanded && (
        <CardContent className="border-t border-border/70 bg-background/40 pt-4">
          {children}
        </CardContent>
      )}
    </Card>
  );
}

export function InventoryView({ status, onJumpToHost }: InventoryViewProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const probesList = Object.values(status?.probes ?? {});
  const probesOk = probesList.filter((p) => p.ok).length;

  const homelabContainers = status?.containers ?? [];
  const homelabRunning = homelabContainers.filter(
    (c) => c.state === "running" && c.health !== "unhealthy",
  ).length;

  const remoteNodes = status?.remoteNodes ?? [];

  const homelabProbes = probesList.filter((p) =>
    ["gym-api", "senthilindex-api", "movie-grabber-api"].includes(p.id),
  );
  const homePcProbes = probesList.filter((p) => p.id.startsWith("home-pc-"));
  const piProbes = probesList.filter((p) => p.id === "public-gym-tunnel");

  const hostEntries: HostEntry[] = [
    {
      id: "host-homelab",
      name: "homelab",
      role: "Primary Bare-Metal Debian 13 · Compose Ingress",
      tailscaleIp: status?.tailscaleIp ?? "100.97.187.56",
      accentColor: "text-sky-400",
      online: Boolean(status?.dockerAvailable),
      statusText: status?.dockerAvailable ? "Online" : "Local Preview",
      metricBadge: status?.dockerAvailable
        ? `${homelabRunning}/${homelabContainers.length} running`
        : "No socket",
      specs: [
        {
          label: "Compute",
          value: status?.host ? `${status.host.cpus} vCPU` : "—",
        },
        {
          label: "Memory",
          value: status?.host ? formatBytes(status.host.memTotalBytes) : "—",
        },
        {
          label: "Docker",
          value: status?.host?.dockerVersion ?? "—",
        },
      ],
      containers: homelabContainers,
      probes: homelabProbes,
    },
    ...remoteNodes.map((node): HostEntry => {
      const running = node.containers.filter(
        (c) => c.state === "running" && c.health !== "unhealthy",
      ).length;
      const total = node.containers.length;
      return {
        id: node.id,
        name: node.name,
        role: "Bare-Metal Debian 13 · HP G2 Mini · Read-only Proxy",
        tailscaleIp: node.tailscaleIp,
        accentColor: "text-emerald-400",
        online: node.online,
        statusText: node.online ? "Online" : "Offline",
        metricBadge: node.online
          ? `${running}/${total} running · ${node.host ? `${node.host.cpus} vCPU` : "Docker"}`
          : "Unreachable",
        specs: [
          { label: "Compute", value: node.host ? `${node.host.cpus} vCPU` : "—" },
          {
            label: "Memory",
            value: node.host ? formatBytes(node.host.memTotalBytes) : "—",
          },
          { label: "Docker", value: node.host?.dockerVersion ?? "—" },
        ],
        containers: node.containers,
        probes: [],
      };
    }),
    {
      id: "host-home-pc",
      name: "home-pc",
      role: "Bazzite Linux · Podman Quadlets Media Host",
      tailscaleIp: "100.87.239.103",
      accentColor: "text-cyan-400",
      online: Boolean(status?.probes["home-pc-jellyfin"]?.ok),
      statusText: status?.probes["home-pc-jellyfin"]?.ok ? "Online" : "Offline",
      metricBadge: "2 stacks · 9 routes",
      specs: [
        { label: "LAN IP", value: "192.168.0.163" },
        { label: "Runtime", value: "Rootless Podman" },
        { label: "WUD Watch", value: "8 media Quadlets" },
      ],
      routes: [
        {
          name: "Direct HTTPS",
          detail: "jellyfin.home.senthil.nz, seerr.home.senthil.nz",
          url: "https://jellyfin.home.senthil.nz",
        },
        {
          name: "Authelia SSO Media",
          detail: "sonarr, radarr, prowlarr, bazarr, subgen, qbittorrent",
          url: "https://sonarr.home.senthil.nz",
        },
        {
          name: "Observability",
          detail: "prometheus.home.senthil.nz (Authelia SSO)",
          url: "https://prometheus.home.senthil.nz",
        },
      ],
      probes: homePcProbes,
    },
    {
      id: "host-pi",
      name: "pi",
      role: "Raspberry Pi · Cloudflare Zero Trust Tunnel Node",
      tailscaleIp: "100.102.178.41",
      accentColor: "text-violet-400",
      online: Boolean(status?.probes["public-gym-tunnel"]?.ok),
      statusText: status?.probes["public-gym-tunnel"]?.ok ? "Tunnel OK" : "Unknown",
      metricBadge: "pi-home · arm64",
      specs: [
        { label: "LAN IP", value: "192.168.0.44" },
        { label: "Daemon", value: "cloudflared 2026.10.5" },
        { label: "Tunnel", value: "pi-home -> Tailscale" },
      ],
      routes: [
        {
          name: "Public Gym API",
          detail: "gym-api.senthil.nz -> gym.home.senthil.nz",
          url: "https://gym-api.senthil.nz/health",
        },
        {
          name: "Other Public Routes",
          detail: "blinko, analytics, year-calendar, paper, fitness (.senthil.nz)",
        },
      ],
      probes: piProbes,
    },
  ];

  const totalHostsOnline = hostEntries.filter((h) => h.online).length;
  const totalContainers =
    homelabContainers.length +
    remoteNodes.reduce((acc, r) => acc + r.containers.length, 0);
  const totalContainersRunning =
    homelabRunning +
    remoteNodes.reduce(
      (acc, r) =>
        acc +
        r.containers.filter((c) => c.state === "running" && c.health !== "unhealthy")
          .length,
      0,
    );

  const backupsCount = status?.backups.length ?? 0;
  const latestRun = status?.githubRuns[0];
  const ciSummary = latestRun
    ? `Latest CI: ${latestRun.headSha} (${latestRun.conclusion ?? latestRun.status})`
    : "No CI runs loaded";

  return (
    <ScrollArea className="h-full w-full">
      <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        {/* Top KPI Bar */}
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="border-zinc-800/90 bg-card/90">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  Fleet Hosts Online
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
                  {totalHostsOnline} / {hostEntries.length}
                </div>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-400">
                <Server className="h-4 w-4" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-zinc-800/90 bg-card/90">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  Containers Running
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
                  {totalContainersRunning} / {totalContainers}
                </div>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                <Cpu className="h-4 w-4" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-zinc-800/90 bg-card/90">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  Live Probes OK
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
                  {probesOk} / {probesList.length}
                </div>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/15 text-violet-400">
                <Activity className="h-4 w-4" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Machines Accordion Section */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Machines ({hostEntries.length})
            </h2>
            <span className="text-[11px] text-muted-foreground">
              Click any machine to expand containers & probes
            </span>
          </div>

          <div className="space-y-2.5">
            {hostEntries.map((host) => {
              const expanded = expandedIds.has(host.id);
              return (
                <AccordionCard
                  key={host.id}
                  expanded={expanded}
                  onToggle={() => toggleExpand(host.id)}
                  header={
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <StatusIndicator ok={host.online} />
                        <Server className={cn("h-4 w-4 shrink-0", host.accentColor)} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-zinc-100">
                              {host.name}
                            </span>
                            <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                              {host.tailscaleIp}
                            </span>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">{host.role}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {host.metricBadge}
                        </Badge>
                        <Badge variant={host.online ? "success" : "warning"}>
                          {host.statusText}
                        </Badge>
                      </div>
                    </div>
                  }
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                        {host.specs.map((spec) => (
                          <div
                            key={spec.label}
                            className="rounded-lg border border-border bg-background/60 px-3 py-2 text-xs"
                          >
                            <div className="text-[10px] text-muted-foreground">
                              {spec.label}
                            </div>
                            <div className="mt-0.5 font-mono text-zinc-100">
                              {spec.value}
                            </div>
                          </div>
                        ))}
                      </div>

                      {onJumpToHost && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onJumpToHost(host.id)}
                          className="shrink-0 border border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
                        >
                          View in Flowgraph
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>

                    {host.containers && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Containers ({host.containers.length})
                        </div>
                        <ContainerTable containers={host.containers} />
                      </div>
                    )}

                    {host.routes && host.routes.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Hosted Routes & Stacks
                        </div>
                        <div className="space-y-1.5">
                          {host.routes.map((route) => (
                            <div
                              key={route.name}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-zinc-100">{route.name}</div>
                                <div className="truncate font-mono text-[11px] text-muted-foreground">
                                  {route.detail}
                                </div>
                              </div>
                              {route.url && (
                                <a
                                  href={route.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex shrink-0 items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200"
                                >
                                  Open
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {host.probes.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Live Health Probes
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {host.probes.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-zinc-100">{p.id}</div>
                                <div className="truncate font-mono text-[10px] text-muted-foreground">
                                  {p.url}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="font-mono text-[11px] text-zinc-400">
                                  {p.latencyMs}ms
                                </span>
                                <Badge variant={p.ok ? "success" : "destructive"}>
                                  {p.ok ? `HTTP ${p.statusCode}` : "Down"}
                                </Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </AccordionCard>
              );
            })}
          </div>
        </div>

        {/* Backups & Recent CI Accordion Section */}
        <AccordionCard
          expanded={expandedIds.has("backups-ci")}
          onToggle={() => toggleExpand("backups-ci")}
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <Database className="h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <div className="text-sm font-semibold text-zinc-100">
                    Backups & Recent CI
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {backupsCount} daily Postgres dumps · {ciSummary}
                  </p>
                </div>
              </div>
              <Badge variant={latestRun?.conclusion === "success" ? "success" : "outline"}>
                {backupsCount} backups
              </Badge>
            </div>
          }
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Latest Postgres Backups
              </div>
              {status?.backups.length ? (
                <div className="space-y-1.5">
                  {status.backups.map((b) => (
                    <div
                      key={b.filename}
                      className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-mono text-zinc-200">{b.filename}</span>
                      <span className="ml-2 shrink-0 font-mono text-[11px] text-zinc-400">
                        {formatBytes(b.sizeBytes)} · {formatRelativeTime(b.updatedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No backup files detected yet.</p>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Recent GitHub Actions Runs
              </div>
              {status?.githubRuns.length ? (
                <div className="space-y-1.5">
                  {status.githubRuns.slice(0, 5).map((run) => (
                    <a
                      key={run.id}
                      href={run.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs hover:border-zinc-600"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-zinc-200">
                        {run.conclusion === "success" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        )}
                        <span className="truncate">{run.commitMessage}</span>
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {status?.githubError ?? "No GitHub Actions runs loaded."}
                </p>
              )}
            </div>
          </div>
        </AccordionCard>
      </div>
    </ScrollArea>
  );
}
