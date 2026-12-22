"""Unit tests for the net package."""

import sys
import time
import unittest
from pathlib import Path

_SRC = Path(__file__).resolve().parent.parent
if str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))

from net.guard import guard_url
from net.pace import pace_download, penalize, reward
from net.ua import ua_for_download


def _bf_available() -> bool:
    try:
        import briefnexus  # noqa: F401
    except Exception:
        return False
    return True


class GuardUrlTest(unittest.TestCase):
    def test_data_uri_allowed(self):
        self.assertEqual(guard_url("data:image/png;base64,xxx"), (True, "data-uri"))

    def test_public_image_url_allowed(self):
        ok, _reason = guard_url("https://img10.360buyimg.com/abc.jpg")
        self.assertTrue(ok)

    def test_loopback_blocked(self):
        ok, _reason = guard_url("http://127.0.0.1/x")
        self.assertFalse(ok)

    def test_metadata_endpoint_blocked(self):
        ok, _reason = guard_url("http://169.254.169.254/")
        self.assertFalse(ok)


class PaceTest(unittest.TestCase):
    def test_pace_download_twice(self):
        started = time.monotonic()
        pace_download("unit-test-key")
        pace_download("unit-test-key")
        elapsed = time.monotonic() - started
        if _bf_available():
            self.assertGreaterEqual(elapsed, 0.5)

    def test_penalize_and_reward(self):
        penalize("unit-test-key")
        reward("unit-test-key")


class UserAgentTest(unittest.TestCase):
    def test_ua_for_download_returns_non_empty_string(self):
        ua = ua_for_download()
        self.assertIsInstance(ua, str)
        self.assertTrue(ua)


if __name__ == "__main__":
    unittest.main()
