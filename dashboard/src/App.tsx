import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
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
  ArrowLeft,
  ChevronRight,
  GitCommitHorizontal,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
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
} from "@/components/FlowNodes";
import { InspectorDrawer } from "@/components/InspectorDrawer";
import { InventoryView } from "@/components/InventoryView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  FLOW_SCENARIOS,
  INITIAL_NODES,
  type FlowScenarioId,
  type HomelabEdge,
  type HomelabNode,
} from "@/data/topology";
import {
  buildTopologyView,
  getFlowScenarioDescription,
  type ViewMode,
} from "@/lib/topologyView";
import { cn, formatRelativeTime } from "@/lib/utils";
import type { HomelabStatusResponse } from "@/types/status";

const NODE_TYPES = {
  hostGroup: HostGroupNode,
  serviceNode: ServiceNode,
  externalNode: ExternalNode,
};

function FlowCanvas() {
  const [status, setStatus] = useState<HomelabStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFlow, setActiveFlow] = useState<FlowScenarioId>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("overview");
  const [focusedHostId, setFocusedHostId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("flowgraph");

  const [nodes, setNodes, onNodesChange] = useNodesState<HomelabNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<HomelabEdge>([]);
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

  const handleDrillDown = useCallback((hostId: string) => {
    setFocusedHostId(hostId);
    setViewMode("host");
    setSelectedNodeId(null);
  }, []);

  const handleBackToOverview = useCallback(() => {
    setFocusedHostId(null);
    setViewMode("overview");
    setSelectedNodeId(null);
    setActiveFlow((prev) => (prev === "backup" ? "all" : prev));
  }, []);

  const handleInspectHost = useCallback((hostId: string) => {
    setSelectedNodeId(hostId);
  }, []);

  const handleSelectFlow = useCallback(
    (flowId: FlowScenarioId) => {
      setActiveFlow(flowId);
      if (flowId === "backup" && viewMode === "overview") {
        setFocusedHostId("host-homelab");
        setViewMode("host");
        setSelectedNodeId(null);
      }
    },
    [viewMode],
  );

  const handleToggleFullView = useCallback(() => {
    setSelectedNodeId(null);
    if (viewMode === "full") {
      setFocusedHostId(null);
      setViewMode("overview");
      setActiveFlow((prev) => (prev === "backup" ? "all" : prev));
    } else {
      setFocusedHostId(null);
      setViewMode("full");
    }
  }, [viewMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selectedNodeId !== null) {
        setSelectedNodeId(null);
      } else if (viewMode === "host" && focusedHostId !== null) {
        handleBackToOverview();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNodeId, viewMode, focusedHostId, handleBackToOverview]);

  const topologyView = useMemo(
    () =>
      buildTopologyView({
        viewMode,
        focusedHostId,
        activeFlow,
        selectedNodeId,
        status,
        onDrillDown: handleDrillDown,
        onCollapse: handleBackToOverview,
        onInspectHost: handleInspectHost,
      }),
    [
      viewMode,
      focusedHostId,
      activeFlow,
      selectedNodeId,
      status,
      handleDrillDown,
      handleBackToOverview,
      handleInspectHost,
    ],
  );

  useEffect(() => {
    setNodes(topologyView.nodes);
    setEdges(topologyView.edges);
  }, [topologyView, setNodes, setEdges]);

  useEffect(() => {
    if (activeTab !== "flowgraph") return;
    const padding = viewMode === "overview" ? 0.16 : 0.08;
    const timer = window.setTimeout(() => {
      void fitView({ padding, duration: 300 });
    }, 35);
    return () => window.clearTimeout(timer);
  }, [viewMode, focusedHostId, activeFlow, activeTab, fitView]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const handleNodeClick: NodeMouseHandler<HomelabNode> = useCallback(
    (_evt, node) => {
      const runtime = (node.data as EnrichedNodeData).runtime;
      if (node.type === "hostGroup" && runtime?.isCollapsed) {
        handleDrillDown(node.id);
        return;
      }
      setSelectedNodeId(node.id);
    },
    [handleDrillDown],
  );

  const handleSelectNodeFromDrawer = useCallback(
    (nodeId: string) => {
      const visibleTarget = nodes.find((n) => n.id === nodeId);
      if (visibleTarget) {
        setSelectedNodeId(nodeId);
        let absX = visibleTarget.position.x;
        let absY = visibleTarget.position.y;
        if (visibleTarget.parentId) {
          const parent = nodes.find((p) => p.id === visibleTarget.parentId);
          if (parent) {
            absX += parent.position.x;
            absY += parent.position.y;
          }
        }
        void setCenter(absX + 110, absY + 40, { zoom: 1.0, duration: 350 });
        return;
      }

      const staticTarget = INITIAL_NODES.find((n) => n.id === nodeId);
      const targetHostId =
        staticTarget?.type === "hostGroup"
          ? staticTarget.id
          : staticTarget?.parentId ?? null;

      if (targetHostId) {
        setFocusedHostId(targetHostId);
        setViewMode("host");
        setSelectedNodeId(nodeId);
      }
    },
    [nodes, setCenter],
  );

  const handleResetLayout = useCallback(() => {
    setSelectedNodeId(null);
    setActiveFlow("all");
    setFocusedHostId(null);
    setViewMode("overview");
    window.setTimeout(() => {
      void fitView({ padding: 0.16, duration: 300 });
    }, 35);
  }, [fitView]);

  const fleetSummary = useMemo(() => {
    if (!status) {
      return {
        onlineHosts: 0,
        totalHosts: 5,
        runningContainers: 0,
        totalContainers: 0,
      };
    }

    const remoteNodes = status.remoteNodes ?? [];
    const homelabOnline = status.dockerAvailable ? 1 : 0;
    const piOnline = status.probes["public-gym-tunnel"]?.ok ? 1 : 0;
    const homePcOnline = status.probes["home-pc-jellyfin"]?.ok ? 1 : 0;
    const remoteOnline = remoteNodes.filter((r) => r.online).length;

    const localRunning = status.containers.filter(
      (c) => c.state === "running" && c.health !== "unhealthy",
    ).length;
    const localTotal = status.containers.length;

    const remoteRunning = remoteNodes.reduce(
      (acc, node) =>
        acc +
        node.containers.filter(
          (c) => c.state === "running" && c.health !== "unhealthy",
        ).length,
      0,
    );
    const remoteTotal = remoteNodes.reduce((acc, node) => acc + node.containers.length, 0);

    return {
      onlineHosts: homelabOnline + piOnline + homePcOnline + remoteOnline,
      totalHosts: 3 + remoteNodes.length,
      runningContainers: localRunning + remoteRunning,
      totalContainers: localTotal + remoteTotal,
    };
  }, [status]);

  const focusedHostNode = useMemo(
    () =>
      focusedHostId
        ? INITIAL_NODES.find((n) => n.id === focusedHostId) ?? null
        : null,
    [focusedHostId],
  );

  const latestRun = status?.githubRuns[0];
  const publicTunnelOk = status?.probes["public-gym-tunnel"]?.ok;
  const currentScenarioDescription = getFlowScenarioDescription(activeFlow);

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
                : `Updated ${formatRelativeTime(status?.generatedAt)} · ${currentScenarioDescription}`}
            </p>
          </div>
        </div>

        {/* Live Telemetry Chips & View Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status?.dockerAvailable ? "success" : "warning"}>
            <Server className="h-3 w-3" />
            {status?.dockerAvailable
              ? `${fleetSummary.onlineHosts}/${fleetSummary.totalHosts} hosts · ${fleetSummary.runningContainers}/${fleetSummary.totalContainers} containers`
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

      {/* Flow Scenario Filter & Drill-Down Bar (visible on Flowgraph tab) */}
      {activeTab === "flowgraph" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background/90 px-4 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === "host" && focusedHostNode && (
              <div className="mr-1 flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-xs">
                <button
                  type="button"
                  onClick={handleBackToOverview}
                  className="inline-flex items-center gap-1 font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Overview
                </button>
                <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
                <span className="font-semibold text-zinc-100">
                  {focusedHostNode.data.title}
                </span>
                {focusedHostNode.data.hostAddress && (
                  <span className="rounded bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                    {focusedHostNode.data.hostAddress}
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium text-muted-foreground">
                Flow:
              </span>
              {FLOW_SCENARIOS.map((scenario) => {
                const active = activeFlow === scenario.id;
                return (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => handleSelectFlow(scenario.id)}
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
          </div>

          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={handleToggleFullView}>
              {viewMode === "full" ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Simple View
                </>
              ) : (
                <>
                  <Layers className="h-3.5 w-3.5" />
                  Expand All
                </>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void fitView({
                  padding: viewMode === "overview" ? 0.16 : 0.08,
                  duration: 300,
                })
              }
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
            fitViewOptions={{ padding: 0.16 }}
            minZoom={0.35}
            maxZoom={1.75}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#27272a" />
            <Controls showInteractive={false} />
            {viewMode === "full" && (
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
            )}
          </ReactFlow>

          {viewMode === "overview" && (
            <div className="pointer-events-none absolute bottom-4 left-14 z-10 rounded-full border border-zinc-800 bg-zinc-950/85 px-3 py-1 text-[11px] text-zinc-400 shadow backdrop-blur-sm">
              Click any machine to drill down
            </div>
          )}

          <InspectorDrawer
            node={selectedNode}
            allNodes={nodes}
            allEdges={edges}
            status={status}
            focusedHostId={focusedHostId}
            onClose={() => setSelectedNodeId(null)}
            onSelectNode={handleSelectNodeFromDrawer}
            onDrillIntoHost={handleDrillDown}
          />
        </TabsContent>

        <TabsContent value="inventory" className="h-full w-full">
          <InventoryView
            status={status}
            onJumpToHost={(hostId) => {
              setActiveTab("flowgraph");
              handleDrillDown(hostId);
            }}
          />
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
