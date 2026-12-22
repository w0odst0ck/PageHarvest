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
