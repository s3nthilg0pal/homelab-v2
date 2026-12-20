import { MarkerType } from "@xyflow/react";
import type {
  EnrichedNodeData,
  LiveHealthTone,
  RuntimeNodeMeta,
} from "@/components/FlowNodes";
import {
  FLOW_SCENARIOS,
  INITIAL_EDGES,
  INITIAL_NODES,
  type FlowScenarioId,
  type HomelabEdge,
  type HomelabNode,
} from "@/data/topology";
import { formatBytes } from "@/lib/utils";
import type { ContainerStatus, HomelabStatusResponse, RemoteNodeStatus } from "@/types/status";

export type ViewMode = "overview" | "host" | "full";

export interface TopologyViewResult {
  nodes: HomelabNode[];
  edges: HomelabEdge[];
}

export const HOST_IDS = [
  "host-homelab",
  "host-pi",
  "host-home-pc",
  "host-homelab-2",
  "host-homelab-3",
] as const;

export type HostId = (typeof HOST_IDS)[number];

const COLLAPSED_HOST_STYLE = { width: 270, height: 122 };

const OVERVIEW_EDGE_LABELS: Record<string, string> = {
  "host-homelab::host-home-pc": "Media & Prom",
  "host-homelab::host-homelab-2": ":2375 RO",
  "host-homelab::host-homelab-3": ":2375 RO",
  "host-pi::host-homelab": "Tailscale HTTPS",
  "tailscale-mesh::host-homelab": "*.home.senthil.nz",
  "cloudflare-dns::host-homelab": "DNS-01 TLS",
  "cloudflare-dns::host-pi": "Tunnel Edge",
  "github-actions::host-homelab": "Deploy CI",
  "ghcr::host-homelab": "WUD 5m Poll",
};

interface HostSummary {
  serviceCountLabel: string;
  specsLine: string;
}

export function getHostSummary(
  hostId: string,
  status: HomelabStatusResponse | null,
): HostSummary {
  if (hostId === "host-homelab") {
    const count = status?.dockerAvailable
      ? status.host?.containersTotal ?? status.containers.length
      : 9;
    const specsLine = status?.host
      ? `${status.host.cpus} vCPU · ${formatBytes(status.host.memTotalBytes)}`
      : "Debian 13 · Docker Compose";
    return {
      serviceCountLabel: `${count} containers`,
      specsLine,
    };
  }

  if (hostId === "host-homelab-2" || hostId === "host-homelab-3") {
    const remote = status?.remoteNodes?.find((r) => r.id === hostId);
    const count = remote?.online ? remote.containers.length : 1;
    const specsLine =
      remote?.online && remote.host
        ? `${remote.host.cpus} vCPU · ${formatBytes(remote.host.memTotalBytes)}`
        : "Debian 13 · HP G2 Mini";
    return {
      serviceCountLabel: `${count} ${count === 1 ? "container" : "containers"}`,
      specsLine,
    };
  }

  if (hostId === "host-home-pc") {
    return {
      serviceCountLabel: "2 stacks · 9 apps",
      specsLine: "Bazzite · Podman Quadlets",
    };
  }

  if (hostId === "host-pi") {
    return {
      serviceCountLabel: "2 tunnel groups",
      specsLine: "arm64 · cloudflared",
    };
  }

  return {
    serviceCountLabel: "Services",
    specsLine: "Host",
  };
}

function getContainerToneAndLabel(c: ContainerStatus): {
  tone: LiveHealthTone;
  statusLabel: string;
} {
  const isRunning = c.state === "running";
  let tone: LiveHealthTone = "neutral";
  if (!isRunning || c.health === "unhealthy") tone = "error";
  else if (c.health === "starting") tone = "warning";
  else if (c.health === "healthy" || c.health === "none") tone = "healthy";

  const statusLabel =
    c.health !== "none" ? c.health : isRunning ? "running" : c.state;

  return { tone, statusLabel };
}

export function computeRuntimeMeta(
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
        statusLabel: "Socket offline",
        dimmed,
      };
    }
    const running = status.host?.containersRunning ?? status.containers.length;
    const total = status.host?.containersTotal ?? status.containers.length;
    return {
      tone: running === total && total > 0 ? "healthy" : "warning",
      statusLabel: `${running}/${total} healthy`,
      dimmed,
    };
  }

  if (node.id === "host-pi") {
    const tunnelProbe = status.probes["public-gym-tunnel"];
    return {
      tone: tunnelProbe?.ok ? "healthy" : "warning",
      statusLabel: tunnelProbe?.ok ? "Tunnel OK" : "Checking",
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
      statusLabel: `${running}/${total} running`,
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

  if (node.parentId && (node.parentId === "host-homelab-2" || node.parentId === "host-homelab-3")) {
    const parentNode = status.remoteNodes?.find((r) => r.id === node.parentId);
    const remoteContainer = node.data.containerName
      ? parentNode?.containers.find((c) => c.name === node.data.containerName)
      : undefined;
    if (remoteContainer) {
      const { tone, statusLabel } = getContainerToneAndLabel(remoteContainer);
      return {
        tone,
        statusLabel,
        secondaryLabel: remoteContainer.autoUpdateEnabled ? "auto-update" : undefined,
        container: remoteContainer,
        dimmed,
      };
    }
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
    const { tone: baseTone, statusLabel } = getContainerToneAndLabel(container);
    const tone = probe && !probe.ok ? "error" : baseTone;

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
      statusLabel,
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

function buildRemoteContainerNodes(
  hostId: "host-homelab-2" | "host-homelab-3",
  status: HomelabStatusResponse | null,
): { children: HomelabNode[]; width: number; height: number } {
  const remoteNode: RemoteNodeStatus | undefined = status?.remoteNodes?.find(
    (r) => r.id === hostId,
  );

  if (!remoteNode?.online || remoteNode.containers.length === 0) {
    const fallback = INITIAL_NODES.filter((n) => n.parentId === hostId).map((n) => ({
      ...n,
      data: { ...n.data },
    }));
    return { children: fallback, width: 270, height: 215 };
  }

  const containers = remoteNode.containers;
  const cols = containers.length > 1 ? 2 : 1;
  const rows = Math.ceil(containers.length / cols);
  const width = cols === 2 ? 504 : 270;
  const height = Math.max(200, 76 + rows * 96 + 20);

  const children: HomelabNode[] = containers.map((c, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const isProxy = c.name.includes("socket-proxy");

    return {
      id: `${hostId}-c-${c.name}`,
      type: "serviceNode",
      parentId: hostId,
      extent: "parent",
      position: {
        x: col === 0 ? 26 : 262,
        y: 66 + row * 96,
      },
      data: {
        title: c.name,
        subtitle: c.image,
        kind: isProxy ? "infra" : "app",
        iconKey: isProxy ? "shield" : "boxes",
        containerName: c.name,
        internalPort: isProxy ? "2375 (Tailscale RO)" : undefined,
        description: isProxy
          ? `Read-only docker-socket-proxy (POST=0) running on ${remoteNode.name} (${remoteNode.tailscaleIp}:2375) for homelab-dashboard telemetry.`
          : `Live Docker container "${c.name}" running ${c.image} on ${remoteNode.name} (${remoteNode.tailscaleIp}).`,
        tags: [
          remoteNode.name,
          isProxy ? "Socket Proxy" : "Container",
          c.autoUpdateEnabled ? "WUD" : "Docker",
        ],
        flows: ["all", "tailscale"],
      },
    };
  });

  return { children, width, height };
}

function getBaseNode(id: string): HomelabNode {
  const found = INITIAL_NODES.find((n) => n.id === id);
  if (!found) {
    throw new Error(`Unknown topology node id: ${id}`);
  }
  return {
    ...found,
    position: { ...found.position },
    style: found.style ? { ...found.style } : undefined,
    data: { ...found.data },
  };
}

function isHostId(id: string): id is HostId {
  return (HOST_IDS as readonly string[]).includes(id);
}

interface BuildTopologyViewArgs {
  viewMode: ViewMode;
  focusedHostId: string | null;
  activeFlow: FlowScenarioId;
  selectedNodeId: string | null;
  status: HomelabStatusResponse | null;
  onDrillDown: (hostId: string) => void;
  onCollapse: () => void;
  onInspectHost: (hostId: string) => void;
}

export function buildTopologyView({
  viewMode,
  focusedHostId,
  activeFlow,
  selectedNodeId,
  status,
  onDrillDown,
  onCollapse,
  onInspectHost,
}: BuildTopologyViewArgs): TopologyViewResult {
  const rawNodes: HomelabNode[] = [];
  const collapsedHostSet = new Set<string>();

  const pushNode = (
    id: string,
    opts?: {
      position?: { x: number; y: number };
      collapsed?: boolean;
      focused?: boolean;
      style?: Record<string, unknown>;
    },
  ) => {
    const base = getBaseNode(id);
    if (opts?.position) base.position = opts.position;
    if (opts?.collapsed) {
      base.style = { ...COLLAPSED_HOST_STYLE };
      collapsedHostSet.add(id);
    } else if (opts?.style) {
      base.style = opts.style;
    }
    rawNodes.push(base);
    return base;
  };

  const pushHostWithChildren = (
    hostId: HostId,
    position?: { x: number; y: number },
  ) => {
    if (hostId === "host-homelab-2" || hostId === "host-homelab-3") {
      const { children, width, height } = buildRemoteContainerNodes(hostId, status);
      const hostNode = pushNode(hostId, {
        position,
        style: { width, height },
      });
      for (const child of children) {
        rawNodes.push(child);
      }
      return hostNode;
    }

    const hostNode = pushNode(hostId, { position });
    const staticChildren = INITIAL_NODES.filter((n) => n.parentId === hostId).map((n) => ({
      ...n,
      position: { ...n.position },
      data: { ...n.data },
    }));
    rawNodes.push(...staticChildren);
    return hostNode;
  };

  if (viewMode === "overview") {
    if (activeFlow === "tailscale") {
      pushNode("client-tailscale", { position: { x: 0, y: 140 } });
      pushNode("tailscale-mesh", { position: { x: 310, y: 60 } });
      pushNode("cloudflare-dns", { position: { x: 310, y: 230 } });
      pushNode("host-homelab", { position: { x: 640, y: 130 }, collapsed: true });
      pushNode("host-home-pc", { position: { x: 1010, y: 10 }, collapsed: true });
      pushNode("host-homelab-2", { position: { x: 1010, y: 175 }, collapsed: true });
      pushNode("host-homelab-3", { position: { x: 1010, y: 340 }, collapsed: true });
    } else if (activeFlow === "tunnel") {
      pushNode("client-public", { position: { x: 0, y: 120 } });
      pushNode("cloudflare-dns", { position: { x: 300, y: 120 } });
      pushNode("host-pi", { position: { x: 600, y: 105 }, collapsed: true });
      pushNode("host-homelab", { position: { x: 960, y: 105 }, collapsed: true });
    } else if (activeFlow === "deploy") {
      pushNode("github-repos", { position: { x: 0, y: 120 } });
      pushNode("github-actions", { position: { x: 310, y: 120 } });
      pushNode("host-homelab", { position: { x: 640, y: 105 }, collapsed: true });
    } else if (activeFlow === "wud") {
      pushNode("github-repos", { position: { x: 0, y: 120 } });
      pushNode("ghcr", { position: { x: 310, y: 120 } });
      pushNode("host-homelab", { position: { x: 640, y: 105 }, collapsed: true });
      pushNode("host-home-pc", { position: { x: 1000, y: 105 }, collapsed: true });
    } else {
      // Default "all" (or backup fallback if called directly) overview
      pushNode("tailscale-mesh", { position: { x: 0, y: 40 } });
      pushNode("cloudflare-dns", { position: { x: 0, y: 210 } });
      pushNode("github-actions", { position: { x: 0, y: 380 } });
      pushNode("host-homelab", { position: { x: 340, y: 110 }, collapsed: true });
      pushNode("host-pi", { position: { x: 340, y: 310 }, collapsed: true });
      pushNode("host-home-pc", { position: { x: 730, y: 20 }, collapsed: true });
      pushNode("host-homelab-2", { position: { x: 730, y: 200 }, collapsed: true });
      pushNode("host-homelab-3", { position: { x: 730, y: 380 }, collapsed: true });
    }
  } else if (viewMode === "host" && focusedHostId && isHostId(focusedHostId)) {
    if (focusedHostId === "host-homelab") {
      pushNode("tailscale-mesh", { position: { x: 0, y: 60 } });
      pushNode("cloudflare-dns", { position: { x: 0, y: 210 } });
      pushNode("host-pi", { position: { x: 0, y: 370 }, collapsed: true });
      pushNode("github-actions", { position: { x: 0, y: 550 } });
      pushNode("ghcr", { position: { x: 0, y: 700 } });

      pushHostWithChildren("host-homelab", { x: 360, y: 20 });

      pushNode("host-home-pc", { position: { x: 1330, y: 120 }, collapsed: true });
      pushNode("host-homelab-2", { position: { x: 1330, y: 340 }, collapsed: true });
      pushNode("host-homelab-3", { position: { x: 1330, y: 560 }, collapsed: true });
    } else if (focusedHostId === "host-pi") {
      pushNode("client-public", { position: { x: 0, y: 40 } });
      pushNode("cloudflare-dns", { position: { x: 0, y: 185 } });

      pushHostWithChildren("host-pi", { x: 330, y: 40 });
      // Ensure comfortable internal breathing room for pi expanded view
      const piHost = rawNodes.find((n) => n.id === "host-pi");
      if (piHost) piHost.style = { width: 270, height: 245 };

      pushNode("host-homelab", { position: { x: 700, y: 100 }, collapsed: true });
    } else if (focusedHostId === "host-home-pc") {
      pushNode("host-homelab", { position: { x: 0, y: 105 }, collapsed: true });
      pushHostWithChildren("host-home-pc", { x: 380, y: 20 });
    } else {
      // host-homelab-2 or host-homelab-3
      pushNode("host-homelab", { position: { x: 0, y: 90 }, collapsed: true });
      pushHostWithChildren(focusedHostId, { x: 380, y: 20 });
    }
  } else {
    // Full topology view
    const externalNodes = INITIAL_NODES.filter((n) => n.type === "externalNode");
    for (const ext of externalNodes) {
      pushNode(ext.id);
    }

    pushHostWithChildren("host-pi");
    pushHostWithChildren("host-homelab");
    pushHostWithChildren("host-home-pc");
    const h2 = pushHostWithChildren("host-homelab-2");
    const h2Height = Number((h2.style as Record<string, unknown> | undefined)?.height ?? 215);
    const h3Y = Math.max(605, h2.position.y + h2Height + 35);
    pushHostWithChildren("host-homelab-3", { x: 1620, y: h3Y });
  }

  // Enrich nodes with runtime metadata
  const enrichedNodes: HomelabNode[] = rawNodes.map((node) => {
    const baseRuntime = computeRuntimeMeta(node, status, activeFlow);
    const isHost = node.type === "hostGroup";
    const isCollapsed = collapsedHostSet.has(node.id);
    const isFocusedHost = viewMode === "host" && focusedHostId === node.id;

    let runtime: RuntimeNodeMeta = baseRuntime;
    if (isHost) {
      const summary = getHostSummary(node.id, status);
      runtime = {
        ...baseRuntime,
        isCollapsed,
        isFocusedHost,
        serviceCountLabel: summary.serviceCountLabel,
        specsLine: summary.specsLine,
        onDrillDown,
        onCollapse,
        onInspectHost,
      };
    }

    return {
      ...node,
      data: {
        ...node.data,
        runtime,
      } as EnrichedNodeData,
    };
  });

  // Build parent lookup across all static + dynamic nodes
  const visibleNodeIds = new Set(enrichedNodes.map((n) => n.id));
  const nodeParentMap = new Map<string, string>();
  for (const n of INITIAL_NODES) {
    if (n.parentId) nodeParentMap.set(n.id, n.parentId);
  }
  for (const n of enrichedNodes) {
    if (n.parentId) nodeParentMap.set(n.id, n.parentId);
  }

  // Candidate edges: start from static edges + synthetic dynamic/wud links
  const candidateEdges: HomelabEdge[] = INITIAL_EDGES.map((e) => ({
    ...e,
    data: e.data ? { ...e.data, flows: [...e.data.flows] } : undefined,
  }));

  // Synthetic link: homelab WUD -> home-pc media monitoring (visible in overview wud & homelab->home-pc flows)
  candidateEdges.push({
    id: "e-wud-homepc-synthetic",
    source: "wud",
    target: "home-pc-media",
    type: "default",
    data: {
      flows: ["all", "wud"],
      color: "#22d3ee",
      labelText: "homepc WUD (6h)",
      secondary: true,
    },
  });

  // Synthetic link for dynamic remote containers on homelab-2 and homelab-3
  for (const remoteHostId of ["host-homelab-2", "host-homelab-3"] as const) {
    const dynamicChildren = enrichedNodes.filter(
      (n) => n.parentId === remoteHostId && n.id.startsWith(`${remoteHostId}-c-`),
    );
    if (dynamicChildren.length > 0) {
      const proxyChild =
        dynamicChildren.find((c) => c.data.containerName?.includes("socket-proxy")) ??
        dynamicChildren[0];
      candidateEdges.push({
        id: `e-dash-${remoteHostId}-dynamic`,
        source: "homelab-dashboard",
        target: proxyChild.id,
        type: "default",
        data: {
          flows: ["all", "tailscale"],
          color: "#38bdf8",
          labelText: "Tailscale :2375 (RO)",
          secondary: true,
        },
      });
    }
  }

  // Resolve, remap, and deduplicate edges
  const resolveEndpoint = (
    id: string,
  ): { resolved: string; remapped: boolean } | null => {
    if (visibleNodeIds.has(id)) {
      return { resolved: id, remapped: false };
    }
    const parentId = nodeParentMap.get(id);
    if (parentId && visibleNodeIds.has(parentId)) {
      return { resolved: parentId, remapped: true };
    }
    return null;
  };

  const dedupedEdges = new Map<string, HomelabEdge>();

  for (const edge of candidateEdges) {
    const src = resolveEndpoint(edge.source);
    const tgt = resolveEndpoint(edge.target);
    if (!src || !tgt) continue;
    if (src.resolved === tgt.resolved) continue;

    const edgeFlows = edge.data?.flows ?? ["all"];
    if (
      viewMode === "overview" &&
      activeFlow !== "all" &&
      !edgeFlows.includes(activeFlow)
    ) {
      continue;
    }

    const pairKey = `${src.resolved}::${tgt.resolved}`;
    const existing = dedupedEdges.get(pairKey);

    if (existing) {
      const mergedFlows = Array.from(
        new Set([...(existing.data?.flows ?? ["all"]), ...edgeFlows]),
      );
      const customOverviewLabel = OVERVIEW_EDGE_LABELS[pairKey];
      existing.data = {
        flows: mergedFlows,
        color:
          activeFlow !== "all" && edgeFlows.includes(activeFlow)
            ? edge.data?.color ?? existing.data?.color ?? "#38bdf8"
            : existing.data?.color ?? edge.data?.color ?? "#38bdf8",
        labelText:
          src.remapped || tgt.remapped
            ? customOverviewLabel ?? existing.data?.labelText ?? edge.data?.labelText
            : existing.data?.labelText,
        secondary: Boolean(existing.data?.secondary && edge.data?.secondary),
      };
      continue;
    }

    let sourceHandle = src.remapped ? undefined : edge.sourceHandle;
    let targetHandle = tgt.remapped ? undefined : edge.targetHandle;

    if (
      viewMode === "overview" &&
      activeFlow === "all" &&
      src.resolved === "host-pi" &&
      tgt.resolved === "host-homelab"
    ) {
      sourceHandle = "top-source";
      targetHandle = "bottom-target";
    }

    const customOverviewLabel = OVERVIEW_EDGE_LABELS[pairKey];
    const resolvedLabel =
      (src.remapped || tgt.remapped) && customOverviewLabel
        ? customOverviewLabel
        : edge.data?.labelText;

    dedupedEdges.set(pairKey, {
      ...edge,
      id:
        src.remapped || tgt.remapped
          ? `e-mapped-${src.resolved}-${tgt.resolved}`
          : edge.id,
      source: src.resolved,
      target: tgt.resolved,
      sourceHandle,
      targetHandle,
      data: {
        flows: edgeFlows,
        color: edge.data?.color ?? "#38bdf8",
        labelText: resolvedLabel,
        secondary: edge.data?.secondary,
      },
    });
  }

  // Apply interactive flow/selection edge visual styles
  const styledEdges: HomelabEdge[] = Array.from(dedupedEdges.values()).map((edge) => {
    const edgeFlows = edge.data?.flows ?? ["all"];
    const color = edge.data?.color ?? "#38bdf8";
    const isSecondary = Boolean(edge.data?.secondary);
    const labelText = edge.data?.labelText;

    const isFlowFocused = activeFlow !== "all";
    const matchesFlow = edgeFlows.includes(activeFlow);
    const isNodeFocused = selectedNodeId !== null;
    const connectedToSelected =
      isNodeFocused && (edge.source === selectedNodeId || edge.target === selectedNodeId);

    let showLabel = viewMode === "overview";
    let animated = false;
    let opacity = isSecondary ? 0.38 : 0.65;
    let strokeWidth = isSecondary ? 1.35 : 1.75;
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
        showLabel = false;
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
        showLabel = false;
        opacity = 0.14;
        strokeWidth = 1.2;
      }
    }

    return {
      ...edge,
      label: showLabel && labelText ? labelText : undefined,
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
        fontSize: 11,
      },
    };
  });

  return { nodes: enrichedNodes, edges: styledEdges };
}

export function getFlowScenarioDescription(activeFlow: FlowScenarioId): string {
  return FLOW_SCENARIOS.find((f) => f.id === activeFlow)?.description ?? "";
}
