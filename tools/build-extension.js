#!/usr/bin/env node
/**
 * 构建扩展
 *
 * 扩展目录不能直接引用 shared/ —— Chrome 只能加载扩展目录内的文件，
 * 而且注入到页面的脚本路径必须可预测。所以把源文件复制成扁平结构。
 *
 * 不做打包、不做压缩、不引入构建工具：文件就几个，复制即可。
 * 这样源码即产物，排查问题时不用对着压缩后的代码猜。
 */

'use strict';

const { cpSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync } = require('fs');
const { join, dirname } = require('path');

const ROOT = join(__dirname, '..');
const OUT = join(ROOT, 'apps/extension/dist');

const COPIES = [
  // [源, 目标]（目标相对 dist）
  ['apps/extension/public', '.'], // manifest / popup / background / lib
  ['shared/dispatch-core.js', 'shared/dispatch-core.js'],
  ['shared/mapping.js', 'shared/mapping.js'],
  ['shared/parsers/zkh/index.js', 'shared/parsers/zkh/index.js'],
  ['shared/parsers/alibaba/index.js', 'shared/parsers/alibaba/index.js'],
  ['shared/parsers/jingdong/index.js', 'shared/parsers/jingdong/index.js'],
  ['apps/extension/src/parser.js', 'injected/parser.js'],
];

function build() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  for (const [from, to] of COPIES) {
    const absFrom = join(ROOT, from);
    if (!existsSync(absFrom)) {
      throw new Error(`缺少源文件：${from}`);
    }
    const absTo = join(OUT, to);
    mkdirSync(dirname(absTo), { recursive: true });
    cpSync(absFrom, absTo, { recursive: true });
  }

  verify();
  console.log(`✅ 扩展已构建：${OUT}`);
  console.log('   Chrome → 扩展 → 开发者模式 → 加载已解压的扩展程序 → 选这个目录');
}

/** 构建产物自检：文件齐、manifest 合法、注入脚本都能找到 */
function verify() {
  const required = [
    'manifest.json',
    'popup.html',
    'popup.js',
    'background.js',
    'lib/xlsx.full.min.js',
    'shared/dispatch-core.js',
    'shared/mapping.js',
    'shared/parsers/zkh/index.js',
    'shared/parsers/alibaba/index.js',
    'shared/parsers/jingdong/index.js',
    'injected/parser.js',
  ];

  const missing = required.filter((f) => !existsSync(join(OUT, f)));
  if (missing.length) throw new Error(`构建产物缺文件：${missing.join(', ')}`);

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
  } catch (error) {
    throw new Error(`manifest.json 不是合法 JSON：${error.message}`);
  }

  if (manifest.manifest_version !== 3) throw new Error('manifest_version 必须是 3');
  if (!manifest.background?.service_worker) throw new Error('缺少 background.service_worker');
  if (!manifest.action?.default_popup) throw new Error('缺少 action.default_popup');

  // background.js 里列的注入文件必须都在
  const bg = readFileSync(join(OUT, 'background.js'), 'utf8');
  const listed = [...bg.matchAll(/'([^']+\.js)'/g)].map((m) => m[1]);
  const absent = listed.filter((f) => !existsSync(join(OUT, f)));
  if (absent.length) throw new Error(`background.js 引用了不存在的文件：${absent.join(', ')}`);

  // MV3 service worker 不能用 CommonJS/ESM 混写；dispatch-core 走双格式导出
  const core = readFileSync(join(OUT, 'shared/dispatch-core.js'), 'utf8');
  if (!core.includes('__PHCore')) {
    throw new Error('dispatch-core.js 缺浏览器侧导出（__PHCore）');
  }
}

build();