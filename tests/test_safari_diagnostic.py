"""Cover the subprocess failure path in the live Safari evidence writer."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

script = Path(__file__).resolve().parents[1] / "scripts" / "verify-live-safari.py"
spec = importlib.util.spec_from_file_location("verify_live_safari", script)
safari = importlib.util.module_from_spec(spec)
spec.loader.exec_module(safari)


class SafariDiagnosticTest(unittest.TestCase):
    def test_compact_storefront_behind_safari_toolbar_tip(self):
        screen = "GymDrobe\nSearch for Protein\nView Bookmarks, Share Menu, and Open Tabs\ngymdrobe.com"
        self.assertTrue(safari.storefront_visible(screen))
        self.assertFalse(safari.storefront_visible("Search for Protein\ngymdrobe.com"))
        self.assertFalse(safari.storefront_visible("GymDrobe\nSearch for Protein"))
        self.assertFalse(safari.storefront_visible("gymdrobe.com\nView Bookmarks, Share Menu, and Open Tabs"))

    def test_customer_home_and_saved_catalogue_require_both_host_and_shopping_ui(self):
        for copy in ("Explore the catalogue\n390 saved products",
                     "THE WORKOUT EDIT\nHome Categories Brands Help",
                     "All products\nStudio collection\nMove freely",
                     "THE WORKOUT EDIT\nOffers Home Play Account"):
            with self.subTest(copy=copy):
                self.assertTrue(safari.storefront_visible(copy + "\nwww.gymdrobe.com"))
                self.assertFalse(safari.storefront_visible(copy))
                self.assertFalse(safari.storefront_visible(copy + "\nnotgymdrobe.com"))
                self.assertFalse(safari.storefront_visible(copy + "\ngymdrobe.com.invalid"))
        self.assertFalse(safari.storefront_visible("gymdrobe.com\nTHE WORKOUT EDIT"))
        self.assertFalse(safari.storefront_visible("gymdrobe.com\nBrowse only\nOrdering paused"))
        self.assertFalse(safari.storefront_visible("gymdrobe.com\nAll products"))

    def test_simulator_timeout_is_reported_without_losing_prior_results(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            failure = subprocess.TimeoutExpired(["xcrun", "swiftc"], 55, stderr=b"compiler timeout \xff")
            env = {"GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted",
                   "GITHUB_STEP_SUMMARY": str(output / "summary.md")}
            with (patch.object(safari.platform, "system", return_value="Darwin"),
                  patch.dict(os.environ, env),
                  patch.object(safari, "OUT", output),
                  patch.object(safari, "check_trust", return_value={}),
                  patch.object(safari, "desktop", return_value={"version": "fixture", "url": safari.HOME,
                                                                "secureContext": True, "icons": []}),
                  patch.object(safari, "mobile", side_effect=failure)):
                self.assertEqual(safari.main(), 1)
            results = json.loads((output / "report.json").read_text())["checks"]
            self.assertTrue(results["Desktop Safari"]["passed"])
            self.assertFalse(results["iPhone Safari"]["passed"])
            self.assertIn("timed out after 55 seconds", results["iPhone Safari"]["detail"])
            self.assertIn("compiler timeout", results["iPhone Safari"]["detail"])
            self.assertIn("iPhone Safari", (output / "summary.md").read_text())
