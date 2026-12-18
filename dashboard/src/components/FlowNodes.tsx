import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  Archive,
  Bookmark,
  Boxes,
  Cloud,
  Cpu,
  Database,
  Dumbbell,
  Film,
  GitBranch,
  Laptop,
  LayoutDashboard,
  Network,
  Package,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { HomelabNodeData } from "@/data/topology";
import { cn } from "@/lib/utils";
import type { ContainerStatus, GitHubRunStatus, ProbeResult } from "@/types/status";

export type LiveHealthTone = "healthy" | "warning" | "error" | "neutral";

export interface RuntimeNodeMeta {
  tone: LiveHealthTone;
  statusLabel: string;
  secondaryLabel?: string;
  container?: ContainerStatus;
  probe?: ProbeResult;
  latestRun?: GitHubRunStatus;
  dimmed: boolean;
}

export type EnrichedNodeData = HomelabNodeData & {
  runtime?: RuntimeNodeMeta;
};

const ICON_MAP: Record<string, LucideIcon> = {
  archive: Archive,
  bookmark: Bookmark,
  boxes: Boxes,
  cloud: Cloud,
  cpu: Cpu,
  database: Database,
  dumbbell: Dumbbell,
  film: Film,
  git: GitBranch,
  laptop: Laptop,
  layout: LayoutDashboard,
  network: Network,
  package: Package,
  radio: Radio,
  refresh: RefreshCw,
  server: Server,
  shield: ShieldCheck,
  smartphone: Smartphone,
  workflow: Workflow,
};

function NodeIcon({ iconKey, className }: { iconKey: string; className?: string }) {
  const Icon = ICON_MAP[iconKey] ?? Server;
  return <Icon className={className} />;
}

function StatusDot({ tone }: { tone: LiveHealthTone }) {
  const styles: Record<LiveHealthTone, string> = {
    healthy: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]",
    warning: "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]",
    error: "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]",
    neutral: "bg-zinc-500",
  };
  return <span className={cn("inline-block h-2 w-2 shrink-0 rounded-full", styles[tone])} />;
}

function CommonHandles({ includeBidirectionalVertical = false }: { includeBidirectionalVertical?: boolean }) {
  return (
    <>
      <Handle
        id="left"
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500"
      />
      <Handle
        id="right"
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500"
      />
      <Handle
        id="top"
        type="target"
        position={Position.Top}
        className="!h-1.5 !w-1.5 !border-zinc-700 !bg-zinc-600 !opacity-0"
      />
      <Handle
        id="bottom"
        type="source"
        position={Position.Bottom}
        className="!h-1.5 !w-1.5 !border-zinc-700 !bg-zinc-600 !opacity-0"
      />
      {includeBidirectionalVertical && (
        <>
          <Handle
            id="top-source"
            type="source"
            position={Position.Top}
            className="!h-1.5 !w-1.5 !border-zinc-700 !bg-zinc-600 !opacity-0"
          />
          <Handle
            id="bottom-target"
            type="target"
            position={Position.Bottom}
            className="!h-1.5 !w-1.5 !border-zinc-700 !bg-zinc-600 !opacity-0"
          />
        </>
      )}
    </>
  );
}

export function HostGroupNode({ data, selected }: NodeProps) {
  const nodeData = data as EnrichedNodeData;
  const runtime = nodeData.runtime;

  return (
    <div
      className={cn(
        "h-full w-full rounded-2xl border bg-zinc-950/65 backdrop-blur-sm transition-opacity duration-200",
        selected ? "border-sky-400/70 ring-1 ring-sky-400/30" : "border-zinc-800/90",
        runtime?.dimmed && "opacity-25",
      )}
    >
      <CommonHandles />
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-500/15 text-sky-400">
            <NodeIcon iconKey={nodeData.iconKey} className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold tracking-wide text-zinc-100">
                {nodeData.title}
              </span>
              {nodeData.hostAddress && (
                <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 border border-zinc-800">
                  {nodeData.hostAddress}
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">{nodeData.subtitle}</p>
          </div>
        </div>
        {runtime && (
          <div className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-2.5 py-0.5 text-[11px] text-zinc-300">
            <StatusDot tone={runtime.tone} />
            <span>{runtime.statusLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ServiceNode({ data, selected }: NodeProps) {
  const nodeData = data as EnrichedNodeData;
  const runtime = nodeData.runtime;
  const tone = runtime?.tone ?? "neutral";

  const kindAccent: Record<string, string> = {
    proxy: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    app: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    database: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    infra: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    tunnel: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  };

  return (
    <div
      className={cn(
        "w-[215px] rounded-xl border bg-zinc-900/95 px-3 py-2.5 shadow-lg transition-all duration-200 cursor-pointer hover:border-zinc-600",
        selected
          ? "border-sky-400 ring-2 ring-sky-400/25"
          : tone === "error"
            ? "border-rose-500/50"
            : "border-zinc-800",
        runtime?.dimmed && "opacity-25",
      )}
    >
      <CommonHandles includeBidirectionalVertical />
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
              kindAccent[nodeData.kind] ?? "bg-zinc-800 text-zinc-300 border-zinc-700",
            )}
          >
            <NodeIcon iconKey={nodeData.iconKey} className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-zinc-100">{nodeData.title}</div>
            <div className="truncate text-[10px] text-zinc-400">{nodeData.subtitle}</div>
          </div>
        </div>
        <div className="mt-1 flex items-center gap-1">
          <StatusDot tone={tone} />
        </div>
      </div>

      {runtime && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5 text-[10px]">
          <span
            className={cn(
              "truncate font-medium",
              tone === "healthy"
                ? "text-emerald-300"
                : tone === "warning"
                  ? "text-amber-300"
                  : tone === "error"
                    ? "text-rose-300"
                    : "text-zinc-400",
            )}
          >
            {runtime.statusLabel}
          </span>
          {runtime.secondaryLabel && (
            <span className="shrink-0 font-mono text-zinc-400">{runtime.secondaryLabel}</span>
          )}
        </div>
      )}
    </div>
  );
}

export function ExternalNode({ data, selected }: NodeProps) {
  const nodeData = data as EnrichedNodeData;
  const runtime = nodeData.runtime;
  const tone = runtime?.tone ?? "neutral";

  return (
    <div
      className={cn(
        "w-[225px] rounded-xl border bg-zinc-950/95 px-3.5 py-2.5 shadow-lg transition-all duration-200 cursor-pointer hover:border-zinc-600",
        selected ? "border-sky-400 ring-2 ring-sky-400/25" : "border-zinc-800",
        runtime?.dimmed && "opacity-25",
      )}
    >
      <CommonHandles />
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-700/80 bg-zinc-900 text-zinc-200">
            <NodeIcon iconKey={nodeData.iconKey} className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-zinc-100">{nodeData.title}</div>
            <div className="truncate text-[10px] text-zinc-400">{nodeData.subtitle}</div>
          </div>
        </div>
        {runtime && runtime.tone !== "neutral" && (
          <div className="mt-1">
            <StatusDot tone={tone} />
          </div>
        )}
      </div>

      {runtime?.statusLabel && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5 text-[10px]">
          <span
            className={cn(
              "truncate font-medium",
              tone === "healthy"
                ? "text-emerald-300"
                : tone === "warning"
                  ? "text-amber-300"
                  : tone === "error"
                    ? "text-rose-300"
                    : "text-zinc-400",
            )}
          >
            {runtime.statusLabel}
          </span>
          {runtime.secondaryLabel && (
            <span className="shrink-0 font-mono text-zinc-400">{runtime.secondaryLabel}</span>
          )}
        </div>
      )}
    </div>
  );
}
