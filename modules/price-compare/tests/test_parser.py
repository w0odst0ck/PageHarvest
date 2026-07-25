"""
ZKH 搜索页解析器测试

注释：当前 fixture zkh_search.html 是阿里云 WAF 滑块页面（非真实搜索结果）。
待 WAF 绕过方案就绪后重新捕获真实搜索结果覆盖 fixture。

测试策略：纯逻辑测试可跑，数据依赖测试标记 skip。
"""

import sys
from pathlib import Path
import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from platforms.zkh.parser import parse, _parse_initial_data, _parse_dom_only

FIXTURE_DIR = Path(__file__).parent / "fixtures"
FIXTURE_FILE = FIXTURE_DIR / "zkh_search.html"


def _load_fixture() -> str:
    if not FIXTURE_FILE.exists():
        pytest.skip(f"fixture 不存在: {FIXTURE_FILE}")
    return FIXTURE_FILE.read_text(encoding="utf-8")


def _is_valid_fixture() -> bool:
    """检查 fixture 是否包含真实搜索结果（而非 WAF 滑块页）"""
    html = _load_fixture()
    return "proSkuProductName" in html or "productList" in html


# ── fixture 可用才跑的数据测试 ──

@pytest.mark.skipif(not FIXTURE_FILE.exists(), reason="无 fixture")
def test_parse_returns_list():
    html = _load_fixture()
    result = parse(html)
    assert isinstance(result, list)


@pytest.mark.skipif(not _is_valid_fixture(), reason="fixture 非搜索结果页（当前为 WAF 滑块页）")
def test_parse_has_products():
    html = _load_fixture()
    result = parse(html)
    assert len(result) > 0


@pytest.mark.skipif(not _is_valid_fixture(), reason="fixture 非搜索结果页")
def test_first_product_has_required_fields():
    html = _load_fixture()
    result = parse(html)
    first = result[0]
    for field in ["title", "price", "url", "shop"]:
        assert field in first and first[field]


@pytest.mark.skipif(not _is_valid_fixture(), reason="fixture 非搜索结果页")
def test_first_product_price_is_positive():
    html = _load_fixture()
    result = parse(html)
    assert result[0].get("price", 0) > 0


# ── 纯逻辑测试（不依赖 fixture 数据质量）──

def test_parse_initial_data():
    """验证 SSR JSON 提取路径能跑通"""
    html = _load_fixture()
    result = _parse_initial_data(html)
    assert isinstance(result, list)


def test_parse_empty_html():
    assert parse("") == []
    assert parse("<html></html>") == []


def test_parse_error_html():
    assert parse("<html><body><h1>404</h1></body></html>") == []
