"""URL safety checks for outbound downloads."""

import logging

logger = logging.getLogger(__name__)

_UNAVAILABLE = "briefnexus unavailable; refusing external fetch"

try:
    from briefnexus.core.urlguard import is_safe_url as _is_safe_url
except Exception:
    _is_safe_url = None
    logger.warning("briefnexus unavailable: external fetches will be refused")


def guard_url(url: str) -> tuple[bool, str]:
    """Return whether a URL is safe to fetch and the reason for the verdict."""
    if url.startswith("data:"):
        return True, "data-uri"
    if not url.lower().startswith(("http://", "https://")):
        return False, "unsupported-scheme"
    if _is_safe_url is None:
        return False, _UNAVAILABLE
    try:
        ok, reason = _is_safe_url(url)
    except Exception:
        logger.warning("URL guard check failed: %s", url, exc_info=True)
        return False, _UNAVAILABLE
    return bool(ok), str(reason or "")
