#!/usr/bin/env node
/**
 * 把 shopdom 的浏览器产物放进网页版静态目录
 *
 * 网页版是纯静态站点（GitHub Pages 直接发布 apps/web/），不能从
 * node_modules 引文件。和扩展同理：复制成可预测的静态路径。
 *
 * 源：node_modules/shopdom/dist/shopdom.iife.js（单一真源）
 * 目标：apps/web/assets/js/vendor/shopdom.iife.js（gitignore，构建生成）
 */

'use strict';

const { cpSync, mkdirSync, existsSync, readFileSync } = require('fs');
const { join, dirname } = require('path');

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'node_modules/shopdom/dist/shopdom.iife.js');
const OUT = join(ROOT, 'apps/web/assets/js/vendor/shopdom.iife.js');

if (!existsSync(SRC)) {
  console.error('缺少 shopdom 构建产物，请先 npm ci');
  process.exit(1);
}

mkdirSync(dirname(OUT), { recursive: true });
cpSync(SRC, OUT);

const source = readFileSync(OUT, 'utf8');
if (!source.includes('var Shopdom')) {
  console.error('shopdom.iife.js 没有暴露 Shopdom 全局');
  process.exit(1);
}

console.log(`✅ 网页版已就绪：${OUT}`);
