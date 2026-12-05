/**
 * 扩展注入链路的端到端测试
 *
 * 扩展不能直接 require shared —— Chrome 靠 executeScript 逐文件注入，
 * 每个文件独立执行、共享页面全局。这里用 JSDOM 模拟这个过程：
 * 在页面全局里依次求值注入文件，再取 parser.js 的返回值。
 *
 * 这个测试守的是「注入顺序 + 全局可见性 + 页面类型路由」，
 * 这三样出问题时扩展会静默失效，光靠浏览器手测很难发现。
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { JSDOM } from 'jsdom';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

const DIST = join(ROOT, 'apps/extension/dist');
const INJECT = [
  'shared/dispatch-core.js',
  'shared/mapping.js',
  'shared/parsers/zkh/index.js',
  'shared/parsers/alibaba/index.js',
  'shared/parsers/jingdong/index.js',
  'injected/parser.js',
];

/** 在模拟页面里跑一次注入，返回 parser.js 的结果 */
function inject(fixturePath, pageUrl) {
  const html = readFileSync(fixturePath, 'utf8');
  const dom = new JSDOM(html, { url: pageUrl });
  const win = dom.window;

  // 浏览器里这些本来就存在；JSDOM 的全局是独立的，补进去
  win.globalThis.document = win.document;
  win.globalThis.location = win.location;
  win.globalThis.DOMParser = win.DOMParser;

  let last = null;
  for (const rel of INJECT) {
    const abs = join(DIST, rel);
    if (!existsSync(abs)) {
      throw new Error(`构建产物缺 ${rel}，先跑 node tools/build-extension.js`);
    }
    last = win.eval(readFileSync(abs, 'utf8'));
  }
  return last;
}

const FIXTURES = join(ROOT, 'apps/web/assets/test');

test('构建产物齐全且 manifest 合法', () => {
  assert.ok(existsSync(DIST), 'extension/dist 不存在，先跑 node tools/build-extension.js');

  const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.action?.default_popup, '缺 popup');
  assert.ok(manifest.background?.service_worker, '缺 service worker');

  for (const rel of INJECT) {
    assert.ok(existsSync(join(DIST, rel)), `缺注入文件 ${rel}`);
  }
});

test('注入后三个解析器都挂在全局', () => {
  const html = readFileSync(join(FIXTURES, 'test_detail.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'https://detail.1688.com/offer/1.html' });
  const win = dom.window;
  win.globalThis.document = win.document;
  win.globalThis.location = win.location;
  win.globalThis.DOMParser = win.DOMParser;

  // 只注入解析器相关文件，不注入 parser.js 本身
  for (const rel of INJECT.filter((f) => f !== 'injected/parser.js')) {
    win.eval(readFileSync(join(DIST, rel), 'utf8'));
  }

  // 从页面全局求值判断，不要读 win.XXX —— JSDOM 的 window 与 globalThis
  // 不是同一个对象，赋到全局的东西未必是 window 的属性。
  assert.equal(win.eval('typeof __PHCore'), 'object', 'dispatch-core 没挂到 __PHCore');
  for (const name of ['ZKHParser', 'AlibabaParser', 'JDParser']) {
    assert.equal(win.eval(`typeof ${name}`), 'object', `${name} 没挂到全局`);
  }
});

// 真实页面样本不在仓库里（含平台内容，体积也大）。缺失时显式 skip，
// 不能用 return —— 那会让最重要的真实数据用例假通过。
const ZKH_FIXTURE = process.env.PAGEFIXTURE || '/tmp/html-verify/page.html';
const hasZkhFixture = existsSync(ZKH_FIXTURE);

test('震坤行搜索页：识别平台、解析 60 条', { skip: hasZkhFixture ? false : '缺少真实页面样本，设 PAGEFIXTURE 指定' }, () => {
  const r = inject(ZKH_FIXTURE, 'https://www.zkh.com/search?q=x');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.platform, 'zkh');
  assert.equal(r.pageType, 'search');
  assert.equal(r.data.length, 60);

  const first = r.data[0];
  assert.ok(first.title.includes('龙代'), '标题');
  assert.equal(first.brand, 'LONGDAI', '品牌');
  assert.ok(first.model.endsWith('50W'), '型号不该带按钮文字');
  assert.equal(typeof first.price, 'number', '价格');
});

test('1688 搜索页识别为 search，不当详情解析', () => {
  const r = inject(join(FIXTURES, 'test_search.html'), 'https://s.1688.com/selloffer/offer_search.htm');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.platform, 'alibaba');
  assert.equal(r.pageType, 'search');
  assert.ok(r.data.length > 0);
});

test('1688 详情页识别为 detail，字段完整', () => {
  const r = inject(join(FIXTURES, 'test_detail.html'), 'https://detail.1688.com/offer/1.html');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.platform, 'alibaba');
  assert.equal(r.pageType, 'detail');
  assert.equal(r.data[0].brand, '锦明');
});

test('京东详情页识别为 detail', () => {
  const r = inject(join(FIXTURES, 'test_jd_detail.html'), 'https://item.jd.com/100012043978.html');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.platform, 'jingdong');
  assert.equal(r.pageType, 'detail');
  assert.ok(r.data[0].title.length > 0);
});

test('不支持的页面明确报错，而不是返回空数组', () => {
  const dom = new JSDOM('<html><body><p>无关页面</p></body></html>', { url: 'https://example.com/' });
  const win = dom.window;
  win.globalThis.document = win.document;
  win.globalThis.location = win.location;
  win.globalThis.DOMParser = win.DOMParser;

  let last = null;
  for (const rel of INJECT) last = win.eval(readFileSync(join(DIST, rel), 'utf8'));

  assert.equal(last.ok, false);
  assert.ok(last.error.includes('不是支持的平台'), `错误信息应说明平台不支持，实际：${last.error}`);
});
test('网页版解析器与真源逐字节一致', () => {
  // 网页版曾经长期落后于共享核心：扩展侧修了跨平台误判，网页侧没跟上。
  // 这条测试就是为了让这种分裂立刻失败，而不是等用户发现结果不对。
  const platforms = ['zkh', 'alibaba', 'jingdong'];
  const banner = (p) =>
    `/*\n * ⚠️ 自动生成，不要直接改这个文件。\n * 真源：shared/parsers/${p}/index.js\n * 同步：node tools/sync-site-parsers.js\n */\n`;

  for (const p of platforms) {
    const src = readFileSync(join(ROOT, 'shared/parsers', p, 'index.js'), 'utf8');
    const sitePath = join(ROOT, 'apps/web/assets/js/parsers', `${p}.js`);
    assert.ok(existsSync(sitePath), `网页版缺 ${p}.js`);
    assert.equal(
      readFileSync(sitePath, 'utf8'),
      banner(p) + src,
      `${p} 与真源不一致，跑 node sync-site-parsers.js`,
    );
  }

  // 调度逻辑同样不能分裂
  assert.equal(
    readFileSync(join(ROOT, 'apps/web/assets/js/dispatch-core.js'), 'utf8'),
    readFileSync(join(ROOT, 'shared/dispatch-core.js'), 'utf8'),
    'dispatch-core 与真源不一致，跑 node sync-site-parsers.js',
  );
});

test('详情页字段名归一：京东 model → spec，1688 的 spec 不丢', () => {
  // 三个平台输出字段名不一致：1688 用 spec，京东用 model。
  // 不归一时导出 Excel 的表头会对不上；只读 model 会把 1688 的型号丢掉。
  const cases = [
    ['1688', join(FIXTURES, 'test_detail.html'), 'https://detail.1688.com/offer/1.html', 'JM-2024-001'],
    ['京东', join(FIXTURES, 'test_jd_detail.html'), 'https://item.jd.com/100012345678.html', 'HHLAZ6060'],
  ];

  for (const [label, file, url, expectedSpec] of cases) {
    const r = inject(file, url);
    assert.equal(r.ok, true, `${label}: ${r.error}`);
    assert.equal(r.pageType, 'detail');

    const d = r.data[0];
    assert.equal(d.spec, expectedSpec, `${label} 的型号应归一到 spec`);
    assert.ok(!('model' in d), `${label} 不应残留 model 字段`);
  }
});

test('重复注入不报错（用户会反复点扩展图标）', () => {
  // 注入的脚本在顶层用 const 声明（const REGISTRY、const ZKHParser…）。
  // executeScript 每次点扩展都会重新注入，第二次执行时同名 const 已存在，
  // 整个文件抛 SyntaxError，一行都不跑 —— 表现为「点了扩展没反应」。
  //
  // 构建时把注入文件包进 IIFE，const 变成函数作用域，重复执行互不干扰。
  const dom = new JSDOM('<html><body><h1>t</h1></body></html>', { url: 'https://example.com/' });
  const win = dom.window;
  win.globalThis.document = win.document;
  win.globalThis.location = win.location;
  win.globalThis.DOMParser = win.DOMParser;

  const files = INJECT.filter((f) => f !== 'injected/parser.js');

  for (let round = 1; round <= 3; round += 1) {
    assert.doesNotThrow(() => {
      for (const rel of files) win.eval(readFileSync(join(DIST, rel), 'utf8'));
    }, `第 ${round} 次注入不应抛错`);
  }

  assert.equal(win.eval('typeof __PHCore'), 'object');
  assert.equal(win.eval('typeof ZKHParser'), 'object');
});
