# price-compare — ZKH 比价工具

从河姆渡询价单出发，自动搜索**震坤行**同款商品价格，输出结构化比价表。

## 快速开始

```bash
pip install -r requirements.txt
playwright install chromium

# 确保 cookies/ 下有 ZKH 登录态（首次跑需要一次登录）
# 编辑 input/ 下的询价单 → 运行
python main.py
```

## 项目结构

```
├── main.py                 # 入口调度器
├── config.py               # 全局配置
├── platforms/
│   └── zkh/                # 震坤行平台适配
│       ├── crawler.py      # Playwright 采集
│       ├── parser.py       # SSR HTML → 结构化商品数据
│       ├── matcher.py      # T1~T4 分层匹配
│       └── config.py       # ZKH 平台配置
├── core/
│   ├── browser.py          # 浏览器管理器（单例）
│   ├── loader.py           # 河姆渡 xls/xlsx 加载器
│   ├── exporter.py         # 比价表 xlsx 输出
│   ├── logger.py           # 日志
│   ├── probe.py            # 探测工具（调试用）
│   └── utils.py            # UA 池、延时、工具函数
├── input/                  # 询价单 Excel（河姆渡导出格式）
├── cookies/                # Playwright 持久化状态
├── output/                 # 结果输出
└── requirements.txt
```

## 匹配策略

| 层级 | 条件 | 置信度 |
|------|------|--------|
| T1 | SKU 精确匹配 | ⭐高 |
| T2 | 品牌 + 型号全匹配 | ⭐高 |
| T3 | 品牌匹配 + 型号部分匹配 | ⭐中 |
| T4 | 标题模糊匹配 | ⭐低 |

## 优化

- **关键词去重** — 相同品牌+型号只搜索一次，结果批量映射
- **浏览器复用** — 一次会话完成所有搜索，减少启停开销
