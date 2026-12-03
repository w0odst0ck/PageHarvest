/**
 * 导出
 *
 * 搜索页：一张 Excel。
 * 详情页：一个 zip，里面是图片 + 两张 Excel 表（商品信息、SKU 价格）。
 *
 * 详情页的 SKU 可能有几十上百行，塞进 popup 面板会很臃肿，
 * 所以只在 Excel 里展开，界面上只显示摘要。
 */

/** 把值拍平成 Excel 单元格 */
function flattenValue(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.join('\n');
  if (typeof v === 'object') {
    return Object.entries(v).map(([k, vv]) => `${k}: ${vv}`).join('\n');
  }
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) {
    // Excel 会把 = + - @ 开头的内容当公式。商品标题来自任意页面，
    // 加个前缀按文本处理，避免打开表格就触发表单注入。
    return `'${v}`;
  }
  return v;
}

function flattenRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) out[k] = flattenValue(v);
  return out;
}

/** 商品信息表 */
function buildInfoSheet(detail) {
  const row = {
    平台: detail.platform || '',
    商品ID: detail.product_id || '',
    标题: detail.title || '',
    品牌: detail.brand || '',
    型号: detail.spec || '',
    货号: detail.product_code || '',
    最低价: detail.price_min ?? '',
    最高价: detail.price_max ?? '',
    起批量: detail.min_order || 1,
    发货地: detail.ship_from || '',
    销量: detail.sales_count || '',
    主图数: (detail.main_images || []).length,
    详情图数: (detail.detail_images || []).length,
    属性数: Object.keys(detail.attributes || {}).length,
    SKU数: (detail.sku_matrix || []).length,
    商品链接: detail.product_url || '',
  };
  return XLSX.utils.json_to_sheet([flattenRow(row)]);
}

/** SKU 价格表：一行一个规格 */
function buildSkuSheet(detail) {
  const variants = detail.sku_matrix || [];
  if (!variants.length) {
    return XLSX.utils.aoa_to_sheet([['规格', '价格'], ['（该商品无 SKU 数据）', '']]);
  }
  const rows = variants.map((v, i) => ({
    序号: i + 1,
    规格: v.spec || v.name || '',
    规格类型: v.spec_type || '',
    价格: v.price || '',
  }));
  return XLSX.utils.json_to_sheet(rows);
}

/** 属性表 */
function buildAttrSheet(detail) {
  const attrs = detail.attributes || {};
  const rows = Object.entries(attrs).map(([k, v]) => ({ 属性: k, 值: v }));
  if (!rows.length) return XLSX.utils.aoa_to_sheet([['属性', '值'], ['（无）', '']]);
  return XLSX.utils.json_to_sheet(rows);
}

function timestamp() {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '');
}

/** 从 URL 猜扩展名 */
function extOf(url) {
  const m = url.split('?')[0].match(/\.(jpe?g|png|webp|gif|avif)$/i);
  return m ? m[1].toLowerCase() : 'jpg';
}

/** 下载二进制并放进 zip */
async function addImagesToZip(zip, folder, urls) {
  let ok = 0;
  let fail = 0;

  for (let i = 0; i < urls.length; i += 1) {
    const url = urls[i];
    if (!url || url.startsWith('data:')) continue;

    const name = `${folder}/${String(i + 1).padStart(2, '0')}.${extOf(url)}`;
    try {
      // 图片来自页面自己的 CDN，页面已经带着凭据，直接取即可
      const resp = await fetch(url, { credentials: 'omit' });
      if (!resp.ok) throw new Error(String(resp.status));
      const buf = await resp.arrayBuffer();
      zip.file(name, buf);
      ok += 1;
    } catch {
      // 单张失败不影响其余；把地址记下来，用户能自己点开
      zip.file(`${folder}/_失败清单.txt`, '', { createFolders: true });
      fail += 1;
    }
  }
  return { ok, fail };
}

/** 搜索页：单张 Excel */
function exportSearch(rows, platform) {
  const ws = XLSX.utils.json_to_sheet(rows.map(flattenRow));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '搜索结果');
  XLSX.writeFile(wb, `pageharvest-${platform}-search-${timestamp()}.xlsx`);
}

/** 详情页：zip（图片 + Excel） */
async function exportDetail(detail, platform) {
  const zip = new JSZip();

  // Excel：商品信息 / SKU 价格 / 属性，各一张表
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildInfoSheet(detail), '商品信息');
  XLSX.utils.book_append_sheet(wb, buildSkuSheet(detail), 'SKU价格');
  XLSX.utils.book_append_sheet(wb, buildAttrSheet(detail), '属性');
  const xlsxBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  zip.file('商品数据.xlsx', xlsxBuf);

  // 图片
  const main = detail.main_images || [];
  const extra = detail.detail_images || [];

  const a = await addImagesToZip(zip, '主图', main);
  const b = await addImagesToZip(zip, '详情图', extra);

  // 图片抓取结果
  const lines = [
    `主图: ${a.ok} 张成功 / ${a.fail} 张失败`,
    `详情图: ${b.ok} 张成功 / ${b.fail} 张失败`,
    '',
    '原始地址：',
    ...main.map((u, i) => `主图${i + 1}: ${u}`),
    ...extra.map((u, i) => `详情图${i + 1}: ${u}`),
  ];
  zip.file('图片地址.txt', lines.join('\n'));

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a2 = document.createElement('a');
  a2.href = url;
  a2.download = `pageharvest-${platform}-detail-${timestamp()}.zip`;
  document.body.appendChild(a2);
  a2.click();
  document.body.removeChild(a2);
  setTimeout(() => URL.revokeObjectURL(url), 60000);

  return { images: a.ok + b.ok, failed: a.fail + b.fail };
}

window.PHExport = { exportSearch, exportDetail };