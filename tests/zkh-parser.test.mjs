/**
 * 震坤行解析器回归测试
 *
 * 用真实搜索页 HTML 验证三个已修复的字段：
 * 品牌、制造商型号、单位。
 *
 * 运行：
 *   node tests/zkh-parser.test.mjs <页面 HTML 路径>
 *
 * 没有 HTML 时只跑不依赖页面的自检。
 */

import { JSDOM } from 'jsdom';
import { readFileSync } from 'fs';
import { runInNewContext } from 'vm';

let passed = 0;
let failed = 0;

function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
    passed++;
  } else {
    console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`);
    failed++;
  }
}

function loadParser(parserPath) {
  const dom = new JSDOM('');
  const src = readFileSync(parserPath, 'utf8');
  // zkh.js 是浏览器经典脚本（IIFE 挂到顶层 const），在独立 context 里求值，
  // 只注入它需要的 DOMParser。
  const context = { DOMParser: dom.window.DOMParser };
  runInNewContext(src, context);
  // 脚本用 const 声明，不会挂到 context 对象上；再求值一次拿引用。
  return runInNewContext('ZKHParser', context);
}

const parserPath = new URL('../apps/web/assets/js/parsers/zkh.js', import.meta.url).pathname;
const ZKHParser = loadParser(parserPath);

console.log('不依赖页面的自检：');
check('detect 对空串返回 false', ZKHParser.detect('') === false);
check('有 parseSearch', typeof ZKHParser.parseSearch === 'function');
check('有 toSearchRows', typeof ZKHParser.toSearchRows === 'function');

// 品牌提取走真实解析器：构造最小卡片 DOM，避免和生产正则各写一份。
// 卡片本身没有品牌字段，解析器只从标题前缀取，所以最小 DOM 足够。
function cardHtml(title) {
  return `<div class="goods-item-wrap-new common-item-wrap">
    <div class="goods-name clamp2" title="${title}">${title}</div>
    <div class="clearfix metertitle material-no"><span>制造商型号：M1</span></div>
    <div class="unit">/个</div>
  </div>`;
}

const brandCases = [
  ['LONGDAI/龙代 室外马路灯', 'LONGDAI'],
  ['FSL/佛山照明 LED投光灯', 'FSL'],
  ['ZKH/震坤行 太阳能灯箱', 'ZKH'],
  ['无品牌前缀的商品标题', ''],
];
console.log('\n品牌提取（经真实 parseSearch）：');
for (const [title, want] of brandCases) {
  const got = ZKHParser.parseSearch(cardHtml(title))[0];
  const brand = got ? got.brand : '(解析失败)';
  check(`${title.slice(0, 24)} → ${want || '(空)'}`, brand === want, `得到 ${brand}`);
}

// 兜底路径：卡片没有 .metertitle.material-no 节点时，
// 全文正则要能截到按钮词并剥掉尾部单位（型号内部斜杠必须保留）。
function cardWithoutModelNode(title, modelText) {
  return `<div class="goods-item-wrap-new common-item-wrap">
    <div class="goods-name clamp2" title="${title}">${title}</div>
    <div class="metertitle">订货编码：X1</div>
    <span>制造商型号：${modelText}</span>
    <span class="unit">/个</span>
    <span>对比</span><span>加购</span><span>加清单</span>
  </div>`;
}

const fallbackCases = [
  ['M1', 'M1/个对比加购加清单', 'M1'],
  ['FL-C01/200w/白光', 'FL-C01/200w/白光/套对比加购加清单', 'FL-C01/200w/白光'],
  ['60*100cm', '60*100cm/个对比加购', '60*100cm'],
];
console.log('\n型号兜底路径（无 material-no 节点）：');
for (const [title, modelText, want] of fallbackCases) {
  const got = ZKHParser.parseSearch(cardWithoutModelNode(title, modelText))[0];
  const model = got ? got.model : '(解析失败)';
  check(`型号保留内部斜杠、剥掉尾部单位 → ${want}`, model === want, `得到 ${model}`);
}

const pagePath = process.argv[2];
if (!pagePath) {
  console.log('\n未提供页面 HTML，跳过真实页面测试。');
  console.log('用法: node tests/zkh-parser.test.mjs <页面 HTML 路径>');
} else {
  const html = readFileSync(pagePath, 'utf8');
  const results = ZKHParser.parseSearch(html);

  console.log(`\n真实页面解析（${results.length} 条）：`);
  check('解析出商品', results.length > 0);
  check('detect 命中', ZKHParser.detect(html) === true);
  check('识别为搜索页', ZKHParser.detectPageType(html) === 'search');

  const dirtyModel = results.filter((r) => /对比|加购|加清单|收藏/.test(r.model || ''));
  check(
    '型号不含按钮文字',
    dirtyModel.length === 0,
    `${dirtyModel.length} 条含污染`,
  );

  const withBrand = results.filter((r) => r.brand);
  check(
    '品牌已提取',
    withBrand.length === results.length,
    `${withBrand.length}/${results.length}`,
  );

  const badUnit = results.filter((r) => (r.unit || '').startsWith('/'));
  check('单位无前导斜杠', badUnit.length === 0, `${badUnit.length} 条异常`);

  const badPrice = results.filter((r) => !(typeof r.price === 'number' && r.price >= 0));
  check('价格是数字', badPrice.length === 0, `${badPrice.length} 条异常`);

  const noTitle = results.filter((r) => !r.title);
  check('标题非空', noTitle.length === 0, `${noTitle.length} 条缺失`);

  const rows = ZKHParser.toSearchRows(results);
  check('转表格行数量一致', rows.length === results.length);
  check('表格含品牌列', rows.length > 0 && '品牌' in rows[0]);
}

console.log(`\n通过 ${passed} 项，失败 ${failed} 项`);
process.exit(failed === 0 ? 0 : 1);