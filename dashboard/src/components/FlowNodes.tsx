import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  Archive,
  ArrowLeft,
  Bookmark,
  Boxes,
  ChevronRight,
  Cloud,
  Cpu,
  Database,
  Dumbbell,
  Film,
  GitBranch,
  Info,
  Laptop,
  LayoutDashboard,
  Maximize2,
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
  isCollapsed?: boolean;
  isFocusedHost?: boolean;
  serviceCountLabel?: string;
  specsLine?: string;
  onDrillDown?: (hostId: string) => void;
  onCollapse?: () => void;
  onInspectHost?: (hostId: string) => void;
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

export function HostGroupNode({ id, data, selected }: NodeProps) {
  const nodeData = data as EnrichedNodeData;
  const runtime = nodeData.runtime;
  const tone = runtime?.tone ?? "neutral";

  if (runtime?.isCollapsed) {
    return (
      <div
        onClick={() => runtime.onDrillDown?.(id)}
        className={cn(
          "flex h-full w-full flex-col justify-between rounded-xl border bg-zinc-900/95 p-3 shadow-lg transition-all duration-200 cursor-pointer hover:border-sky-400/60 hover:bg-zinc-900",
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
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-400">
              <NodeIcon iconKey={nodeData.iconKey} className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-zinc-100">
                  {nodeData.title}
                </span>
                {nodeData.hostAddress && (
                  <span className="shrink-0 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400">
                    {nodeData.hostAddress}
                  </span>
                )}
              </div>
              {runtime.specsLine && (
                <p className="mt-0.5 truncate text-[11px] text-zinc-400">{runtime.specsLine}</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950/90 px-2 py-0.5 text-[10px] text-zinc-300">
            <StatusDot tone={tone} />
            <span className="whitespace-nowrap">{runtime.statusLabel}</span>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800/80 pt-2 text-[11px]">
          <span className="text-zinc-400">{runtime.serviceCountLabel ?? "Host"}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Inspect host details"
              aria-label={`Inspect ${nodeData.title} details`}
              onClick={(e) => {
                e.stopPropagation();
                runtime.onInspectHost?.(id);
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950/80 text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200 cursor-pointer"
            >
              <Info className="h-3 w-3" />
            </button>
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
              Drill down
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "h-full w-full rounded-2xl border bg-zinc-950/65 backdrop-blur-sm transition-opacity duration-200",
        selected ? "border-sky-400/70 ring-1 ring-sky-400/30" : "border-zinc-800/90",
        runtime?.dimmed && "opacity-25",
      )}
    >
      <CommonHandles includeBidirectionalVertical />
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
                <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                  {nodeData.hostAddress}
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">{nodeData.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {runtime && (
            <div className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-2.5 py-0.5 text-[11px] text-zinc-300">
              <StatusDot tone={runtime.tone} />
              <span>{runtime.statusLabel}</span>
            </div>
          )}

          {runtime?.isFocusedHost && runtime.onCollapse ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                runtime.onCollapse?.();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 transition-colors hover:border-sky-400/50 hover:text-sky-300 cursor-pointer"
            >
              <ArrowLeft className="h-3 w-3" />
              Overview
            </button>
          ) : (
            runtime?.onDrillDown && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  runtime.onDrillDown?.(id);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-sky-400/50 hover:text-sky-300 cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" />
                Focus
              </button>
            )
          )}
        </div>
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
