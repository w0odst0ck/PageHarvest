# PageHarvest

> 把 1688 / 震坤行 / 京东的商品页变成 Excel。
>
> 数据全程在你的机器上处理，不上传任何服务器。

---

## 怎么用

三种方式，按方便程度选。

### 一、浏览器扩展（推荐）

在商品页或搜索页点一下图标，直接看结果、导出 Excel。

安装（需要自己构建，约 1 分钟）：

```bash
git clone https://github.com/w0odst0ck/PageHarvest.git
cd PageHarvest
npm install
npm run build:ext
```

然后打开 `chrome://extensions` → 开启「开发者模式」→
「加载已解压的扩展程序」→ 选 `apps/extension/dist`。

支持 `s.1688.com`、`www.zkh.com`、`item.jd.com` 等商品页面。

### 二、网页版（免安装）

👉 **[w0odst0ck.github.io/PageHarvest](https://w0odst0ck.github.io/PageHarvest/)**

把页面保存成 HTML、打包成 ZIP，拖进去解析。

**适合**：不想装扩展，或者要批量处理已经存下来的页面。

### 三、桌面版

从 [Releases](https://github.com/w0odst0ck/PageHarvest/releases) 下载 `PageHarvest.exe`，双击运行，浏览器打开 `http://localhost:8080`。

---

## 支持什么

| 平台 | 搜索页 | 详情页 |
|---|:---:|:---:|
| 1688 | ✅ | ✅ |
| 震坤行 | ✅ | ✅ |
| 京东 | — | ✅ |

**搜索页**输出：标题、价格、品牌、型号、店铺、销量、图片
**详情页**输出：标题、品牌、型号、货号、价格区间、属性表、SKU、主图

导出格式：Excel / CSV / JSON

---

## 拿到什么数据

**搜索页**（一页 60 条左右）：

| 字段 | 说明 |
|---|---|
| 标题 | 商品全名 |
| 价格 | 数字，便于排序 |
| 品牌 | 从标题或属性里提取 |
| 型号 | 规格型号 |
| 店铺 | 供应商名称 |
| 销量 | 原始文案（如「回头率47%」） |

**详情页**：

| 字段 | 说明 |
|---|---|
| 标题 / 品牌 / 型号 / 货号 | 基础信息 |
| 价格区间 | 最低价 ~ 最高价 |
| 属性表 | 完整规格参数 |
| SKU | 规格与对应价格 |
| 主图 | 原图地址 |

---

## 什么时候会失败

| 现象 | 原因 | 怎么办 |
|---|---|---|
| 显示「不是支持的平台」 | 当前页面不在支持列表 | 换商品页或搜索页 |
| 解析出 0 条 | 平台改版，页面结构变了 | 提 issue |
| 部分字段为空 | 该商品本身没这个信息 | 正常情况 |
| 扩展图标点了没反应 | 页面还没加载完 | 等页面加载完再点 |
| 网页版白屏 | CDN 被墙 | 用扩展，或本地起服务 |

---

## 权限与隐私

扩展只申请三个权限：

| 权限 | 用途 |
|---|---|
| `activeTab` | 读取你当前所在的页面 |
| `scripting` | 在页面里执行解析脚本 |
| `downloads` | 保存导出的 Excel |

**不联网。** 不申请任何远程地址的访问权限，解析全在你本地完成。
没有账号，不上传数据，不收集统计。

网页版同理：文件在你的浏览器里处理，刷新即清空。

---

## 已知限制

- **1688 搜索页只解析首屏**。滚动加载的后续内容不在结果里。
- **京东搜索页不支持**，只支持详情页。
- **平台改版会导致解析失效**。这是所有同类工具的常态维护成本，失效时表现为「解析出 0 条」。

---

## 从源码构建

```bash
git clone https://github.com/w0odst0ck/PageHarvest.git
cd PageHarvest

# 扩展
npm install
npm run build:ext     # 产物在 apps/extension/dist/

# 桌面版
pip install flask openpyxl beautifulsoup4 pyinstaller
pyinstaller build.spec

# 测试
npm test
python -m pytest tests/ -q
```

**项目结构**

```
shared/           解析器唯一真源（三端共用）
apps/extension/   浏览器扩展
apps/web/         静态网页版
src/              Python 应用（CLI / Flask）
tools/            构建与同步脚本
```

---

## 致谢

- 1688 详情页图片提取参考 [jiyun/1688](https://github.com/jiyun/1688)
- 整页保存推荐 [SingleFile](https://github.com/gildas-lormeau/SingleFile)

## License

MIT