"""
Playwright 浏览器管理器

统一管理浏览器生命周期。每个实例独立管理自己的 playwright/browser，
不再使用全局单例，消除线程安全和引用计数问题。

模式来源: crawler-template PATTERNS.md
  - Cookie 持久化使用原始 JSON 而非 storage_state（更可控）
  - add_init_script + evaluate 双注入确保反检测生效
"""

import json
import time
import os
from pathlib import Path
from typing import Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
COOKIE_DIR = PROJECT_ROOT / "cookies"

# 代理解析（缓存代理地址）
_PROXY = ""

def _resolve_proxy():
    """获取代理地址，优先级: config.PROXY_URL > HTTPS_PROXY > http_proxy > 直连"""
    global _PROXY
    if _PROXY:
        return _PROXY
    try:
        from importlib import import_module
        cfg = import_module("config")
        if getattr(cfg, "PROXY_URL", ""):
            _PROXY = cfg.PROXY_URL
            return _PROXY
    except Exception:
        pass
    for var in ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]:
        val = os.environ.get(var, "")
        if val:
            _PROXY = val
            return _PROXY
    return ""

# ── 反检测脚本 ──
STEALTH_JS = """
Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh', 'en'] });
window.chrome = { runtime: {} };
window.navigator.permissions.query = (p) => (
    p.name === 'notifications'
        ? Promise.resolve({ state: Notification.permission })
        : window.navigator.permissions.query.__proto__.call(window.navigator.permissions, p)
);
"""

ZKH_WAF_JS = """
(function() {
    const rm = () => { const e = document.getElementById('waf_nc_block'); if(e) e.remove(); };
    rm();
    new MutationObserver(() => rm()).observe(document.documentElement, { childList: true, subtree: true });
})();
"""


class BrowserManager:
    """Playwright 浏览器管理器（每个实例独立管理）。"""

    def __init__(self, headless: bool = True):
        self.headless = headless
        self._playwright = None
        self._browser = None
        self._context = None

    def __enter__(self):
        from playwright.sync_api import sync_playwright
        self._playwright = sync_playwright().start()
        self._browser = self._playwright.chromium.launch(
            headless=self.headless,
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
            ],
        )
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self._close_context()
        if self._browser:
            try:
                self._browser.close()
            except Exception:
                pass
            self._browser = None
        if self._playwright:
            try:
                self._playwright.stop()
            except Exception:
                pass
            self._playwright = None

    def restart(self, headless: bool | None = None):
        """重启浏览器，可选切换有头/无头模式。"""
        self.__exit__(None, None, None)
        if headless is not None:
            self.headless = headless
        self.__enter__()
        return self

    def _cookie_path(self, platform: str) -> Path:
        return COOKIE_DIR / f"cookies_{platform}.json"

    def _ensure_context(self, platform: str = "zkh"):
        if self._context:
            return
        if self._browser is None:
            raise RuntimeError("BrowserManager 未启动")

        ctx_kwargs = {
            "locale": "zh-CN",
            "timezone_id": "Asia/Shanghai",
            "viewport": {"width": 1920, "height": 1080},
            "user_agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/126.0.0.0 Safari/537.36"
            ),
        }
        proxy_url = _resolve_proxy()
        if proxy_url:
            ctx_kwargs["proxy"] = {"server": proxy_url}
        self._context = self._browser.new_context(**ctx_kwargs)
        # 注入反检测脚本（add_init_script 作用在未来导航的页面上）
        self._context.add_init_script(STEALTH_JS)
        self._context.add_init_script(ZKH_WAF_JS)
        # 加载持久化 Cookie
        self._load_cookies(platform)

    def _close_context(self):
        if self._context:
            try:
                self._context.close()
            except Exception:
                pass
            self._context = None

    # ── Cookie 管理 ──

    def _load_cookies(self, platform: str):
        """从 JSON 加载 Cookie（context.add_cookies 模式）"""
        path = self._cookie_path(platform)
        if not path.exists():
            return
        try:
            with open(path) as f:
                cookies = json.load(f)
            self._context.add_cookies(cookies)
        except Exception as e:
            print(f"  ⚠️  Cookie 加载失败: {e}")

    def save_cookies(self, platform: str = "zkh"):
        """保存 Cookie 到 JSON 文件"""
        if not self._context:
            print("  ⚠️  浏览器未启动，无法保存 Cookie")
            return
        COOKIE_DIR.mkdir(parents=True, exist_ok=True)
        cookies = self._context.cookies()
        path = self._cookie_path(platform)
        with open(path, "w") as f:
            json.dump(cookies, f, ensure_ascii=False, indent=2)

    def delete_cookies(self, platform: str = "zkh"):
        """删除持久化 Cookie（重新登录时用）"""
        path = self._cookie_path(platform)
        if path.exists():
            path.unlink()

    def has_cookies(self, platform: str = "zkh") -> bool:
        return self._cookie_path(platform).exists()

    # ── 页面管理 ──

    def new_page(self, platform: str = "zkh"):
        """
        创建新页面，带反检测脚本双注入。
        add_init_script → 未来导航页生效
        evaluate       → 当前页立即生效
        """
        self._ensure_context(platform)
        page = self._context.new_page()
        # add_init_script 会在所有新导航时执行，无需再加 evaluate
        page.add_init_script(STEALTH_JS + ZKH_WAF_JS)
        return page

    # ── 渲染模式 ──

    def search_render(self, url: str, platform: str = "zkh",
                      wait_timeout: int = 30) -> dict:
        """打开页面 → 等渲染 → 返回 HTML"""
        page = self.new_page(platform)
        result = {"success": False, "html": None, "error": None,
                  "url": None, "blocked": None}

        try:
            page.goto(url, wait_until="domcontentloaded",
                      timeout=wait_timeout * 1000)
            time.sleep(2)
            html = page.content()
            result["url"] = page.url

            blocked = self._check_blocked(html)
            if blocked:
                result["blocked"] = blocked
                result["html"] = html
            else:
                result["success"] = True
                result["html"] = html

        except Exception as e:
            result["error"] = str(e)
            try:
                result["url"] = page.url
            except Exception:
                pass
        finally:
            page.close()

        return result

    # ── 工具 ──

    @staticmethod
    def _check_blocked(html: str) -> Optional[str]:
        if not html:
            return "空页面"
        text = html.lower()
        keywords = [
            "验证码", "滑块", "人机验证", "captcha", "verify",
            "访问受限", "请求太频繁", "身份验证",
            "很抱歉", "访问出错", "系统检测到",
            "请滑动", "拖动滑块", "安全验证",
        ]
        for kw in keywords:
            if kw.lower() in text:
                return kw
        return None
