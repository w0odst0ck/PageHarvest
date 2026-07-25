#!/usr/bin/env python3
"""
ZKH WAF 手动验证 + 状态保存

打开浏览器 → 访问震坤行 → 手动过滑块 → 保存 storage state。
后续运行 headless 模式直接复用此状态，可绕开 WAF 约 7 天。

用法:
    python3 setup_session.py
    # 完成后正常运行: python3 main.py
"""

import sys
import time
import json
import tempfile
import shutil
from pathlib import Path
from datetime import datetime, timezone

PROJECT_ROOT = Path(__file__).resolve().parent

# 更新 Cookie 路径（匹配 browser.py 的新模式）
COOKIE_FILE = PROJECT_ROOT / "cookies" / "cookies_zkh.json"

SEARCH_URL = "https://www.zkh.com/search.html?keywords=敏华+M-ZFZD-E5W3004"


def check_state_fresh() -> bool:
    """检查保存的 Cookie 是否有效（acw_tc 未过期）"""
    return COOKIE_FILE
    if not cookie_file.exists():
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
                    valid_for = (exp_time - now).total_seconds()
                    days = valid_for / 86400
                    print(f"  acw_tc 过期时间: {exp_time.astimezone()}")
                    print(f"  剩余有效: {days:.1f} 天")
                    return valid_for > 3600
    except Exception:
        pass

    return False


def main():
    print("=" * 50)
    print("ZKH 手动验证 — 状态刷新")
    print("=" * 50)

    # 检查现有状态
    if COOKIE_FILE.exists():
        if check_state_fresh():
            print("\n✅ 当前状态仍然有效，无需重新验证")
            return
        else:
            print("\n⚠️  当前状态已过期或即将过期，需要重新验证\n")

    # 打开浏览器过 WAF
    print("步骤 1: 正在启动浏览器...")
    print("步骤 2: 请在弹出的窗口中完成滑块验证")
    print("步骤 3: 验证通过后回到终端按 Enter 继续\n")

    from playwright.sync_api import sync_playwright

    user_dir = tempfile.mkdtemp(prefix="zkh_session_")

    try:
        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                user_dir,
                headless=False,
                locale="zh-CN",
                timezone_id="Asia/Shanghai",
                viewport={"width": 1920, "height": 1080},
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36"
                ),
                args=[
                    "--disable-blink-features=AutomationControlled",
                    "--no-sandbox",
                    "--disable-dev-shm-usage",
                ],
            )

            page = context.new_page()
            page.goto(SEARCH_URL, wait_until="domcontentloaded", timeout=30000)
            time.sleep(3)

            html = page.content()

            if "滑块" in html:
                print(f"\n⛔ 检测到滑块验证")
                print(f"""
   请在新的窗口中拖动滑块完成验证。

   如果未显示浏览器窗口：
     - Windows/Mac: 直接运行 python3 setup_session.py（不加 xvfb-run）
     - WSL: 需要 WSLg 支持，或 copy 到 Windows 环境运行

   验证完成后回到终端按 Enter 继续...
""")
                try:
                    input("   → 按 Enter 继续...")
                except EOFError:
                    print("   无法读取输入，请在带 GUI 的环境运行此脚本")
                    print("   Windows: python setup_session.py")
                    page.close()
                    context.close()
                    return

                time.sleep(2)

            # 确认是否已经跳过了 WAF
            html = page.content()
            if "滑块" in html:
                print("\n❌ 滑块验证仍未通过，请重试")
                print("   提示: 可能需要多滑动几次，或刷新页面重试")
                page.close()
                context.close()
                return

            # 保存 Cookie（原始 JSON，匹配 browser.py 新模式）
            cookies = context.cookies()
            COOKIE_FILE.parent.mkdir(parents=True, exist_ok=True)
            with open(COOKIE_FILE, "w") as f:
                json.dump(cookies, f, ensure_ascii=False, indent=2)

            cookie_count = len(cookies)

            # 检查 acw_tc 过期时间
            for c in cookies:
                if c["name"] == "acw_tc":
                    exp = c.get("expires", 0)
                    if exp:
                        exp_dt = datetime.fromtimestamp(exp, tz=timezone.utc)
                        days = (exp_dt - datetime.now(timezone.utc)).total_seconds() / 86400
                        print(f"\n  acw_tc 过期时间: {exp_dt.astimezone()}")
                        print(f"  有效期约: {days:.0f} 天")

            print(f"\n✅ Cookie 已保存: {COOKIE_FILE}")
            print(f"   {cookie_count} 个 Cookie")

            # 验证：再多搜一次确认
            print(f"\n📌 验证中: 再用 headless 搜一次...")
            context.close()

            from core.browser import BrowserManager
            from platforms.zkh.crawler import _do_search_via_homepage

            with BrowserManager(headless=True) as bm:
                html2 = _do_search_via_homepage(bm, "敏华 M-ZFZD-E5W3004")
                if html2:
                    from platforms.zkh.parser import parse
                    items = parse(html2)
                    print(f"   ✅ 搜索成功: {len(items)} 个商品")
                else:
                    print(f"   ❌ 搜索仍被拦截")

    finally:
        shutil.rmtree(user_dir, ignore_errors=True)

    print("\n" + "=" * 50)
    print("完成")
    print("=" * 50)


if __name__ == "__main__":
    main()
