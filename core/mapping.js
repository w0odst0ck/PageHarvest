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

const UNIFIED_PRODUCT_FIELDS = [
  'platform',
  'product_id',
  'product_url',
  'title',
  'price',
  'brand',
  'model',
  'unit',
  'image',
  'shop',
  'tags',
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
  out.spec = asString(src.model);
  out.product_code = asString(src.sku_code);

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
 * 搜索页单条 → UnifiedProduct 形状
 * @param {object} item
 * @param {string} platform
 * @returns {object}
 */
function toUnifiedProduct(item, platform) {
  const src = asObject(item);
  return {
    platform: asString(platform),
    product_id: asString(src.product_id),
    product_url: asString(src.link || src.product_url),
    title: asString(src.title),
    price: asNumber(src.price),
    brand: asString(src.brand),
    model: asString(src.model),
    unit: asString(src.unit),
    image: asString(src.image),
    shop: asString(src.shop),
    tags: asArray(src.tags).map(asString),
  };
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

module.exports = {
  UNIFIED_DETAIL_FIELDS,
  UNIFIED_PRODUCT_FIELDS,
  DETAIL_FIELD_MAP,
  toUnifiedDetail,
  toUnifiedProduct,
  toUnifiedProducts,
};