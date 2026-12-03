# PageHarvest

把 1688 / 震坤行 / 京东的商品页变成 Excel。数据全在本地。

## 安装

三种方式，都在 [Releases](https://github.com/w0odst0ck/PageHarvest/releases/latest) 里。

**浏览器扩展** — 下载 `pageharvest-extension.zip`，解压，
打开 `chrome://extensions` → 开发者模式 → 加载已解压的扩展程序。

**桌面版** — 下载 `PageHarvest.exe`，双击运行。

**在线版** — 直接打开 https://w0odst0ck.github.io/PageHarvest/

## 支持

| 平台 | 搜索页 | 详情页 |
|---|:---:|:---:|
| 1688 | ✅ | ✅ |
| 震坤行 | ✅ | ✅ |
| 京东 | — | ✅ |

导出 Excel / CSV / JSON。

## 隐私

扩展只申请 `activeTab`、`scripting`、`downloads`。
不联网，没有账号，不上传数据。

## 已知限制

- 1688 搜索页只解析首屏，滚动加载的后续内容不在结果里
- 京东不支持搜索页
- 平台改版会导致解析失效，表现为「0 条」

## License

MIT