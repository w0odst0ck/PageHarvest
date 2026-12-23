"""Tests for the shopdom-backed JS parser path in parser_entry."""

import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from api import parser_entry

FIXTURE = ROOT / "apps" / "web" / "assets" / "test" / "test_search.html"


class ShopdomEntryTest(unittest.TestCase):
    def setUp(self):
        self.html = FIXTURE.read_text(encoding="utf-8")
        self._reset_bridge_cache()

    def tearDown(self):
        self._reset_bridge_cache()

    @staticmethod
    def _reset_bridge_cache():
        parser_entry._bridge = None
        parser_entry._bridge_checked = False

    def test_detect_platform_js_path(self):
        with mock.patch.dict(os.environ, {"USE_JS_PARSER": "1"}, clear=False):
            self._reset_bridge_cache()
            platform = parser_entry.detect_platform(self.html)
        self.assertEqual(platform, "1688")

    def test_fallback_when_js_disabled(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("USE_JS_PARSER", None)
            self._reset_bridge_cache()
            self.assertFalse(parser_entry.js_enabled())
            native_platform = parser_entry.detect_platform(self.html)

        with mock.patch.dict(os.environ, {"USE_JS_PARSER": "1"}, clear=False):
            self._reset_bridge_cache()
            js_platform = parser_entry.detect_platform(self.html)

        self.assertIsNotNone(native_platform)
        self.assertEqual(native_platform, "1688")
        self.assertEqual(native_platform, js_platform)

    def test_shopdom_import_error_falls_back(self):
        with mock.patch.dict(os.environ, {"USE_JS_PARSER": "1"}, clear=False), \
                mock.patch.dict(sys.modules, {"shopdom": None}):
            self._reset_bridge_cache()
            platform = parser_entry.detect_platform(self.html)
        self.assertEqual(platform, "1688")


if __name__ == "__main__":
    unittest.main()
