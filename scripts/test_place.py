"""Unit tests for scripts/place.py."""

from __future__ import annotations

import copy
import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import place  # noqa: E402


class PlacementTests(unittest.TestCase):
    def setUp(self) -> None:
        self.config = place.load_config(REPO_ROOT / "nodes.yml")

    def _base_config(self) -> dict:
        cfg = copy.deepcopy(self.config)
        cfg["workloads"] = {
            name: w
            for name, w in cfg["workloads"].items()
            if w.get("node") == "homelab"
            or name in ("homelab-2-socket-proxy", "homelab-3-socket-proxy")
        }
        return cfg

    def test_validate_real_nodes_yml(self) -> None:
        errors = place.validate_config(self.config)
        self.assertEqual(errors, [])

    def test_default_spread_prefers_homelab2_over_homelab(self) -> None:
        result = place.recommend_placement(
            self._base_config(),
            name="demo-api",
            ram_mb=512,
            cpu=0.5,
            offline=True,
        )
        winner = result["recommended"]
        self.assertIsNotNone(winner)
        self.assertEqual(winner["node"], "homelab-2")

        candidate_nodes = [c["node"] for c in result["candidates"]]
        self.assertIn("homelab", candidate_nodes)
        self.assertIn("homelab-3", candidate_nodes)
        self.assertNotIn("home-pc", candidate_nodes)
        self.assertNotIn("pi", candidate_nodes)

    def test_spread_balances_to_homelab3_after_homelab2_workload(self) -> None:
        cfg = self._base_config()
        cfg["workloads"]["big-worker"] = {
            "node": "homelab-2",
            "ram_mb": 2048,
            "cpu": 1.0,
            "role": "apps",
        }
        result = place.recommend_placement(
            cfg,
            name="second-api",
            ram_mb=512,
            cpu=0.5,
            offline=True,
        )
        self.assertEqual(result["recommended"]["node"], "homelab-3")

    def test_bin_pack_prefers_homelab2_when_already_used(self) -> None:
        cfg = self._base_config()
        cfg["workloads"]["existing-app"] = {
            "node": "homelab-2",
            "ram_mb": 5120,
            "cpu": 0.5,
            "role": "apps",
        }
        result = place.recommend_placement(
            cfg,
            name="packed-api",
            ram_mb=512,
            cpu=0.5,
            strategy="bin-pack",
            offline=True,
        )
        self.assertEqual(result["recommended"]["node"], "homelab-2")

    def test_require_postgres_selects_homelab(self) -> None:
        result = place.recommend_placement(
            self.config,
            name="db-backed-api",
            ram_mb=256,
            cpu=0.25,
            requires=["postgres"],
            offline=True,
        )
        self.assertEqual(result["recommended"]["node"], "homelab")
        self.assertEqual(len(result["candidates"]), 1)

    def test_require_gpu_selects_home_pc(self) -> None:
        result = place.recommend_placement(
            self.config,
            name="ai-inference",
            ram_mb=2048,
            cpu=1.0,
            requires=["gpu"],
            offline=True,
        )
        self.assertEqual(result["recommended"]["node"], "home-pc")
        self.assertEqual(len(result["candidates"]), 1)

    def test_anti_affinity_steers_away_from_colocated_workload(self) -> None:
        cfg = self._base_config()
        cfg["workloads"]["existing-worker"] = {
            "node": "homelab-2",
            "ram_mb": 256,
            "cpu": 0.25,
            "role": "apps",
        }
        result = place.recommend_placement(
            cfg,
            name="replica-worker",
            ram_mb=256,
            cpu=0.25,
            anti_affinity=["existing-worker"],
            offline=True,
        )
        self.assertEqual(result["recommended"]["node"], "homelab-3")

    def test_oversized_ram_request_returns_no_eligible_nodes(self) -> None:
        result = place.recommend_placement(
            self.config,
            name="giant-app",
            ram_mb=99999,
            cpu=1.0,
            offline=True,
        )
        self.assertIsNone(result["recommended"])
        self.assertEqual(result["candidates"], [])
        reasons = {r["node"]: r["reason"] for r in result["rejected"]}
        self.assertIn("RAM cap exceeded", reasons["homelab-2"])
        self.assertIn("RAM cap exceeded", reasons["homelab-3"])


if __name__ == "__main__":
    unittest.main()
