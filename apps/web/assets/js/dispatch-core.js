/**
 * 解析器调度逻辑 —— 纯逻辑，不碰 Node API
 *
 * Node（dispatch.js）和浏览器（extension/src/pod/dispatch-dom.js）加载解析器的
 * 方式不同：Node 用 vm 读磁盘，浏览器靠 <script> 全局变量。
 * 但「怎么识别平台、怎么判可信、怎么路由」必须只有一份，否则又会分裂出
 * 两套行为。所以这里只定义逻辑，把「拿解析器」这件事作为参数注入。
 */

'use strict';

/** 平台名 → 解析器全局变量名 */
const REGISTRY = {
  zkh: { file: 'zkh/index.js', global: 'ZKHParser' },
  alibaba: { file: 'alibaba/index.js', global: 'AlibabaParser' },
  jingdong: { file: 'jingdong/index.js', global: 'JDParser' },
};

/** 平台 → 页面域名特征，用于没有 HTML 时辅助判断 */
const PLATFORM_HOSTS = {
  zkh: ['zkh.com'],
  alibaba: ['1688.com', 'alibaba.com'],
  jingdong: ['jd.com', 'jd.hk'],
};

/**
 * 详情页可信度检查
 *
 * 三个解析器的 parseDetail 都不做页面类型自检：把搜索页喂进去会返回
 * 「页面标题当商品名、筛选器文字当型号」这类垃圾。
 *
 * 用「解析结果是否包含只有详情页才有的结构」判断：属性表或 SKU 变体。
 *
 * @param {object} detail parseDetail 的返回
 * @returns {boolean}
 */
function isCredibleDetail(detail) {
  if (!detail || typeof detail !== 'object') return false;

  // 只认属性表和 SKU 变体。商品 ID 与价格都不行：搜索页解析出的
  // product_id 可能来自页面别处、价格也能拿到，实测两个搜索页样本
  // 用「ID + 价格」判据都会误判通过。
  //
  // 代价：极少数既无属性表也无变体的单 SKU 详情页会被拒绝。
  // 这种情况下落回原生解析器（JS_PARSER_FALLBACK 默认开启），
  // 不影响最终结果。
  const attrCount = Object.keys(detail.attributes || {}).length;
  const variantCount = Array.isArray(detail.sku_variants) ? detail.sku_variants.length : 0;
  if (attrCount > 0 || variantCount > 0) return true;

  // 新版京东详情页是 React 渲染，属性表在页面更下方，
  // 首屏 DOM 里没有。这类页面靠「商品信息齐全」判断：
  // 有标题、有价格、有店铺、有主图。
  //
  // 搜索页不会被误判 —— 搜索页解析出的单条商品没有店铺和主图的组合，
  // 且 product_id 通常为空。
  const title = typeof detail.title === 'string' ? detail.title.trim() : '';
  const hasPrice = typeof detail.price_min === 'number' && detail.price_min > 0;
  const hasShop = typeof detail.shop_name === 'string' && detail.shop_name.trim().length > 0;
  const hasImage = Array.isArray(detail.main_images) && detail.main_images.length > 0;
  const hasId = typeof detail.product_id === 'string' && detail.product_id.length >= 4;

  return title.length >= 4 && hasPrice && hasShop && hasImage && hasId;
}

/**
 * 用注入的加载器构造调度函数集
 * @param {(platform: string) => object|null} getParser
 */
function createDispatch(getParser) {
  /**
   * 从 HTML 检测来源平台
   *
   * 依次问每个解析器的 detect，第一个命中的胜出。
   * 顺序固定（REGISTRY 的键序），避免同一份 HTML 被多个解析器认领时结果抖动。
   */
  function detectPlatform(html) {
    if (!html || html.length < 100) return null;

    for (const platform of Object.keys(REGISTRY)) {
      const parser = getParser(platform);
      if (parser && typeof parser.detect === 'function' && parser.detect(html)) {
        return platform;
      }
    }
    return null;
  }

  /** 从 URL 猜平台（没有 HTML 时的辅助手段） */
  function platformFromUrl(url) {
    if (typeof url !== 'string') return null;
    const lower = url.toLowerCase();
    for (const [platform, hosts] of Object.entries(PLATFORM_HOSTS)) {
      if (hosts.some((h) => lower.includes(h))) return platform;
    }
    return null;
  }

  /** 页面类型：search / detail / null */
  function detectPageType(html, platform) {
    const parser = getParser(platform);
    if (!parser) return null;

    if (typeof parser.detectPageType === 'function') {
      const type = parser.detectPageType(html);
      // 有的解析器用字符串 'unknown' 表示没匹配上，不能当有效值透传，
      // 否则调用方的 `if (!pageType)` 判不住，会拿着 unknown 往下走。
      if (!type || type === 'unknown') return null;
      return type;
    }
    if (parser.isSearchPage && parser.isSearchPage(html)) return 'search';
    if (parser.isDetailPage && parser.isDetailPage(html)) return 'detail';
    return null;
  }

  /** 解析详情页，带可信度检查 */
  function parseDetailSafe(platform, html) {
    const parser = getParser(platform);
    if (!parser) return { detail: null, reason: `no parser for ${platform}` };

    let detail;
    try {
      detail = parser.parseDetail(html);
    } catch (error) {
      return { detail: null, reason: error.message || 'parseDetail threw' };
    }

    if (!detail) return { detail: null, reason: 'parseDetail returned nothing' };
    if (!isCredibleDetail(detail)) {
      return { detail: null, reason: 'html does not look like a detail page' };
    }
    return { detail, reason: null };
  }

  return { detectPlatform, platformFromUrl, detectPageType, parseDetailSafe };
}

// 双格式导出：Node 走 module.exports，浏览器经典脚本挂到 globalThis。
// 扩展里靠 <script> / executeScript 注入，没有 require，只能走全局。
const api = {
  REGISTRY,
  PLATFORM_HOSTS,
  isCredibleDetail,
  createDispatch,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.__PHCore = api;
}