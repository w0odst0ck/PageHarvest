"""
桥接层测试

运行：python -m pytest phcore/tests/test_bridge.py -q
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

pytestmark = pytest.mark.skipif(
    shutil.which("node") is None and not os.environ.get("PAGEHARVEST_NODE"),
    reason="需要 Node.js",
)


@pytest.fixture()
def bridge():
    """导入桥接模块，强制开关打开。"""
    os.environ["USE_JS_PARSER"] = "1"
    from phcore import bridge as module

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
    from phcore import bridge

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
    fixture = REPO_ROOT / "site" / "assets" / "test" / "test_search.html"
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
    fixture = REPO_ROOT / "site" / "assets" / "test" / "test_search.html"
    if not fixture.exists():
        pytest.skip("缺少样本 HTML")

    html = fixture.read_text(encoding="utf-8")
    with pytest.raises(bridge.BridgeError):
        bridge.parse_detail(html)


def test_entry_falls_back_to_native(entry):
    """JS 拒绝时，entry 层应回落到原生解析器，不把异常抛给调用方。"""
    fixture = REPO_ROOT / "site" / "assets" / "test" / "test_search.html"
    if not fixture.exists():
        pytest.skip("缺少样本 HTML")

    html = fixture.read_text(encoding="utf-8")
    # 搜索页对原生详情解析器同样无效，返回 None 就是正常回落
    result = entry.parse_detail(html)
    assert result is None or hasattr(result, "platform")


def test_entry_respects_fallback_flag(entry):
    """JS_PARSER_FALLBACK=0 时，JS 失败应直接把异常抛出。"""
    fixture = REPO_ROOT / "site" / "assets" / "test" / "test_search.html"
    if not fixture.exists():
        pytest.skip("缺少样本 HTML")

    os.environ["JS_PARSER_FALLBACK"] = "0"
    try:
        html = fixture.read_text(encoding="utf-8")
        with pytest.raises(Exception):
            entry.parse_detail(html)
    finally:
        os.environ.pop("JS_PARSER_FALLBACK", None)