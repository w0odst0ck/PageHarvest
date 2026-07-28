"""
震坤行 — 爬虫模块

两种使用方式：
  1. search(keyword) — 独立调用，自动创建/关闭 page
  2. search_multi(browser, keywords) — 批量搜索，复用一个 page（推荐）

[优化] 复用 page 而非每次新建，减少 WAF 触发次数。参考 crawler-template。
"""

import time

from core.browser import BrowserManager
from . import config
from core.logger import get_logger

log = get_logger()

SEARCH_INPUT_SELECTOR = 'input[placeholder*="请输入产品名称"]'
HOMEPAGE_URL = "https://www.zkh.com/"


def search(keyword: str) -> str | None:
    """独立搜索：自动创建浏览器 + page（单次调用）"""
    with BrowserManager(headless=True) as browser:
        page = browser.new_page(platform="zkh")
        try:
            page.goto(HOMEPAGE_URL, wait_until="domcontentloaded", timeout=20000)
            time.sleep(2)
            _remove_waf(page)
            _fill_and_search(page, keyword)
            html = page.content()
            log.info(config.PLATFORM_NAME, f"成功: {len(html)} 字节")
            return html
        except Exception as e:
            log.error(config.PLATFORM_NAME, f"搜索失败 [{keyword}]: {e}")
            return None
        finally:
            try:
                page.close()
            except Exception:
                pass


def search_multi(browser: BrowserManager, keywords: list[str]) -> list:
    """
    批量搜索：复用同一个 page 完成所有关键词搜索。

    Args:
        browser: 共享 BrowserManager 实例
        keywords: 搜索关键词列表

    Returns:
        [(keyword, html|None, error|None), ...]
    """
    if not keywords:
        return []

    page = browser.new_page(platform="zkh")
    results = []

    try:
        for i, kw in enumerate(keywords):
            try:
                if i == 0:
                    # 首次：加载主页 + 移除 WAF
                    page.goto(HOMEPAGE_URL, wait_until="domcontentloaded", timeout=20000)
                    time.sleep(2)
                    _remove_waf(page)

                _fill_and_search(page, kw)
                html = page.content()
                log.debug(config.PLATFORM_NAME, f"结果页: {page.url[:80]}")
                log.info(config.PLATFORM_NAME, f"成功: {len(html)} 字节")
                results.append((kw, html, None))
            except Exception as e:
                log.error(config.PLATFORM_NAME, f"搜索失败 [{kw}]: {e}")
                results.append((kw, None, str(e)))
    finally:
        try:
            page.close()
        except Exception:
            pass

    return results


def _remove_waf(page):
    """移除 WAF 遮罩 + Ant Design 弹窗"""
    page.evaluate("""() => {
        // 1. 移除 WAF 遮罩
        const el = document.getElementById('waf_nc_block');
        if (el) el.remove();
        // 2. 关闭 Ant Design 模态框（登录/通知弹窗）
        const modal = document.querySelector('.ant-modal-wrap');
        if (modal) {
            const closeBtn = modal.querySelector('.ant-modal-close');
            if (closeBtn) closeBtn.click();
            else modal.remove();
        }
        // 3. 移除所有遮罩层
        document.querySelectorAll('.ant-modal-mask, .ant-modal-wrap').forEach(e => e.remove());
        // 4. 持续监听移除
        new MutationObserver(() => {
            const e = document.getElementById('waf_nc_block');
            if (e) e.remove();
            document.querySelectorAll('.ant-modal-wrap, .ant-modal-mask').forEach(m => m.remove());
        }).observe(document.documentElement, { childList: true, subtree: true });
    }""")


def _fill_and_search(page, keyword: str):
    """在主页搜索框输入关键词并触发搜索"""
    search_input = page.locator(SEARCH_INPUT_SELECTOR)
    search_input.wait_for(timeout=10000)

    # 清空 → 填入
    search_input.click()
    page.keyboard.press('Control+a')
    page.keyboard.press('Delete')
    page.keyboard.type(keyword, delay=80)  # 模拟真人打字
    time.sleep(0.5)

    # 回车
    page.keyboard.press("Enter")
    page.wait_for_load_state("networkidle", timeout=25000)
    time.sleep(2)
