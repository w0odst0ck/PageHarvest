#!/usr/bin/env node
/**
 * 常驻解析服务（供 core/bridge.py 调用）
 *
 * 协议：stdin 每行一个 JSON 请求，stdout 每行一个 JSON 响应。
 *   {"cmd":"detect","html":"..."}
 *   {"cmd":"parse","html":"...","platform":"zkh","type":"search"}
 *   {"cmd":"platforms"}
 *
 * 起一个进程处理多个请求。Node 启动约 0.6 秒，批量场景下逐个起进程不可行。
 */

'use strict';

const readline = require('readline');
const { JSDOM } = require('jsdom');

const { REGISTRY, loadParser, detectPlatform, platformFromUrl, detectPageType, parseDetailSafe } = require('./dispatch');
const { toUnifiedDetail, toUnifiedProducts } = require('./mapping');

let DOMParserCtor = null;

function getDOMParser() {
  if (!DOMParserCtor) {
    DOMParserCtor = new JSDOM('').window.DOMParser;
  }
  return DOMParserCtor;
}

function handleDetect(req, D) {
  const html = typeof req.html === 'string' ? req.html : '';
  const platform = req.platform || detectPlatform(html, D);
  return {
    ok: true,
    platform,
    pageType: platform ? detectPageType(html, platform, D) : null,
  };
}

function handleParse(req, D) {
  const html = typeof req.html === 'string' ? req.html : '';

  let platform = req.platform && req.platform !== 'auto' ? req.platform : null;
  if (!platform) platform = detectPlatform(html, D);
  if (!platform && req.url) platform = platformFromUrl(req.url);
  if (!platform) return { ok: false, error: 'unknown platform' };

  const parser = loadParser(platform, D);
  if (!parser) return { ok: false, error: `no parser for ${platform}` };

  const pageType = req.type || detectPageType(html, platform, D);
  if (!pageType) return { ok: false, error: 'unknown page type', platform };

  if (pageType === 'detail') {
    // parseDetail 不做页面类型自检：把搜索页喂进去它会返回一堆垃圾
    // （页面标题当商品名、筛选器文字当型号）。先确认真的像详情页。
    const checked = parseDetailSafe(platform, html, D);
    if (!checked.detail) {
      return { ok: false, error: checked.reason || 'detail parse failed', platform, pageType };
    }

    const detail = checked.detail;
    return {
      ok: true,
      platform,
      pageType,
      detail: toUnifiedDetail(detail, platform, req.url),
    };
  }

  const items = parser.parseSearch(html) || [];
  return {
    ok: true,
    platform,
    pageType,
    count: items.length,
    products: toUnifiedProducts(items, platform),
  };
}

function handle(req) {
  const D = getDOMParser();

  switch (req.cmd) {
    case 'ping':
      return { ok: true, pong: true };
    case 'platforms':
      return {
        ok: true,
        platforms: Object.keys(REGISTRY).map((name) => ({ name, parser: REGISTRY[name].file })),
      };
    case 'detect':
      return handleDetect(req, D);
    case 'parse':
      return handleParse(req, D);
    default:
      return { ok: false, error: `unknown cmd: ${req.cmd}` };
  }
}

function respond(payload) {
  process.stdout.write(JSON.stringify(payload) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', (line) => {
  const text = line.trim();
  if (!text) return;

  let req;
  try {
    req = JSON.parse(text);
  } catch (error) {
    respond({ ok: false, error: `invalid json: ${error.message}` });
    return;
  }

  try {
    respond(handle(req));
  } catch (error) {
    respond({ ok: false, error: error.message || String(error) });
  }
});

rl.on('close', () => process.exit(0));

// 预热：提前初始化 DOMParser，避免首个请求承担初始化开销
getDOMParser();