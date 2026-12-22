"""Download pacing and throttle memory for outbound requests."""

import logging
import threading
from pathlib import Path

logger = logging.getLogger(__name__)

try:
    from briefnexus.antiblock import AntiblockMemory, Throttle, attach_memory
except Exception:
    AntiblockMemory = None
    Throttle = None
    attach_memory = None
    logger.warning("briefnexus unavailable: download pacing disabled")

_lock = threading.Lock()
_throttle = None
_initialized = False
_disabled = False
_init_error = None

_diagnose_impl = None
_diagnose_checked = False
_diagnose_warned = False


def _memory_path() -> Path:
    """Return the persisted throttle state path under the project data directory."""
    return Path(__file__).resolve().parent.parent.parent / "data" / "antiblock.json"


def _get_throttle():
    """Create and return the process-wide throttle, or None when unavailable."""
    global _throttle, _initialized, _disabled, _init_error
    # Fast path: both flags are only published after successful init, and
    # attribute assignment is atomic under CPython.
    if _initialized or _disabled:
        return _throttle
    with _lock:
        if _initialized or _disabled:
            return _throttle
        if Throttle is None:
            _disabled = True
            return None
        try:
            throttle = Throttle(min_interval=1.0, jitter=0.3)
            path = _memory_path()
            path.parent.mkdir(parents=True, exist_ok=True)
            attach_memory(throttle, AntiblockMemory(str(path)))
        except Exception as exc:
            # Degrade permanently and warn once instead of retrying every request.
            _init_error = exc
            _disabled = True
            logger.warning("failed to initialize throttle; pacing disabled", exc_info=True)
            return None
        else:
            # Publish the instance before the flag so the fast path never
            # observes _initialized with a None throttle.
            _throttle = throttle
            _initialized = True
            return _throttle


def pace_download(key: str = "image-download") -> None:
    """Wait for the throttle slot associated with a download key."""
    throttle = _get_throttle()
    if throttle is not None:
        throttle.wait(key)


def pace_collect(key: str = "collect") -> None:
    """Wait for the throttle slot associated with a collection key."""
    throttle = _get_throttle()
    if throttle is not None:
        throttle.wait(key)


def _load_diagnose():
    """Lazily import the briefnexus HTML diagnoser; warn once on failure."""
    global _diagnose_impl, _diagnose_checked, _diagnose_warned
    if not _diagnose_checked:
        with _lock:
            if not _diagnose_checked:
                try:
                    from briefnexus.antiblock.diagnose import diagnose_html as impl
                except Exception:
                    _diagnose_impl = None
                    if not _diagnose_warned:
                        _diagnose_warned = True
                        logger.warning(
                            "briefnexus diagnose unavailable: HTML diagnostics disabled",
                            exc_info=True,
                        )
                else:
                    _diagnose_impl = impl
                _diagnose_checked = True
    return _diagnose_impl


def diagnose_html(html: str, status: int = 200) -> dict | None:
    """Diagnose a fetched HTML page, returning a plain dict or None.

    Callers keep their own detection logic: None means the diagnosis is
    unavailable or failed, so the caller should fall back to its old checks.
    """
    global _diagnose_warned
    impl = _load_diagnose()
    if impl is None:
        return None
    try:
        verdict = impl(html, status=status)
        layer = getattr(verdict, "layer", None)
        return {
            "layer": getattr(layer, "value", layer),
            "reason": getattr(verdict, "reason", ""),
            "retryable": getattr(verdict, "retryable", False),
            "suggestion": getattr(verdict, "suggestion", ""),
            "evidence": dict(getattr(verdict, "evidence", None) or {}),
        }
    except Exception:
        with _lock:
            should_warn = not _diagnose_warned
            if should_warn:
                _diagnose_warned = True
        if should_warn:
            logger.warning(
                "failed to diagnose HTML; falling back to caller logic",
                exc_info=True,
            )
        return None


def penalize(key: str) -> None:
    """Increase the delay for a download key after a rejected request."""
    throttle = _get_throttle()
    if throttle is not None:
        throttle.penalize(key)


def reward(key: str) -> None:
    """Decrease the delay for a download key after a successful request."""
    throttle = _get_throttle()
    if throttle is not None:
        throttle.reward(key)
