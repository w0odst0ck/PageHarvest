"""
ZKH 平台探测脚本

在 Playwright 浏览器中实际访问震坤行搜索页，输出真实 DOM 结构。
用于验证解析器选择器是否仍然有效，以及发现结构变化。

用法:
    python -m core.probe zkh --keyword "敏华 M-ZFZD-E5W3004"
"""

import sys
import json
import time
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from core.browser import BrowserManager


def _probe_zkh(browser, keyword: str):
    print(f"\n{'='*60}")
    print(f"🔍 震坤行 (ZKH) 平台探测")
    print(f"{'='*60}")

    html = _search_on_zkh(browser, keyword)
    if not html:
        print(f"\n❌ 搜索失败")
        return

    print(f"\n📌 页面分析")
    print(f"   HTML 大小: {len(html)} 字节")

    # 分析 SSR 数据
    _analyze_ssr(html, keyword)

    # DOM 结构分析
    _analyze_dom(html)

    # 保存快照
    _save_html("zkh_probe", keyword, html)
    print(f"\n   HTML 快照已保存")


def _search_on_zkh(browser, keyword: str) -> str | None:
    """在 ZKH 上搜索并返回 HTML"""
    import urllib.parse
    search_url = f"https://www.zkh.com/search.html?keywords={urllib.parse.quote(keyword)}"
    print(f"\n📌 搜索")
    print(f"   关键词: {keyword}")
    print(f"   URL:    {search_url}")

    result = browser.search_render(
        url=search_url,
        platform="zkh",
        wait_timeout=20,
        stealth=True,
    )

    if result.get("blocked"):
        print(f"   ⛔ 被拦截: {result['blocked']}")
        return None

    if result["success"]:
        print(f"   ✅ 搜索成功，{len(result['html'])} 字节")
        print(f"   最终 URL: {result['url']}")
        return result["html"]

    print(f"   ❌ 搜索失败: {result.get('error', '未知')}")
    return None


def _analyze_ssr(html: str, keyword: str):
    """分析 SSR JSON 数据结构"""
    import re

    print(f"\n📌 SSR JSON 数据")

    patterns = [
        (r'window\.__INITIAL_DATA__\s*=\s*(\{.*?\});', "__INITIAL_DATA__"),
        (r'window\.__NUXT__\s*=\s*(\{.*?\});', "__NUXT__"),
    ]

    found = False
    for pattern, name in patterns:
        m = re.search(pattern, html, re.DOTALL)
        if m:
            found = True
            print(f"   ✅ {name} 存在")
            data = m.group(1)
            print(f"      长度: {len(data)} 字符")

            # 提取商品列表
            items = re.findall(
                r'\{"proSkuProductName":\s*"[^"]*"[^}]+proSkuNo[^}]+',
                data
            )
            if items:
                print(f"      商品列表: {len(items)} 条")
                for i, item_str in enumerate(items[:3]):
                    print(f"        [{i+1}] {item_str[:200]}...")
            break

    if not found:
        print(f"   未找到标准 SSR JSON")


def _analyze_dom(html: str):
    """分析 DOM 结构和选择器"""
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "html.parser")
    print(f"\n📌 DOM 结构")

    # 商品容器
    for sel in [".product-item", "[class*='product-item']", ".sku-item",
                "[class*='search-item']", "[class*='goods']"]:
        items = soup.select(sel)
        if len(items) >= 2:
            print(f"   ✅ 商品容器: {sel} → {len(items)} 个")
            # 取第一个分析字段
            first = items[0]
            title = first.select_one("a[title], [class*='title'] a, a")
            price = first.select_one(
                ".sku-price-wrap-new, [class*='price'], [class*='money']"
            )
            print(f"       标题: {'有' if title else '无'}")
            print(f"       价格: {'有' if price else '无'}")
            break
    else:
        print(f"   ⚠ 未匹配到已知商品容器")


def _save_html(prefix: str, keyword: str, html: str):
    out_dir = PROJECT_ROOT / "output" / "probe"
    out_dir.mkdir(parents=True, exist_ok=True)
    safe = keyword[:20].replace(" ", "_").replace("/", "_")
    path = out_dir / f"{prefix}_{safe}.html"
    path.write_text(html[:200000], encoding="utf-8")
    print(f"   HTML: {path}")


def main():
    import argparse

    parser = argparse.ArgumentParser(description="震坤行探测工具")
    parser.add_argument("--keyword", default="敏华 M-ZFZD-E5W3004",
                        help="搜索关键词")
    args = parser.parse_args()

    with BrowserManager(headless=False) as browser:
        _probe_zkh(browser, args.keyword)

    print(f"\n{'='*60}")
    print(f"  探测完成")
    print(f"{'='*60}")


if __name__ == "__main__":
    main()
