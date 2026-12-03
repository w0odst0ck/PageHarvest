/**
 * 字段映射：JS 解析器输出 → UnifiedDetail
 *
 * 两侧字段名不完全一致，这里是唯一的转换点。
 * Python 的 UnifiedDetail 定义在 src/core/schema.py，改动任一字段都要同步这里。
 */

'use strict';

/** UnifiedDetail 的完整字段集，供调用方校验 */
const UNIFIED_DETAIL_FIELDS = [
  'platform',
  'product_id',
  'product_url',
  // 基础
  'title',
  'brand',
  'spec',
  'product_code',
  // 交易
  'price_min',
  'price_max',
  'min_order',
  'ship_from',
  // 销售
  'sales_count',
  'yearly_sales',
  'repurchase_rate',
  'listing_date',
  // 媒体
  'main_images',
  'detail_images',
  'videos',
  // SKU
  'sku_count',
  'attributes',
  'sku_matrix',
  'color_options',
  // 原始
  'raw_data',
];

// 对齐 src/core/schema.py 的 UnifiedProduct
const UNIFIED_PRODUCT_FIELDS = [
  'platform',
  'product_id',
  'product_url',
  'title',
  'price_min',
  'price_max',
  'currency',
  'shop_name',
  'shop_type',
  'brand',
  'sales_text',
  'review_count',
  'rating',
  'is_ad',
  'is_self_operated',
  'tags',
  'image_url',
  'raw_data',
];

/** JS parseDetail 的字段名 → UnifiedDetail 字段名 */
const DETAIL_FIELD_MAP = {
  model: 'spec',
  sku_code: 'product_code',
  sku_variants: 'sku_matrix',
};

function asNumber(value, fallback = 0) {
  const n = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

function asString(value) {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/**
 * 详情页 dict → UnifiedDetail 形状
 *
 * 未映射的原始字段保留在 raw_data 里，不丢信息。
 * @param {object} detail JS parseDetail 的返回
 * @param {string} platform
 * @param {string} [sourceUrl]
 * @returns {object}
 */
function toUnifiedDetail(detail, platform, sourceUrl) {
  const src = asObject(detail);
  const out = {};

  // 先铺默认值，保证字段齐全
  for (const field of UNIFIED_DETAIL_FIELDS) out[field] = null;

  out.platform = asString(platform);
  out.product_id = asString(src.product_id);
  out.product_url = asString(src.product_url || src.url || sourceUrl || '');

  out.title = asString(src.title);
  out.brand = asString(src.brand);
  // 三个平台的字段名不一致：1688 输出 spec，京东输出 model。
  // 只读 model 会把 1688 的型号丢掉；只读 spec 会丢京东的。
  // 优先用已经叫 spec 的，没有才回退到 model。
  out.spec = asString(src.spec) || asString(src.model);
  out.product_code = asString(src.product_code) || asString(src.sku_code);

  out.price_min = asNumber(src.price_min);
  out.price_max = asNumber(src.price_max);
  out.min_order = Math.max(1, Math.trunc(asNumber(src.min_order, 1)));
  out.ship_from = asString(src.ship_from);

  out.sales_count = Math.trunc(asNumber(src.sales_count));
  out.yearly_sales = asString(src.yearly_sales);
  out.repurchase_rate = asString(src.repurchase_rate);
  out.listing_date = asString(src.listing_date);

  out.main_images = asArray(src.main_images);
  out.detail_images = asArray(src.detail_images);
  out.videos = asArray(src.videos);

  out.sku_matrix = asArray(src.sku_variants);
  out.sku_count = Math.trunc(asNumber(src.sku_count, out.sku_matrix.length));
  out.attributes = asObject(src.attributes);
  out.color_options = asArray(src.color_options);

  // 原始数据：保留没被映射的字段
  const mapped = new Set(Object.keys(DETAIL_FIELD_MAP));
  const leftovers = {};
  for (const [k, v] of Object.entries(src)) {
    if (UNIFIED_DETAIL_FIELDS.includes(k)) continue;
    if (mapped.has(k)) continue;
    leftovers[k] = v;
  }
  out.raw_data = leftovers;

  return out;
}

/**
 * 解析「万」这类中文量级后缀
 *
 * 京东风销量写作「50万+」「1.2万」，parseFloat 会得到 50 / 1.2，
 * 直接当数字用会差几个数量级。
 * @param {unknown} value
 * @returns {number}
 */
function parseCount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : 0;
  if (typeof value !== 'string') return 0;

  const raw = value.replace(/[,，]/g, '');
  const compact = raw.replace(/\s/g, '');

  // 优先：紧邻销量语义词的数字（成交 / 销量 / 已售 / 评价 / 人付款）
  // 这样「3件起订, 成交 100+」取 100，而不是取起订量 3。
  const nearKeyword = raw.match(
    /(?:成交|销量|已售|售出|评价|付款|人收货|人付款)[^\d]{0,6}([\d.]+)\s*万?/,
  );
  if (nearKeyword) {
    const wanUnit = /万/.test(raw.slice(nearKeyword.index, nearKeyword.index + nearKeyword[0].length));
    const n = parseFloat(nearKeyword[1]);
    if (Number.isFinite(n)) return Math.trunc(wanUnit ? n * 10000 : n);
  }

  // 其次：「数字+万」直接判定
  const wan = compact.match(/([\d.]+)万/);
  if (wan) {
    const n = parseFloat(wan[1]);
    return Number.isFinite(n) ? Math.trunc(n * 10000) : 0;
  }

  // 最后：纯数字串（含 100+ 这种写法）。
  // 文案里带促销/起订语义的数字不是销量（满100减10、3件起订），直接放弃。
  if (/满|减|折|元|￥|¥|起订/.test(raw)) return 0;

  const plain = compact.match(/^([\d.]+)/) || compact.match(/([\d.]+)/);
  return plain ? Math.trunc(parseFloat(plain[1])) || 0 : 0;
}

/**
 * 取第一个非空值。三个平台字段名不统一，这里做兼容。
 * @param {object} src
 * @param {string[]} keys
 * @returns {unknown}
 */
function firstOf(src, keys) {
  for (const key of keys) {
    const v = src[key];
    if (v == null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    return v;
  }
  return undefined;
}

/**
 * 搜索页单条 → UnifiedProduct 形状
 *
 * 对齐 src/core/schema.py 的 UnifiedProduct（不是 UnifiedDetail）：
 * 价格用 price_min/price_max，店铺用 shop_name，图片用 image_url。
 *
 * 三个平台的 parseSearch 输出字段并不一致：
 *   zkh      price / image / model / unit / brand / tags
 *   alibaba  price / price_range / images(数组) / shop_name / sales
 *   jingdong price_min / price_max / image / shop_name / sales
 * 全部在这里归一，未识别的原始字段落到 raw_data。
 * @param {object} item
 * @param {string} platform
 * @returns {object}
 */
function toUnifiedProduct(item, platform) {
  const src = asObject(item);

  // 价格：zkh/alibaba 只给单值 price，jd 给区间
  let priceMin = asNumber(src.price_min);
  let priceMax = asNumber(src.price_max);
  const single = asNumber(src.price);

  if (!priceMin && !priceMax) {
    priceMin = single;
    priceMax = single;
  } else {
    if (!priceMin) priceMin = single || priceMax;
    if (!priceMax) priceMax = priceMin;
  }

  // 图片：alibaba 给的是数组 images
  const images = asArray(src.images).map(asString).filter(Boolean);
  const imageUrl = asString(src.image) || images[0] || '';

  const salesText = asString(src.sales || src.sales_text);

  const out = {
    platform: asString(platform),
    product_id: asString(src.product_id),
    product_url: asString(src.link || src.product_url),
    title: asString(src.title),
    price_min: priceMin,
    price_max: priceMax,
    currency: asString(src.currency) || 'CNY',
    shop_name: asString(src.shop_name || src.shop),
    shop_type: asString(src.shop_type),
    brand: asString(src.brand),
    sales_text: salesText,
    review_count: parseCount(src.review_count || src.reviews),
    rating: asNumber(src.rating),
    is_ad: src.is_ad === true,
    is_self_operated: src.is_self_operated === true,
    tags: asArray(src.tags).map(asString),
    image_url: imageUrl,
    raw_data: {},
  };

  // 保留解析器给出的其他字段，不丢信息
  const known = new Set([
    'product_id', 'link', 'product_url', 'title', 'price', 'price_min', 'price_max',
    'currency', 'brand', 'model', 'unit', 'image', 'images', 'shop', 'shop_name',
    'shop_type', 'sales', 'sales_text', 'review_count', 'reviews', 'rating',
    'is_ad', 'is_self_operated', 'tags',
  ]);
  const raw = { ...asObject(src.raw_data) };
  for (const [k, v] of Object.entries(src)) {
    if (!known.has(k)) raw[k] = v;
  }
  out.raw_data = raw;

  return out;
}

/**
 * 搜索页结果数组 → UnifiedProduct 数组
 * @param {object[]} items
 * @param {string} platform
 * @returns {object[]}
 */
function toUnifiedProducts(items, platform) {
  return asArray(items).map((item) => toUnifiedProduct(item, platform));
}

const api = {
  UNIFIED_DETAIL_FIELDS,
  UNIFIED_PRODUCT_FIELDS,
  DETAIL_FIELD_MAP,
  toUnifiedDetail,
  toUnifiedProduct,
  toUnifiedProducts,
};

// 双格式导出：Node 走 module.exports，浏览器挂 __PHMapping。
// 扩展要归一字段名，否则三平台导出的表头不一致。
if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
} else {
  globalThis.__PHMapping = api;
}