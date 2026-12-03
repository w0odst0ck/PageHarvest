# PageHarvest — 选品分析工具

> 上传平台搜索页/详情页 ZIP → 自动识别 → 输出结构化报告
>
> 三平台（1688 / 震坤行 / 京东）支持。
> 离线分析 = 产品，在线采集 = 开源。

---

## 快速开始

### 在线使用（免费，无需安装，数据本地化）

👉 **[pageharvest.github.io/app.html](https://w0odst0ck.github.io/PageHarvest/app.html)**

拖拽上传 ZIP，浏览器自动解析商品数据，直接下载报告。
**数据全程在你的浏览器中处理，不会上传到任何服务器。**
不需要注册账号，不需要安装任何软件。

### 下载 exe

从 [Releases](https://github.com/w0odst0ck/PageHarvest/releases) 下载 `PageHarvest.exe`

双击运行，浏览器打开 `http://localhost:8080`

### CLI 运行

```bash
# 离线解析 ZIP
python -m cli.offline input.zip --out ./results/

# 在线采集（自部署）
python -m cli.online --keyword 螺丝刀 --pages 3
```

<img src="web/static/img/1.jpeg" width="700" alt="首页">

### 使用流程

#### 搜索页选品

1. 浏览器安装 [油猴脚本](#-油猴脚本)，在搜索页采集 HTML 数据
2. 把下载的 HTML（或采购助手 XLSX）打包成 ZIP
3. 上传到 PageHarvest → 自动输出选品推荐清单（CSV / TXT / Excel）

<img src="web/static/img/2.jpeg" width="700" alt="搜索页选品">

#### 详情页解析

1. 浏览器打开商品详情页 → 使用 [SingleFile](https://github.com/gildas-lormeau/SingleFile) 保存完整页面（推荐，可保留图片 CDN 原始链接），或 Ctrl+S 保存
2. 多个页面打包成 ZIP
3. 上传到 PageHarvest → 自动解析品牌/价格/SKU/属性/主图

> 1688 详情解析集成自 [jiyun/1688](https://github.com/jiyun/1688) 开源库（`data-sf-original-src` 提取图片 CDN 直链）。

<img src="web/static/img/3.jpeg" width="700" alt="详情页解析">

---

## 油猴脚本

数据采集的第一步依赖浏览器脚本，已发布到 Greasy Fork：

| 脚本 | 安装 | 用途 |
|------|------|------|
| **1688 自动翻页+保存 v1.4** | [安装](https://greasyfork.org/zh-CN/scripts/586397) | 1688 搜索页自动翻页、保存 HTML |
| **震坤行 HTML 下载器 v9.2** | [安装](https://greasyfork.org/zh-CN/scripts/586396) | 震坤行搜索页自动翻页、保存 HTML（SPA 适配 + 手动救援） |

> **京东用户**：由于反爬机制极严，无法通过油猴自动采集。请使用浏览器手动搜索 → 逐页 Ctrl+S 保存 → 打包上传。详情页解析仍支持。

**1688 用户推荐**：安装 [1688采购助手](https://www.1688.com/) 浏览器插件 → 搜索页自动提取数据 → 导出 XLSX → 上传 PageHarvest（数据比 HTML 更完整）。

---

## 输出格式

| 格式 | 内容 |
|------|------|
| **CSV** | 结构化数据，Excel/WPS 可直接打开 |
| **TXT** | 可读报告摘要 |
| **Excel** | 完整解析数据（详情页模式下所有字段展开） |
| **JSON** | 含原始解析数据的完整导出 |

---

## 平台支持

| 平台 | 搜索页选品 | 详情页解析 | 数据获取方式 |
|------|-----------|-----------|------------|
| **1688** | ✅ | ✅ | 油猴脚本 / 采购助手 XLSX |
| **震坤行** | ✅ | ✅ | 油猴脚本 |
| **京东** | ❌ | ✅ | 手动保存 HTML |

---

## 从源码构建

```bash
pip install flask openpyxl beautifulsoup4 pyinstaller
pyinstaller build.spec
# 产物: dist/PageHarvest.exe
```

---

## 项目结构

```
shared/               # 共享数据资产 —— 解析器的唯一真源
├── parsers/          # 1688 / 震坤行 / 京东（+ shared/dom）
├── dispatch-core.js  # 平台识别与路由（Node 与浏览器共用）
├── mapping.js        # 字段归一
├── server.js         # 常驻进程，供 Python 调用
└── cli.js            # 命令行入口

apps/
├── extension/        # Chrome 扩展
│   ├── public/       # manifest / popup / background
│   ├── src/          # 页内注入脚本
│   └── dist/         # 构建产物（npm run build:ext）
├── web/              # 静态网页版（GitHub Pages 发布目录）
└── (cli 见 src/cli/)

src/                  # Python 业务层
├── cli/              # 离线 / 在线 CLI 入口
├── web/              # Flask Web 应用
├── api/              # API 层
│   ├── parser_entry.py   # 解析入口：JS / 原生切换开关
│   └── jsbridge/         # Python ↔ Node 桥接
├── core/             # 统一数据模型（红线）
├── platforms/        # Python 解析器（红线，兼容保留）
├── selection/        # 选品分析算法（红线）
├── gap/              # 商品缺口分析（红线）
└── pipeline/         # 命令行管道（红线）

tools/                # 构建与同步脚本
tests/                # JS + Python 测试
```

**解析器只有一份。** 扩展直接注入 `shared/`，网页版由
`tools/sync-site-parsers.js` 单向同步，Python 经 `jsbridge` 调 Node。
改解析规则只需改 `shared/parsers/`。

---

## 技术栈

- **后端**：Python + Flask
- **前端**：原生 HTML / CSS / JS（无框架依赖）
- **解析**：BeautifulSoup + 正则
- **输出**：CSV / TXT / Excel (openpyxl)
- **分发**：PyInstaller 单文件 exe

---

## License

MIT
