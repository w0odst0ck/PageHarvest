/**
 * 解析器共享工具
 *
 * 三个平台的解析器各自内部都定义了一份 parseHtml，逻辑完全相同。
 * 这里是唯一实现，新解析器直接引用，不要再复制一份。
 */

'use strict';

/**
 * HTML 字符串 → Document
 * @param {string} html
 * @returns {Document}
 */
function parseHtml(html) {
  const parser = new DOMParser();
  return parser.parseFromString(html, 'text/html');
}

/**
 * 取元素文本，压缩空白
 * @param {Element|null|undefined} el
 * @returns {string}
 */
function text(el) {
  if (!el) return '';
  return (el.textContent || '').replace(/\s+/g, ' ').trim();
}

/**
 * 取元素属性
 * @param {Element|null|undefined} el
 * @param {string} name
 * @returns {string}
 */
function attr(el, name) {
  if (!el) return '';
  return (el.getAttribute(name) || '').trim();
}

module.exports = { parseHtml, text, attr };