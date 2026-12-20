import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  Container,
  ExternalLink,
  HardDrive,
  Network,
  X,
  XCircle,
} from "lucide-react";
import type { EnrichedNodeData } from "@/components/FlowNodes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import type { HomelabEdge, HomelabNode } from "@/data/topology";
import { formatBytes, formatRelativeTime } from "@/lib/utils";
import type { HomelabStatusResponse } from "@/types/status";

interface InspectorDrawerProps {
  node: HomelabNode | null;
  allNodes: HomelabNode[];
  allEdges: HomelabEdge[];
  status: HomelabStatusResponse | null;
  focusedHostId?: string | null;
  onClose: () => void;
  onSelectNode: (nodeId: string) => void;
  onDrillIntoHost?: (hostId: string) => void;
}

export function InspectorDrawer({
  node,
  allNodes,
  allEdges,
  status,
  focusedHostId,
  onClose,
  onSelectNode,
  onDrillIntoHost,
}: InspectorDrawerProps) {
  if (!node) return null;

  const data = node.data as EnrichedNodeData;
  const runtime = data.runtime;
  const container = runtime?.container;
  const probe = runtime?.probe;

  const nodeTitleMap = new Map(allNodes.map((n) => [n.id, n.data.title]));
  const incoming = allEdges.filter((e) => e.target === node.id);
  const outgoing = allEdges.filter((e) => e.source === node.id);

  const toneBadgeVariant =
    runtime?.tone === "healthy"
      ? "success"
      : runtime?.tone === "warning"
        ? "warning"
        : runtime?.tone === "error"
          ? "destructive"
          : "secondary";

  const showBackups = node.id === "postgres" || node.id === "pg-backup";
  const showGithubRuns = node.id === "github-actions" || node.id === "github-repos";
  const matchedRemoteNode =
    status?.remoteNodes?.find(
      (r) =>
        r.id === node.id ||
        (node.id === "homelab-2-docker" && r.id === "host-homelab-2") ||
        (node.id === "homelab-3-docker" && r.id === "host-homelab-3"),
    ) ?? null;
  const inspectedHost =
    node.id === "host-homelab" ? status?.host ?? null : matchedRemoteNode?.host ?? null;
  const remoteContainers = matchedRemoteNode?.containers ?? [];

  return (
    <aside className="absolute right-3 top-3 bottom-3 z-20 flex w-[360px] max-w-[calc(100vw-24px)] flex-col rounded-xl border border-border bg-card/95 shadow-2xl backdrop-blur-md">
      <div className="flex items-start justify-between gap-2 border-b border-border p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-foreground">{data.title}</h2>
            {runtime && <Badge variant={toneBadgeVariant}>{runtime.statusLabel}</Badge>}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{data.subtitle}</p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close inspector">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <ScrollArea className="flex-1 p-4">
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-zinc-300">{data.description}</p>

          <div className="flex flex-wrap gap-1.5">
            {data.tags.map((tag) => (
              <Badge key={tag} variant="outline" className="text-[11px]">
                {tag}
              </Badge>
            ))}
          </div>

          {data.kind === "host" && onDrillIntoHost && focusedHostId !== node.id && (
            <Button
              variant="secondary"
              size="sm"
              className="w-full justify-between border border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
              onClick={() => onDrillIntoHost(node.id)}
            >
              <span>Drill into {data.title}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}

          {inspectedHost && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <HardDrive className="h-3.5 w-3.5 text-sky-400" />
                  <span>Host Telemetry</span>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-background/60 p-2.5 text-xs">
                  <div>
                    <div className="text-[10px] text-muted-foreground">CPUs / RAM</div>
                    <div className="font-mono text-zinc-200">
                      {inspectedHost.cpus} vCPU · {formatBytes(inspectedHost.memTotalBytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Docker Engine</div>
                    <div className="font-mono text-zinc-200">{inspectedHost.dockerVersion}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[10px] text-muted-foreground">Containers</div>
                    <div className="font-mono text-zinc-200">
                      {inspectedHost.containersRunning} / {inspectedHost.containersTotal} running
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {remoteContainers.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Container className="h-3.5 w-3.5 text-sky-400" />
                  <span>Running Containers ({remoteContainers.length})</span>
                </div>
                <div className="space-y-1.5">
                  {remoteContainers.map((rc) => (
                    <div
                      key={rc.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono font-medium text-zinc-200">{rc.name}</div>
                        <div className="truncate font-mono text-[10px] text-muted-foreground">
                          {rc.image}
                        </div>
                      </div>
                      <Badge variant={rc.state === "running" ? "success" : "warning"}>
                        {rc.state}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {container && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Container className="h-3.5 w-3.5 text-sky-400" />
                  <span>Live Container</span>
                </div>
                <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-2.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">State</span>
                    <span className="font-mono text-zinc-200">{container.status}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Image</span>
                    <span className="truncate font-mono text-[11px] text-zinc-200" title={container.image}>
                      {container.image}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Auto-Update (WUD)</span>
                    <span className="font-mono text-zinc-200">
                      {container.autoUpdateEnabled ? "opt-in enabled" : "manual / CI"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Networks</span>
                    <span className="font-mono text-zinc-200">
                      {container.networks.join(", ") || "—"}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {probe && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Activity className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Live Health Probe</span>
                </div>
                <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-2.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Endpoint</span>
                    <span className="truncate font-mono text-[11px] text-zinc-200">{probe.url}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">HTTP Status</span>
                    <span className="font-mono text-zinc-200">
                      {probe.statusCode ?? "unreachable"} ({probe.latencyMs}ms)
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Checked</span>
                    <span className="font-mono text-zinc-200">
                      {formatRelativeTime(probe.checkedAt)}
                    </span>
                  </div>
                  {probe.error && <p className="text-[11px] text-rose-400">{probe.error}</p>}
                </div>
              </div>
            </>
          )}

          {showBackups && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Clock className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Latest Daily Backups</span>
                </div>
                {status?.backups.length ? (
                  <div className="space-y-1.5">
                    {status.backups.map((b) => (
                      <div
                        key={b.filename}
                        className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-medium text-zinc-200">{b.db}</div>
                          <div className="truncate text-[10px] text-muted-foreground">
                            {b.filename}
                          </div>
                        </div>
                        <div className="text-right font-mono text-[11px] text-zinc-300">
                          <div>{formatBytes(b.sizeBytes)}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {formatRelativeTime(b.updatedAt)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No backup files detected yet (check `/srv/homelab/data/backups/daily`).
                  </p>
                )}
              </div>
            </>
          )}

          {showGithubRuns && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-zinc-200">
                  <span>Recent GitHub Actions Runs</span>
                  <span className="text-[10px] font-normal text-muted-foreground">
                    {status?.githubRepo}
                  </span>
                </div>
                {status?.githubRuns.length ? (
                  <div className="space-y-1.5">
                    {status.githubRuns.map((run) => {
                      const ok = run.conclusion === "success";
                      const fail = run.conclusion === "failure";
                      return (
                        <a
                          key={run.id}
                          href={run.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-start justify-between gap-2 rounded-lg border border-border bg-background/60 p-2 text-xs transition-colors hover:border-zinc-600"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            {ok ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            ) : fail ? (
                              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                            ) : (
                              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-medium text-zinc-200">
                                {run.commitMessage}
                              </div>
                              <div className="font-mono text-[10px] text-muted-foreground">
                                {run.headSha} · {run.event} · {formatRelativeTime(run.updatedAt)}
                              </div>
                            </div>
                          </div>
                          <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
                        </a>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {status?.githubError ?? "No GitHub Actions runs loaded."}
                  </p>
                )}
              </div>
            </>
          )}

          {data.links && data.links.length > 0 && (
            <>
              <Separator />
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-zinc-200">Links</div>
                <div className="flex flex-col gap-1.5">
                  {data.links.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-2.5 py-1.5 text-xs text-sky-300 transition-colors hover:border-sky-500/40"
                    >
                      <span className="truncate">{link.label}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            </>
          )}

          {(incoming.length > 0 || outgoing.length > 0) && (
            <>
              <Separator />
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Network className="h-3.5 w-3.5 text-sky-400" />
                  <span>Connected Flows</span>
                </div>

                {incoming.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Upstream
                    </div>
                    {incoming.map((edge) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => onSelectNode(edge.source)}
                        className="flex w-full items-center justify-between rounded-md border border-border bg-background/60 px-2 py-1 text-left text-xs hover:border-zinc-600 cursor-pointer"
                      >
                        <span className="truncate text-zinc-200">
                          {nodeTitleMap.get(edge.source) ?? edge.source}
                        </span>
                        <span className="ml-2 shrink-0 text-[10px] text-muted-foreground">
                          {edge.data?.labelText ?? (typeof edge.label === "string" ? edge.label : "connects")}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {outgoing.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Downstream
                    </div>
                    {outgoing.map((edge) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => onSelectNode(edge.target)}
                        className="flex w-full items-center justify-between rounded-md border border-border bg-background/60 px-2 py-1 text-left text-xs hover:border-zinc-600 cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5 truncate text-zinc-200">
                          <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                          {nodeTitleMap.get(edge.target) ?? edge.target}
                        </span>
                        <span className="ml-2 shrink-0 text-[10px] text-muted-foreground">
                          {edge.data?.labelText ?? (typeof edge.label === "string" ? edge.label : "routes")}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
