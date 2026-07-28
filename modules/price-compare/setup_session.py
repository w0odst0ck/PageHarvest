#!/usr/bin/env python3
"""
ZKH WAF 手动验证 + 状态保存

一次手动过滑块，后续 headless 复用 Cookie 约 7 天。

用法:
    python3 setup_session.py
    # 完成后: python3 main.py
"""

import sys
import time
import json
from pathlib import Path
from datetime import datetime, timezone

PROJECT_ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(PROJECT_ROOT))

COOKIE_FILE = PROJECT_ROOT / "cookies" / "cookies_zkh.json"
HOMEPAGE = "https://www.zkh.com/"

from core.browser import BrowserManager
from platforms.zkh.crawler import search
from platforms.zkh import config as zkh_config
from core.logger import get_logger


def check_state_fresh() -> bool:
    """检查保存的 Cookie 是否有效（acw_tc 未过期）"""
    if not COOKIE_FILE.exists():
        return False
    try:
        with open(COOKIE_FILE) as f:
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
    except Exception as e:
        print(f"  ⚠️  Cookie 文件读取失败: {e}")
    return False


def main():
    print("=" * 50)
    print("ZKH 手动验证 — 状态刷新")
    print("=" * 50)

    # 检查现有状态
    if COOKIE_FILE.exists():
        if check_state_fresh():
            print("\n✅ 当前 Cookie 仍然有效，无需重新验证\n")
            return
        print("\n⚠️  当前 Cookie 已过期\n")
    else:
        print("\n📌 首次运行，需要完成一次手工验证\n")

    # ── 使用 BrowserManager（自动走代理 + 反检测） ──
    with BrowserManager(headless=False) as bm:
        page = bm.new_page("zkh")
        page.goto(HOMEPAGE, wait_until="domcontentloaded", timeout=30000)
        time.sleep(3)

        html = page.content()
        has_waf = "滑块" in html or "验证" in html

        if not has_waf:
            print("\n✅ 页面正常，未检测到 WAF 拦截")
            print("   如果已登录/有缓存 Cookie，自动保存即可\n")
        else:
            print(f"\n⛔ 检测到滑块验证码")
            print(f"   请在弹出的浏览器窗口中完成滑块验证")
            print(f"   完成后回到此终端，按 Enter 继续\n")
            try:
                input("   → 按 Enter 继续...")
            except (EOFError, KeyboardInterrupt):
                print("\n   输入中断，退出")
                return

            time.sleep(2)

            # 确认 WAF 已通过
            html = page.content()
            if "滑块" in html or "验证" in html:
                print("\n❌ 验证未通过，请重试")
                page.close()
                return

        # ── 保存 Cookie（通过 BrowserManager 的 API）──
        bm.save_cookies("zkh")

        print(f"\n✅ Cookie 已保存: {COOKIE_FILE}")

        # 打印 acw_tc 有效期
        if COOKIE_FILE.exists():
            with open(COOKIE_FILE) as f:
                cookies = json.load(f)
            print(f"   {len(cookies)} 个 Cookie")
            for c in cookies:
                if c["name"] == "acw_tc":
                    exp = c.get("expires", 0)
                    if exp:
                        exp_dt = datetime.fromtimestamp(exp, tz=timezone.utc)
                        valid_for = (exp_dt - datetime.now(timezone.utc)).total_seconds()
                        print(f"   acw_tc 有效期: {valid_for/86400:.0f} 天")

        page.close()

    # ── 验证 headless 模式能不能跑 ──
    print(f"\n📌 验证: headless 模式下用保存的 Cookie 搜索...")
    html = search("敏华 M-ZFZD-E5W3004")
    if html and "滑块" not in html and len(html) > 5000:
        from platforms.zkh.parser import parse
        items = parse(html)
        print(f"   ✅ headless 搜索成功: {len(items)} 个商品")
    else:
        print(f"   ❌ headless 搜索仍被拦截 (HTML: {len(html) if html else 0} 字节)")

    print("\n" + "=" * 50)
    print("完成")
    print("=" * 50)


if __name__ == "__main__":
    main()
