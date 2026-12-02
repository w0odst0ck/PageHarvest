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
  globalThis.DOMParser = dom.window.DOMParser;
  const src = readFileSync(parserPath, 'utf8');
  return new Function(src + '; return ZKHParser;')();
}

const parserPath = new URL('../site/assets/js/parsers/zkh.js', import.meta.url).pathname;
const ZKHParser = loadParser(parserPath);

console.log('不依赖页面的自检：');
check('detect 对空串返回 false', ZKHParser.detect('') === false);
check('有 parseSearch', typeof ZKHParser.parseSearch === 'function');
check('有 toSearchRows', typeof ZKHParser.toSearchRows === 'function');

// 品牌提取规则单独验证：卡片无独立品牌字段，靠标题前缀
const brandCases = [
  ['LONGDAI/龙代 室外马路灯', 'LONGDAI'],
  ['FSL/佛山照明 LED投光灯', 'FSL'],
  ['ZKH/震坤行 太阳能灯箱', 'ZKH'],
  ['无品牌前缀的商品标题', ''],
];
console.log('\n品牌提取规则（模拟标题前缀）：');
for (const [title, want] of brandCases) {
  const m = title.match(/^([A-Za-z][A-Za-z0-9''&.\-]*)\//);
  const got = m ? m[1] : '';
  check(`${title.slice(0, 24)} → ${want || '(空)'}`, got === want, `得到 ${got}`);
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
  check('表格含品牌列', '品牌' in rows[0]);
}

console.log(`\n通过 ${passed} 项，失败 ${failed} 项`);
process.exit(failed === 0 ? 0 : 1);