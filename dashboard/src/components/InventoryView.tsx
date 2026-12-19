import { CheckCircle2, ExternalLink, Server, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatBytes, formatRelativeTime } from "@/lib/utils";
import type { HomelabStatusResponse } from "@/types/status";

interface InventoryViewProps {
  status: HomelabStatusResponse | null;
}

export function InventoryView({ status }: InventoryViewProps) {
  const probes = Object.values(status?.probes ?? {});
  const allContainers = [
    ...(status?.containers ?? []).map((c) => ({ ...c, hostName: "homelab" })),
    ...(status?.remoteNodes ?? []).flatMap((node) =>
      node.containers.map((c) => ({ ...c, hostName: node.name })),
    ),
  ];

  return (
    <ScrollArea className="h-full w-full">
      <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Server className="h-4 w-4 text-sky-400" />
                  homelab (Primary Debian 13 Host)
                </CardTitle>
                <Badge variant={status?.dockerAvailable ? "success" : "warning"}>
                  {status?.dockerAvailable ? "Online" : "Local Preview"}
                </Badge>
              </div>
              <CardDescription>
                Tailscale IP: {status?.tailscaleIp ?? "100.97.187.56"} · Domain:{" "}
                {status?.domain ?? "home.senthil.nz"}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-border bg-background/60 p-2.5">
                <div className="text-[10px] text-muted-foreground">Compute</div>
                <div className="mt-0.5 font-mono text-zinc-100">
                  {status?.host ? `${status.host.cpus} vCPU` : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-2.5">
                <div className="text-[10px] text-muted-foreground">Memory</div>
                <div className="mt-0.5 font-mono text-zinc-100">
                  {status?.host ? formatBytes(status.host.memTotalBytes) : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-2.5">
                <div className="text-[10px] text-muted-foreground">Docker</div>
                <div className="mt-0.5 font-mono text-zinc-100">
                  {status?.host?.dockerVersion || "—"}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Server className="h-4 w-4 text-violet-400" />
                  pi (Raspberry Pi Tunnel Node)
                </CardTitle>
                <Badge variant={status?.probes["public-gym-tunnel"]?.ok ? "success" : "warning"}>
                  {status?.probes["public-gym-tunnel"]?.ok ? "Tunnel Healthy" : "Unknown"}
                </Badge>
              </div>
              <CardDescription>
                Tailscale IP: 100.102.178.41 · LAN: 192.168.0.44 · Tunnel: pi-home
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5 text-xs text-muted-foreground">
              <div>
                Publicly exposes{" "}
                <span className="font-mono text-zinc-200">https://gym-api.senthil.nz</span> →{" "}
                <span className="font-mono text-zinc-200">https://gym.home.senthil.nz</span> over
                Tailscale.
              </div>
              <div>
                Also hosts <span className="font-mono text-zinc-300">blinko</span>,{" "}
                <span className="font-mono text-zinc-300">analytics</span>,{" "}
                <span className="font-mono text-zinc-300">year-calendar</span>,{" "}
                <span className="font-mono text-zinc-300">paper</span>, and{" "}
                <span className="font-mono text-zinc-300">fitness</span>.
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Server className="h-4 w-4 text-cyan-400" />
                  home-pc (Bazzite Linux Media Host)
                </CardTitle>
                <Badge variant={status?.probes["home-pc-jellyfin"]?.ok ? "success" : "warning"}>
                  {status?.probes["home-pc-jellyfin"]?.ok ? "Online" : "Unknown"}
                </Badge>
              </div>
              <CardDescription>
                Tailscale IP: 100.87.239.103 · LAN: 192.168.0.163 · Podman Quadlets
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5 text-xs text-muted-foreground">
              <div>
                Direct HTTPS:{" "}
                <span className="font-mono text-zinc-200">jellyfin</span>,{" "}
                <span className="font-mono text-zinc-200">seerr</span>{" "}
                <span className="font-mono text-zinc-400">(.home.senthil.nz)</span>.
              </div>
              <div>
                Authelia SSO:{" "}
                <span className="font-mono text-zinc-300">sonarr</span>,{" "}
                <span className="font-mono text-zinc-300">radarr</span>,{" "}
                <span className="font-mono text-zinc-300">prowlarr</span>,{" "}
                <span className="font-mono text-zinc-300">bazarr</span>,{" "}
                <span className="font-mono text-zinc-300">subgen</span>,{" "}
                <span className="font-mono text-zinc-300">qbittorrent</span>,{" "}
                <span className="font-mono text-zinc-300">prometheus</span>.
              </div>
            </CardContent>
          </Card>

          {(status?.remoteNodes ?? []).map((node) => (
            <Card key={node.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-emerald-400" />
                    {node.name} (Debian 13 Node)
                  </CardTitle>
                  <Badge variant={node.online ? "success" : "destructive"}>
                    {node.online ? "Online" : "Offline"}
                  </Badge>
                </div>
                <CardDescription>
                  Tailscale IP: {node.tailscaleIp} · Tag: tag:homelab · Read-only Proxy
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-border bg-background/60 p-2.5">
                  <div className="text-[10px] text-muted-foreground">Compute</div>
                  <div className="mt-0.5 font-mono text-zinc-100">
                    {node.host ? `${node.host.cpus} vCPU` : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background/60 p-2.5">
                  <div className="text-[10px] text-muted-foreground">Memory</div>
                  <div className="mt-0.5 font-mono text-zinc-100">
                    {node.host ? formatBytes(node.host.memTotalBytes) : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background/60 p-2.5">
                  <div className="text-[10px] text-muted-foreground">Docker</div>
                  <div className="mt-0.5 font-mono text-zinc-100">
                    {node.host?.dockerVersion || "—"}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Docker Containers Across Homelab Nodes</CardTitle>
            <CardDescription>
              Live state queried read-only via docker-socket-proxy
            </CardDescription>
          </CardHeader>
          <CardContent>
            {allContainers.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Host</th>
                      <th className="py-2 pr-3 font-medium">Container</th>
                      <th className="py-2 pr-3 font-medium">Image</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 pr-3 font-medium">Updates</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {allContainers.map((c) => (
                      <tr key={`${c.hostName}-${c.id}`} className="hover:bg-accent/30">
                        <td className="py-2 pr-3 font-mono text-zinc-400">{c.hostName}</td>
                        <td className="py-2 pr-3 font-mono font-medium text-zinc-100">{c.name}</td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-zinc-400">{c.image}</td>
                        <td className="py-2 pr-3">
                          <Badge
                            variant={
                              c.health === "healthy" || (c.health === "none" && c.state === "running")
                                ? "success"
                                : c.state === "running"
                                  ? "warning"
                                  : "destructive"
                            }
                          >
                            {c.status}
                          </Badge>
                        </td>
                        <td className="py-2 pr-3 text-zinc-300">
                          {c.autoUpdateEnabled ? "WUD (5m)" : "GitOps / Pinned"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {status?.dockerError ?? "No container telemetry available."}
              </p>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Live Health Probes</CardTitle>
              <CardDescription>Internal service & public tunnel checks</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {probes.map((p) => (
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
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-zinc-400">{p.latencyMs}ms</span>
                    <Badge variant={p.ok ? "success" : "destructive"}>
                      {p.ok ? `HTTP ${p.statusCode}` : "Down"}
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Daily Postgres Backups & Recent CI</CardTitle>
              <CardDescription>Latest pg-backup dumps & GitHub Actions runs</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                {status?.backups.length ? (
                  status.backups.map((b) => (
                    <div
                      key={b.filename}
                      className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-3 py-1.5 text-xs"
                    >
                      <span className="font-mono text-zinc-200">{b.filename}</span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {formatBytes(b.sizeBytes)} · {formatRelativeTime(b.updatedAt)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">No backup files detected yet.</p>
                )}
              </div>

              <div className="space-y-1.5">
                {status?.githubRuns.slice(0, 3).map((run) => (
                  <a
                    key={run.id}
                    href={run.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-3 py-1.5 text-xs hover:border-zinc-600"
                  >
                    <span className="flex items-center gap-2 truncate text-zinc-200">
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
            </CardContent>
          </Card>
        </div>
      </div>
    </ScrollArea>
  );
}
