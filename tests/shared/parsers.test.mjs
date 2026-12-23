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

const dispatch = require('shopdom');
const mapping = require('shopdom');

const DOMParserCtor = new JSDOM('').window.DOMParser;
if (typeof globalThis.DOMParser === 'undefined') {
  globalThis.DOMParser = DOMParserCtor;
}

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
  assert.equal(out[1].price_min, 2.5);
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
// ─────────────────────────────────────────────
// 跨平台字段归一（三个平台输出字段不一致）
// ─────────────────────────────────────────────

test('搜索页映射兼容三个平台的字段差异', () => {
  const zkh = mapping.toUnifiedProduct(
    { title: 'A', price: 79.67, brand: 'X', model: 'M1', unit: '个', image: 'i.jpg' },
    'zkh',
  );
  assert.equal(zkh.price_min, 79.67);
  assert.equal(zkh.price_max, 79.67, '单值时区间两端相同');
  assert.equal(zkh.brand, 'X');
  assert.equal(zkh.image_url, 'i.jpg');

  const alibaba = mapping.toUnifiedProduct(
    { title: 'B', price: '12.5', shop_name: '店铺A', images: ['a.jpg', 'b.jpg'] },
    'alibaba',
  );
  assert.equal(alibaba.price_min, 12.5);
  assert.equal(alibaba.shop_name, '店铺A');
  assert.equal(alibaba.image_url, 'a.jpg', 'images 数组取首图');

  const jd = mapping.toUnifiedProduct(
    { title: 'C', price_min: 99, price_max: 129, shop_name: '店铺B' },
    'jingdong',
  );
  assert.equal(jd.price_min, 99);
  assert.equal(jd.price_max, 129, '区间两端都要保留');
  assert.equal(jd.shop_name, '店铺B');
});

test('映射结果字段与 Python UnifiedProduct 一致', () => {
  // 对齐 src/core/schema.py：价格是区间、店铺是 shop_name、图片是 image_url
  const expected = [
    'platform', 'product_id', 'product_url', 'title',
    'price_min', 'price_max', 'currency', 'shop_name', 'shop_type', 'brand',
    'sales_text', 'review_count', 'rating',
    'is_ad', 'is_self_operated', 'tags', 'image_url', 'raw_data',
  ];
  const out = mapping.toUnifiedProduct({}, 'zkh');
  assert.deepEqual(Object.keys(out).sort(), expected.sort());
  assert.equal(out.currency, 'CNY');
  assert.equal(out.review_count, 0);
});

test('销量文字按中文量级换算', () => {
  const cases = [
    ['50万+', 500000],
    ['1.2万', 12000],
    ['1.2 万', 12000],
    ['300', 300],
    ['已售 1,234 件', 1234],
    ['销量: 300', 300],
    ['100+', 100],
    ['100+ 条评价', 100],
    ['', 0],
    [null, 0],
    ['abc', 0],
  ];
  for (const [input, want] of cases) {
    assert.equal(
      mapping.toUnifiedProduct({ review_count: input }, 'jingdong').review_count,
      want,
      `sales=${JSON.stringify(input)}`,
    );
  }
});

test('销量原文保留，数值另走 parseCount', () => {
  // UnifiedProduct 的 sales_text 是字符串原文（"已售5万+"），
  // 数值字段只有 review_count / rating，两者不能混用。
  const out = mapping.toUnifiedProduct({ sales: '3件起订, 成交 100+' }, 'alibaba');
  assert.equal(out.sales_text, '3件起订, 成交 100+', 'sales 原样进 sales_text');
  assert.equal(out.review_count, 0, 'sales 不应被当成 review_count');
});

test('促销与起订文案不产出数值', () => {
  for (const text of ['满100减10', '3件起订', '满300减50, 包邮']) {
    const out = mapping.toUnifiedProduct({ review_count: text }, 'alibaba');
    assert.equal(out.review_count, 0, `${text} 不应产出数值`);
    const kept = mapping.toUnifiedProduct({ sales: text }, 'alibaba');
    assert.equal(kept.sales_text, text, '原文仍保留在 sales_text');
  }
});

test('未识别的字段落到 raw，信息不丢', () => {
  const out = mapping.toUnifiedProduct({ title: 'x', coupon: '满100减10' }, 'zkh');
  assert.equal(out.raw_data.coupon, '满100减10');
});

test('映射结果包含声明的全部字段', () => {
  const out = mapping.toUnifiedProduct({}, 'zkh');
  for (const field of mapping.UNIFIED_PRODUCT_FIELDS) {
    assert.ok(field in out, `缺少字段 ${field}`);
  }
});

test('平台之间不会互相误判', () => {
  // 用各平台的独有标记构造最小 HTML，确认不会被别的解析器认领
  // detectPlatform 会忽略过短的 HTML（<100 字符），样本要够长
  const pad = (s) => s.padEnd(120, ' ');
  const samples = {
    zkh: pad('<html><body><div class="goods-item-wrap-new"><div class="goods-name">测试商品</div></div></body></html>'),
    alibaba: pad('<html><body><a href="https://detail.1688.com/offer/1.html">商品</a></body></html>'),
    jingdong: pad('<html><body><a href="https://item.jd.com/1.html">商品</a></body></html>'),
  };

  for (const [platform, html] of Object.entries(samples)) {
    const detected = dispatch.detectPlatform(html, DOMParserCtor);
    assert.equal(detected, platform, `${platform} 样本被判成了 ${detected}`);
  }
});

test('震坤行页面不会被判定为 1688 搜索页', () => {
  // goods-item-wrap-new 曾是 alibaba isSearchPage 的标记，
  // 导致震坤行页面被 alibaba 认领。只依赖注册顺序才没出错。
  const zkhSample =
    '<html><body><div class="goods-item-wrap-new">' +
    '<div class="goods-name">测试商品</div></div></body></html>'.padEnd(120, ' ');

  const alibaba = dispatch.loadParser('alibaba', DOMParserCtor);
  assert.equal(alibaba.detect(zkhSample), false);
  assert.equal(alibaba.isSearchPage(zkhSample), false, '不应把震坤行卡片当 1688 搜索页');
});

// ─────────────────────────────────────────────
// 详情页可信度检查
// ─────────────────────────────────────────────

test('isCredibleDetail 只认属性表和 SKU 变体', () => {
  assert.equal(dispatch.isCredibleDetail(null), false);
  assert.equal(dispatch.isCredibleDetail({}), false);
  assert.equal(dispatch.isCredibleDetail({ attributes: {} }), false);

  assert.equal(dispatch.isCredibleDetail({ attributes: { 品牌: 'X' } }), true);
  assert.equal(dispatch.isCredibleDetail({ sku_variants: [{ sku_code: 'A' }] }), true);

  // 主图、商品ID、价格都不能作判据：搜索结果页同样具备这三样，
  // 实测用它们判断会让两个搜索页样本误判通过。
  assert.equal(dispatch.isCredibleDetail({ main_images: ['a.jpg'] }), false);
  assert.equal(
    dispatch.isCredibleDetail({ product_id: '12345678', price_min: 10, price_max: 20 }),
    false,
  );
});

test('parseDetailSafe 拒绝搜索页，不返回垃圾数据', () => {
  // 搜索页喂给 parseDetail 会得到「页面标题当商品名、筛选器文字当型号」，
  // 特征是没有属性表也没有主图。
  const searchPage =
    '<html><body><div class="goods-item-wrap-new">' +
    '<div class="goods-name">测试</div></div></body></html>'.padEnd(120, ' ');

  const r = dispatch.parseDetailSafe('zkh', searchPage, DOMParserCtor);
  assert.equal(r.detail, null);
  assert.match(r.reason || '', /detail page/);
});

test('parseDetailSafe 对未知平台返回原因而不是抛错', () => {
  const r = dispatch.parseDetailSafe('nope', '<html></html>', DOMParserCtor);
  assert.equal(r.detail, null);
  assert.match(r.reason || '', /no parser/);
});

test('1688 详情页 SKU 价格能取到', () => {
  // 踩过的坑：先收只有名字的规格按钮（price 设 0），
  // 后面带价格的同名规格会被去重挡掉，最终所有价格都是 0。
  // 修复后带价格的优先，颜色这类没单价的补在后面。
  const parser = dispatch.loadParser('alibaba', new JSDOM('').window.DOMParser);
  const fixture = 'apps/web/assets/test/test_detail.html';
  const html = readFileSync(fixture, 'utf8');
  const detail = parser.parseDetail(html);

  const priced = (detail.sku_variants || []).filter((v) => v.price > 0);
  assert.ok(priced.length >= 3, `应有至少 3 个带价格的 SKU，实际 ${priced.length}`);

  const prices = priced.map((v) => v.price);
  assert.ok(prices.includes(21.5), `应包含 21.5，实际 ${prices.join(',')}`);
  assert.ok(prices.includes(35.8), `应包含 35.8，实际 ${prices.join(',')}`);
});

test('震坤行新版页面：Tailwind 原子类下仍能取到关键字段', () => {
  // 改版后 class 全是 utility 类（text-[13px]、flex），
  // 只能靠页面上的中文标签文字定位。
  const html = `<html><body>
    <h1 class="text-[18px] font-bold"><span>MANVA/敏华电工 LED指示牌 M3516</span></h1>
    <div><span class="text-[13px]">官网价</span><span><span>￥</span><span>21</span><span>.</span><span>50</span></span></div>
    <div class="flex"><span>品牌名称</span><div><span>MANVA/敏华电工</span></div></div>
    <div class="flex"><span>商品型号</span><div><span>M-BLZD-1LROE</span></div></div>
    <div class="flex"><span>订货编码</span><div><span>AA5979161</span></div></div>
    <img src="https://private.zkh.com/PRODUCT/BIG/BIG_AE0325440_01.jpg">
  </body></html>`;

  const parser = dispatch.loadParser('zkh', DOMParserCtor);
  assert.equal(parser.isDetailPage(html), true, '新版详情页应被识别');
  assert.equal(parser.detectPageType(html), 'detail');

  const det = parser.parseDetail(html);
  assert.equal(det.brand, 'MANVA/敏华电工');
  assert.equal(det.model, 'M-BLZD-1LROE');
  assert.equal(det.price_min, 21.5);
  assert.ok((det.main_images || []).length > 0, '主图应从 private.zkh.com 提取');
});

test('京东新版页面：主价不能取成推荐位的价', () => {
  // 页面里有几百个 recommend-goods__price-txt，
  // 用 [class*="price"] 兜底会抓到推荐价。主价是 product-price--value。
  const html = `<html><body>
    <span class="sku-title-name">小米 REDMI Note 17 8+256</span>
    <div class="product-price--main"><span class="product-price--value">1008.57</span></div>
    <div class="recommend-goods__price-main"><span class="recommend-goods__price-txt">79.9</span></div>
    <div class="recommend-goods__price-main"><span class="recommend-goods__price-txt">109.55</span></div>
  </body></html>`;

  const parser = dispatch.loadParser('jingdong', DOMParserCtor);
  const det = parser.parseDetail(html);

  assert.equal(det.price_min, 1008.57, '应取主价而非推荐价');
  assert.equal(det.title, '小米 REDMI Note 17 8+256');
});

test('京东详情页：属性表为空时也要能过可信度检查', () => {
  // 新版详情页是 React 渲染，属性表在首屏 DOM 之外，
  // parseDetail 拿到的 attributes 是空的。旧的判据（属性或 SKU 非空）
  // 会把这些页面整个丢弃，用户看到的是「读取不了」。
  const detail = {
    product_id: '100291234581',
    title: '小米 REDMI Note 17 6+128',
    brand: '小米',
    price_min: 1008.57,
    price_max: 1008.57,
    shop_name: '小米京东自营旗舰店',
    main_images: ['https://img13.360buyimg.com/a.jpg'],
    attributes: {},
    sku_variants: [],
  };
  assert.equal(dispatch.isCredibleDetail(detail), true, '信息齐全应判为可信');

  // 搜索页解析出的单条商品没有店铺，不能因为「有标题有价格」就放行
  const searchItem = { product_id: '', title: '某个商品标题', price_min: 12, main_images: ['a.jpg'] };
  assert.equal(dispatch.isCredibleDetail(searchItem), false, '缺店铺不应通过');
});
