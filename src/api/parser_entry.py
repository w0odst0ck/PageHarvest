"""
解析入口 —— 在原生解析器与 JS 解析器之间切换

三个调用点（web / cli / api）都从这里拿 parse_detail，不直接 import
core.detail_parser。这样开关只在一个地方，红线区（src/core/）不用动。

行为：
- USE_JS_PARSER=1 且桥接可用 → 走 JS 解析器（三条线共用同一份）
- 否则 → 走原生 Python 解析器（原有行为，一个字节没变）
- JS 侧失败时，可配置回落到原生（默认开启回落，避免整个流程中断）

用法：:

    from api.parser_entry import parse_detail, detect_platform
"""

from __future__ import annotations

import logging
import os
from typing import Optional

from core.detail_parser import parse_detail as _native_parse_detail
from core.detail_parser import detect_platform as _native_detect_platform
from core.schema import UnifiedDetail

logger = logging.getLogger(__name__)

ENV_FLAG = "USE_JS_PARSER"
ENV_FALLBACK = "JS_PARSER_FALLBACK"

# 平台名归一。
#
# JS 解析器用英文键（zkh / alibaba / jingdong），原生解析器用中文名
# （震坤行 / 1688 / 京东）。下游（engine / search / cli）一律按中文名判断，
# 如果 JS 侧直接把英文名透出去，所有按平台分支的逻辑都会静默走错分支 ——
# 不报错，只是结果不对，最难查的那种。
#
# 所以这一层统一出口：内部用英文，对外一律中文。
_JS_TO_NATIVE = {"zkh": "震坤行", "alibaba": "1688", "jingdong": "京东"}
_NATIVE_TO_JS = {v: k for k, v in _JS_TO_NATIVE.items()}


def native_platform(name: Optional[str]) -> Optional[str]:
    """英文平台名 → 下游使用的中文名；未知或已是中文的，原样返回。"""
    if not name:
        return name
    return _JS_TO_NATIVE.get(name, name)


def js_platform(name: Optional[str]) -> Optional[str]:
    """中文平台名 → JS 解析器认识的英文键。"""
    if not name:
        return name
    return _NATIVE_TO_JS.get(name, name)

# 桥接层按需导入：没装 Node 的环境不应在 import 阶段就炸
_bridge = None
_bridge_checked = False


def _get_bridge():
    """Return the JS parser backend: shopdom first, local jsbridge fallback."""
    global _bridge, _bridge_checked
    if _bridge_checked:
        return _bridge
    _bridge_checked = True
    try:
        import shopdom as _b

        _bridge = _b
        return _bridge
    except Exception as exc:  # noqa: BLE001 - absent or broken package
        logger.debug("shopdom backend unavailable: %s", exc)

    try:
        from api.jsbridge import bridge as _b

        if not _node_reachable():
            logger.debug("JS 桥接可用但 node 不在 PATH，跳过本地桥")
            _bridge = None
            return _bridge
        _bridge = _b
    except Exception as exc:  # noqa: BLE001 - 缺 Node / 缺模块都归为不可用
        logger.debug("JS 解析器桥接不可用: %s", exc)
        _bridge = None
    return _bridge


def _bridge_available(bridge) -> bool:
    """Check whether the selected bridge backend can serve JS calls."""
    checker = getattr(bridge, "is_available", None)
    if checker is None:
        checker = getattr(bridge, "is_enabled", None)
    if checker is None:
        return True
    try:
        return bool(checker())
    except Exception as exc:  # noqa: BLE001 - probe failures mean unavailable
        logger.debug("JS 解析器可用性检查失败: %s", exc)
        return False


def _node_reachable() -> bool:
    """Cheap PATH check for the node binary (jsbridge fallback backend)."""
    import shutil

    node = os.environ.get("PAGEHARVEST_NODE", "").strip()
    if node:
        return True
    return shutil.which("node") is not None


def js_enabled() -> bool:
    """开关是否开启且桥接真的可用。"""
    value = os.environ.get(ENV_FLAG, "").strip().lower()
    if value not in {"1", "true", "yes", "on"}:
        return False
    bridge = _get_bridge()
    return bridge is not None and _bridge_available(bridge)


def _fallback_allowed() -> bool:
    value = os.environ.get(ENV_FALLBACK, "1").strip().lower()
    return value not in {"0", "false", "no", "off"}


def detect_platform(html: str) -> Optional[str]:
    """识别平台。JS 开启时优先用 JS，失败回落原生。"""
    if not html:
        return None

    if js_enabled():
        bridge = _get_bridge()
        try:
            platform = bridge.detect_platform(html)
            if platform:
                return native_platform(platform)
        except Exception as exc:  # noqa: BLE001
            if not _fallback_allowed():
                raise
            logger.warning("JS 平台检测失败，回落原生: %s", exc)

    return _native_detect_platform(html)


def parse_detail(html: str, platform: Optional[str] = None) -> Optional[UnifiedDetail]:
    """解析详情页。

    JS 开启时用 JS 解析器，失败按 JS_PARSER_FALLBACK 决定是否回落。
    """
    if not html:
        return None

    if js_enabled():
        bridge = _get_bridge()
        try:
            js_pf = js_platform(platform)
            data = bridge.parse_detail(html, platform=js_pf)
            if data:
                if not js_pf and not data.get("platform"):
                    js_pf = bridge.detect_platform(html)
                return _to_unified_detail(_normalize_detail_data(data, js_pf))
        except Exception as exc:  # noqa: BLE001
            if not _fallback_allowed():
                raise
            logger.warning("JS 详情解析失败，回落原生: %s", exc)

    return _native_parse_detail(html, platform)


def _normalize_detail_data(data: dict, platform: Optional[str]) -> dict:
    """Normalize raw shopdom parser output for the UnifiedDetail converter."""
    if not isinstance(data, dict):
        return data

    out = dict(data)
    if not out.get("platform"):
        # Store the native (Chinese) name directly: _to_unified_detail
        # normalizes existing platform values too, but writing the
        # final form here keeps the fallback path unambiguous.
        out["platform"] = native_platform(platform) or "" if platform else ""
    for key in ("product_id", "product_url"):
        if out.get(key) is None:
            out[key] = ""

    if not out.get("spec") and out.get("model"):
        out["spec"] = out["model"]
    if not out.get("product_code") and out.get("sku_code"):
        out["product_code"] = out["sku_code"]
    if not out.get("sku_matrix") and out.get("sku_variants"):
        out["sku_matrix"] = out["sku_variants"]

    for key in ("main_images", "detail_images", "videos"):
        if out.get(key) is None:
            out[key] = []
    if out.get("attributes") is None:
        out["attributes"] = {}
    return out


def _to_unified_detail(data: dict) -> UnifiedDetail:
    """JS 返回的 dict → UnifiedDetail。

    只取 dataclass 认识的字段，多余的丢弃（原始数据已在 raw_data 里）。
    """
    if not isinstance(data, dict):
        raise TypeError(f"expected dict, got {type(data).__name__}")

    known = {f.name for f in UnifiedDetail.__dataclass_fields__.values()}  # type: ignore[attr-defined]
    payload = {k: v for k, v in data.items() if k in known}

    # mapping.js 会把传进去的平台键原样写进 platform 字段，那是英文的
    # （zkh / alibaba / jingdong）。只归一 detect_platform 的返回值不够 ——
    # 下游还会读 UnifiedDetail.platform，两处必须一致，否则按平台分支的
    # 逻辑照样走错，而且没有任何报错。
    if "platform" in payload:
        payload["platform"] = native_platform(payload["platform"])

    return UnifiedDetail(**payload)
