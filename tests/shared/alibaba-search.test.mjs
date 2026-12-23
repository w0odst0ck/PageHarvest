/**
 * 1688 搜索页解析回归
 *
 * 背景：线上 1688 搜索页改成了 CSS Modules，类名带哈希后缀
 * （titleRow--yU3JSAPp）。旧的固定类名选择器只能匹配到零星几张卡，
 * 用户看到的现象是「只读取了一部分」。
 *
 * 这组测试用最小 HTML 复刻新版结构，锁住三条：
 *   1. 至少能覆盖所有卡片（不能只抓到一部分）
 *   2. 类名哈希变了也能解析（只匹配前缀）
 *   3. 广告位被正确剔除
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dispatch = require('shopdom');

const DOMParserCtor = new JSDOM('').window.DOMParser;
if (typeof globalThis.DOMParser === 'undefined') {
  globalThis.DOMParser = DOMParserCtor;
}

/** 造一张新版卡片。suffix 模拟每次构建都会变的哈希。 */
function newCard({ id, title, price, shop, suffix = 'aaaa1111', ad = false }) {
  const attrs = ad
    ? `data-offer-grid-cell="true" data-offer-expose-id="ad-${id}"`
    : `data-offer-grid-cell="true" data-offer-expose-id="${id}" data-complete-offer-id="${id}"`;

  const body = ad
    ? `<a class="ocms-fusion-1688-pc-pc-ad-common-offer-2024" href="https://dj.1688.com/ci_bb?a=1">广告</a>`
    : `
      <a class="offerCard--${suffix}" href="https://detail.1688.com/offer/${id}.html">
        <div class="offerImgWrapper--${suffix}"><img class="mainImg--${suffix}" src="https://cbu01.alicdn.com/${id}.jpg"></div>
        <div class="titleRow--${suffix}"><div class="titleText--${suffix}"><div>${title}</div></div></div>
        <div class="priceRow--${suffix}">
          <div class="priceItem--${suffix}">
            <div class="priceSign--${suffix}">¥</div>
            <div class="priceMain--${suffix}">${price}</div>
          </div>
        </div>
        <div class="tagRow--${suffix}">
          <div class="descItem--${suffix}"><div class="descText--${suffix}">回头率47%</div></div>
        </div>
        <div class="shopRow--${suffix}">
          <div class="descItem--${suffix}">
            <div class="descText--${suffix}" title="${shop}">${shop}</div>
          </div>
        </div>
      </a>`;

  return `<div class="gridCell--${suffix}" ${attrs}>${body}</div>`;
}

function page(cards) {
  return `<!DOCTYPE html><html><body><div data-spm="offerlist">${cards.join('')}</div></body></html>`;
}

test('新版 CSS Modules 结构：全部卡片都能解析', () => {
  const cards = [];
  for (let i = 1; i <= 12; i += 1) {
    cards.push(newCard({ id: `7118641100${i}`, title: `商品标题 ${i}`, price: 10 * i, shop: `店铺 ${i}` }));
  }
  const parser = dispatch.loadParser('alibaba', DOMParserCtor);
  const items = parser.parseSearch(page(cards));

  assert.equal(items.length, 12, '12 张卡片应该全部解析出来');
  assert.equal(items[0].title, '商品标题 1');
  assert.equal(items[0].price, 10);
  assert.equal(items[0].shop_name, '店铺 1');
  assert.ok(items[0].link.includes('detail.1688.com/offer/71186411001'));
});

test('哈希后缀变化不影响解析', () => {
  const a = newCard({ id: '100000000001', title: 'A 商品', price: 5, shop: 'A 店', suffix: 'Zz9QwErT' });
  const b = newCard({ id: '100000000002', title: 'B 商品', price: 6, shop: 'B 店', suffix: 'mN3bVcXz' });

  const parser = dispatch.loadParser('alibaba', DOMParserCtor);
  const items = parser.parseSearch(page([a, b]));

  assert.equal(items.length, 2, '不同哈希后缀的卡片都要能解析');
  assert.deepEqual(items.map((x) => x.title), ['A 商品', 'B 商品']);
});

test('广告位被剔除，商品位保留', () => {
  const cards = [
    newCard({ id: 'ad1', title: '广告', price: 0, shop: '', ad: true }),
    newCard({ id: '200000000001', title: '真商品', price: 88, shop: '真店铺' }),
    newCard({ id: 'ad2', title: '广告2', price: 0, shop: '', ad: true }),
  ];
  const parser = dispatch.loadParser('alibaba', DOMParserCtor);
  const items = parser.parseSearch(page(cards));

  assert.equal(items.length, 1, '两张广告位应被剔除');
  assert.equal(items[0].title, '真商品');
  assert.equal(items[0].product_id, '200000000001');
});

test('旧版结构仍然可用（不因新版改动而回归）', () => {
  const legacy = `
    <div class="offer-list-item-wrap">
      <div class="offer-title-row"><a href="https://detail.1688.com/offer/999.html">旧版商品</a></div>
      <div class="offer-price-row">¥ 12.50</div>
      <div class="offer-shop-row"><a>旧版店铺</a></div>
    </div>`;
  const parser = dispatch.loadParser('alibaba', DOMParserCtor);
  const items = parser.parseSearch(legacy);

  assert.equal(items.length, 1);
  assert.equal(items[0].title, '旧版商品');
  assert.equal(items[0].price, 12.5);
  assert.equal(items[0].shop_name, '旧版店铺');
});

test('标题为空的卡片不会塞进结果', () => {
  const broken = `<div data-offer-grid-cell="true" data-complete-offer-id="123"><span>没有标题</span></div>`;
  const good = newCard({ id: '300000000001', title: '正常商品', price: 9, shop: '正常店' });
  const parser = dispatch.loadParser('alibaba', DOMParserCtor);
  const items = parser.parseSearch(page([broken, good]));

  assert.equal(items.length, 1, '结构异常的卡片应跳过');
  assert.equal(items[0].title, '正常商品');
});
test('新版卡片全解析不出时，回退旧版选择器', () => {
  // 过渡期页面：有新的 grid 标记，但卡片全是坏的/广告，
  // 同时页面还留着旧版结构。不能因为「有 grid 标记」就直接返回空。
  const mixed = `
    <html><body>
      <div data-offer-grid-cell="true" data-complete-offer-id="111"><span>坏卡片</span></div>
      <div class="offer-list-item-wrap">
        <div class="offer-title-row"><a href="https://detail.1688.com/offer/999.html">旧版商品</a></div>
        <div class="offer-price-row">¥ 12.50</div>
      </div>
    </body></html>`;

  const parser = dispatch.loadParser('alibaba', DOMParserCtor);
  const items = parser.parseSearch(mixed);

  assert.equal(items.length, 1, '应回退到旧版结构');
  assert.equal(items[0].title, '旧版商品');
});

test('非数字商品 ID 不拼详情链接', () => {
  // 广告位的 expose-id 可能是 "mx6stwpx-p64o44mmg"，拼成 URL 就是死链
  const card = `
    <div data-offer-grid-cell="true" data-complete-offer-id="mx6stwpx-p64o44mmg">
      <div class="titleText--a1b2c3"><div>某商品</div></div>
    </div>`;
  const parser = dispatch.loadParser('alibaba', DOMParserCtor);
  const items = parser.parseSearch(`<html><body>${card}</body></html>`);

  assert.equal(items.length, 1);
  assert.equal(items[0].link, '', '非数字 ID 不应生成链接');
});
