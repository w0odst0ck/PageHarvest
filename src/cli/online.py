"""
在线采集入口 — 公开代码，用户自部署

依赖: selenium ≥4.18.1 或 undetected-chromedriver ≥3.5.0

用法:
    python -m cli.online --keyword 螺丝刀 --pages 3 --platform 京东
    python -m cli.online -k 投光灯 -p 5 -o ./data/1688/

完整文档参见 README.md
"""

import argparse
import logging
import sys

logging.basicConfig(
    level=logging.INFO,
    format="%(levelname)s  %(message)s",
)
logger = logging.getLogger(__name__)


def main():
    parser = argparse.ArgumentParser(
        description="PageHarvest 在线采集 — 多平台搜索页采集+解析",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="示例:\n"
        "  python -m cli.online -k 螺丝刀 -p 3 --platform 京东\n"
        "  python -m cli.online -k 投光灯 -p 5 --platform 1688 -o ./data/1688/",
    )
    parser.add_argument("--keyword", "-k", required=True, help="搜索关键词")
    parser.add_argument("--pages", "-p", type=int, default=1, help="采集页数")
    parser.add_argument("--platform", "-P", required=True,
                        choices=["1688", "京东", "震坤行"],
                        help="目标平台")
    parser.add_argument("--output", "-o", default="./data", help="数据输出目录")

    args = parser.parse_args()

    from core.pipeline import SearchPipeline

    try:
        pipeline = SearchPipeline(args.platform, args.output)
        products = pipeline.run(args.keyword, pages=args.pages)
    except Exception as e:
        logger.error("采集失败: %s", e)
        sys.exit(1)

    print(f"\n✅ 采集完成: {len(products)} 个商品")
    print(f"   输出目录: {args.output}")


if __name__ == "__main__":
    main()
