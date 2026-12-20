#!/usr/bin/env python3
"""Lightweight Filter -> Score service placement CLI for homelab-v2."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import socket
import sys
import urllib.error
import urllib.request
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = REPO_ROOT / "nodes.yml"
CORE_EXEMPT_CAPS = {"postgres", "ingress", "control", "caddy", "authelia", "backups"}
PROBE_TIMEOUT_SEC = 1.5


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


@dataclass
class ProbeInfo:
    status: str  # "online" | "offline" | "unprobed" | "skipped"
    live_containers: int | None = None
    live_ram_mb: int | None = None
    live_vcpu: int | None = None
    error: str | None = None


@dataclass
class NodeCandidateScore:
    node: str
    score: float
    tailscale_ip: str
    compose_file: str | None
    probe_status: str
    used_ram_mb: int
    free_ram_after_mb: int
    allocatable_ram_mb: int
    used_cpu: float
    max_cpu_capacity: float
    effective_containers: int
    max_containers: int
    notes: list[str] = field(default_factory=list)


@dataclass
class RejectedNode:
    node: str
    reason: str


def load_config(config_path: Path | str = DEFAULT_CONFIG) -> dict[str, Any]:
    path = Path(config_path)
    with path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    if not isinstance(data, dict):
        raise ValueError(f"{path} must parse to a YAML mapping")
    return data


def compute_node_reservations(config: dict[str, Any]) -> dict[str, dict[str, Any]]:
    nodes = config.get("nodes") or {}
    workloads = config.get("workloads") or {}
    reservations: dict[str, dict[str, Any]] = {
        name: {"ram_mb": 0, "cpu": 0.0, "containers": 0, "workloads": []}
        for name in nodes
    }
    for w_name, w in workloads.items():
        if not isinstance(w, dict):
            continue
        node_name = w.get("node")
        if node_name in reservations:
            reservations[node_name]["ram_mb"] += int(w.get("ram_mb", 0))
            reservations[node_name]["cpu"] += float(w.get("cpu", 0.0))
            reservations[node_name]["containers"] += 1
            reservations[node_name]["workloads"].append(w_name)
    return reservations


def validate_config(config: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    defaults = config.get("defaults")
    if not isinstance(defaults, dict):
        errors.append("Missing or invalid 'defaults' section")
        defaults = {}

    strategy = defaults.get("strategy", "spread")
    if strategy not in ("spread", "bin-pack"):
        errors.append(f"defaults.strategy must be 'spread' or 'bin-pack', got {strategy!r}")

    max_ram_util = float(defaults.get("max_ram_utilization", 0.85))
    if not (0.1 <= max_ram_util <= 1.0):
        errors.append(f"defaults.max_ram_utilization must be in [0.1, 1.0], got {max_ram_util}")

    max_cpu_over = float(defaults.get("max_cpu_oversubscription", 1.5))
    if max_cpu_over < 1.0:
        errors.append(f"defaults.max_cpu_oversubscription must be >= 1.0, got {max_cpu_over}")

    nodes = config.get("nodes")
    if not isinstance(nodes, dict) or not nodes:
        errors.append("Missing or empty 'nodes' mapping")
        return errors

    for node_name, node in nodes.items():
        if not isinstance(node, dict):
            errors.append(f"nodes.{node_name} must be a mapping")
            continue
        for req_key in ("tailscale_ip", "arch", "roles", "capabilities", "capacity"):
            if req_key not in node:
                errors.append(f"nodes.{node_name} missing required key {req_key!r}")
        cap = node.get("capacity")
        if isinstance(cap, dict):
            for cap_key in ("vcpu", "ram_mb", "allocatable_ram_mb", "max_containers"):
                val = cap.get(cap_key)
                if not isinstance(val, (int, float)) or val <= 0:
                    errors.append(f"nodes.{node_name}.capacity.{cap_key} must be > 0")
            if cap.get("allocatable_ram_mb", 0) > cap.get("ram_mb", 0):
                errors.append(
                    f"nodes.{node_name}.capacity.allocatable_ram_mb exceeds ram_mb"
                )
        else:
            errors.append(f"nodes.{node_name}.capacity must be a mapping")

    workloads = config.get("workloads") or {}
    if not isinstance(workloads, dict):
        errors.append("'workloads' must be a mapping")
        workloads = {}

    for w_name, w in workloads.items():
        if not isinstance(w, dict):
            errors.append(f"workloads.{w_name} must be a mapping")
            continue
        target_node = w.get("node")
        if target_node not in nodes:
            errors.append(
                f"workloads.{w_name}.node references unknown node {target_node!r}"
            )
        if int(w.get("ram_mb", -1)) < 0:
            errors.append(f"workloads.{w_name}.ram_mb must be >= 0")
        if float(w.get("cpu", -1)) < 0:
            errors.append(f"workloads.{w_name}.cpu must be >= 0")

    if not errors:
        reservations = compute_node_reservations(config)
        for node_name, node in nodes.items():
            cap = node["capacity"]
            res = reservations[node_name]
            ram_limit = cap["allocatable_ram_mb"] * max_ram_util
            if res["ram_mb"] > ram_limit:
                errors.append(
                    f"nodes.{node_name} declared RAM {res['ram_mb']} MB exceeds "
                    f"utilization cap {ram_limit:.0f} MB"
                )
            if res["containers"] > cap["max_containers"]:
                errors.append(
                    f"nodes.{node_name} declared containers {res['containers']} exceeds "
                    f"max_containers {cap['max_containers']}"
                )

    return errors


def _probe_single_node(node_cfg: dict[str, Any], offline: bool) -> ProbeInfo:
    if offline:
        return ProbeInfo(status="skipped")

    proxy_url = node_cfg.get("docker_proxy_url")
    if proxy_url:
        info_url = f"{str(proxy_url).rstrip('/')}/info"
        req = urllib.request.Request(info_url, headers={"Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=PROBE_TIMEOUT_SEC) as resp:
                if resp.status != 200:
                    return ProbeInfo(status="offline", error=f"HTTP {resp.status}")
                payload = json.loads(resp.read().decode("utf-8"))
                return ProbeInfo(
                    status="online",
                    live_containers=int(payload.get("ContainersRunning", 0)),
                    live_ram_mb=round(int(payload.get("MemTotal", 0)) / (1024 * 1024)),
                    live_vcpu=int(payload.get("NCPU", 0)) or None,
                )
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            return ProbeInfo(status="offline", error=str(exc))

    tcp_probe = node_cfg.get("tcp_probe")
    if tcp_probe:
        try:
            host, port_str = str(tcp_probe).rsplit(":", 1)
            with socket.create_connection((host, int(port_str)), timeout=PROBE_TIMEOUT_SEC):
                return ProbeInfo(status="online")
        except (OSError, ValueError) as exc:
            return ProbeInfo(status="offline", error=str(exc))

    return ProbeInfo(status="unprobed")


def probe_nodes(config: dict[str, Any], offline: bool = False) -> dict[str, ProbeInfo]:
    nodes = config.get("nodes") or {}
    if offline:
        return {name: ProbeInfo(status="skipped") for name in nodes}

    results: dict[str, ProbeInfo] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, len(nodes))) as pool:
        future_map = {
            pool.submit(_probe_single_node, cfg, False): name
            for name, cfg in nodes.items()
        }
        for fut in concurrent.futures.as_completed(future_map):
            name = future_map[fut]
            try:
                results[name] = fut.result()
            except Exception as exc:  # pragma: no cover - defensive fallback
                results[name] = ProbeInfo(status="offline", error=str(exc))
    return results


def recommend_placement(
    config: dict[str, Any],
    *,
    name: str = "new-service",
    ram_mb: int = 256,
    cpu: float = 0.25,
    requires: list[str] | None = None,
    role: str | None = None,
    arch: str | None = None,
    strategy: str | None = None,
    anti_affinity: list[str] | None = None,
    prefer: str | None = None,
    exclude: list[str] | None = None,
    allow_special: bool = False,
    probes: dict[str, ProbeInfo] | None = None,
    offline: bool = False,
) -> dict[str, Any]:
    defaults = config.get("defaults") or {}
    chosen_strategy = strategy or defaults.get("strategy", "spread")
    core_penalty = float(defaults.get("core_node_penalty", 15))
    max_ram_util = float(defaults.get("max_ram_utilization", 0.85))
    max_cpu_over = float(defaults.get("max_cpu_oversubscription", 1.5))

    req_caps = [r.strip().lower() for r in (requires or []) if r.strip()]
    req_role = role.strip().lower() if role else None
    req_arch = arch.strip().lower() if arch else None
    anti_set = {a.strip() for a in (anti_affinity or []) if a.strip()}
    exclude_set = {e.strip() for e in (exclude or []) if e.strip()}

    if probes is None:
        probes = probe_nodes(config, offline=offline)

    nodes = config.get("nodes") or {}
    reservations = compute_node_reservations(config)

    eligible: list[NodeCandidateScore] = []
    rejected: list[RejectedNode] = []

    for node_name, node in nodes.items():
        node_caps = {str(c).lower() for c in node.get("capabilities", [])}
        node_roles = {str(r).lower() for r in node.get("roles", [])}
        node_cap_and_roles = node_caps | node_roles
        node_arch = str(node.get("arch", "")).lower()
        cap = node["capacity"]
        res = reservations[node_name]
        probe = probes.get(node_name, ProbeInfo(status="unprobed"))

        # 1. Explicit exclude
        if node_name in exclude_set:
            rejected.append(RejectedNode(node_name, "excluded via --exclude"))
            continue

        # 2. Special / non-default schedulable guard
        if not node.get("schedulable_by_default", True) and not allow_special:
            explicitly_matched = (
                any(req in node_cap_and_roles for req in req_caps)
                or (req_role is not None and req_role in node_roles)
                or (req_arch is not None and req_arch == node_arch and node_arch != "amd64")
            )
            if not explicitly_matched:
                rejected.append(
                    RejectedNode(
                        node_name,
                        "special-purpose node (use --require/--role or --allow-special)",
                    )
                )
                continue

        # 3. Online check
        if not offline and probe.status == "offline":
            detail = f" ({probe.error})" if probe.error else ""
            rejected.append(RejectedNode(node_name, f"offline{detail}"))
            continue

        # 4. Required role
        if req_role and req_role not in node_roles:
            rejected.append(RejectedNode(node_name, f"missing role '{req_role}'"))
            continue

        # 5. Required capabilities
        missing_caps = [c for c in req_caps if c not in node_cap_and_roles]
        if missing_caps:
            rejected.append(
                RejectedNode(node_name, f"missing capability: {', '.join(missing_caps)}")
            )
            continue

        # 6. Architecture match
        if req_arch and node_arch != req_arch:
            rejected.append(
                RejectedNode(node_name, f"arch mismatch (has {node_arch}, wants {req_arch})")
            )
            continue

        # 7. RAM budget check
        allocatable_ram = int(cap["allocatable_ram_mb"])
        used_ram = int(res["ram_mb"])
        ram_cap = allocatable_ram * max_ram_util
        if used_ram + ram_mb > ram_cap:
            rejected.append(
                RejectedNode(
                    node_name,
                    f"RAM cap exceeded ({used_ram + ram_mb} MB > {ram_cap:.0f} MB)",
                )
            )
            continue

        # 8. CPU oversubscription check
        vcpu = float(cap["vcpu"])
        max_cpu_cap = vcpu * max_cpu_over
        used_cpu = float(res["cpu"])
        if used_cpu + cpu > max_cpu_cap + 1e-9:
            rejected.append(
                RejectedNode(
                    node_name,
                    f"CPU cap exceeded ({used_cpu + cpu:.2f} > {max_cpu_cap:.2f} vCPU)",
                )
            )
            continue

        # 9. Container limit check
        max_containers = int(cap["max_containers"])
        live_c = probe.live_containers if probe.live_containers is not None else 0
        effective_containers = max(int(res["containers"]), live_c)
        if effective_containers + 1 > max_containers:
            rejected.append(
                RejectedNode(
                    node_name,
                    f"container cap reached ({effective_containers}/{max_containers})",
                )
            )
            continue

        # Scoring
        free_ram_after = allocatable_ram - (used_ram + ram_mb)
        free_ram_ratio = clamp(free_ram_after / allocatable_ram)
        free_cpu_ratio = clamp((max_cpu_cap - (used_cpu + cpu)) / max_cpu_cap)
        container_headroom = clamp(1.0 - (effective_containers + 1) / max_containers)

        notes: list[str] = []
        if chosen_strategy == "bin-pack":
            ram_fill = clamp((used_ram + ram_mb) / allocatable_ram)
            score = (
                65.0 * ram_fill
                + 20.0 * (1.0 - container_headroom)
                + 15.0 * free_cpu_ratio
            )
            notes.append("bin-pack")
        else:
            score = (
                50.0 * free_ram_ratio
                + 25.0 * container_headroom
                + 25.0 * free_cpu_ratio
            )

        requested_tokens = set(req_caps) | ({req_role} if req_role else set())
        if node.get("core_node", False) and not (CORE_EXEMPT_CAPS & requested_tokens):
            score -= core_penalty
            notes.append(f"-{core_penalty:g} core-node penalty")

        matched_anti = sorted(anti_set & set(res["workloads"]))
        if matched_anti:
            penalty = 30.0 * len(matched_anti)
            score -= penalty
            notes.append(f"-{penalty:g} anti-affinity ({', '.join(matched_anti)})")

        if prefer and prefer == node_name:
            score += 10.0
            notes.append("+10 preferred")

        eligible.append(
            NodeCandidateScore(
                node=node_name,
                score=round(score, 1),
                tailscale_ip=str(node["tailscale_ip"]),
                compose_file=node.get("compose_file"),
                probe_status=probe.status,
                used_ram_mb=used_ram,
                free_ram_after_mb=free_ram_after,
                allocatable_ram_mb=allocatable_ram,
                used_cpu=round(used_cpu, 2),
                max_cpu_capacity=round(max_cpu_cap, 2),
                effective_containers=effective_containers,
                max_containers=max_containers,
                notes=notes,
            )
        )

    eligible.sort(key=lambda item: (-item.score, -item.free_ram_after_mb, item.node))

    winner = eligible[0] if eligible else None
    return {
        "service": name,
        "request": {
            "ram_mb": ram_mb,
            "cpu": cpu,
            "requires": req_caps,
            "role": req_role,
            "arch": req_arch,
            "strategy": chosen_strategy,
            "anti_affinity": sorted(anti_set),
            "prefer": prefer,
            "exclude": sorted(exclude_set),
            "offline": offline,
        },
        "recommended": asdict(winner) if winner else None,
        "candidates": [asdict(c) for c in eligible],
        "rejected": [asdict(r) for r in rejected],
    }


def build_status_report(
    config: dict[str, Any],
    *,
    offline: bool = False,
    probes: dict[str, ProbeInfo] | None = None,
) -> list[dict[str, Any]]:
    if probes is None:
        probes = probe_nodes(config, offline=offline)

    nodes = config.get("nodes") or {}
    reservations = compute_node_reservations(config)
    rows: list[dict[str, Any]] = []

    for node_name, node in nodes.items():
        cap = node["capacity"]
        res = reservations[node_name]
        probe = probes.get(node_name, ProbeInfo(status="unprobed"))
        alloc_ram = int(cap["allocatable_ram_mb"])
        used_ram = int(res["ram_mb"])
        rows.append(
            {
                "node": node_name,
                "tailscale_ip": node["tailscale_ip"],
                "probe_status": probe.status,
                "schedulable_by_default": bool(node.get("schedulable_by_default", True)),
                "core_node": bool(node.get("core_node", False)),
                "declared_ram_mb": used_ram,
                "allocatable_ram_mb": alloc_ram,
                "free_ram_mb": alloc_ram - used_ram,
                "declared_cpu": round(float(res["cpu"]), 2),
                "vcpu": int(cap["vcpu"]),
                "declared_containers": int(res["containers"]),
                "live_containers": probe.live_containers,
                "max_containers": int(cap["max_containers"]),
                "roles": list(node.get("roles", [])),
                "capabilities": list(node.get("capabilities", [])),
            }
        )
    return rows


def _print_recommend(result: dict[str, Any]) -> None:
    req = result["request"]
    caps_label = ", ".join(req["requires"]) if req["requires"] else "none"
    print(
        f"Service: {result['service']} "
        f"(ram={req['ram_mb']}MB, cpu={req['cpu']}, strategy={req['strategy']}, require={caps_label})"
    )

    winner = result["recommended"]
    if not winner:
        print("\nRecommended: NONE (no eligible nodes matched constraints)")
    else:
        print(
            f"\nRecommended: {winner['node']} "
            f"(score {winner['score']:.1f}, IP {winner['tailscale_ip']})"
        )
        if winner["compose_file"]:
            print(f"Compose file: {winner['compose_file']}")
        if winner["node"] != "homelab":
            print(
                f"Caddy hint:   reverse_proxy {winner['tailscale_ip']}:<port> "
                f"(bind container port only to {winner['tailscale_ip']})"
            )

    if result["candidates"]:
        print("\nEligible nodes:")
        header = (
            f"  {'NODE':<12} {'SCORE':>6} {'PROBE':<9} "
            f"{'RAM AFTER':>16} {'CPU':>11} {'CONT':>7}  NOTES"
        )
        print(header)
        for c in result["candidates"]:
            ram_col = f"{c['free_ram_after_mb']}/{c['allocatable_ram_mb']} MB"
            cpu_col = f"{c['used_cpu']:.2f}/{c['max_cpu_capacity']:.1f}"
            cont_col = f"{c['effective_containers']}/{c['max_containers']}"
            notes_col = "; ".join(c["notes"]) if c["notes"] else "—"
            print(
                f"  {c['node']:<12} {c['score']:>6.1f} {c['probe_status']:<9} "
                f"{ram_col:>16} {cpu_col:>11} {cont_col:>7}  {notes_col}"
            )

    if result["rejected"]:
        print("\nFiltered out:")
        for r in result["rejected"]:
            print(f"  - {r['node']}: {r['reason']}")


def _print_status(rows: list[dict[str, Any]]) -> None:
    print(
        f"{'NODE':<12} {'TAILSCALE IP':<16} {'PROBE':<9} {'DEFAULT':<8} "
        f"{'RAM USED/ALLOC':>17} {'CPU/vCPU':>10} {'CONT (D/L/MAX)':>15}"
    )
    for row in rows:
        ram_str = f"{row['declared_ram_mb']}/{row['allocatable_ram_mb']} MB"
        cpu_str = f"{row['declared_cpu']:.2f}/{row['vcpu']}"
        live_str = "-" if row["live_containers"] is None else str(row["live_containers"])
        cont_str = f"{row['declared_containers']}/{live_str}/{row['max_containers']}"
        default_str = "yes" if row["schedulable_by_default"] else "special"
        print(
            f"{row['node']:<12} {row['tailscale_ip']:<16} {row['probe_status']:<9} "
            f"{default_str:<8} {ram_str:>17} {cpu_str:>10} {cont_str:>15}"
        )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Lightweight Filter -> Score service placement tool for homelab-v2",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    rec = sub.add_parser("recommend", help="Recommend the best host for a service")
    rec.add_argument("--name", default="new-service", help="Service name")
    rec.add_argument("--ram", type=int, default=256, help="RAM budget in MB (default: 256)")
    rec.add_argument("--cpu", type=float, default=0.25, help="CPU cores (default: 0.25)")
    rec.add_argument("--require", action="append", default=[], help="Required capability (repeatable)")
    rec.add_argument("--role", default=None, help="Required node role")
    rec.add_argument("--arch", choices=["amd64", "arm64"], default=None, help="Required CPU arch")
    rec.add_argument("--strategy", choices=["spread", "bin-pack"], default=None, help="Placement strategy")
    rec.add_argument("--anti-affinity", action="append", default=[], help="Avoid co-locating with workload")
    rec.add_argument("--prefer", default=None, help="Preferred node (+10 bonus)")
    rec.add_argument("--exclude", action="append", default=[], help="Exclude node (repeatable)")
    rec.add_argument("--allow-special", action="store_true", help="Include special-purpose nodes")
    rec.add_argument("--offline", action="store_true", help="Skip live Tailscale HTTP/TCP probes")
    rec.add_argument("--json", action="store_true", help="Output JSON")
    rec.add_argument("--config", default=str(DEFAULT_CONFIG), help="Path to nodes.yml")

    st = sub.add_parser("status", help="Show capacity and live probe status for all nodes")
    st.add_argument("--offline", action="store_true", help="Skip live Tailscale probes")
    st.add_argument("--json", action="store_true", help="Output JSON")
    st.add_argument("--config", default=str(DEFAULT_CONFIG), help="Path to nodes.yml")

    val = sub.add_parser("validate", help="Validate nodes.yml schema and reservations")
    val.add_argument("--config", default=str(DEFAULT_CONFIG), help="Path to nodes.yml")

    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    config = load_config(args.config)

    if args.command == "validate":
        errors = validate_config(config)
        if errors:
            for err in errors:
                print(f"ERROR: {err}", file=sys.stderr)
            return 1
        node_count = len(config.get("nodes") or {})
        workload_count = len(config.get("workloads") or {})
        print(f"nodes.yml valid ({node_count} nodes, {workload_count} workloads)")
        return 0

    errors = validate_config(config)
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    if args.command == "status":
        rows = build_status_report(config, offline=args.offline)
        if args.json:
            print(json.dumps({"nodes": rows}, indent=2))
        else:
            _print_status(rows)
        return 0

    if args.command == "recommend":
        result = recommend_placement(
            config,
            name=args.name,
            ram_mb=args.ram,
            cpu=args.cpu,
            requires=args.require,
            role=args.role,
            arch=args.arch,
            strategy=args.strategy,
            anti_affinity=args.anti_affinity,
            prefer=args.prefer,
            exclude=args.exclude,
            allow_special=args.allow_special,
            offline=args.offline,
        )
        if args.json:
            print(json.dumps(result, indent=2))
        else:
            _print_recommend(result)
        return 0 if result["recommended"] is not None else 2

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
