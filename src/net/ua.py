"""User-Agent selection for outbound downloads."""

import logging
import threading

logger = logging.getLogger(__name__)

try:
    from briefnexus.antiblock.useragent import UserAgentPool
except Exception:
    UserAgentPool = None
    logger.warning("briefnexus unavailable: User-Agent pool disabled")

_pool = None
_lock = threading.Lock()
_initialized = False
_disabled = False
_init_error = None
_FALLBACK_UA = "Mozilla/5.0"


def _get_pool():
    """Create and return the process-wide UA pool, or None when unavailable."""
    global _pool, _initialized, _disabled, _init_error
    # Fast path mirrors pace.py: publish the pool before the initialized flag.
    if _initialized or _disabled:
        return _pool
    with _lock:
        if _initialized or _disabled:
            return _pool
        if UserAgentPool is None:
            _disabled = True
            return None
        try:
            pool = UserAgentPool()
        except Exception as exc:
            # Degrade permanently and warn once instead of retrying every request.
            _init_error = exc
            _disabled = True
            logger.warning("failed to initialize User-Agent pool; using fallback", exc_info=True)
            return None
        else:
            _pool = pool
            _initialized = True
            return _pool


def ua_for_download() -> str:
    """Return a User-Agent string for image downloads."""
    pool = _get_pool()
    if pool is None:
        return _FALLBACK_UA
    try:
        return pool.pick()
    except Exception:
        logger.warning("failed to pick a User-Agent", exc_info=True)
        return _FALLBACK_UA
