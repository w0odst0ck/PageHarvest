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


def ua_for_download() -> str:
    """Return a User-Agent string for image downloads."""
    global _pool
    if UserAgentPool is None:
        return "Mozilla/5.0"
    try:
        if _pool is None:
            with _lock:
                if _pool is None:
                    _pool = UserAgentPool()
        return _pool.pick()
    except Exception:
        logger.warning("failed to pick a User-Agent", exc_info=True)
        return "Mozilla/5.0"
