#!/usr/bin/env node
/**
 * 把 shared 的解析器同步到网页版
 *
 * 网页版（apps/web/）通过 <script> 加载解析器，需要文件在
 * apps/web/assets/js/parsers/ 下。但真正的源在 shared/parsers/。
 * 手动复制两次就会分裂 —— 之前正是这样：
 * 网页版还带着「震坤行页面被 1688 认领」的 bug，扩展侧已修，网页侧没跟上。
 *
 * 所以：shared/parsers 是唯一真源，这个脚本单向同步过去。
 * 同步后文件头会加警示，提醒不要在 apps/web 里直接改。
 */

'use strict';

const { readFileSync, writeFileSync, existsSync } = require('fs');
const { join } = require('path');

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'shared/parsers');
const DEST = join(ROOT, 'apps/web/assets/js/parsers');

// 平台列表从 dispatch-core 的 REGISTRY 读，不在这里硬编码。
// 硬编码的后果：新增平台时这个脚本默默跳过它，--verify 还照样通过，
// 而 apps/web 里就是缺一个解析器。
function platformList() {
  const core = require(join(ROOT, 'shared/dispatch-core.js'));
  const list = Object.keys(core.REGISTRY);
  if (list.length === 0) throw new Error('dispatch-core 的 REGISTRY 为空');
  return list;
}

// 调度逻辑也要同步：网页版用它做平台识别，不能自己再写一份顺序
const SHARED = [
  { from: 'shared/dispatch-core.js', to: 'apps/web/assets/js/dispatch-core.js' },
];

const BANNER = `/*
 * ⚠️ 自动生成，不要直接改这个文件。
 * 真源：shared/parsers/{platform}/index.js
 * 同步：node tools/sync-site-parsers.js
 */
`;

function sync() {
  let changed = 0;

  for (const platform of platformList()) {
    const from = join(SRC, platform, 'index.js');
    const to = join(DEST, `${platform}.js`);

    if (!existsSync(from)) {
      throw new Error(`真源不存在：${from}`);
    }

    const source = readFileSync(from, 'utf8');
    const withBanner = BANNER.replace('{platform}', platform) + source;

    const previous = existsSync(to) ? readFileSync(to, 'utf8') : null;
    if (previous === withBanner) {
      console.log(`  ${platform}: 已是最新`);
      continue;
    }

    writeFileSync(to, withBanner);
    changed += 1;
    console.log(`  ${platform}: 已同步`);
  }

  for (const { from, to } of SHARED) {
    const src = join(ROOT, from);
    const dest = join(ROOT, to);
    if (!existsSync(src)) throw new Error(`真源不存在：${src}`);
    const content = readFileSync(src, 'utf8');
    if (existsSync(dest) && readFileSync(dest, 'utf8') === content) {
      console.log(`  ${from}: 已是最新`);
      continue;
    }
    writeFileSync(dest, content);
    changed += 1;
    console.log(`  ${from}: 已同步`);
  }

  console.log(changed === 0 ? '✅ 网页版与真源一致' : `✅ 同步了 ${changed} 个文件`);
  return changed;
}

/** 校验：两边除文件头外必须逐字节一致 */
function verify() {
  const problems = [];

  for (const platform of platformList()) {
    const from = join(SRC, platform, 'index.js');
    const to = join(DEST, `${platform}.js`);

    if (!existsSync(from)) {
      problems.push(`${platform}: 真源不存在 ${from}`);
      continue;
    }
    if (!existsSync(to)) {
      problems.push(`${platform}: 目标文件不存在`);
      continue;
    }

    const expected = BANNER.replace('{platform}', platform) + readFileSync(from, 'utf8');
    if (readFileSync(to, 'utf8') !== expected) {
      problems.push(`${platform}: 与真源不一致`);
    }
  }

  for (const { from, to } of SHARED) {
    const dest = join(ROOT, to);
    if (!existsSync(join(ROOT, from))) { problems.push(`${from}: 真源不存在`); continue; }
    if (!existsSync(dest)) { problems.push(`${to}: 不存在`); continue; }
    if (readFileSync(dest, 'utf8') !== readFileSync(join(ROOT, from), 'utf8')) {
      problems.push(`${to}: 与真源不一致`);
    }
  }

  if (problems.length) {
    for (const p of problems) console.error(`✖ ${p}`);
    console.error('跑 node tools/sync-site-parsers.js 修复');
    process.exit(1);
  }
  console.log('✅ 网页版解析器校验通过');
}

if (process.argv.includes('--verify')) {
  verify();
} else {
  sync();
}