/**
 * 页内解析器
 *
 * 这个文件连同 shared 的解析器一起被 chrome.scripting.executeScript 注入到
 * 目标页面里执行 —— service worker 没有 DOMParser，必须借页面的 DOM 环境。
 *
 * 注入顺序由 background.js 保证：dispatch-core → 三个解析器 → 本文件。
 * 所以这里用到的 __PHCore / ZKHParser 等都已经在页面全局上了。
 */

(() => {
  // 诊断信息随结果一起返回，失败时 popup 能显示卡在哪一步
  const diag = {};

  const core = globalThis.__PHCore;
  if (!core) {
    return { ok: false, error: '调度层未加载', diag: { step: 'core', globals: {
      dispatchCore: typeof globalThis.__PHCore,
      mapping: typeof globalThis.__PHMapping,
      zkh: typeof globalThis.ZKHParser,
      alibaba: typeof globalThis.AlibabaParser,
      jingdong: typeof globalThis.JDParser,
    } } };
  }

  // 解析器是 const 词法绑定，本身不挂 globalThis；所以每个解析器脚本
  // 末尾都显式挂了一次（见 shared/parsers/*/index.js 结尾）。
  // 这里直接按名取即可，不需要 eval。
  function getParser(platform) {
    const entry = core.REGISTRY[platform];
    if (!entry) return null;
    return globalThis[entry.global] || null;
  }

  const dispatch = core.createDispatch(getParser);

  const html = document.documentElement ? document.documentElement.outerHTML : '';
  diag.htmlLength = html.length;
  if (!html) return { ok: false, error: '页面内容为空', diag };

  const byHtml = dispatch.detectPlatform(html);
  const byUrl = dispatch.platformFromUrl(location.href || '');
  const platform = byHtml || byUrl;
  diag.detectByHtml = byHtml;
  diag.detectByUrl = byUrl;
  if (!platform) {
    return { ok: false, error: '当前页面不是支持的平台（震坤行 / 1688 / 京东）', diag };
  }

  const parser = getParser(platform);
  diag.parserLoaded = !!parser;
  if (!parser) return { ok: false, platform, error: `解析器未加载：${platform}`, diag };

  const pageType = dispatch.detectPageType(html, platform);
  diag.pageType = pageType;
  if (!pageType) {
    return { ok: false, platform, error: '无法判断页面类型（搜索页还是详情页）', diag };
  }

  try {
    if (pageType === 'search') {
      const items = parser.parseSearch(html) || [];
      if (!items.length) {
        return { ok: false, platform, pageType, error: '没有解析到商品，页面结构可能变了' };
      }
      return { ok: true, platform, pageType, data: items };
    }

    const { detail, reason } = dispatch.parseDetailSafe(platform, html);

    // 京东新版页面是 React 渲染，HTML 里没有商品 ID 的痕迹，
    // 但页面 URL 本身就是来源（item.jd.com/<sku>.html）。
    if (detail && !detail.product_id && platform === 'jingdong') {
      const m = (location.href || '').match(/item\.jd\.com\/(\d+)/);
      if (m) detail.product_id = m[1];
    }
    if (!detail) {
      // 诊断：把原始解析结果的关键字段带出来，
      // 才能判断是「解析不出东西」还是「被可信度检查拒了」
      let raw = null;
      try {
        const r = parser.parseDetail(html) || {};
        raw = {
          title: (r.title || '').slice(0, 40),
          price_min: r.price_min,
          shop_name: r.shop_name,
          product_id: r.product_id,
          images: (r.main_images || []).length,
          attrs: Object.keys(r.attributes || {}).length,
          skus: (r.sku_variants || []).length,
        };
      } catch (e) {
        raw = { error: e.message };
      }
      diag.rawParse = raw;
      return { ok: false, platform, pageType, error: `详情页解析失败：${reason}`, diag };
    }

    // 三个平台的字段名不一致：1688 用 spec，京东用 model。
    // 不归一会导致导出 Excel 时表头不同、同一批数据对不上。
    const mapping = globalThis.__PHMapping;
    const unified = mapping
      ? mapping.toUnifiedDetail(detail, platform, location.href || '')
      : detail;

    return { ok: true, platform, pageType, data: [unified] };
  } catch (error) {
    return { ok: false, platform, pageType, error: error instanceof Error ? error.message : String(error) };
  }
})();
