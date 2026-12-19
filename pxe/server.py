#!/usr/bin/env python3
"""Zero-dependency HTTP server and live provisioning dashboard for Homelab PXE."""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import http.server
import json
import os
import posixpath
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

STAGE_STEPS = {
    "waiting": 0,
    "installing": 1,
    "post_install": 2,
    "packages": 2,
    "docker": 3,
    "tailscale": 3,
    "firewall": 3,
    "socket_proxy": 3,
    "ready": 4,
}

HTML_DASHBOARD = r"""<!doctype html>
<html lang="en" class="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Homelab PXE Provisioner</title>
  <style>
    :root {
      --bg: #09090b;
      --card: #111115;
      --card-2: #18181f;
      --border: #27272f;
      --text: #f4f4f5;
      --muted: #a1a1aa;
      --cyan: #22d3ee;
      --sky: #38bdf8;
      --emerald: #34d399;
      --amber: #f59e0b;
      --rose: #fb7185;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: radial-gradient(circle at top right, rgba(34,211,238,0.08), transparent 45%),
                  radial-gradient(circle at top left, rgba(56,189,248,0.06), transparent 40%),
                  var(--bg);
      color: var(--text);
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.5;
    }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 24px 20px 48px; }
    .topbar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 16px; padding: 16px 20px; border: 1px solid var(--border);
      background: rgba(17,17,21,0.9); border-radius: 14px; backdrop-filter: blur(10px);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo {
      width: 38px; height: 38px; border-radius: 10px;
      display: grid; place-items: center;
      background: linear-gradient(135deg, rgba(34,211,238,0.2), rgba(56,189,248,0.12));
      border: 1px solid rgba(34,211,238,0.35); color: var(--cyan); font-weight: 700;
    }
    .title { font-size: 16px; font-weight: 600; letter-spacing: -0.01em; }
    .subtitle { font-size: 12px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .pill {
      display: inline-flex; align-items: center; gap: 7px;
      padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 500;
      border: 1px solid var(--border); background: var(--card-2); color: var(--text);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .pill-live { border-color: rgba(52,211,153,0.35); background: rgba(52,211,153,0.1); color: var(--emerald); }
    .dot {
      width: 8px; height: 8px; border-radius: 50%; background: var(--emerald);
      box-shadow: 0 0 0 0 rgba(52,211,153,0.7);
      animation: pulse 1.8s infinite;
    }
    @keyframes pulse {
      0% { box-shadow: 0 0 0 0 rgba(52,211,153,0.65); }
      70% { box-shadow: 0 0 0 8px rgba(52,211,153,0); }
      100% { box-shadow: 0 0 0 0 rgba(52,211,153,0); }
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; margin-top: 18px; }
    .card {
      background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px;
    }
    .card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
    .node-name { font-size: 17px; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .badge {
      padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 600;
      text-transform: uppercase; letter-spacing: 0.04em; border: 1px solid var(--border);
    }
    .badge-waiting { color: var(--muted); background: var(--card-2); }
    .badge-active { color: var(--cyan); background: rgba(34,211,238,0.12); border-color: rgba(34,211,238,0.35); }
    .badge-ready { color: var(--emerald); background: rgba(52,211,153,0.12); border-color: rgba(52,211,153,0.35); }
    .detail { margin: 10px 0 14px; font-size: 13px; color: #d4d4d8; min-height: 20px; }
    .stepper { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; margin-bottom: 14px; }
    .step { display: flex; flex-direction: column; gap: 5px; }
    .bar { height: 5px; border-radius: 999px; background: #27272f; transition: background 0.3s ease; }
    .step.done .bar { background: var(--emerald); }
    .step.current .bar { background: var(--cyan); }
    .step-label { font-size: 10px; color: var(--muted); text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .step.done .step-label { color: #a7f3d0; }
    .step.current .step-label { color: var(--cyan); font-weight: 600; }
    .kv {
      display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
      padding: 10px 12px; border-radius: 10px; background: var(--card-2); border: 1px solid var(--border);
      font-size: 12px;
    }
    .k { color: var(--muted); font-size: 11px; }
    .v { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--text); margin-top: 2px; }
    .ssh-row {
      margin-top: 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 8px 12px; border-radius: 10px; background: #0c0c10; border: 1px solid var(--border);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;
    }
    .btn {
      cursor: pointer; border: 1px solid var(--border); background: var(--card-2); color: var(--text);
      padding: 4px 10px; border-radius: 7px; font-size: 11px; font-weight: 500;
    }
    .btn:hover { border-color: var(--cyan); color: var(--cyan); }
    .lower { display: grid; grid-template-columns: 1.5fr 1fr; gap: 16px; margin-top: 16px; }
    @media (max-width: 820px) { .lower { grid-template-columns: 1fr; } }
    .sec-title { font-size: 13px; font-weight: 600; margin: 0 0 10px; color: var(--text); display: flex; justify-content: space-between; align-items: center; }
    .feed {
      max-height: 290px; overflow-y: auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px; background: #0c0c10; border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;
    }
    .event { display: flex; gap: 10px; padding: 4px 0; border-bottom: 1px solid rgba(39,39,47,0.55); }
    .event:last-child { border-bottom: 0; }
    .ts { color: #71717a; shrink: 0; }
    .tag { color: var(--cyan); min-width: 78px; }
    .checklist { margin: 0; padding-left: 18px; font-size: 12.5px; color: #d4d4d8; display: flex; flex-direction: column; gap: 8px; }
    .checklist code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--cyan); background: #0c0c10; padding: 1px 6px; border-radius: 5px; border: 1px solid var(--border); }
    .muted { color: var(--muted); font-size: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <div class="brand">
        <div class="logo">PXE</div>
        <div>
          <div class="title">Homelab Unattended Bare-Metal Provisioner</div>
          <div class="subtitle" id="netMeta">ProxyDHCP · TFTP · Debian 13 (trixie) · Tailscale</div>
        </div>
      </div>
      <div class="meta">
        <span class="pill pill-live"><span class="dot"></span>LIVE</span>
        <span class="pill" id="uptimePill">uptime 0s</span>
      </div>
    </header>

    <section class="grid" id="nodesGrid"></section>

    <section class="lower">
      <div class="card">
        <h2 class="sec-title">
          <span>Live Provisioning &amp; PXE Feed</span>
          <span class="muted" id="lastRefresh">polling every 2s</span>
        </h2>
        <div class="feed" id="feed"></div>
      </div>

      <div class="card">
        <h2 class="sec-title"><span>Target Machine Checklist</span></h2>
        <ol class="checklist">
          <li>Plug <strong>Ethernet</strong> into the bare-metal box.</li>
          <li>In BIOS (<code>F10</code>): enable <strong>Network / IPv4 PXE Boot</strong> and set <strong>Secure Boot = Disabled</strong>.</li>
          <li>Press <code>F12</code> / <code>F9</code> on boot → select <strong>Network Boot</strong>.</li>
          <li>Pick <code>Install homelab-2</code> (or <code>homelab-3</code>) from the dark boot menu.</li>
          <li>Wait ~5–8 min for OS install + reboot + Tailscale first boot, then press <code>Ctrl+C</code> in the laptop terminal.</li>
        </ol>
      </div>
    </section>
  </div>

  <script>
    const STEPS = ["Waiting", "Debian OS", "First Boot", "Docker + TS", "Ready"];

    function esc(s) {
      return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    }

    function fmtTime(iso) {
      if (!iso) return "—";
      try { return new Date(iso).toLocaleTimeString(); } catch { return iso; }
    }

    function copyCmd(btn, text) {
      navigator.clipboard?.writeText(text);
      const orig = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(() => { btn.textContent = orig; }, 1400);
    }

    function renderNodes(nodes) {
      const grid = document.getElementById("nodesGrid");
      grid.innerHTML = nodes.map(n => {
        const badgeClass = n.stage === "ready" ? "badge-ready" : (n.stage === "waiting" ? "badge-waiting" : "badge-active");
        const stepHtml = STEPS.map((label, idx) => {
          const cls = n.stage === "ready" || idx < n.stepIndex ? "done" : (idx === n.stepIndex && n.stage !== "waiting" ? "current" : "");
          return `<div class="step ${cls}"><div class="bar"></div><div class="step-label">${label}</div></div>`;
        }).join("");
        const sshCmd = `ssh senthil@${n.name}`;
        return `
          <article class="card">
            <div class="card-head">
              <div>
                <div class="node-name">${esc(n.name)}</div>
                <div class="muted">${esc(n.name)}.home.senthil.nz · Debian 13 + Docker</div>
              </div>
              <span class="badge ${badgeClass}">${esc(n.stage.replace("_", " "))}</span>
            </div>
            <div class="detail">${esc(n.detail)}</div>
            <div class="stepper">${stepHtml}</div>
            <div class="kv">
              <div><div class="k">LAN IP</div><div class="v">${esc(n.remoteIp || "Waiting PXE...")}</div></div>
              <div><div class="k">Tailscale IP</div><div class="v">${esc(n.tailscaleIp || "Pending")}</div></div>
              <div><div class="k">Docker Socket Proxy</div><div class="v">${n.tailscaleIp ? esc(n.tailscaleIp) + ":2375" : "Pending"}</div></div>
              <div><div class="k">Updated</div><div class="v">${esc(fmtTime(n.updatedAt))}</div></div>
            </div>
            <div class="ssh-row">
              <span>${esc(sshCmd)}</span>
              <button class="btn" onclick='copyCmd(this, ${JSON.stringify(sshCmd)})'>Copy SSH</button>
            </div>
          </article>
        `;
      }).join("");
    }

    function renderFeed(events, pxeLines) {
      const feed = document.getElementById("feed");
      const items = [
        ...events.map(e => ({ ts: fmtTime(e.at), tag: e.node, msg: e.message })),
        ...pxeLines.map(line => ({ ts: "PXE", tag: "dnsmasq", msg: line }))
      ];
      if (!items.length) {
        feed.innerHTML = `<div class="muted">Waiting for a machine to PXE boot on the LAN...</div>`;
        return;
      }
      feed.innerHTML = items.slice(-40).reverse().map(i =>
        `<div class="event"><span class="ts">${esc(i.ts)}</span><span class="tag">${esc(i.tag)}</span><span>${esc(i.msg)}</span></div>`
      ).join("");
    }

    async function poll() {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        const data = await res.json();
        document.getElementById("netMeta").textContent =
          `Interface ${data.lanIface} (${data.lanIp}:${data.httpPort}) · ProxyDHCP · TFTP · HTTP`;
        document.getElementById("uptimePill").textContent = `uptime ${data.uptimeSec}s`;
        document.getElementById("lastRefresh").textContent = `updated ${new Date().toLocaleTimeString()}`;
        renderNodes(data.nodes || []);
        renderFeed(data.events || [], data.pxeLines || []);
      } catch (err) {
        document.getElementById("lastRefresh").textContent = "reconnecting...";
      }
    }

    poll();
    setInterval(poll, 2000);
  </script>
</body>
</html>
"""


class PxeState:
    def __init__(self, nodes: list[str], lan_iface: str, lan_ip: str, http_port: int, dnsmasq_log: str | None) -> None:
        self._lock = threading.Lock()
        self.started_at = time.monotonic()
        self.lan_iface = lan_iface
        self.lan_ip = lan_ip
        self.http_port = http_port
        self.dnsmasq_log = Path(dnsmasq_log) if dnsmasq_log else None
        self.nodes: dict[str, dict[str, Any]] = {
            name: {
                "name": name,
                "stage": "waiting",
                "stepIndex": 0,
                "detail": "Ready — press F12 on target PC and choose this node",
                "remoteIp": None,
                "tailscaleIp": None,
                "updatedAt": None,
            }
            for name in nodes
        }
        self.events: collections.deque[dict[str, str]] = collections.deque(maxlen=80)

    def _now(self) -> str:
        return dt.datetime.now(dt.timezone.utc).isoformat()

    def _add_event(self, node: str, message: str) -> None:
        self.events.append({"at": self._now(), "node": node, "message": message})

    def mark_preseed_fetch(self, node: str, remote_ip: str) -> None:
        with self._lock:
            entry = self.nodes.setdefault(
                node,
                {"name": node, "stage": "waiting", "stepIndex": 0, "detail": "", "remoteIp": None, "tailscaleIp": None, "updatedAt": None},
            )
            entry["stage"] = "installing"
            entry["stepIndex"] = STAGE_STEPS["installing"]
            entry["detail"] = "Preseed fetched — partitioning disk & installing Debian 13"
            entry["remoteIp"] = remote_ip
            entry["updatedAt"] = self._now()
            self._add_event(node, f"Fetched preseed-{node}.cfg from {remote_ip}")

    def mark_bootstrap_fetch(self, remote_ip: str) -> None:
        with self._lock:
            target = next((n for n in self.nodes.values() if n.get("remoteIp") == remote_ip), None)
            if target is None:
                target = next((n for n in reversed(list(self.nodes.values())) if n.get("stage") == "installing"), None)
            if target is not None:
                target["stage"] = "post_install"
                target["stepIndex"] = STAGE_STEPS["post_install"]
                target["detail"] = "Debian packages installed — staging first-boot script before reboot"
                target["updatedAt"] = self._now()
                self._add_event(target["name"], f"Staged bootstrap-node.sh for {remote_ip}")

    def update_progress(self, node: str, stage: str, detail: str, remote_ip: str, tailscale_ip: str | None) -> None:
        with self._lock:
            entry = self.nodes.setdefault(
                node,
                {"name": node, "stage": "waiting", "stepIndex": 0, "detail": "", "remoteIp": None, "tailscaleIp": None, "updatedAt": None},
            )
            norm_stage = stage if stage in STAGE_STEPS else "docker"
            entry["stage"] = norm_stage
            entry["stepIndex"] = STAGE_STEPS[norm_stage]
            if detail:
                entry["detail"] = detail
            if remote_ip:
                entry["remoteIp"] = remote_ip
            if tailscale_ip:
                entry["tailscaleIp"] = tailscale_ip
            entry["updatedAt"] = self._now()
            self._add_event(node, detail or f"Stage: {norm_stage}")

    def _tail_dnsmasq(self) -> list[str]:
        if not self.dnsmasq_log or not self.dnsmasq_log.is_file():
            return []
        try:
            lines = self.dnsmasq_log.read_text(errors="replace").splitlines()
            interesting = [
                line for line in lines[-80:]
                if any(k in line for k in ("PXE", "DHCP", "TFTP", "sent ", "error"))
            ]
            return interesting[-20:]
        except OSError:
            return []

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "lanIface": self.lan_iface,
                "lanIp": self.lan_ip,
                "httpPort": self.http_port,
                "uptimeSec": int(time.monotonic() - self.started_at),
                "nodes": list(self.nodes.values()),
                "events": list(self.events),
                "pxeLines": self._tail_dnsmasq(),
            }


def make_handler(http_dir: Path, state: PxeState):
    resolved_root = http_dir.resolve()

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def _send_bytes(self, code: int, content_type: str, body: bytes) -> None:
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            path = urlparse(self.path).path
            if path == "/" or path == "/index.html":
                self._send_bytes(200, "text/html; charset=utf-8", HTML_DASHBOARD.encode("utf-8"))
                return
            if path == "/api/state":
                self._send_bytes(200, "application/json; charset=utf-8", json.dumps(state.snapshot()).encode("utf-8"))
                return

            clean = posixpath.normpath(path).lstrip("/")
            if not clean or clean.startswith("..") or "/" in clean:
                self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found\n")
                return

            target = (resolved_root / clean).resolve()
            if target.parent != resolved_root or not target.is_file():
                self._send_bytes(404, "text/plain; charset=utf-8", b"Not Found\n")
                return

            remote_ip = self.client_address[0]
            if clean.startswith("preseed-") and clean.endswith(".cfg"):
                node = clean[len("preseed-") : -len(".cfg")]
                state.mark_preseed_fetch(node, remote_ip)
            elif clean == "bootstrap-node.sh":
                state.mark_bootstrap_fetch(remote_ip)

            self._send_bytes(200, "text/plain; charset=utf-8", target.read_bytes())

        def do_POST(self) -> None:
            path = urlparse(self.path).path
            if path != "/api/progress":
                self._send_bytes(404, "application/json; charset=utf-8", b'{"error":"not_found"}')
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_bytes(400, "application/json; charset=utf-8", b'{"error":"invalid_length"}')
                return
            if length <= 0 or length > 8192:
                self._send_bytes(400, "application/json; charset=utf-8", b'{"error":"invalid_payload_size"}')
                return

            try:
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                self._send_bytes(400, "application/json; charset=utf-8", b'{"error":"invalid_json"}')
                return

            node = str(payload.get("node", "")).strip()
            stage = str(payload.get("stage", "")).strip()
            detail = str(payload.get("detail", "")).strip()
            ts_ip = str(payload.get("tailscaleIp", "")).strip() or None
            if not node or not stage:
                self._send_bytes(400, "application/json; charset=utf-8", b'{"error":"node_and_stage_required"}')
                return

            state.update_progress(node, stage, detail, self.client_address[0], ts_ip)
            self._send_bytes(200, "application/json; charset=utf-8", b'{"ok":true}')

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description="Homelab PXE HTTP & live UI server")
    parser.add_argument("--bind", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8088)
    parser.add_argument("--dir", required=True)
    parser.add_argument("--iface", default="eth0")
    parser.add_argument("--lan-ip", default="127.0.0.1")
    parser.add_argument("--nodes", default="homelab-2 homelab-3")
    parser.add_argument("--dnsmasq-log", default="")
    args = parser.parse_args()

    node_list = [n for n in args.nodes.split() if n]
    state = PxeState(node_list, args.iface, args.lan_ip, args.port, args.dnsmasq_log or None)
    server = http.server.ThreadingHTTPServer((args.bind, args.port), make_handler(Path(args.dir), state))
    server.daemon_threads = True
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
