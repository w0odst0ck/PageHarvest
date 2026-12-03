"""
桥接层测试

运行：python -m pytest tests/shared/test_bridge.py -q
需要 Node.js。没有 Node 时全部跳过。
"""

import importlib
import os
import shutil
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "src"))

pytestmark = pytest.mark.skipif(
    shutil.which("node") is None and not os.environ.get("PAGEHARVEST_NODE"),
    reason="需要 Node.js",
)


@pytest.fixture()
def bridge():
    """导入桥接模块，强制开关打开。"""
    os.environ["USE_JS_PARSER"] = "1"
    from api.jsbridge import bridge as module

    importlib.reload(module)
    yield module
    os.environ.pop("USE_JS_PARSER", None)
    module._server.shutdown()


@pytest.fixture()
def entry():
    """导入 entry 层，强制开关打开。"""
    os.environ["USE_JS_PARSER"] = "1"
    import src.api.parser_entry as module

    importlib.reload(module)
    yield module
    os.environ.pop("USE_JS_PARSER", None)


def test_flag_off_by_default():
    os.environ.pop("USE_JS_PARSER", None)
    from api.jsbridge import bridge

    importlib.reload(bridge)
    assert bridge.is_enabled() is False


def test_flag_accepts_common_spellings(bridge):
    for value in ["1", "true", "TRUE", "yes", "on"]:
        os.environ["USE_JS_PARSER"] = value
        assert bridge.is_enabled() is True, value

    for value in ["0", "false", "no", "", "off"]:
        os.environ["USE_JS_PARSER"] = value
        assert bridge.is_enabled() is False, value


def test_platforms_lists_three(bridge):
    names = {p["name"] for p in bridge.platforms()}
    assert names == {"zkh", "alibaba", "jingdong"}


def test_ping(bridge):
    assert bridge._server.request({"cmd": "ping"}).get("pong") is True


def test_unknown_command_returns_error(bridge):
    response = bridge._server.request({"cmd": "nope"})
    assert response["ok"] is False
    assert "unknown cmd" in response["error"]


def test_server_survives_bad_json(bridge):
    # 直接发一行坏 JSON，服务不应挂掉
    proc = bridge._server._ensure_started()
    proc.stdin.write("this is not json\n")
    proc.stdin.flush()
    line = proc.stdout.readline()
    assert '"ok":false' in line

    assert bridge._server.request({"cmd": "ping"}).get("pong") is True


def test_parse_search_returns_unified_products(bridge):
    fixture = REPO_ROOT / "apps" / "web" / "assets" / "test" / "test_search.html"
    if not fixture.exists():
        pytest.skip("缺少样本 HTML")

    html = fixture.read_text(encoding="utf-8")
    products = bridge.parse_search(html)

    assert isinstance(products, list)
    if products:
        from core.schema import UnifiedProduct
        import dataclasses

        fields = {f.name for f in dataclasses.fields(UnifiedProduct)}
        assert set(products[0]) >= fields - {"raw_data"}


def test_detail_rejects_search_page(bridge):
    """搜索页喂给详情解析应被拒绝，而不是返回垃圾数据。"""
    fixture = REPO_ROOT / "apps" / "web" / "assets" / "test" / "test_search.html"
    if not fixture.exists():
        pytest.skip("缺少样本 HTML")

    html = fixture.read_text(encoding="utf-8")
    with pytest.raises(bridge.BridgeError):
        bridge.parse_detail(html)


def test_entry_falls_back_to_native(entry):
    """JS 拒绝时，entry 层应回落到原生解析器，不把异常抛给调用方。"""
    fixture = REPO_ROOT / "apps" / "web" / "assets" / "test" / "test_search.html"
    if not fixture.exists():
        pytest.skip("缺少样本 HTML")

    html = fixture.read_text(encoding="utf-8")
    # 搜索页对原生详情解析器同样无效，返回 None 就是正常回落
    result = entry.parse_detail(html)
    assert result is None or hasattr(result, "platform")


def test_entry_respects_fallback_flag(entry):
    """JS_PARSER_FALLBACK=0 时，JS 失败应直接把异常抛出。"""
    fixture = REPO_ROOT / "apps" / "web" / "assets" / "test" / "test_search.html"
    if not fixture.exists():
        pytest.skip("缺少样本 HTML")

    os.environ["JS_PARSER_FALLBACK"] = "0"
    try:
        html = fixture.read_text(encoding="utf-8")
        with pytest.raises(Exception):
            entry.parse_detail(html)
    finally:
        os.environ.pop("JS_PARSER_FALLBACK", None)

def test_platform_name_is_normalized_to_chinese(entry):
    """JS 用英文平台键，下游按中文名判断。出口必须归一，否则静默走错分支。"""
    assert entry.native_platform("zkh") == "震坤行"
    assert entry.native_platform("alibaba") == "1688"
    assert entry.native_platform("jingdong") == "京东"
    # 已经是中文的、或未知值，原样返回
    assert entry.native_platform("1688") == "1688"
    assert entry.native_platform(None) is None

    assert entry.js_platform("1688") == "alibaba"
    assert entry.js_platform("震坤行") == "zkh"
    assert entry.js_platform("alibaba") == "alibaba"


def test_detect_platform_returns_chinese_names(entry):
    """detect_platform 的返回值必须能被下游按中文名判断。"""
    html = (REPO_ROOT / "apps/web/assets/test/test_detail.html").read_text(encoding="utf-8")
    platform = entry.detect_platform(html)
    assert platform in {"1688", "震坤行", "京东"}, f"未归一：{platform!r}"


def test_detail_platform_matches_detected_platform(entry):
    """UnifiedDetail.platform 与 detect_platform 必须一致，且都是中文名。

    归一化如果只做 detect_platform 一处，detail.platform 会留着英文键，
    下游按平台分支的逻辑照样走错，且不报错。
    """
    html = (REPO_ROOT / "apps/web/assets/test/test_detail.html").read_text(encoding="utf-8")
    platform = entry.detect_platform(html)
    detail = entry.parse_detail(html, platform)

    assert detail is not None, "样本应能解析"
    assert detail.platform in {"1688", "震坤行", "京东"}, f"未归一：{detail.platform!r}"
    assert detail.platform == platform, f"两处不一致：{detail.platform!r} vs {platform!r}"


def test_call_sites_go_through_entry_layer():
    """三个调用点必须经入口层，不能直接 import 原生解析器。

    这个坑踩过一次：入口层写好了、测试全绿，但三个调用点仍然
    直接 from core.detail_parser import，开关根本不起作用。
    桥接测试覆盖不到这种情况，只能靠扫描源码守。
    """
    call_sites = [
        REPO_ROOT / "src/cli/offline.py",
        REPO_ROOT / "src/web/app.py",
        REPO_ROOT / "src/api/engine.py",
    ]

    for path in call_sites:
        source = path.read_text(encoding="utf-8")
        assert "from api.parser_entry import" in source, (
            f"{path.name} 没有经入口层拿解析器，"
            "直接 import core.detail_parser 会绕过 USE_JS_PARSER 开关"
        )
        # 允许出现 core.detail_parser 的地方：注释里提到、或 parser_entry 内部
        for line in source.splitlines():
            stripped = line.strip()
            if stripped.startswith("#"):
                continue
            assert "from core.detail_parser import" not in stripped, (
                f"{path.name} 仍有直接导入：{stripped}"
            )
