"""
解析器桥接 —— 让 Python 侧调用 core/ 下的 JS 解析器

三条线（CLI / 网页 / 扩展）共用同一份解析器，Python 通过本模块调用，
不直接 import JS。

设计要点：
- 常驻进程模式：Node 启动约 0.6 秒，逐个文件起进程在批量场景不可接受。
  这里维持一个长连接子进程，用换行分隔的 JSON 通信。
- 开关：环境变量 USE_JS_PARSER=1 才启用。默认关闭，旧路径照常工作，
  出问题可立即切回。
- 失败降级：Node 不可用、超时、返回异常时抛 BridgeError，
  由调用方决定是否回落到原生解析器。

用法::

    from core.bridge import is_enabled, parse_detail, parse_search, detect_platform

    if is_enabled():
        detail = parse_detail(html)
"""

from __future__ import annotations

import atexit
import json
import logging
import os
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any

logger = logging.getLogger("phcore.bridge")

# ── 配置 ──

ENV_FLAG = "USE_JS_PARSER"
ENV_NODE = "PAGEHARVEST_NODE"
ENV_TIMEOUT = "PAGEHARVEST_NODE_TIMEOUT"

DEFAULT_TIMEOUT_SEC = 30.0

# core/ 目录（本文件所在目录）
# shared/ 在仓库根目录，桥接模块在 src/api/jsbridge/ —— 两者不同层。
# 往上三级回到仓库根，再进 shared/。
_CORE_DIR = Path(__file__).resolve().parents[3] / "shared"
_REPO_ROOT = _CORE_DIR.parent
_SERVER_JS = _CORE_DIR / "server.js"
_SERVER_JS_FALLBACK = Path(__file__).resolve().parent / "server.js"


class BridgeError(RuntimeError):
    """桥接层失败。调用方应据此回落到原生解析器。"""


def is_enabled() -> bool:
    """USE_JS_PARSER 是否开启。

    只认 "1" / "true" / "yes"（不区分大小写），避免 "0" 被当成真值。
    """
    value = os.environ.get(ENV_FLAG, "").strip().lower()
    return value in {"1", "true", "yes", "on"}


def _node_binary() -> str:
    override = os.environ.get(ENV_NODE, "").strip()
    if override:
        return override

    found = shutil.which("node")
    if not found:
        raise BridgeError(
            "node not found in PATH. Install Node.js or set PAGEHARVEST_NODE."
        )
    return found


def _timeout() -> float:
    raw = os.environ.get(ENV_TIMEOUT, "").strip()
    if not raw:
        return DEFAULT_TIMEOUT_SEC
    try:
        value = float(raw)
    except ValueError:
        return DEFAULT_TIMEOUT_SEC
    return value if value > 0 else DEFAULT_TIMEOUT_SEC


# ── 常驻进程 ──


class _NodeServer:
    """常驻 Node 解析服务。

    协议：每行一个 JSON 请求，每行一个 JSON 响应。
    请求 {"cmd": "detect"|"parse"|"platforms", "html"?: str, ...}
    """

    def __init__(self) -> None:
        self._proc: subprocess.Popen[str] | None = None
        self._stderr_tail: list[str] = []
        self._lock = threading.Lock()

    def _ensure_started(self) -> subprocess.Popen[str]:
        if self._proc is not None and self._proc.poll() is None:
            return self._proc

        if not _SERVER_JS.exists():
            raise BridgeError(f"server script missing: {_SERVER_JS}")

        node = _node_binary()
        try:
            proc = subprocess.Popen(  # noqa: S603 - 固定参数，无 shell
                [node, str(_SERVER_JS)],
                cwd=str(_REPO_ROOT),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                # stderr 必须持续读走。管道缓冲区约 64KB，Node 的警告或
                # 未捕获异常写满后，Node 会阻塞在 stderr 写操作上，
                # 连带 stdout 也不再有响应，Python 侧就卡死。
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                bufsize=1,
            )
        except OSError as exc:
            raise BridgeError(f"failed to start node: {exc}") from exc

        self._stderr_tail: list[str] = []
        if proc.stderr is not None:
            drain = threading.Thread(
                target=self._drain_stderr, args=(proc,), daemon=True
            )
            drain.start()

        self._proc = proc
        logger.debug("node 解析服务已启动 (pid=%s)", proc.pid)
        return proc

    def _drain_stderr(self, proc: subprocess.Popen[str]) -> None:
        """持续读走 stderr，保留最后几行用于报错。"""
        assert proc.stderr
        for line in proc.stderr:
            text = line.rstrip()
            if not text:
                continue
            self._stderr_tail.append(text)
            del self._stderr_tail[:-20]
            logger.debug("node stderr: %s", text)

    def request(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            proc = self._ensure_started()
            assert proc.stdin and proc.stdout

            line = json.dumps(payload, ensure_ascii=False)
            try:
                proc.stdin.write(line + "\n")
                proc.stdin.flush()
            except (BrokenPipeError, OSError) as exc:
                self._reset()
                raise BridgeError(f"node pipe closed: {exc}") from exc

            response = self._read_line(proc)
            if response is None:
                tail = " | ".join(self._stderr_tail[-3:]) if self._stderr_tail else ""
                self._reset()
                raise BridgeError(f"node returned no response{f': {tail}' if tail else ''}")
            return response

    def _read_line(self, proc: subprocess.Popen[str]) -> dict[str, Any] | None:
        """读一行响应。

        用线程做超时：readline 本身不支持超时。
        """
        assert proc.stdout
        result: list[str | None] = [None]

        def _reader() -> None:
            try:
                result[0] = proc.stdout.readline()  # type: ignore[union-attr]
            except Exception:  # noqa: BLE001 - 读取失败统一视为无响应
                result[0] = None

        worker = threading.Thread(target=_reader, daemon=True)
        worker.start()
        worker.join(_timeout())

        if worker.is_alive():
            self._reset()
            raise BridgeError(f"node timed out after {_timeout():.0f}s")

        raw = result[0]
        if not raw:
            return None

        try:
            return json.loads(raw)
        except json.JSONDecodeError as exc:
            raise BridgeError(f"invalid json from node: {raw[:200]}") from exc

    def _reset(self) -> None:
        proc = self._proc
        self._proc = None
        if proc is None:
            return
        try:
            if proc.stdin:
                proc.stdin.close()
            proc.kill()
            proc.wait(timeout=5)
        except Exception:  # noqa: BLE001 - 清理阶段的失败不应打扰调用方
            pass

    def shutdown(self) -> None:
        with self._lock:
            self._reset()


_server = _NodeServer()
atexit.register(_server.shutdown)


# ── 公开接口 ──


def _call(payload: dict[str, Any]) -> dict[str, Any]:
    if not is_enabled():
        raise BridgeError(f"{ENV_FLAG} is not enabled")

    response = _server.request(payload)
    if not response.get("ok"):
        raise BridgeError(response.get("error") or "node parse failed")
    return response


def detect_platform(html: str) -> str | None:
    """识别 HTML 属于哪个平台。返回 zkh / alibaba / jingdong 或 None。"""
    if not html:
        return None
    response = _call({"cmd": "detect", "html": html})
    return response.get("platform")


def detect_page_type(html: str, platform: str | None = None) -> str | None:
    """识别页面类型。返回 search / detail 或 None。"""
    if not html:
        return None
    payload: dict[str, Any] = {"cmd": "detect", "html": html}
    if platform:
        payload["platform"] = platform
    response = _call(payload)
    return response.get("pageType")


def parse_detail(html: str, platform: str | None = None, url: str | None = None) -> dict | None:
    """解析详情页，返回 UnifiedDetail 形状的 dict。"""
    if not html:
        return None
    payload: dict[str, Any] = {"cmd": "parse", "html": html, "type": "detail"}
    if platform:
        payload["platform"] = platform
    if url:
        payload["url"] = url
    return _call(payload).get("detail")


def parse_search(html: str, platform: str | None = None) -> list[dict]:
    """解析搜索页，返回 UnifiedProduct 形状的 dict 列表。"""
    if not html:
        return []
    payload: dict[str, Any] = {"cmd": "parse", "html": html, "type": "search"}
    if platform:
        payload["platform"] = platform
    return _call(payload).get("products") or []


def platforms() -> list[dict]:
    """列出 JS 侧支持的平台。"""
    return _call({"cmd": "platforms"}).get("platforms") or []