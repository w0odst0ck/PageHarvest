/**
 * 解析器加载与调度（Node 侧）
 *
 * 三个平台的解析器是浏览器经典脚本（IIFE 挂到顶层 const），
 * 这里用 vm 在隔离上下文里求值，只注入它们需要的 DOMParser。
 *
 * 调度逻辑本身在 dispatch-core.js —— 浏览器侧也要用同一份，两边行为必须一致。
 * 这个文件只负责「从磁盘读 + vm 求值」这一件 Node 特有的事。
 */

'use strict';

const { readFileSync } = require('fs');
const { resolve, join } = require('path');
const vm = require('vm');

const { REGISTRY, PLATFORM_HOSTS, isCredibleDetail, createDispatch } = require('./dispatch-core.js');

const PARSER_DIR = join(__dirname, 'parsers');

const cache = new Map();

/**
 * 加载单个平台的解析器
 * @param {string} platform
 * @param {Function} DOMParserCtor
 * @returns {object|null}
 */
function loadParser(platform, DOMParserCtor) {
  const entry = REGISTRY[platform];
  if (!entry) return null;

  const key = `${platform}:${DOMParserCtor.name || 'dom'}`;
  if (cache.has(key)) return cache.get(key);

  const src = readFileSync(resolve(PARSER_DIR, entry.file), 'utf8');
  const context = { DOMParser: DOMParserCtor };
  vm.runInNewContext(src, context, { filename: entry.file });

  // 脚本用 const 声明，不会成为 context 的属性；再求值一次拿引用
  const parser = vm.runInNewContext(entry.global, context);
  cache.set(key, parser);
  return parser;
}

/**
 * 加载全部解析器
 * @param {Function} DOMParserCtor
 * @returns {Record<string, object>}
 */
function loadAll(DOMParserCtor) {
  const out = {};
  for (const platform of Object.keys(REGISTRY)) {
    const parser = loadParser(platform, DOMParserCtor);
    if (parser) out[platform] = parser;
  }
  return out;
}

/** 绑定某个 DOMParser 之后的调度函数集 */
function withDomParser(DOMParserCtor) {
  return createDispatch((platform) => loadParser(platform, DOMParserCtor));
}

// 下面这些导出保持旧签名（带 DOMParserCtor），调用方无需改动。
function detectPlatform(html, DOMParserCtor) {
  return withDomParser(DOMParserCtor).detectPlatform(html);
}

function platformFromUrl(url) {
  return withDomParser(null).platformFromUrl(url);
}

function detectPageType(html, platform, DOMParserCtor) {
  return withDomParser(DOMParserCtor).detectPageType(html, platform);
}

function parseDetailSafe(platform, html, DOMParserCtor) {
  return withDomParser(DOMParserCtor).parseDetailSafe(platform, html);
}

module.exports = {
  REGISTRY,
  PLATFORM_HOSTS,
  loadParser,
  loadAll,
  detectPlatform,
  platformFromUrl,
  detectPageType,
  isCredibleDetail,
  parseDetailSafe,
};