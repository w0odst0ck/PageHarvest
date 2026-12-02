/**
 * 扩展后台：注入解析器、接收面板请求
 *
 * 解析必须在页面上下文里做 —— service worker 没有 DOMParser，
 * 而 phcore 的解析器依赖它。
 */

const INJECT_FILES = [
  'phcore/dispatch-core.js',
  'phcore/parsers/zkh/index.js',
  'phcore/parsers/alibaba/index.js',
  'phcore/parsers/jingdong/index.js',
  'injected/parser.js',
];

/** 对指定标签页跑一次解析 */
async function parseTab(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    files: INJECT_FILES,
  });

  // executeScript 返回每个 frame 的结果；只注入主 frame，取最后一个
  const last = results[results.length - 1];
  return last?.result || { ok: false, error: '注入未返回结果' };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'ph:parse') {
    parseTab(message.tabId)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true; // 异步响应
  }
  return false;
});