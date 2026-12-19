import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type NodeMouseHandler,
} from "@xyflow/react";
import {
  Activity,
  GitCommitHorizontal,
  LayoutGrid,
  Maximize2,
  Network,
  RefreshCw,
  RotateCcw,
  Server,
} from "lucide-react";
import {
  ExternalNode,
  HostGroupNode,
  ServiceNode,
  type EnrichedNodeData,
  type LiveHealthTone,
  type RuntimeNodeMeta,
} from "@/components/FlowNodes";
import { InspectorDrawer } from "@/components/InspectorDrawer";
import { InventoryView } from "@/components/InventoryView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FLOW_SCENARIOS,
  INITIAL_EDGES,
  INITIAL_NODES,
  type FlowScenarioId,
  type HomelabEdge,
  type HomelabNode,
} from "@/data/topology";
import { cn, formatRelativeTime } from "@/lib/utils";
import type { HomelabStatusResponse } from "@/types/status";

const NODE_TYPES = {
  hostGroup: HostGroupNode,
  serviceNode: ServiceNode,
  externalNode: ExternalNode,
};

function computeRuntimeMeta(
  node: HomelabNode,
  status: HomelabStatusResponse | null,
  activeFlow: FlowScenarioId,
): RuntimeNodeMeta {
  const dimmed = activeFlow !== "all" && !node.data.flows.includes(activeFlow);

  if (!status) {
    return {
      tone: "neutral",
      statusLabel: "Loading...",
      dimmed,
    };
  }

  const container = node.data.containerName
    ? status.containers.find((c) => c.name === node.data.containerName)
    : undefined;
  const probe = node.data.probeId ? status.probes[node.data.probeId] : undefined;
  const latestRun = status.githubRuns[0];

  if (node.id === "host-homelab") {
    if (!status.dockerAvailable) {
      return {
        tone: "warning",
        statusLabel: "Docker socket offline",
        dimmed,
      };
    }
    const running = status.host?.containersRunning ?? status.containers.length;
    const total = status.host?.containersTotal ?? status.containers.length;
    return {
      tone: running === total && total > 0 ? "healthy" : "warning",
      statusLabel: `${running}/${total} containers running`,
      dimmed,
    };
  }

  if (node.id === "host-pi") {
    const tunnelProbe = status.probes["public-gym-tunnel"];
    return {
      tone: tunnelProbe?.ok ? "healthy" : "warning",
      statusLabel: tunnelProbe?.ok ? "pi-home online" : "Checking tunnel",
      dimmed,
    };
  }

  if (node.id === "host-home-pc") {
    const jellyfinProbe = status.probes["home-pc-jellyfin"];
    return {
      tone: jellyfinProbe?.ok ? "healthy" : "error",
      statusLabel: jellyfinProbe?.ok ? "Online" : "Offline",
      dimmed,
    };
  }

  const remoteNode = status.remoteNodes?.find((r) => r.id === node.id);
  if (remoteNode) {
    if (!remoteNode.online) {
      return {
        tone: "error",
        statusLabel: "Offline",
        dimmed,
      };
    }
    const running = remoteNode.host?.containersRunning ?? remoteNode.containers.length;
    const total = remoteNode.host?.containersTotal ?? remoteNode.containers.length;
    return {
      tone: running === total && total > 0 ? "healthy" : "warning",
      statusLabel: `${running}/${total} containers running`,
      dimmed,
    };
  }

  if (node.id === "homelab-2-docker" || node.id === "homelab-3-docker") {
    const parentNode = status.remoteNodes?.find((r) => r.id === node.parentId);
    if (!parentNode?.online || !parentNode.host) {
      return {
        tone: "error",
        statusLabel: "Unreachable",
        dimmed,
      };
    }
    return {
      tone: "healthy",
      statusLabel: `Docker ${parentNode.host.dockerVersion}`,
      secondaryLabel: `${parentNode.host.cpus} vCPU · ${Math.round(parentNode.host.memTotalBytes / 1024 ** 3)} GB`,
      dimmed,
    };
  }

  if (node.id === "github-actions") {
    if (!latestRun) {
      return {
        tone: "neutral",
        statusLabel: "GitHub Actions",
        dimmed,
      };
    }
    const tone: LiveHealthTone =
      latestRun.conclusion === "success"
        ? "healthy"
        : latestRun.conclusion === "failure"
          ? "error"
          : "warning";
    return {
      tone,
      statusLabel: latestRun.conclusion ? `CI ${latestRun.conclusion}` : latestRun.status,
      secondaryLabel: latestRun.headSha,
      latestRun,
      dimmed,
    };
  }

  if (container) {
    const isRunning = container.state === "running";
    let tone: LiveHealthTone = "neutral";
    if (!isRunning || container.health === "unhealthy") tone = "error";
    else if (container.health === "starting") tone = "warning";
    else if (container.health === "healthy" || container.health === "none") tone = "healthy";

    if (probe && !probe.ok) {
      tone = "error";
    }

    const label =
      container.health !== "none"
        ? container.health
        : isRunning
          ? "running"
          : container.state;

    let secondaryLabel: string | undefined;
    if (probe) {
      secondaryLabel = probe.ok ? `${probe.latencyMs}ms` : "unreachable";
    } else if (node.id === "pg-backup" && status.backups.length > 0) {
      secondaryLabel = `${status.backups.length} DBs backed up`;
    } else if (container.autoUpdateEnabled) {
      secondaryLabel = "auto-update";
    }

    return {
      tone,
      statusLabel: label,
      secondaryLabel,
      container,
      probe,
      dimmed,
    };
  }

  if (probe) {
    return {
      tone: probe.ok ? "healthy" : "error",
      statusLabel: probe.ok ? `HTTP ${probe.statusCode}` : "Unreachable",
      secondaryLabel: probe.ok ? `${probe.latencyMs}ms` : undefined,
      probe,
      dimmed,
    };
  }

  if (node.id === "tailscale-mesh") {
    return {
      tone: "healthy",
      statusLabel: `homelab: ${status.tailscaleIp}`,
      secondaryLabel: "MagicDNS",
      dimmed,
    };
  }

  if (node.id === "cloudflare-dns") {
    return {
      tone: "healthy",
      statusLabel: `*.${status.domain}`,
      secondaryLabel: "DNS-01 + Edge",
      dimmed,
    };
  }

  return {
    tone: "neutral",
    statusLabel: node.data.tags[0] ?? "Configured",
    dimmed,
  };
}

function FlowCanvas() {
  const [status, setStatus] = useState<HomelabStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFlow, setActiveFlow] = useState<FlowScenarioId>("all");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("flowgraph");

  const [nodes, setNodes, onNodesChange] = useNodesState<HomelabNode>(INITIAL_NODES);
  const [edges, setEdges, onEdgesChange] = useEdgesState<HomelabEdge>(INITIAL_EDGES);
  const { fitView, setCenter } = useReactFlow();

  const fetchStatus = useCallback(async (force = false) => {
    try {
      if (force) setRefreshing(true);
      const res = await fetch(force ? "/api/status?refresh=1" : "/api/status");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as HomelabStatusResponse;
      setStatus(payload);
    } catch {
      // Retain prior snapshot if transient error occurs
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus(false);
    const timer = window.setInterval(() => {
      void fetchStatus(false);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [fetchStatus]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedNodeId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    setNodes((prev) =>
      prev.map((node) => ({
        ...node,
        data: {
          ...node.data,
          runtime: computeRuntimeMeta(node, status, activeFlow),
        } as EnrichedNodeData,
      })),
    );
  }, [status, activeFlow, setNodes]);

  useEffect(() => {
    setEdges((prev) =>
      prev.map((edge) => {
        const edgeFlows = edge.data?.flows ?? ["all"];
        const color = edge.data?.color ?? "#38bdf8";
        const isSecondary = Boolean(edge.data?.secondary);
        const labelText = edge.data?.labelText;

        const isFlowFocused = activeFlow !== "all";
        const matchesFlow = edgeFlows.includes(activeFlow);
        const isNodeFocused = selectedNodeId !== null;
        const connectedToSelected =
          isNodeFocused && (edge.source === selectedNodeId || edge.target === selectedNodeId);

        let showLabel = false;
        let animated = false;
        let opacity = isSecondary ? 0.28 : 0.58;
        let strokeWidth = isSecondary ? 1.25 : 1.6;
        let stroke = color;
        let strokeDasharray: string | undefined = isSecondary ? "4 4" : undefined;

        if (isFlowFocused) {
          if (matchesFlow) {
            showLabel = Boolean(labelText);
            animated = true;
            opacity = 1;
            strokeWidth = 2.4;
            strokeDasharray = undefined;
          } else {
            opacity = 0.1;
            strokeWidth = 1.2;
            stroke = "#27272a";
          }
        } else if (isNodeFocused) {
          if (connectedToSelected) {
            showLabel = Boolean(labelText);
            animated = true;
            opacity = 1;
            strokeWidth = 2.4;
            strokeDasharray = undefined;
          } else {
            opacity = 0.14;
            strokeWidth = 1.2;
          }
        }

        return {
          ...edge,
          label: showLabel ? labelText : undefined,
          animated,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: opacity < 0.2 ? "#3f3f46" : color,
            width: 15,
            height: 15,
          },
          style: {
            stroke,
            strokeWidth,
            strokeDasharray,
            opacity,
          },
          labelStyle: {
            fill: "#e4e4e7",
          },
        };
      }),
    );
  }, [activeFlow, selectedNodeId, setEdges]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const handleNodeClick: NodeMouseHandler<HomelabNode> = useCallback((_evt, node) => {
    setSelectedNodeId(node.id);
  }, []);

  const handleSelectNodeFromDrawer = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) return;

      let absX = target.position.x;
      let absY = target.position.y;
      if (target.parentId) {
        const parent = nodes.find((p) => p.id === target.parentId);
        if (parent) {
          absX += parent.position.x;
          absY += parent.position.y;
        }
      }
      void setCenter(absX + 110, absY + 40, { zoom: 1.0, duration: 350 });
    },
    [nodes, setCenter],
  );

  const handleResetLayout = useCallback(() => {
    setNodes(
      INITIAL_NODES.map((node) => ({
        ...node,
        data: {
          ...node.data,
          runtime: computeRuntimeMeta(node, status, activeFlow),
        } as EnrichedNodeData,
      })),
    );
    window.setTimeout(() => {
      void fitView({ padding: 0.08, duration: 300 });
    }, 30);
  }, [setNodes, status, activeFlow, fitView]);

  const healthyCount = useMemo(() => {
    if (!status) return 0;
    return status.containers.filter(
      (c) => c.state === "running" && c.health !== "unhealthy",
    ).length;
  }, [status]);

  const latestRun = status?.githubRuns[0];
  const publicTunnelOk = status?.probes["public-gym-tunnel"]?.ok;
  const currentScenario = FLOW_SCENARIOS.find((f) => f.id === activeFlow);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/80 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-300">
            <Network className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                Homelab Topology
              </h1>
              <Badge variant="outline" className="font-mono text-[10px]">
                {status?.domain ?? "home.senthil.nz"}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {loading
                ? "Connecting to live telemetry..."
                : `Updated ${formatRelativeTime(status?.generatedAt)} · ${currentScenario?.description}`}
            </p>
          </div>
        </div>

        {/* Live Telemetry Chips & View Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status?.dockerAvailable ? "success" : "warning"}>
            <Server className="h-3 w-3" />
            {status?.dockerAvailable
              ? `${healthyCount}/${status.containers.length} healthy`
              : "Local preview"}
          </Badge>

          {latestRun && (
            <Badge variant={latestRun.conclusion === "success" ? "success" : "warning"}>
              <GitCommitHorizontal className="h-3 w-3" />
              CI {latestRun.headSha} ({latestRun.conclusion ?? latestRun.status})
            </Badge>
          )}

          {status?.probes["public-gym-tunnel"] && (
            <Badge variant={publicTunnelOk ? "success" : "destructive"}>
              <Activity className="h-3 w-3" />
              {publicTunnelOk ? "Tunnel OK" : "Tunnel Down"}
            </Badge>
          )}

          <Tabs value={activeTab} onValueChange={setActiveTab} className="ml-1">
            <TabsList>
              <TabsTrigger value="flowgraph">
                <Network className="h-3.5 w-3.5" />
                Flowgraph
              </TabsTrigger>
              <TabsTrigger value="inventory">
                <LayoutGrid className="h-3.5 w-3.5" />
                Inventory
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => void fetchStatus(true)}
            disabled={refreshing}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </header>

      {/* Flow Scenario Filter Bar (visible on Flowgraph tab) */}
      {activeTab === "flowgraph" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/90 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-muted-foreground">Flow:</span>
            {FLOW_SCENARIOS.map((scenario) => {
              const active = activeFlow === scenario.id;
              return (
                <button
                  key={scenario.id}
                  type="button"
                  onClick={() => setActiveFlow(scenario.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all cursor-pointer",
                    active
                      ? scenario.accentClass
                      : "border-border bg-secondary/40 text-muted-foreground hover:border-zinc-600 hover:text-zinc-200",
                  )}
                >
                  {scenario.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fitView({ padding: 0.08, duration: 300 })}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Fit
            </Button>
            <Button variant="outline" size="sm" onClick={handleResetLayout}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="relative flex-1 min-h-0">
        <TabsContent value="flowgraph" className="relative h-full w-full">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={handleNodeClick}
            onPaneClick={() => setSelectedNodeId(null)}
            fitView
            fitViewOptions={{ padding: 0.08 }}
            minZoom={0.35}
            maxZoom={1.75}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#27272a" />
            <Controls showInteractive={false} />
            <MiniMap
              pannable
              zoomable
              nodeColor={(n) => {
                const rt = (n.data as EnrichedNodeData).runtime;
                if (rt?.tone === "healthy") return "#34d399";
                if (rt?.tone === "error") return "#f43f5e";
                if (rt?.tone === "warning") return "#fbbf24";
                return "#52525b";
              }}
              maskColor="rgba(9, 9, 11, 0.72)"
            />
          </ReactFlow>

          <InspectorDrawer
            node={selectedNode}
            allNodes={nodes}
            allEdges={edges}
            status={status}
            onClose={() => setSelectedNodeId(null)}
            onSelectNode={handleSelectNodeFromDrawer}
          />
        </TabsContent>

        <TabsContent value="inventory" className="h-full w-full">
          <InventoryView status={status} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function App() {
  return (
    <ReactFlowProvider>
      <FlowCanvas />
    </ReactFlowProvider>
  );
}

export default App;
