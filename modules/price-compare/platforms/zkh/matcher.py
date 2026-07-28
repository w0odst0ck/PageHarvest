"""
震坤行 商品匹配模块 — T1~T4 分层匹配

从搜索结果的候选列表中匹配目标商品（询价单品）。
利用 ZKH SSR JSON 中的结构化字段（SKU/品牌/型号）做分层比对。

匹配层级:
  T1 [100%]  — SKU 精确匹配
  T2 [90%]   — 品牌 + 型号全匹配
  T3 [60%]   — 品牌匹配 + 型号部分匹配
  T4 [30%]   — 标题模糊匹配
"""

import re
import logging
from typing import Optional

from . import config

log = logging.getLogger(config.PLATFORM_NAME)


def match(target: dict, candidates: list[dict]) -> Optional[dict]:
    """
    从搜索结果中匹配目标商品。

    Args:
        target: 询价单品，含 sku/brand/model/name
        candidates: parser.parse() 返回的候选商品列表

    Returns:
        成功: { "sku": str, "price": float, "title": str, "url": str,
                "shop": str, "confidence": str, "matched": True }
        失败: { "sku": str, "matched": False, "reason": str }
    """
    if not candidates:
        return _unmatched(target, "搜索无结果")

    target_sku = _clean(target.get("sku", ""))
    target_brand = _clean(target.get("brand", ""))
    target_model = _clean(target.get("model", ""))

    if not target_sku and not target_brand and not target_model:
        return _unmatched(target, "无 SKU/品牌/型号信息，无法匹配")

    best = None
    best_tier = 0

    for c in candidates:
        tier, detail = _score(target_brand, target_model, target_sku, c)
        if tier > best_tier:
            best_tier = tier
            best = c

    if best:
        return {
            "sku": target.get("sku", ""),
            "price": best.get("price"),
            "title": best.get("title", ""),
            "url": best.get("url", ""),
            "shop": best.get("shop", ""),
            "confidence": _tier_label(best_tier),
            "matched": True,
        }

    return _unmatched(target, "候选列表中无匹配商品")


# ── 分层评分 ──

def _score(brand: str, model: str, target_sku: str, candidate: dict) -> tuple[int, str]:
    """返回 (tier_level, reason)"""
    c_title = _clean(candidate.get("title", ""))
    c_brand = _clean(candidate.get("brand", ""))
    c_model = _clean(candidate.get("model", ""))
    c_sku = _clean(candidate.get("sku", ""))

    # T1: SKU 精确匹配（目标 SKU 与候选 SKU 比较）
    if target_sku and c_sku and c_sku == target_sku:
        return 100, "SKU精确匹配"

    # T2: 品牌+型号全匹配（候选 JSON 有独立字段）
    if c_brand and c_model:
        if brand and model and brand in c_brand and model == c_model:
            return 90, "品牌+型号全匹配"

    # T3: 品牌匹配 + 型号部分命中
    if brand and model:
        # 型号在标题中被截断、含副型号等场景
        if (brand in c_title or (c_brand and brand in c_brand)):
            if model in c_title or (c_model and model in c_model):
                return 60, "品牌匹配+型号部分匹配"

    # T4: 标题模糊
    score = 0
    if brand and brand in c_title:
        score += 20
    if model and model in c_title:
        score += 20
    if brand and c_brand and brand in c_brand:
        score += 15
    if model and c_model and model == c_model:
        score += 15
    # 要求至少型号出现在标题中，且总分 >= 40
    if model and model in c_title and score >= 30:
        return 30, f"标题模糊匹配(score={score})"
    if score >= 40:
        return 30, f"标题模糊匹配(score={score})"

    return 0, "不匹配"


# ── 辅助 ──

def _tier_label(tier: int) -> str:
    if tier >= 90:
        return "高"
    if tier >= 50:
        return "中"
    return "低"


def _clean(s: str) -> str:
    """清理品牌/型号：标准化空白、转小写（保留单空格分隔）"""
    if not s:
        return ""
    return re.sub(r"\s+", " ", s).strip().lower()


def _unmatched(target: dict, reason: str) -> dict:
    return {
        "sku": target.get("sku", ""),
        "matched": False,
        "reason": reason,
    }
