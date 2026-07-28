"""
工厂评分引擎 — 搜索页数据维度评分 → 筛选 Top N

在搜索完成之后、产品目录采集之前执行。
只用搜索页已有的数据（不需要打开详情页），打一轮分，只采高分工厂。

评分维度：
  - 认证等级: 超级工厂=30, 实力商家=20, 普通=5
  - 开店年限: min(years/10, 1) * 15
  - 响应率 ×15（来自最新 factory_snapshot）
  - 履约率 ×15（来自最新 factory_snapshot）
  - 回头率 ×10（来自最新 factory_snapshot）
  - 行家精选标签: +10
  - 金牌货盘: +5
  合计 = 100

用法：
    python -m engine.scorer --top 10
"""

import argparse
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import DB_PATH
from core.db import MonitorDB

logger = logging.getLogger(__name__)

# 认证等级权重
CERT_WEIGHTS = {
    "超级工厂": 30,
    "实力商家": 20,
    "普通": 5,
}
DEFAULT_CERT_WEIGHT = 5
YELLOW_TAG_BONUS = 10
GOLD_MEDAL_BONUS = 5
YEAR_MAX = 10

# scored_rank 列（如不存在则添加）
_SCORED_RANK_COL = "scored_rank INTEGER"


def _ensure_scored_rank_column(db: MonitorDB):
    """确保 factories 表有 scored_rank 列。"""
    cols = [row["name"] for row in db.conn.execute("PRAGMA table_info(factories)")]
    if "scored_rank" not in cols:
        db.conn.execute("ALTER TABLE factories ADD COLUMN scored_rank INTEGER")
        db.conn.commit()
        logger.info("已添加 scored_rank 列到 factories 表")


def _safe_rate(val):
    """安全取信誉率，None/0 返回 0"""
    return val if val is not None and val > 0 else 0.0


def _score_factory(f) -> int:
    """计算单家工厂的评分（0-100）

    维度：cert 30 + years 15 + 响应率 15 + 履约率 15 + 回头率 10
         + 标签 10 + 货盘 5 = 100
    """
    score = 0

    # 1. 认证等级（0-30）
    cert = (f["cert_level"] or "").strip()
    score += CERT_WEIGHTS.get(cert, DEFAULT_CERT_WEIGHT)

    # 2. 开店年限（0-15）
    years = f["years_on_1688"] or 0
    score += int(min(years / YEAR_MAX, 1.0) * 15)

    # 3. 响应率（0-15） — 来自 factory_snapshots
    score += int(_safe_rate(f.get("response_rate")) * 15)

    # 4. 履约率（0-15） — 来自 factory_snapshots
    score += int(_safe_rate(f.get("fulfillment_rate")) * 15)

    # 5. 回头率（0-10） — 来自 factory_snapshots
    score += int(_safe_rate(f.get("repurchase_rate")) * 10)

    # 6. 行家精选标签（0-10）
    if f["has_yellow_tag"]:
        score += YELLOW_TAG_BONUS

    # 7. 金牌货盘（0-5）
    if f["gold_medal_rank"]:
        score += GOLD_MEDAL_BONUS

    return min(score, 100)


def score_factories(db: MonitorDB, top_n: int = 10) -> list[dict]:
    """
    对所有 active 工厂评分，写入 scored_rank，返回排名列表。

    Returns:
        [{"rank", "factory_id", "shop_name", "score"}, ...]
    """
    _ensure_scored_rank_column(db)

    # JOIN factories 与最新 factory_snapshot 获取响应率/履约率/回头率
    factories = db.conn.execute("""
        SELECT f.*, fs.response_rate, fs.fulfillment_rate, fs.repurchase_rate
        FROM factories f
        LEFT JOIN (
            SELECT factory_id, response_rate, fulfillment_rate, repurchase_rate,
                   ROW_NUMBER() OVER (PARTITION BY factory_id ORDER BY snapshot_time DESC) AS rn
            FROM factory_snapshots
        ) fs ON f.id = fs.factory_id AND fs.rn = 1
        WHERE f.status = 'active'
        ORDER BY f.id
    """).fetchall()

    scored = []

    for f in factories:
        s = _score_factory(f)
        scored.append({
            "factory_id": f["id"],
            "shop_name": f["shop_name"],
            "score": s,
            "cert_level": f["cert_level"],
            "years": f["years_on_1688"],
        })

    # 按评分降序排名
    scored.sort(key=lambda x: x["score"], reverse=True)

    # 写入 scored_rank
    for rank, item in enumerate(scored, start=1):
        db.conn.execute(
            "UPDATE factories SET scored_rank = ? WHERE id = ?",
            (rank if rank <= top_n else None, item["factory_id"])
        )
    db.conn.commit()

    logger.info("评分完成: %d 家工厂, Top %d:", len(scored), top_n)
    for rank, item in enumerate(scored[:top_n], start=1):
        logger.info("  #%d  %s  (%d分  %s  %d年)",
                    rank,
                    item["shop_name"][:25],
                    item["score"], item["cert_level"], item["years"])

    return scored


def main():
    parser = argparse.ArgumentParser(description="工厂评分引擎")
    parser.add_argument("--top", type=int, default=10,
                        help="保留 Top N 家")
    args = parser.parse_args()

    db = MonitorDB(DB_PATH)
    db.ensure_schema()

    scored = score_factories(db, top_n=args.top)
    print(f"\n  评分完成: {len(scored)} 家工厂, 保留 Top {args.top}")
    print(f"\n  Top {args.top}:")
    for i, item in enumerate(scored[:args.top], 1):
        print(f"  #{i:<3} {item['shop_name'][:30]:<30} {item['score']:>2}分  "
              f"{item['cert_level']}")

    db.close()


if __name__ == "__main__":
    main()
