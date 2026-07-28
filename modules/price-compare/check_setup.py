#!/usr/bin/env python3
"""
快速验证：检查项目依赖和目录结构（ZKH-only）
"""
import os
import sys

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

print("=" * 50)
print("price-compare 基建验证 (ZKH-only)")
print("=" * 50)

# 1. 目录结构
expected = [
    'input', 'output', 'core', 'cookies',
    'platforms/zkh',
]
for d in expected:
    path = os.path.join(PROJECT_ROOT, d)
    status = 'OK' if os.path.isdir(path) else 'MISSING'
    print(f"  [{status}] {d}")

# 2. 核心文件
files = [
    'main.py', 'config.py', 'README.md', 'requirements.txt',
    'core/loader.py', 'core/exporter.py', 'core/logger.py', 'core/utils.py', 'core/browser.py',
    'platforms/zkh/__init__.py', 'platforms/zkh/config.py',
    'platforms/zkh/crawler.py', 'platforms/zkh/parser.py', 'platforms/zkh/matcher.py',
]
for f in files:
    path = os.path.join(PROJECT_ROOT, f)
    status = 'OK' if os.path.isfile(path) else 'MISSING'
    print(f"  [{status}] {f}")

# 3. 输入文件
input_path = os.path.join(PROJECT_ROOT, 'input', '整单7月份询价单.xls')
if os.path.exists(input_path):
    from core.loader import load
    products = load(input_path)
    print(f"\n  [INPUT] 整单7月份询价单.xls → {len(products)} 条商品")
else:
    print(f"\n  [INPUT] 文件缺失: {input_path}")

    # 尝试 全部商品.xlsx
    alt_path = os.path.join(PROJECT_ROOT, 'input', '全部商品.xlsx')
    if os.path.exists(alt_path):
        from core.loader import load
        products = load(alt_path)
        print(f"  [INPUT] 全部商品.xlsx → {len(products)} 条商品")

# 4. Python 依赖
try:
    import requests
    import bs4
    import lxml
    import pandas
    import openpyxl
    import xlrd
    print(f"\n  [DEPS] 所有依赖已安装 ✓")
except ImportError as e:
    print(f"\n  [DEPS] 缺少依赖: {e}")

print(f"\n{'=' * 50}")
if any('MISSING' in l for l in open(os.path.join(PROJECT_ROOT, __file__)).read().split('\n') if '[MISSING]' in l):
    sys.exit(1)
print("基建验证完成")
print(f"{'=' * 50}")
