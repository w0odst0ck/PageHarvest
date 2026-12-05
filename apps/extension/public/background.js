/**
 * 扩展后台：注入解析器、接收面板请求
 *
 * 解析必须在页面上下文里做 —— service worker 没有 DOMParser，
 * 而共享层的解析器依赖它。
 */

const INJECT_FILES = [
  'shared/dispatch-core.js',
  'shared/mapping.js',
  'shared/parsers/zkh/index.js',
  'shared/parsers/alibaba/index.js',
  'shared/parsers/jingdong/index.js',
  'injected/parser.js',
];

/** 对指定标签页跑一次解析 */
async function parseTab(tabId) {
  const results = await chrome.scripting.executeScript({
    // 只注入主 frame。不指定 frameIds 时页面里的 iframe 也会被注入，
    // 返回多个结果，取「最后一个」可能拿到 iframe 的 undefined。
    target: { tabId, frameIds: [0] },
    files: INJECT_FILES,
  });

  const first = results[0];

  // 注入后 parser.js 会同步返回结果对象；若为空说明脚本没执行成功
  if (!first?.result) {
    return {
      ok: false,
      error: '注入未返回结果',
      diag: {
        injectedFiles: INJECT_FILES.length,
        results: results.length,
        frameId: first?.frameId,
        // 注入出错时 Chrome 会把错误放在这里
        injectionError: first?.error?.message || null,
      },
    };
  }
  return first.result;
}

const RESTRICTED = /^(chrome|edge|about|devtools|chrome-extension):/i;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'ph:parse') return false;

  // 只接受本扩展自己的页面（popup）发来的请求。否则任何能发消息的上下文
  // 都能指定 tabId，往任意标签页注入脚本。
  if (sender.id !== chrome.runtime.id || sender.tab) {
    sendResponse({ ok: false, error: '非法请求来源' });
    return false;
  }
  if (!Number.isInteger(message.tabId)) {
    sendResponse({ ok: false, error: '缺少有效的标签页' });
    return false;
  }

  parseTab(message.tabId)
    .then(sendResponse)
    .catch((error) => {
      const raw = error?.message || String(error);
      // Chrome 对受限页面抛英文技术错误，转成用户能看懂的
      const friendly = /cannot be scripted|Cannot access|extensions gallery|chrome:\/\//i.test(raw)
        ? '这个页面不允许扩展读取（浏览器内部页 / 扩展商店）'
        : `读取失败：${raw}`;
      sendResponse({ ok: false, error: friendly });
    });
  return true; // 异步响应
});