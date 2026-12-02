/**
 * 页内解析器
 *
 * 这个文件连同 phcore 的解析器一起被 chrome.scripting.executeScript 注入到
 * 目标页面里执行 —— service worker 没有 DOMParser，必须借页面的 DOM 环境。
 *
 * 注入顺序由 background.js 保证：dispatch-core → 三个解析器 → 本文件。
 * 所以这里用到的 __PHCore / ZKHParser 等都已经在页面全局上了。
 */

(() => {
  const core = globalThis.__PHCore;
  if (!core) return { ok: false, error: '调度层未加载' };

  // 解析器脚本用 `const ZKHParser = ...` 声明。const 是词法绑定，
  // 不挂在 globalThis 上，所以 globalThis['ZKHParser'] 取不到。
  // 间接 eval 在全局作用域求值，能看见这些绑定。
  function getParser(platform) {
    const entry = core.REGISTRY[platform];
    if (!entry) return null;
    try {
      return (0, eval)(entry.global) || null;
    } catch {
      return null;
    }
  }

  const dispatch = core.createDispatch(getParser);

  const html = document.documentElement ? document.documentElement.outerHTML : '';
  if (!html) return { ok: false, error: '页面内容为空' };

  const platform =
    dispatch.detectPlatform(html) || dispatch.platformFromUrl(location.href || '');
  if (!platform) {
    return { ok: false, error: '当前页面不是支持的平台（震坤行 / 1688 / 京东）' };
  }

  const parser = getParser(platform);
  if (!parser) return { ok: false, platform, error: `解析器未加载：${platform}` };

  const pageType = dispatch.detectPageType(html, platform);
  if (!pageType) {
    return { ok: false, platform, error: '无法判断页面类型（搜索页还是详情页）' };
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
    if (!detail) {
      return { ok: false, platform, pageType, error: `详情页解析失败：${reason}` };
    }
    return { ok: true, platform, pageType, data: [detail] };
  } catch (error) {
    return { ok: false, platform, pageType, error: error.message || '解析异常' };
  }
})();
