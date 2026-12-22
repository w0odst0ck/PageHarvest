"""Unit tests for the net package."""

import io
import sys
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

_SRC = Path(__file__).resolve().parent.parent
if str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))

import net.guard as guard_module
from net.guard import guard_url
from net.pace import diagnose_html, pace_collect, pace_download, penalize, reward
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


class GuardDegradedTest(unittest.TestCase):
    """The SSRF guard must fail closed when briefnexus is unavailable."""

    def test_missing_guard_blocks_external_url(self):
        with mock.patch.object(guard_module, "_is_safe_url", None):
            ok, reason = guard_url("http://example.com/a.jpg")
        self.assertFalse(ok)
        self.assertEqual(reason, "briefnexus unavailable; refusing external fetch")

    def test_raising_guard_blocks_external_url(self):
        def _boom(_url):
            raise RuntimeError("guard exploded")

        with mock.patch.object(guard_module, "_is_safe_url", _boom):
            ok, reason = guard_url("http://example.com/a.jpg")
        self.assertFalse(ok)
        self.assertEqual(reason, "briefnexus unavailable; refusing external fetch")

    def test_missing_guard_still_allows_data_uri(self):
        with mock.patch.object(guard_module, "_is_safe_url", None):
            self.assertEqual(guard_url("data:image/png;base64,xxx"), (True, "data-uri"))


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

    def test_pace_collect_twice(self):
        started = time.monotonic()
        pace_collect("unit-test-collect-key")
        pace_collect("unit-test-collect-key")
        elapsed = time.monotonic() - started
        if _bf_available():
            self.assertGreaterEqual(elapsed, 0.5)

    def test_diagnose_html_normal_path(self):
        html = '<html><body>正常内容足够长</body></html>'.ljust(20000, 'x')
        verdict = diagnose_html(html)
        if verdict is None:
            self.skipTest("briefnexus diagnose unavailable")
        self.assertIsInstance(verdict, dict)
        self.assertTrue({
            "layer", "reason", "retryable", "suggestion", "evidence",
        }.issubset(verdict))
        self.assertEqual(verdict["layer"], "none")
        self.assertIsInstance(verdict["evidence"], dict)


class UserAgentTest(unittest.TestCase):
    def test_ua_for_download_returns_non_empty_string(self):
        ua = ua_for_download()
        self.assertIsInstance(ua, str)
        self.assertTrue(ua)


class _FakeResponse:
    def __init__(self, status_code, headers=None, content=b""):
        self.status_code = status_code
        self.headers = headers or {}
        self.content = content


class DownloadRedirectTest(unittest.TestCase):
    """The zip downloader must guard every redirect hop."""

    @classmethod
    def setUpClass(cls):
        import web.app as webapp
        cls.webapp = webapp

    def _run_zip(self, job_id, responses):
        url = "https://img10.360buyimg.com/a.jpg"
        self.webapp.rput(job_id, {
            "_detail_raw": [{"_parsed": {"title": "T", "all_images": [url]}}],
        })
        try:
            with mock.patch.object(self.webapp, "pace_download"), \
                    mock.patch("requests.get", side_effect=responses) as get:
                resp = self.webapp.app.test_client().get(f"/download/{job_id}/zip")
            self.assertEqual(resp.status_code, 200)
            return zipfile.ZipFile(io.BytesIO(resp.data)), get
        finally:
            self.webapp.cleanup(job_id)

    def test_redirect_to_loopback_is_refused(self):
        zf, get = self._run_zip("redirect-blocked", [
            _FakeResponse(302, {"Location": "http://127.0.0.1/evil.jpg"}),
        ])
        self.assertEqual(get.call_count, 1)
        self.assertIn("T/01.txt", zf.namelist())
        self.assertIn("127.0.0.1", zf.read("T/01.txt").decode())

    def test_relative_redirect_is_resolved_and_followed(self):
        zf, get = self._run_zip("redirect-relative", [
            _FakeResponse(302, {"Location": "/b.jpg"}),
            _FakeResponse(200, content=b"image-bytes"),
        ])
        self.assertEqual([c.args[0] for c in get.call_args_list], [
            "https://img10.360buyimg.com/a.jpg",
            "https://img10.360buyimg.com/b.jpg",
        ])
        self.assertIn("T/01.jpg", zf.namelist())
        self.assertEqual(zf.read("T/01.jpg"), b"image-bytes")

    def test_more_than_three_redirects_fail(self):
        zf, get = self._run_zip("redirect-loop", [
            _FakeResponse(302, {"Location": "/1.jpg"}),
            _FakeResponse(302, {"Location": "/2.jpg"}),
            _FakeResponse(302, {"Location": "/3.jpg"}),
            _FakeResponse(302, {"Location": "/4.jpg"}),
        ])
        self.assertEqual(get.call_count, 4)
        self.assertIn("T/01.txt", zf.namelist())
        self.assertIn("too many redirects", zf.read("T/01.txt").decode())


if __name__ == "__main__":
    unittest.main()
