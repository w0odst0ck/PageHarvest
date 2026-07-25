"""ZKH 搜索 API 探测"""
import sys, time, json
sys.path.insert(0, '.')
from core.browser import BrowserManager
from platforms.zkh.crawler import _remove_waf

with BrowserManager(headless=True) as bm:
    page = bm.new_page("zkh")
    page.goto("https://www.zkh.com/", wait_until="domcontentloaded", timeout=20000)
    time.sleep(2)
    _remove_waf(page)

    # 用同步 XHR 调搜索建议
    result = page.evaluate("""() => {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', '/servezkhApi/search/suggestResult?keyword=敏华&count=10', false);
        xhr.send();
        if (xhr.status === 200) {
            return JSON.parse(xhr.responseText);
        }
        return {error: xhr.status, text: xhr.responseText.slice(0, 200)};
    }""")

    print("=== suggestResult ===")
    print(json.dumps(result, ensure_ascii=False, indent=2)[:3000])

    # 尝试搜索 API（猜测路径）
    for path in [
        "/servezkhApi/product/search?keyword=敏华",
        "/servezkhApi/search/product?keyword=敏华",
        "/servezkhApi/search/searchProduct?keyword=敏华",
        "/servezkhApi/product/query?keyword=敏华",
        "/servezkhApi/search/query2?keyword=敏华",
    ]:
        r = page.evaluate(f"""(p) => {{
            var xhr = new XMLHttpRequest();
            xhr.open('GET', p, false);
            xhr.send();
            if (xhr.status === 200 && xhr.responseText.length > 50) {{
                try {{
                    var d = JSON.parse(xhr.responseText);
                    var preview = JSON.stringify(d).slice(0, 200);
                    return {{path: p, status: xhr.status, size: xhr.responseText.length, preview: preview}};
                }} catch(e) {{
                    return {{path: p, status: xhr.status, size: xhr.responseText.length, preview: xhr.responseText.slice(0, 100)}};
                }}
            }}
            return {{path: p, status: xhr.status, size: xhr.responseText.length}};
        }}""", path)
        if r.get("size", 0) > 100:
            print(f"\n✅ {r['path']}")
            print(f"   状态: {r['status']}, 大小: {r.get('size')}B")
            print(f"   预览: {r.get('preview', '')[:200]}")
        else:
            print(f"❌ {r['path']} -> {r.get('status')} ({r.get('size')}B)")

    page.close()
