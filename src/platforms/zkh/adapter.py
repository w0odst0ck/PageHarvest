"""
震坤行 (zkh.com) 平台适配器
"""
import logging
import re
import urllib.request
from typing import Optional
from urllib.parse import quote

from core.schema import UnifiedProduct, UnifiedDetail
from core.registry import register
from net.pace import pace_collect, diagnose_html
from net.ua import ua_for_download
from platforms.base import PlatformAdapter
from .search_parser import parse_search_html, raw_to_unified

logger = logging.getLogger(__name__)


@register("震坤行")
class ZhenKunHangAdapter(PlatformAdapter):
    """震坤行平台适配器"""

    @property
    def platform_name(self) -> str:
        return "震坤行"

    # ── URL 模板 ──

    def search_url(self, keyword: str, page: int = 1) -> str:
        params = quote(keyword, safe='')
        return f"https://www.zkh.com/search.html?keywords={params}&page={page}"

    def product_url(self, product_id: str) -> str:
        # /product/detail/ 路由无 WAF（React SPA），优先使用
        return f"https://www.zkh.com/product/detail/{product_id}.html"

    # ── 采集 ──

    def collect_search(self, keyword: str, page: int = 1) -> str:
        url = self.search_url(keyword, page)
        pace_collect("zkh.com")
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": ua_for_download(),
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
            }
        )
        with urllib.request.urlopen(req) as resp:
            return resp.read().decode('utf-8', errors='replace')

    def collect_detail(self, product_id: str) -> str:
        """采集 ZKH 详情页。

        /product/detail/ 路径无 WAF 但返回 React SPA 壳页面（无商品数据），
        真实数据由浏览器通过登录态 API 加载。

        此方法返回 SPA HTML（供检查），完整渲染需使用 Playwright:
            python -m platforms.zkh.collect_detail {product_id}
        """
        url = self.product_url(product_id)
        pace_collect("zkh.com")
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": ua_for_download(),
            }
        )
        with urllib.request.urlopen(req) as resp:
            return resp.read().decode('utf-8', errors='replace')

    # ── 解析 ──

    def parse_search(self, html: str, keyword: str) -> list[UnifiedProduct]:
        # 检测 WAF 拦截
        if 'aliyun_waf' in html or len(html) < 20000:
            # WAF 页面或内容过短，无法解析
            verdict = diagnose_html(html)
            if verdict is not None:
                logger.warning(
                    "ZKH search blocked: layer=%s reason=%s",
                    verdict["layer"], verdict["reason"],
                )
            else:
                logger.warning("ZKH search blocked: HTML diagnosis unavailable")
            return []
        verdict = diagnose_html(html)
        if verdict is not None and verdict["layer"] != "none" and not verdict["retryable"]:
            logger.warning(
                "ZKH search diagnosis: layer=%s reason=%s",
                verdict["layer"], verdict["reason"],
            )
        return raw_to_unified(parse_search_html(html, keyword))

    def parse_detail(self, html: str) -> Optional[UnifiedDetail]:
        """解析 ZKH 详情页 HTML。

        要求输入为浏览器渲染后的完整 HTML（含商品数据）。
        SPA 壳页面（/product/detail/ 直接请求）不含商品数据，返回 None。

        图片 CDN 基础地址: https://private.zkh.com/PRODUCT/BIG/
        """
        # 检测 WAF 拦截
        if 'aliyun_waf' in html or len(html) < 20000:
            return None

        # 检测是否为 SPA 壳（无商品数据）
        if 'proGroupNo' not in html and 'sku-number' not in html and '<title>震坤行工业超市' in html:
            return None

        try:
            from .detail_parser import parse_detail, to_unified_detail
            result = parse_detail(html)
            detail_dict = to_unified_detail(result)
            return UnifiedDetail(**detail_dict)
        except Exception as e:
            logger = __import__('logging').getLogger(__name__)
            logger.warning("ZKH 详情解析失败: %s", e)
            return None
