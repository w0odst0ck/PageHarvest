"""
震坤行 — 爬虫模块

两种使用方式：
  1. search(keyword) — 独立调用，自动创建/关闭 page
  2. search_multi(browser, keywords) — 批量搜索，复用一个 page（推荐）

[优化] 复用 page 而非每次新建，减少 WAF 触发次数。参考 crawler-template。
"""

from core.browser import BrowserManager
from . import config
from core.logger import get_logger

log = get_logger()

SEARCH_INPUT_SELECTOR = 'input[placeholder*="请输入产品名称"]'
HOMEPAGE_URL = "https://www.zkh.com/"


def search(keyword: str) -> str | None:
    """独立搜索：自动创建浏览器 + page（单次调用）"""
    with BrowserManager(headless=True) as browser:
        html, _ = _do_search(browser, keyword)
        return html


def search_multi(browser: BrowserManager, keywords: list[str]) -> list:
    """
    批量搜索：复用一个 page 完成所有关键词搜索。
    减少 page 创建次数，降低 WAF 触发概率。

    Args:
        browser: 共享 BrowserManager 实例
        keywords: 搜索关键词列表

    Returns:
        [(keyword, html|None, error|None), ...]
    """
    results = []
    page = None

    for kw in keywords:
        need_close = False
        try:
            html, page_obj = _do_search(browser, kw, reused_page=page)
            if page is None and page_obj is not None:
                page = page_obj  # 持有首次创建的 page
            results.append((kw, html, None))
        except Exception as e:
            results.append((kw, None, str(e)))

    if page:
        try:
            page.close()
        except Exception:
            pass

    return results


def _do_search(browser: BrowserManager, keyword: str,
               reused_page=None):
    """
    主页搜索框流程：加载主页 → 输入关键词 → 回车 → 取 HTML。

    Args:
        browser: BrowserManager
        keyword: 搜索词
        reused_page: 复用已有 page（None 则新建）

    Returns:
        (html|None, page) — page 遇到关键字复用逻辑时返回
    """
    import time
    log.debug(config.PLATFORM_NAME, f"搜索: {keyword}")

    own_page = reused_page is None
    page = reused_page or browser.new_page(platform="zkh")

    try:
        if own_page:
            # 首次：加载主页 + 移除 WAF 遮罩
            page.goto(HOMEPAGE_URL, wait_until="domcontentloaded", timeout=20000)
            time.sleep(2)
            _remove_waf(page)

        # 输入关键词 → 搜索
        _fill_and_search(page, keyword)

        html = page.content()
        result_url = page.url
        log.debug(config.PLATFORM_NAME, f"结果页: {result_url[:80]}")
        log.info(config.PLATFORM_NAME, f"成功: {len(html)} 字节")

        return html, page if own_page else None

    except Exception as e:
        log.error(config.PLATFORM_NAME, f"失败 [{keyword}]: {e}")
        return None, page if own_page else None
    finally:
        if own_page and reused_page is None:
            try:
                page.close()
            except Exception:
                pass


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
    import time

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
