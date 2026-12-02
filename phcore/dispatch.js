/**
 * 解析器加载与调度
 *
 * 三个平台的解析器是浏览器经典脚本（IIFE 挂到顶层 const），
 * 这里用 vm 在隔离上下文里求值，只注入它们需要的 DOMParser。
 *
 * 消费方（CLI / Node 桥接 / 扩展）都从这里拿解析器，不要各自加载。
 */

'use strict';

const { readFileSync } = require('fs');
const { resolve, join } = require('path');
const vm = require('vm');

const PARSER_DIR = join(__dirname, 'parsers');

/** 平台名 → 解析器文件与全局变量名 */
const REGISTRY = {
  zkh: { file: 'zkh/index.js', global: 'ZKHParser' },
  alibaba: { file: 'alibaba/index.js', global: 'AlibabaParser' },
  jingdong: { file: 'jingdong/index.js', global: 'JDParser' },
};

/** 平台 → 页面域名特征，用于在没有 HTML 时辅助判断 */
const PLATFORM_HOSTS = {
  zkh: ['zkh.com'],
  alibaba: ['1688.com', 'alibaba.com'],
  jingdong: ['jd.com', 'jd.hk'],
};

const cache = new Map();

/**
 * 加载单个平台的解析器
 * @param {string} platform
 * @param {Function} DOMParserCtor
 * @returns {object|null}
 */
function loadParser(platform, DOMParserCtor) {
  const entry = REGISTRY[platform];
  if (!entry) return null;

  const key = `${platform}:${DOMParserCtor.name || 'dom'}`;
  if (cache.has(key)) return cache.get(key);

  const src = readFileSync(resolve(PARSER_DIR, entry.file), 'utf8');
  const context = { DOMParser: DOMParserCtor };
  vm.runInNewContext(src, context, { filename: entry.file });

  // 脚本用 const 声明，不会成为 context 的属性；再求值一次拿引用
  const parser = vm.runInNewContext(entry.global, context);
  cache.set(key, parser);
  return parser;
}

/**
 * 加载全部解析器
 * @param {Function} DOMParserCtor
 * @returns {Record<string, object>}
 */
function loadAll(DOMParserCtor) {
  const out = {};
  for (const platform of Object.keys(REGISTRY)) {
    const parser = loadParser(platform, DOMParserCtor);
    if (parser) out[platform] = parser;
  }
  return out;
}

/**
 * 从 HTML 检测来源平台
 *
 * 依次问每个解析器的 detect，第一个命中的胜出。
 * 顺序固定，避免同一份 HTML 被多个解析器认领时结果抖动。
 * @param {string} html
 * @param {Function} DOMParserCtor
 * @returns {string|null}
 */
function detectPlatform(html, DOMParserCtor) {
  if (!html || html.length < 100) return null;

  const parsers = loadAll(DOMParserCtor);
  for (const platform of Object.keys(REGISTRY)) {
    const parser = parsers[platform];
    if (parser && parser.detect(html)) return platform;
  }
  return null;
}

/**
 * 从 URL 猜平台（没有 HTML 时的辅助手段）
 * @param {string} url
 * @returns {string|null}
 */
function platformFromUrl(url) {
  if (typeof url !== 'string') return null;
  const lower = url.toLowerCase();
  for (const [platform, hosts] of Object.entries(PLATFORM_HOSTS)) {
    if (hosts.some((h) => lower.includes(h))) return platform;
  }
  return null;
}

/**
 * 页面类型：search / detail / null
 * @param {string} html
 * @param {string} platform
 * @param {Function} DOMParserCtor
 * @returns {string|null}
 */
function detectPageType(html, platform, DOMParserCtor) {
  const parser = loadParser(platform, DOMParserCtor);
  if (!parser) return null;

  if (typeof parser.detectPageType === 'function') {
    return parser.detectPageType(html) || null;
  }
  if (parser.isSearchPage && parser.isSearchPage(html)) return 'search';
  if (parser.isDetailPage && parser.isDetailPage(html)) return 'detail';
  return null;
}

/**
 * 详情页可信度检查
 *
 * 三个解析器的 parseDetail 都不做页面类型自检：把搜索页喂进去会返回
 * 「页面标题当商品名、筛选器文字当型号」这类垃圾。
 *
 * 这里用「解析结果是否包含只有详情页才有的结构」来判断：
 * 属性表或主图，两者至少有一个。搜索页的卡片没有这两样。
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

  return attrCount > 0 || variantCount > 0;
}

/**
 * 解析详情页，带可信度检查
 * @param {string} platform
 * @param {string} html
 * @param {Function} DOMParserCtor
 * @returns {{detail: object|null, reason: string|null}}
 */
function parseDetailSafe(platform, html, DOMParserCtor) {
  const parser = loadParser(platform, DOMParserCtor);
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

module.exports = {
  REGISTRY,
  PLATFORM_HOSTS,
  loadParser,
  loadAll,
  detectPlatform,
  platformFromUrl,
  detectPageType,
  isCredibleDetail,
  parseDetailSafe,
};