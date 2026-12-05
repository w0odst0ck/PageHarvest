/**
 * 扩展面板：读当前页面 → 展示 → 导出
 */

const el = {
  state: document.getElementById('state'),
  wrap: document.getElementById('tableWrap'),
  head: document.getElementById('head'),
  body: document.getElementById('body'),
  meta: document.getElementById('meta'),
  export: document.getElementById('export'),
  reload: document.getElementById('reload'),
  hint: document.getElementById('hint'),
};

let current = null; // { platform, pageType, data }

const PLATFORM_CN = { zkh: '震坤行', alibaba: '1688', jingdong: '京东' };

/** 取值的候选键 —— 三个平台字段名不完全一致，按顺序取第一个有的 */
const SEARCH_COLUMNS = [
  { label: '标题', keys: ['title'], wide: true },
  { label: '价格', keys: ['price', 'price_min'], align: 'num' },
  { label: '单位', keys: ['unit'] },
  { label: '品牌', keys: ['brand'] },
  { label: '型号', keys: ['model', 'spec'] },
  { label: '店铺', keys: ['shop_name', 'shop'] },
  { label: '销量', keys: ['sales_text', 'sales'] },
];

const DETAIL_COLUMNS = [
  { label: '标题', keys: ['title'], wide: true },
  { label: '品牌', keys: ['brand'] },
  { label: '型号', keys: ['spec', 'model'] },
  { label: '货号', keys: ['product_code', 'sku_code'] },
  { label: '价格', keys: ['price', 'price_min'], align: 'num' },
  { label: '属性数', keys: ['_attrCount'], align: 'num' },
];

function pick(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return '';
}

function setState(text, isError) {
  el.state.textContent = text;
  el.state.classList.toggle('err', Boolean(isError));
  el.state.hidden = false;
}

/** 详情页摘要卡片 */
function renderDetail(detail, platform) {
  const mainImgs = detail.main_images || [];
  const detailImgs = detail.detail_images || [];
  const skus = detail.sku_matrix || [];
  const attrs = detail.attributes || {};

  const priced = skus.filter((v) => v.price > 0);
  const priceRange = priced.length
    ? `¥${Math.min(...priced.map((v) => v.price))} ~ ¥${Math.max(...priced.map((v) => v.price))}`
    : detail.price_min
      ? `¥${detail.price_min}${detail.price_max && detail.price_max !== detail.price_min ? ` ~ ¥${detail.price_max}` : ''}`
      : '—';

  const rows = [
    ['标题', detail.title || '—', true],
    ['品牌', detail.brand || '—'],
    ['型号', detail.spec || '—'],
    ['货号', detail.product_code || '—'],
    ['价格', priceRange],
    ['SKU', skus.length ? `${skus.length} 个规格，${priced.length} 个有价格` : '无'],
    ['属性', `${Object.keys(attrs).length} 项`],
    ['图片', `主图 ${mainImgs.length} 张 · 详情图 ${detailImgs.length} 张`],
  ];

  el.head.innerHTML = '';
  el.body.innerHTML = '';

  for (const [label, value, wide] of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('td');
    th.textContent = label;
    th.style.color = 'var(--dim)';
    th.style.whiteSpace = 'nowrap';
    th.style.width = '72px';
    const td = document.createElement('td');
    td.textContent = value;
    if (value === '—') td.classList.add('empty');
    if (wide) td.style.wordBreak = 'break-all';
    tr.appendChild(th);
    tr.appendChild(td);
    el.body.appendChild(tr);
  }
}

function render(result) {
  if (!result?.ok) {
    setState(result?.error || '解析失败', true);
    el.wrap.hidden = true;
    el.export.disabled = true;
    el.reload.disabled = false;
    el.meta.textContent = result?.platform ? PLATFORM_CN[result.platform] || result.platform : '';

    // 把诊断信息显示出来。看不到真实页面，只能靠这些字段定位：
    // 是哪一步失败、页面实际解析出了什么。
    if (result?.diag) {
      el.hint.textContent = '';
      el.hint.style.whiteSpace = 'pre-wrap';
      el.hint.style.textAlign = 'left';
      el.hint.style.fontSize = '11px';
      el.hint.style.maxHeight = '220px';
      el.hint.style.overflow = 'auto';
      el.hint.textContent = JSON.stringify(result.diag, null, 1);
    }
    return;
  }

  const { platform, pageType, data } = result;

  // 详情页：显示摘要，不铺完整表格。
  // SKU 可能几十上百行，图片几十张，全铺出来面板就没法看了。
  if (pageType === 'detail') {
    renderDetail(data[0], platform);
    current = { platform, pageType, rows: data };
    el.meta.textContent = `${PLATFORM_CN[platform] || platform} · 详情页`;
    el.state.hidden = true;
    el.wrap.hidden = false;
    el.export.disabled = false;
    el.reload.disabled = false;
    el.export.textContent = '下载图包 + Excel';
    el.hint.textContent = '数据未离开浏览器';
    return;
  }

  el.export.textContent = '导出 Excel';
  const columns = SEARCH_COLUMNS;
  const rows = data;

  el.head.innerHTML = '';
  el.body.innerHTML = '';

  const tr = document.createElement('tr');
  for (const col of columns) {
    const th = document.createElement('th');
    th.textContent = col.label;
    tr.appendChild(th);
  }
  el.head.appendChild(tr);

  for (const row of rows) {
    const tr2 = document.createElement('tr');
    for (const col of columns) {
      const td = document.createElement('td');
      const v = pick(row, col.keys);
      td.textContent = v === '' ? '—' : String(v);
      if (col.align) td.className = col.align;
      if (v === '') td.classList.add('empty');
      if (col.wide) td.style.minWidth = '260px';
      tr2.appendChild(td);
    }
    el.body.appendChild(tr2);
  }

  el.meta.textContent = `${PLATFORM_CN[platform] || platform} · ${
    pageType === 'search' ? '搜索页' : '详情页'
  } · ${rows.length} 条`;
  el.hint.textContent = '数据未离开浏览器';

  el.state.hidden = true;
  el.wrap.hidden = false;
  el.export.disabled = rows.length === 0;
  el.reload.disabled = false;

  current = { platform, pageType, rows, columns };
}

async function run() {
  setState('正在读取当前页面…');
  el.export.disabled = true;
  el.reload.disabled = true;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    // tab.id 不需要 tabs 权限（那个权限只管 url / title 这类敏感字段）。
    // 这里判断一下只是为了在没有活动标签时给出可读的提示。
    if (typeof tab?.id !== 'number') {
      return render({ ok: false, error: '没有活动标签页' });
    }

    const result = await chrome.runtime.sendMessage({ type: 'ph:parse', tabId: tab.id });
    render(result);
  } catch (error) {
    render({ ok: false, error: error.message || '读取失败' });
  }
}

/** 导出：重建全部列（面板只展示 6 列，Excel 要完整数据） */
async function exportXlsx() {
  if (!current) return;

  const { platform, pageType, rows } = current;

  el.export.disabled = true;
  const originalText = el.export.textContent;

  try {
    if (pageType === 'search') {
      window.PHExport.exportSearch(rows, platform);
    } else {
      el.export.textContent = '打包中…';
      const result = await window.PHExport.exportDetail(rows[0], platform);
      if (result.failed > 0) {
        el.hint.textContent = `已导出 ${result.images} 张图，${result.failed} 张失败`;
      } else {
        el.hint.textContent = `已导出 ${result.images} 张图 + Excel`;
      }
    }
  } catch (error) {
    el.hint.textContent = `导出失败：${error.message || error}`;
  } finally {
    el.export.disabled = false;
    el.export.textContent = originalText;
  }
}

el.export.addEventListener('click', exportXlsx);
el.reload.addEventListener('click', run);

run();