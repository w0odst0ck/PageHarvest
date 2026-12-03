#!/usr/bin/env node
/**
 * PageHarvest 解析器命令行接口
 *
 * 三条线（CLI / 网页 / 扩展）共用这一份解析器，Python 侧通过它调用。
 *
 * 用法：
 *   node core/cli.js detect < page.html
 *   node core/cli.js parse --platform zkh < page.html
 *   node core/cli.js parse --type search < page.html
 *   node core/cli.js platforms
 *
 * 输出：单行 JSON 到 stdout。错误写 stderr，退出码非 0。
 */

'use strict';

const { JSDOM } = require('jsdom');

const {
  REGISTRY,
  loadParser,
  detectPlatform,
  platformFromUrl,
  detectPageType,
  parseDetailSafe,
} = require('./dispatch');
const { toUnifiedDetail, toUnifiedProducts } = require('./mapping');

const MAX_HTML_BYTES = 32 * 1024 * 1024;

function getDOMParser() {
  const dom = new JSDOM('');
  return dom.window.DOMParser;
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    process.stdin.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_HTML_BYTES) {
        reject(new Error(`input exceeds ${MAX_HTML_BYTES} bytes`));
        process.stdin.destroy();
        return;
      }
      chunks.push(chunk);
    });
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function emit(payload, code = 0) {
  process.stdout.write(JSON.stringify(payload) + '\n');
  process.exit(code);
}

function fail(message, code = 1) {
  process.stderr.write(String(message) + '\n');
  process.exit(code);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const name = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[name] = next;
        i++;
      } else {
        args[name] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

async function cmdPlatforms() {
  const list = Object.keys(REGISTRY).map((name) => ({
    name,
    parser: REGISTRY[name].file,
  }));
  emit({ ok: true, platforms: list });
}

async function cmdDetect(DOMParserCtor) {
  const html = await readStdin();
  const platform = detectPlatform(html, DOMParserCtor);
  emit({
    ok: true,
    platform,
    pageType: platform ? detectPageType(html, platform, DOMParserCtor) : null,
  });
}

async function cmdParse(args, DOMParserCtor) {
  const html = await readStdin();

  let platform = args.platform && args.platform !== 'auto' ? args.platform : null;
  if (!platform) platform = detectPlatform(html, DOMParserCtor);
  if (!platform && args.url) platform = platformFromUrl(args.url);

  if (!platform) {
    emit({ ok: false, error: 'unknown platform' }, 2);
    return;
  }

  const parser = loadParser(platform, DOMParserCtor);
  if (!parser) {
    emit({ ok: false, error: `no parser for ${platform}` }, 2);
    return;
  }

  const pageType = args.type || detectPageType(html, platform, DOMParserCtor);
  if (!pageType) {
    emit({ ok: false, error: 'unknown page type', platform }, 2);
    return;
  }

  try {
    if (pageType === 'detail') {
      const checked = parseDetailSafe(platform, html, DOMParserCtor);
      if (!checked.detail) {
        emit({ ok: false, error: checked.reason || 'detail parse failed', platform }, 3);
        return;
      }
      const detail = checked.detail;
      emit({
        ok: true,
        platform,
        pageType,
        detail: toUnifiedDetail(detail, platform, args.url),
      });
      return;
    }

    const items = parser.parseSearch(html) || [];
    emit({
      ok: true,
      platform,
      pageType,
      count: items.length,
      products: toUnifiedProducts(items, platform),
    });
  } catch (error) {
    emit({ ok: false, error: error.message, platform }, 4);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const command = args._[0];

  if (!command || command === 'help' || args.help) {
    fail(
      [
        'usage:',
        '  node core/cli.js detect < page.html',
        '  node core/cli.js parse [--platform zkh] [--type search|detail] [--url URL] < page.html',
        '  node core/cli.js platforms',
      ].join('\n'),
      64,
    );
  }

  let DOMParserCtor;
  try {
    DOMParserCtor = getDOMParser();
  } catch (error) {
    fail(`jsdom unavailable: ${error.message}\nrun "npm install" in the repo root`, 70);
  }

  switch (command) {
    case 'platforms':
      await cmdPlatforms();
      break;
    case 'detect':
      await cmdDetect(DOMParserCtor);
      break;
    case 'parse':
      await cmdParse(args, DOMParserCtor);
      break;
    default:
      fail(`unknown command: ${command}`, 64);
  }
}

main().catch((error) => fail(error.stack || error.message, 1));