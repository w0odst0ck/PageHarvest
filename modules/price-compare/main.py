"""price-compare 入口 — 震坤行比价调度器"""

import os
import sys
import json
from pathlib import Path
from datetime import datetime, timezone

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

import config as global_config
from core.loader import load
from core.exporter import export
from core.logger import get_logger
from platforms.zkh import run as zkh_run

log = get_logger()


def _check_session():
    """启动时检查 WAF 会话状态"""
    cookie_file = Path(PROJECT_ROOT) / "cookies" / "cookies_zkh.json"
    if not cookie_file.exists():
        print("\n⚠️  未检测到 ZKH 登录会话")
        print("   首次使用请运行: python3 setup_session.py")
        print("   会在浏览器中打开震坤行，手动过滑块后保存状态\n")
        return False

    try:
        with open(cookie_file) as f:
            cookies = json.load(f)
        for c in cookies:
            if c["name"] == "acw_tc":
                expires = c.get("expires", 0)
                if expires > 0:
                    exp_time = datetime.fromtimestamp(expires, tz=timezone.utc)
                    now = datetime.now(timezone.utc)
                    remaining = (exp_time - now).total_seconds()
                    if remaining < 0:
                        days = abs(remaining) / 86400
                        print(f"\n⚠️  ZKH 会话已过期 ({days:.0f} 天前)")
                        print(f"   请运行: python3 setup_session.py 刷新\n")
                        return False
                    elif remaining < 3600:
                        print(f"\n⚠️  ZKH 会话即将过期 ({remaining/60:.0f} 分钟后)")
                        return True
                    else:
                        log.info("MAIN", f"ZKH 会话有效 ({remaining/86400:.1f} 天)")
                        return True
        print("\n⚠️  会话文件缺少 acw_tc 标记，可能无效\n")
        return False
    except Exception as e:
        print(f"\n⚠️  会话文件读取失败: {e}\n")
        return False


def main():
    log.info("MAIN", "=" * 50)
    log.info("MAIN", "price-compare 启动 — ZKH-only")
    log.info("MAIN", f"输入: {global_config.INPUT_FILE}")

    # 检查 WAF 会话
    if not _check_session():
        sys.exit(1)

    # 1. 加载询价单
    input_path = os.path.join(PROJECT_ROOT, global_config.INPUT_FILE)
    if not os.path.exists(input_path):
        log.error("MAIN", f"输入文件不存在: {input_path}")
        sys.exit(1)

    products = load(input_path)
    if not products:
        log.error("MAIN", "无商品数据，退出")
        sys.exit(1)

    log.info("MAIN", f"加载 {len(products)} 条商品")

    # 2. 跑 ZKH 比价
    log.info("MAIN", "--- 开始: 震坤行 ---")
    results = zkh_run(products)

    matched = len(results.get('results', []))
    unmatched = len(results.get('unmatched', []))
    errors = len(results.get('errors', []))
    log.info("MAIN", f"震坤行: 匹配 {matched}, 未匹配 {unmatched}, 错误 {errors}")

    # 3. 输出比价表
    output_dir = os.path.join(PROJECT_ROOT, global_config.OUTPUT_DIR)
    export(products, {"震坤行": results}, output_dir)

    log.info("MAIN", "比价完成 ✅")
    log.info("MAIN", "=" * 50)


if __name__ == '__main__':
    main()
