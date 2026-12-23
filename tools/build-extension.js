#!/usr/bin/env node
/**
 * 构建扩展
 *
 * 扩展目录不能直接引用 node_modules/ —— Chrome 只能加载扩展目录内的文件，
 * 而且注入到页面的脚本路径必须可预测。所以把依赖产物复制成扁平结构。
 *
 * 解析器不在本仓库维护：源在 shopdom 库，构建产物是
 * node_modules/shopdom/dist/shopdom.iife.js（单一文件，暴露全局 Shopdom）。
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
  ['node_modules/shopdom/dist/shopdom.iife.js', 'shopdom.iife.js'],
  ['apps/extension/src/parser.js', 'injected/parser.js'],
];

function build() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  for (const [from, to] of COPIES) {
    const absFrom = join(ROOT, from);
    if (!existsSync(absFrom)) {
      throw new Error(`缺少源文件：${from}（先 npm ci）`);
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
    'shopdom.iife.js',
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

  // shopdom iife 必须暴露浏览器全局
  const lib = readFileSync(join(OUT, 'shopdom.iife.js'), 'utf8');
  if (!lib.includes('var Shopdom')) {
    throw new Error('shopdom.iife.js 没有暴露 Shopdom 全局');
  }
}

build();
