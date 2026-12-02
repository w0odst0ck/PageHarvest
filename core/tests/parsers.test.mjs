/**
 * core 解析器与调度层测试
 *
 * 运行：npm test
 * 真实页面测试需要提供 HTML：
 *   PAGEFIXTURE=/path/to/page.html npm test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);

const dispatch = require('../dispatch.js');
const mapping = require('../mapping.js');

const DOMParserCtor = new JSDOM('').window.DOMParser;

// ─────────────────────────────────────────────
// 调度层
// ─────────────────────────────────────────────

test('REGISTRY 覆盖三个平台', () => {
  assert.deepEqual(Object.keys(dispatch.REGISTRY).sort(), ['alibaba', 'jingdong', 'zkh']);
});

test('每个平台都能加载出解析器，且接口一致', () => {
  const required = ['detect', 'parseSearch', 'parseDetail', 'toSearchRows', 'toDetailRows'];
  for (const platform of Object.keys(dispatch.REGISTRY)) {
    const parser = dispatch.loadParser(platform, DOMParserCtor);
    assert.ok(parser, `${platform} 加载失败`);
    for (const fn of required) {
      assert.equal(typeof parser[fn], 'function', `${platform}.${fn} 缺失`);
    }
  }
});

test('未知平台返回 null 而不是抛错', () => {
  assert.equal(dispatch.loadParser('nope', DOMParserCtor), null);
  assert.equal(dispatch.detectPageType('<html></html>', 'nope', DOMParserCtor), null);
});

test('空内容不判定平台', () => {
  assert.equal(dispatch.detectPlatform('', DOMParserCtor), null);
  assert.equal(dispatch.detectPlatform('<html></html>', DOMParserCtor), null);
});

test('platformFromUrl 按域名判断', () => {
  assert.equal(dispatch.platformFromUrl('https://www.zkh.com/search.html'), 'zkh');
  assert.equal(dispatch.platformFromUrl('https://detail.1688.com/offer/1.html'), 'alibaba');
  assert.equal(dispatch.platformFromUrl('https://item.jd.com/1.html'), 'jingdong');
  assert.equal(dispatch.platformFromUrl('https://example.com'), null);
  assert.equal(dispatch.platformFromUrl(undefined), null);
});

// ─────────────────────────────────────────────
// 字段映射
// ─────────────────────────────────────────────

test('toUnifiedDetail 把 JS 字段名映射到 UnifiedDetail', () => {
  const jsDetail = {
    product_id: 'AE2197991',
    title: '测试商品',
    brand: 'LONGDAI',
    model: 'M-100',
    sku_code: 'AE2197991',
    price_min: 10.5,
    price_max: 12.5,
    min_order: '2',
    sku_variants: [{ sku_code: 'A' }],
    attributes: { 品牌: 'LONGDAI' },
  };

  const out = mapping.toUnifiedDetail(jsDetail, 'zkh', 'https://www.zkh.com/item/AE2197991.html');

  assert.equal(out.platform, 'zkh');
  assert.equal(out.spec, 'M-100', 'model 应映射到 spec');
  assert.equal(out.product_code, 'AE2197991', 'sku_code 应映射到 product_code');
  assert.equal(out.sku_matrix.length, 1, 'sku_variants 应映射到 sku_matrix');
  assert.equal(out.min_order, 2);
  assert.equal(out.product_url, 'https://www.zkh.com/item/AE2197991.html');
});

test('toUnifiedDetail 字段齐全，缺省值安全', () => {
  const out = mapping.toUnifiedDetail({}, 'zkh');

  for (const field of mapping.UNIFIED_DETAIL_FIELDS) {
    assert.ok(field in out, `缺少字段 ${field}`);
  }
  assert.equal(out.title, '');
  assert.equal(out.price_min, 0);
  assert.equal(out.min_order, 1, '起批量至少为 1');
  assert.deepEqual(out.main_images, []);
  assert.deepEqual(out.attributes, {});
});

test('toUnifiedDetail 保留未映射的原始字段', () => {
  const out = mapping.toUnifiedDetail(
    { title: 'x', delivery_info: '3 天', stock_status: '现货' },
    'zkh',
  );
  assert.equal(out.raw_data.delivery_info, '3 天');
  assert.equal(out.raw_data.stock_status, '现货');
});

test('toUnifiedDetail 处理脏输入', () => {
  const out = mapping.toUnifiedDetail(
    { price_min: 'abc', price_max: null, min_order: -5, main_images: 'not-array' },
    'zkh',
  );
  assert.equal(out.price_min, 0, '非数字回落 0');
  assert.equal(out.price_max, 0);
  assert.equal(out.min_order, 1, '负数起批量回落 1');
  assert.deepEqual(out.main_images, [], '非数组回落空数组');
});

test('toUnifiedProducts 批量映射', () => {
  const out = mapping.toUnifiedProducts(
    [{ title: 'A', price: 1, product_id: 'X1' }, { title: 'B', price: '2.5' }],
    'zkh',
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].product_url, '');
  assert.equal(out[1].price, 2.5);
});

// ─────────────────────────────────────────────
// 真实页面（可选）
// ─────────────────────────────────────────────

const fixture = process.env.PAGEFIXTURE;

test('真实震坤行搜索页：解析结果干净', { skip: !fixture || !existsSync(fixture) }, () => {
  const html = readFileSync(fixture, 'utf8');
  const parser = dispatch.loadParser('zkh', DOMParserCtor);
  const items = parser.parseSearch(html);

  assert.ok(items.length > 0, '应解析出商品');
  assert.equal(dispatch.detectPlatform(html, DOMParserCtor), 'zkh');
  assert.equal(dispatch.detectPageType(html, 'zkh', DOMParserCtor), 'search');

  const dirty = items.filter((i) => /对比|加购|加清单|收藏/.test(i.model || ''));
  assert.equal(dirty.length, 0, `型号含按钮文字：${dirty.length} 条`);

  const noBrand = items.filter((i) => !i.brand);
  assert.equal(noBrand.length, 0, `品牌为空：${noBrand.length} 条`);

  const badUnit = items.filter((i) => (i.unit || '').startsWith('/'));
  assert.equal(badUnit.length, 0, `单位带斜杠：${badUnit.length} 条`);
});