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

function render(result) {
  if (!result?.ok) {
    setState(result?.error || '解析失败', true);
    el.wrap.hidden = true;
    el.export.disabled = true;
    el.reload.disabled = false;
    el.meta.textContent = result?.platform ? PLATFORM_CN[result.platform] || result.platform : '';
    return;
  }

  const { platform, pageType, data } = result;
  const columns = pageType === 'search' ? SEARCH_COLUMNS : DETAIL_COLUMNS;

  // 详情页补一个属性数，方便判断这份数据解析得全不全
  const rows = data.map((item) =>
    pageType === 'detail'
      ? { ...item, _attrCount: Object.keys(item.attributes || {}).length }
      : item,
  );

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
function exportXlsx() {
  if (!current) return;

  const { platform, pageType, rows } = current;
  const sheetRows = rows.map((row) => {
    const flat = {};
    for (const [k, v] of Object.entries(row)) {
      if (v === undefined || v === null) {
        flat[k] = '';
      } else if (Array.isArray(v)) {
        // 图片地址这类数组按行拆开，丢掉会静默少列
        flat[k] = v.join('\n');
      } else if (typeof v === 'object') {
        // 属性表转成「键: 值」多行，Excel 里也能看清
        flat[k] = Object.entries(v)
          .map(([kk, vv]) => `${kk}: ${vv}`)
          .join('\n');
      } else if (typeof v === 'string' && /^[=+\-@]/.test(v)) {
        // Excel 会把 = + - @ 开头的单元格当公式执行。商品标题来自任意页面，
        // 加个前缀让它按文本处理，避免打开表格就触发表单注入。
        flat[k] = `'${v}`;
      } else {
        flat[k] = v;
      }
    }
    return flat;
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  const name = pageType === 'search' ? '搜索结果' : '详情';
  XLSX.utils.book_append_sheet(wb, ws, name);

  const ts = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '');
  const filename = `pageharvest-${platform}-${pageType}-${ts}.xlsx`;
  XLSX.writeFile(wb, filename);
}

el.export.addEventListener('click', exportXlsx);
el.reload.addEventListener('click', run);

run();