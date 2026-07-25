"""
震坤行平台模块 — 批量比价入口

优化策略:
  [②] 浏览器复用 — 一次搜索会话跑完所有商品
  [③] 关键词去重 — 相同品牌+型号只搜索一次，结果批量映射
  [④] 分层匹配 — T1~T4 结构化字段匹配
"""

import re
from collections import defaultdict

from . import crawler, parser, matcher
from .config import PLATFORM_NAME
from core.browser import BrowserManager
from core.logger import get_logger

log = get_logger()


def run(products: list[dict]) -> dict:
    """
    批量搜索震坤行并比价。

    Args:
        products: loader 输出的标准商品列表

    Returns:
        { platform, results, unmatched, errors }
    """
    results = []
    unmatched = []
    errors = []

    # ── ① 关键词去重 ──
    groups = _dedup_groups(products)
    keywords = list(groups.keys())
    log.info(PLATFORM_NAME,
             f"原始 {len(products)} 条，去重后 {len(keywords)} 个搜索关键词")

    # ── ② 浏览器复用 + page 复用：一次会话+一个 page 完成所有搜索 ──
    with BrowserManager(headless=True) as browser:
        # 批量搜索，复用单个 page
        search_results = crawler.search_multi(browser, keywords)

        for keyword, html, error in search_results:
            group = groups[keyword]

            if error or html is None:
                reason = f"搜索失败: {error or keyword}"
                for p in group:
                    errors.append({"sku": p.get("sku", ""), "reason": reason})
                continue

            # 解析
            candidates = parser.parse(html)
            if not candidates:
                for p in group:
                    unmatched.append({
                        "sku": p.get("sku", ""),
                        "name": p.get("name", ""),
                        "brand": p.get("brand", ""),
                        "model": p.get("model", ""),
                        "reason": "搜索无结果",
                    })
                continue

            # ③ 该组所有商品用同一批候选做匹配
            for p in group:
                match_result = matcher.match(p, candidates)
                if match_result and match_result.get("matched"):
                    results.append(match_result)
                    log.debug(PLATFORM_NAME,
                              f"匹配: {p.get('sku')} → {match_result.get('confidence')}")
                else:
                    reason = match_result.get("reason", "未匹配") if match_result else "未匹配"
                    unmatched.append({
                        "sku": p.get("sku", ""),
                        "name": p.get("name", ""),
                        "brand": p.get("brand", ""),
                        "model": p.get("model", ""),
                        "reason": reason,
                    })

    log.info(PLATFORM_NAME,
             f"完成: 匹配 {len(results)}, 未匹配 {len(unmatched)}, 错误 {len(errors)}")
    return {
        "platform": PLATFORM_NAME,
        "results": results,
        "unmatched": unmatched,
        "errors": errors,
    }


# ── 去重 ──

def _dedup_key(p: dict) -> str:
    """生成去重 key：品牌+型号 或 品牌+名称前12字"""
    brand = (p.get("brand") or "").strip()
    model = (p.get("model") or "").strip()
    name = (p.get("name") or "").strip()
    if brand and model:
        return f"{brand} {model}"
    if brand:
        return f"{brand} {name[:15]}"
    if model:
        return model
    return name[:20]


def _dedup_groups(products: list[dict]) -> dict[str, list[dict]]:
    """按品牌+型号分组去重，返回 { keyword: [products] }"""
    groups = defaultdict(list)
    for p in products:
        key = _dedup_key(p)
        groups[key].append(p)
    return dict(groups)
