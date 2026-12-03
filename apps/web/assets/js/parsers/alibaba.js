/*
 * ⚠️ 自动生成，不要直接改这个文件。
 * 真源：shared/parsers/alibaba/index.js
 * 同步：node tools/sync-site-parsers.js
 */
/**
 * 1688 (Alibaba) 搜索页 + 详情页解析器
 *
 * 纯 DOM 解析，不加载外部资源。
 * 支持原始 1688 HTML 以及浏览器保存的 SingleFile / 完整页面。
 *
 * 搜索页输出: 商品列表 [{ title, price, sales, link, images, ... }]
 * 详情页输出: 单品详情 { title, price_min, price_max, brand, attributes, ... }
 */

'use strict';

const AlibabaParser = (() => {

  // ── 平台检测 ──

  function detect(html) {
    return html.includes('detail.1688.com/offer/') ||
           html.includes('cbu01.alicdn.com') ||
           html.includes('s.1688.com/selloffer') ||
           html.includes('1688.com') && (
             html.includes('offer-list-item-wrap') ||
             html.includes('search-offer-item') ||
             html.includes('module-od-product-attributes')
           );
  }

  function isSearchPage(html) {
    // 只认 1688 自己的搜索页标记。goods-item-wrap-new 是震坤行的商品卡片
    // class，放在这里会让震坤行页面被判成 1688 搜索页。
    return html.includes('s.1688.com/selloffer') ||
           html.includes('offer_search.htm') ||
           html.includes('class="offer-list-item-wrap"') ||
           html.includes('class="search-offer-item"');
  }

  function isDetailPage(html) {
    if (isSearchPage(html)) return false;

    // 原先只看 URL 里有没有 detail.1688.com/offer/，但扩展拿到的页面
    // 可能来自不同域名（移动站、国际站），离线 HTML 也不一定保留这段。
    // 加上真实结构判断：详情页才有商品属性表。
    if (html.includes('detail.1688.com/offer/')) return true;

    const attrs = extractAttributes(parseHtml(html), html);
    return Object.keys(attrs).length > 0;
  }

  function detectPageType(html) {
    if (isSearchPage(html)) return 'search';
    if (isDetailPage(html)) return 'detail';
    return 'unknown';
  }

  // ── HTML 工具 ──

  function parseHtml(html) {
    const parser = new DOMParser();
    return parser.parseFromString(html, 'text/html');
  }

  function text(el) {
    return el ? el.textContent.trim() : '';
  }

  function attr(el, name) {
    return el ? (el.getAttribute(name) || '').trim() : '';
  }

  // ── 通用图片提取 ──
  // 尝试多个属性依次回退，兼容各种保存格式
  function extractImages(container, selector, attrPriority) {
    // attrPriority: ['data-sf-original-src', 'data-lazyload', 'data-src', 'src']
    const imgs = container.querySelectorAll(selector);
    return Array.from(imgs).map(img => {
      for (const attr of attrPriority) {
        const url = img.getAttribute(attr);
        if (url && url.trim()) return url.trim();
      }
      return '';
    }).filter(Boolean);
  }

  // ── 搜索页解析 ──
  //
  // 1688 搜索页有两套结构，必须都支持：
  //
  //   A) 新版（CSS Modules）—— 现在线上就是这个
  //      卡片：div[data-offer-grid-cell]
  //      类名带哈希：titleRow--yU3JSAPp、priceMain--gOVM3HWw
  //      哈希后缀每次发版都变，【不能】写死全名，只能匹配前缀
  //
  //   B) 旧版（class 语义化）
  //      .offer-list-item-wrap / .search-offer-item
  //
  // 实测某真实页：60 张卡片，其中 3 张是广告，57 张是商品。
  // 旧选择器只命中 9 张 —— 这就是「只读取了一部分」的原因。

  /** 按 CSS Modules 前缀匹配类名，兼容哈希后缀变化 */
  function byPrefix(doc, prefix) {
    return doc.querySelectorAll(`[class^="${prefix}--"], [class*=" ${prefix}--"]`);
  }

  /** 取卡片内第一个前缀匹配元素的文本 */
  function textByPrefix(item, prefix) {
    const el = byPrefix(item, prefix)[0];
    return el ? text(el) : '';
  }

  /**
   * 新版卡片解析
   * @param {Element} cell div[data-offer-grid-cell]
   * @param {Element} card 卡片内的 a.offerCard
   */
  function parseNewCard(cell, card) {
    const p = {};

    // 商品 ID：优先 data-complete-offer-id（广告位没有这个属性）
    const completeId = attr(cell, 'data-complete-offer-id');
    p.product_id = completeId || attr(cell, 'data-offer-expose-id') || '';

    // 标题：titleText 里嵌了一层 div
    const titleWrap = byPrefix(card, 'titleText')[0];
    p.title = titleWrap ? text(titleWrap) : '';

    // 价格：priceSign + priceMain 分开渲染（¥ / 75）
    const priceEl = byPrefix(card, 'priceMain')[0];
    const priceText = priceEl ? text(priceEl) : '';
    const priceMatch = priceText.replace(/,/g, '').match(/[\d]+(?:\.[\d]+)?/);
    p.price = priceMatch ? parseFloat(priceMatch[0]) : 0;
    p.price_range = priceMatch ? priceMatch[0] : '';

    // 链接：不一定有 offerCard 包着，直接找商品详情链接。
    // P4P 广告位用的是 dj.1688.com 跳转链，没有直链 —— 但商品 ID 是真的，
    // 用标准格式拼一个，比留空有用。
    const linkEl = card.querySelector('a[href*="detail.1688.com/offer/"]') || card.querySelector('a[href*="offer/"]');
    p.link = attr(linkEl, 'href') || '';
    if (!p.link && /^\d+$/.test(p.product_id)) {
      // 只有纯数字 ID 才能拼出有效详情页。广告位的 expose-id 可能是
      // "mx6stwpx-p64o44mmg" 这种字符串，拼出来是死链，不如留空。
      p.link = `https://detail.1688.com/offer/${p.product_id}.html`;
    }

    // 主图：mainImg 前缀
    const imgEl = byPrefix(card, 'mainImg')[0];
    p.images = [];
    if (imgEl) {
      const src = attr(imgEl, 'src');
      if (src && !src.startsWith('data:')) p.images.push(src);
    }

    // 店铺：shopRow 里的 descText，title 属性是完整店名
    const shopRow = byPrefix(card, 'shopRow')[0];
    if (shopRow) {
      const shopText = byPrefix(shopRow, 'descText')[0];
      p.shop_name = shopText
        ? (attr(shopText, 'title') || text(shopText))
        : '';
    } else {
      p.shop_name = '';
    }

    // 销量/标签：descRow、tagRow 里的文案，「全网2300+件」「回头率47%」
    const descParts = [];
    for (const prefix of ['descRow', 'tagRow']) {
      const row = byPrefix(card, prefix)[0];
      if (!row) continue;
      for (const d of byPrefix(row, 'descText')) {
        const t = text(d);
        if (t) descParts.push(t);
      }
    }
    p.sales = descParts.join(' ');
    p.tags = descParts.filter((t) => /榜第|回头率|退货包运费|先采后付|比下游/.test(t));

    return p;
  }

  /** 旧版卡片解析（保持原有行为） */
  function parseLegacyCard(item) {
    const p = {};

    const titleEl = item.querySelector('.offer-title-row a, .title a, [class*="title"] a, [class*="title"]');
    p.title = text(titleEl || item.querySelector('a[href*="offer/"]'));

    const priceEl = item.querySelector('.offer-price-row, .price, [class*="price"]');
    const priceText = text(priceEl);
    const priceMatch = priceText.replace(/,/g, '').match(/[\d]+(?:\.[\d]+)?/);
    p.price = priceMatch ? parseFloat(priceMatch[0]) : 0;
    p.price_range = priceText.trim();

    const saleEl = item.querySelector('.sale, [class*="sale"], .desc-text');
    p.sales = text(saleEl);
    if (!p.sales) {
      for (const dt of item.querySelectorAll('.desc-text')) {
        const t = text(dt);
        if (t.includes('成交') || t.includes('销量')) {
          p.sales = t;
          break;
        }
      }
    }

    const linkEl = item.querySelector('.offer-title-row a, .title a, a[href*="offer/"]');
    p.link = attr(linkEl || item.querySelector('a[href*="detail.1688.com"]'), 'href') || '';

    const attrPriority = ['data-sf-original-src', 'data-lazyload', 'data-src', 'src'];
    const imgSelectors = '.main-img, img[class*="img"], img[src*="alicdn"], img[data-sf-original-src], img[data-lazyload]';
    p.images = extractImages(item, imgSelectors, attrPriority)
      .filter((url) => !url.startsWith('data:'));

    const shopEl = item.querySelector('.offer-shop-row, [class*="shop"] a');
    p.shop_name = text(shopEl);

    return p;
  }

  function parseSearch(html) {
    const doc = parseHtml(html);
    const results = [];

    // 优先走新版结构。data-offer-grid-cell 是语义属性，
    // 不像 CSS Modules 的哈希类名那样随发版变化。
    const cells = doc.querySelectorAll('[data-offer-grid-cell]');

    if (cells.length > 0) {
      for (const cell of cells) {
        try {
          // 广告位没有 data-complete-offer-id，靠这个剔除
          if (!attr(cell, 'data-complete-offer-id')) continue;

          // 不依赖 offerCard 这个类名 —— 它也可能不存在或改名。
          // 直接在整张 cell 里按前缀查，层级差异由 querySelector 自己处理。
          const p = parseNewCard(cell, cell);

          // 标题为空说明这张卡结构异常，跳过而不是塞空行
          if (!p.title) continue;
          results.push(p);
        } catch (e) {
          // 单张卡片出错不影响其余
        }
      }
      // 有结果才返回。全是广告或结构全坏时不能直接返回空 ——
      // 继续往下试旧版选择器，否则会退化成「一页 0 条」而不再兜底。
      if (results.length > 0) return results;
    }

    // 退回旧版结构
    let items = doc.querySelectorAll(
      '.offer-list-item-wrap, [class*="offer-list-item"], .search-offer-item, [class*="search-offer-item"]'
    );
    if (items.length === 0) {
      const candidates = Array.from(doc.querySelectorAll('div[class*="offer"]'));
      items = candidates.filter(
        (el) => el.querySelector('a[href*="offer"]') || el.querySelector('[class*="title"]')
      );
    }

    for (const item of items) {
      try {
        const p = parseLegacyCard(item);
        if (p.title) results.push(p);
      } catch (e) {
        // skip invalid items
      }
    }

    return results;
  }

  // ── 详情页解析 ──

  function parseDetail(html) {
    const doc = parseHtml(html);
    const detail = {};

    // 1. 商品ID
    detail.product_id = extractProductId(html);

    // 2. 标题
    detail.title = extractTitle(doc, html);

    // 3. 价格
    const [pmin, pmax] = extractPrice(html);
    detail.price_min = pmin;
    detail.price_max = pmax;

    // 4. 品牌/型号
    detail.brand = '';
    detail.spec = '';

    // 5. 属性
    detail.attributes = extractAttributes(doc, html);

    // 从属性中提取品牌和型号
    for (const [k, v] of Object.entries(detail.attributes)) {
      if (k === '品牌' && !detail.brand) detail.brand = v;
      if ((k === '货号' || k === '型号' || k === '制造商型号') && !detail.spec) detail.spec = v;
    }

    // 6. SKU
    detail.sku_variants = extractSkuVariants(doc, html);
    detail.sku_count = detail.sku_variants.length;

    // 7. 主图
    detail.main_images = extractMainImages(doc, html);

    // 8. 详情图
    detail.detail_images = extractDetailImages(doc, html);

    // 9. 描述
    detail.description = extractDescription(doc, html);

    return detail;
  }

  // ── 提取辅助 ──

  function extractProductId(html) {
    const m = html.match(/detail\.1688\.com\/offer\/(\d+)/);
    if (m) return m[1];
    const m2 = html.match(/"offerId"\s*:\s*(\d+)/);
    if (m2) return m2[1];
    return '';
  }

  function extractTitle(doc, html) {
    // 1. 找 h1 标签
    const h1s = doc.querySelectorAll('h1');
    for (const h1 of h1s) {
      const t = text(h1);
      if (t.length >= 8 && !t.includes('经营部') && !t.includes('公司') && !t.includes('验货报告')) {
        return t;
      }
    }
    // 2. 兜底 title 标签
    const m = html.match(/<title>([^<]+)<\/title>/);
    if (m) {
      return m[1].replace(/\s*[-–—]\s*阿里巴巴.*$/, '').trim();
    }
    return '';
  }

  function extractPrice(html) {
    // 从 <span class="currency"> 提取价格
    const prices = [];
    const currencyRe = /<span\s+class="currency">([\d.]+)<\/span>/g;
    let m;
    while ((m = currencyRe.exec(html)) !== null) {
      prices.push(m[1]);
    }

    if (prices.length === 0) return [0, 0];

    // 拼接连续的价格片段
    const parsed = [];
    let buf = '';
    for (const p of prices) {
      if (p.startsWith('.')) {
        buf += p;
      } else if (buf) {
        parsed.push(parseFloat(buf));
        buf = p;
      } else {
        buf = p;
      }
    }
    if (buf) parsed.push(parseFloat(buf));

    if (parsed.length === 0) return [0, 0];
    return [Math.min(...parsed), Math.max(...parsed)];
  }

  function extractAttributes(doc, html) {
    const attrs = {};

    // 策略1: ant-design 属性表
    const rows = doc.querySelectorAll('.ant-descriptions-row, .ant-descriptions-item');
    if (rows.length > 0) {
      const labels = doc.querySelectorAll('th.ant-descriptions-item-label span');
      const values = doc.querySelectorAll('td.ant-descriptions-item-content span span.field-value');
      for (let i = 0; i < labels.length && i < values.length; i++) {
        const name = text(labels[i]);
        const value = text(values[i]);
        if (name && value) attrs[name] = value;
      }
    }

    // 策略2: 正则 fallback
    if (Object.keys(attrs).length === 0) {
      const pattern = /<th[^>]*class="ant-descriptions-item-label"[^>]*>\s*<span>([^<]+)<\/span>\s*<\/th>\s*<td[^>]*class="ant-descriptions-item-content"[^>]*>\s*<span>\s*<span[^>]*class="field-value"[^>]*>([^<]+)<\/span>/g;
      let m;
      while ((m = pattern.exec(html)) !== null) {
        attrs[m[1].trim()] = m[2].trim();
      }
    }

    // 策略3: 通用 dl/dt/dd 属性表
    if (Object.keys(attrs).length === 0) {
      const dtElements = doc.querySelectorAll('.mod-detail dt, [class*="attribute"] dt, .prop-item dt');
      dtElements.forEach(dt => {
        const dd = dt.nextElementSibling;
        if (dd) {
          attrs[text(dt)] = text(dd);
        }
      });
    }

    return attrs;
  }

  function extractSkuVariants(doc, html) {
    const variants = [];

    // 用 DOM 而不是正则：价格被拆成多个 <span class="currency">21</span>
    // <span class="currency">.50</span>，跨节点的正则很容易匹配空。
    // 先收带价格的（.sku-item），再补只有名字的（.sku-filter-button）。
    for (const item of doc.querySelectorAll('.sku-item')) {
      const labelEl = item.querySelector('.item-label');
      if (!labelEl) continue;

      const label = attr(labelEl, 'title') || text(labelEl);
      if (!label) continue;

      const currencies = item.querySelectorAll('.item-price .currency');
      let priceText = '';
      currencies.forEach((c) => { priceText += text(c); });
      const price = parseFloat(priceText.replace(/,/g, '')) || 0;

      if (!variants.some((v) => v.spec === label)) {
        variants.push({ spec: label, price, spec_type: price ? '价格' : '规格' });
      }
    }

    // 补充只有名字、没有价格的规格（颜色这类通常不单独标价）
    for (const el of doc.querySelectorAll('.sku-filter-button span.label-name')) {
      const t = text(el);
      if (t && !variants.some((v) => v.spec === t)) {
        variants.push({ spec: t, price: 0, spec_type: '规格' });
      }
    }

    // 兜底：老结构用 item-label + item-price 的兄弟关系
    if (variants.length === 0) {
      for (const labelEl of doc.querySelectorAll('[class*="item-label"]')) {
        const label = attr(labelEl, 'title') || text(labelEl);
        if (!label) continue;
        const priceEl = labelEl.parentElement?.querySelector('[class*="item-price"]');
        if (!priceEl) continue;
        const price = parseFloat(text(priceEl).replace(/[^\d.]/g, '')) || 0;
        if (!variants.some((v) => v.spec === label)) {
          variants.push({ spec: label, price, spec_type: price ? '价格' : '规格' });
        }
      }
    }

    return variants;
  }


  function reconstructCdnUrl(src) {
    if (!src) return '';
    if (src.startsWith('http://') || src.startsWith('https://')) return src;
    if (src.startsWith('data:')) return '';

    // 浏览器保存页面时会把图片路径改成 _files/xxx
    const filename = src.replace(/^.*[\\/]/, '').replace(/[\\/]/g, '');

    // 去掉 _.webp / _.jpg 等后缀
    let clean = filename.replace(/_(?:\.webp|\.jpg|\.jpeg|\.png)$/, '');

    // ibank 格式
    if (/^[A-Za-z0-9_!-]+\.[a-z]+$/.test(clean) && !clean.includes('_files')) {
      return `https://cbu01.alicdn.com/img/ibank/${clean}`;
    }

    return src;
  }

  function extractMainImages(doc, html) {
    const seen = new Set();
    const images = [];

    // 策略1: preview-img (尝试多种属性回退)
    const attrPriority = ['data-sf-original-src', 'data-lazyload', 'src', 'data-src'];
    const previewImgs = doc.querySelectorAll('img.ant-image-img.preview-img, img.preview-img, img[class*="preview"], img[class*="gallery"]');
    previewImgs.forEach(img => {
      for (const attrName of attrPriority) {
        const src = img.getAttribute(attrName);
        if (src && src.trim()) {
          const url = reconstructCdnUrl(src.trim());
          if (url && !seen.has(url)) {
            seen.add(url);
            images.push(url);
          }
          break;
        }
      }
    });

    // 策略2: cbu01.alicdn.com 图片（从 HTML 正则）
    if (images.length === 0) {
      const re = /src="(https?:\/\/cbu01\.alicdn\.com\/img\/ibank\/[^"]+)"/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        const url = m[1];
        if (!url.includes('_88x88') && !seen.has(url)) {
          seen.add(url);
          images.push(url);
        }
      }
    }

    // 策略3: data-sf-original-src 中的 alicdn 链接（SingleFile 保存时常见）
    if (images.length === 0) {
      const re = /data-sf-original-src="(https?:\/\/[^"]*\.(?:jpg|jpeg|png|webp)[^"]*)"/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        const url = m[1];
        if (!seen.has(url)) {
          seen.add(url);
          images.push(url);
        }
      }
    }

    return images;
  }

  function extractDetailImages(doc, html) {
    const seen = new Set();
    const images = [];

    // 策略1: html-description 容器
    const descMatch = html.match(/<v-detail-c\s+class="html-description"[^>]*>(.*?)<\/v-detail-c>/s);
    if (descMatch) {
      const descHtml = descMatch[1];
      const re = /src="(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp))"/g;
      let m;
      while ((m = re.exec(descHtml)) !== null) {
        const url = m[1];
        if (!seen.has(url)) {
          seen.add(url);
          images.push(url);
        }
      }
    }

    // 策略2: #offer-template-0 容器
    if (images.length === 0) {
      const templateMatch = html.match(/<div[^>]*id="offer-template-0"[^>]*>(.*?)(?:<\/div>\s*<\/div>|<v-detail-c)/s);
      if (templateMatch) {
        const tmplHtml = templateMatch[1];
        const re = /src="(https?:\/\/[^"]+\.(?:jpg|jpeg|png|webp))"/g;
        let m;
        while ((m = re.exec(tmplHtml)) !== null) {
          const url = m[1];
          if (!seen.has(url) && url.includes('ibank')) {
            seen.add(url);
            images.push(url);
          }
        }
      }
    }

    return images;
  }

  function extractDescription(doc, html) {
    const m = html.match(/<v-detail-c\s+class="html-description"[^>]*>(.*?)<\/v-detail-c>/s);
    if (m) {
      return m[1].substring(0, 1000);
    }
    return '';
  }

  // ── 统一输出 ──

  function toSearchRows(results) {
    return results.map(p => ({
      '标题': p.title || '',
      '价格': p.price || 0,
      '价格区间': p.price_range || '',
      '销量': p.sales || '',
      '链接': p.link || '',
      '图片': (p.images || []).join('\n'),
      '店铺': p.shop_name || '',
    }));
  }

  function toDetailRows(results) {
    const rows = [];
    for (const d of results) {
      const baseRow = {
        '商品ID': d.product_id || '',
        '标题': d.title || '',
        '品牌': d.brand || '',
        '型号': d.spec || '',
        '最低价': d.price_min || 0,
        '最高价': d.price_max || 0,
        '属性数': Object.keys(d.attributes || {}).length,
        'SKU数': d.sku_count || 0,
        '主图数': (d.main_images || []).length,
        '主图链接': (d.main_images || []).join('\n'),
      };
      rows.push(baseRow);
    }
    return rows;
  }

  // ── 公共 API ──

  /**
   * 解析 1688采购助手导出的 xlsx 数据
   * 直接读取 SheetJS 转换后的 JSON，映射为标准搜索页格式
   */
  function parseXLSX(rows) {
    if (!rows || !Array.isArray(rows) || rows.length === 0) return [];

    return rows.map(row => {
      const price = parseFloat(row['价格']) || 0;
      return {
        title: (row['标题'] || '').trim(),
        price: price,
        price_range: price > 0 ? String(price) : '',
        price_min: price,
        price_max: price,
        link: row['商品链接'] || '',
        images: row['主图链接'] ? [row['主图链接']] : [],
        image: row['主图链接'] || '',
        sales: String(row['年销售件数'] || row['年销售笔数'] || ''),
        shop_name: row['店铺名'] || '',
        shop: row['店铺名'] || '',
        product_id: String(row['商品ID'] || ''),
        category: row['类目'] || '',
      };
    }).filter(p => p.title);
  }

  return {
    detect,
    detectPageType,
    isSearchPage,
    isDetailPage,
    parseSearch,
    parseDetail,
    parseXLSX,
    toSearchRows,
    toDetailRows,
  };

})();

/* 浏览器侧导出
 *
 * 这个脚本用 `const AlibabaParser = (() => {...})()` 声明。const 是词法绑定，
 * 不挂到 globalThis，而 Chrome 的 executeScript 每个文件独立执行，
 * 后面的文件看不见前面文件的 const。
 * 所以显式挂一次；Node 侧不受影响（vm 里同样会挂，dispatch 用全局名取）。
 */
if (typeof globalThis !== 'undefined') {
  globalThis.AlibabaParser = AlibabaParser;
}
