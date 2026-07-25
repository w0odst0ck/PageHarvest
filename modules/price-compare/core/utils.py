"""核心工具：UA池、延时、限速"""

import time
import random
import json
import os
import re

USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edge/126.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0",
]


class RequestTracker:
    def __init__(self):
        self.count = 0
        self.minute_bucket = time.time()
        self.minute_count = 0

    def is_warmup(self) -> bool:
        return self.count < 10

    def should_long_pause(self) -> bool:
        return self.count > 0 and self.count % 10 == 0

    def record(self):
        self.count += 1
        now = time.time()
        if now - self.minute_bucket >= 60:
            self.minute_bucket = now
            self.minute_count = 0
        self.minute_count += 1


_tracker = RequestTracker()


def random_ua() -> str:
    return random.choice(USER_AGENTS)


def random_referrer(platform: str) -> str:
    refs = {
        '震坤行': [
            'https://www.zkh.com/',
            'https://www.zkh.com/category/',
        ],
    }
    pool = refs.get(platform, ['https://www.google.com/'])
    return random.choice(pool)


def adaptive_delay(warmup_delay=(5, 8), normal_delay=(3, 5),
                   long_pause_every=10, long_pause=(10, 15)):
    if _tracker.is_warmup():
        lo, hi = warmup_delay
    elif _tracker.should_long_pause():
        lo, hi = long_pause
    else:
        lo, hi = normal_delay
    _tracker.record()
    time.sleep(random.uniform(lo, hi))


def check_blocked(html: str, keywords: list[str]) -> str | None:
    if not html:
        return '空响应'
    text = html.lower()
    for kw in keywords:
        if kw.lower() in text:
            return kw
    return None


def exponential_retry(func, retry_delays: list[int], *args, **kwargs):
    last_exc = None
    for attempt, delay in enumerate(retry_delays + [0]):
        try:
            result = func(*args, **kwargs)
            return True, result, None
        except Exception as e:
            last_exc = e
            if attempt < len(retry_delays):
                time.sleep(delay)
    return False, None, last_exc


def shuffle_products(products: list[dict]) -> list[dict]:
    shuffled = products.copy()
    random.shuffle(shuffled)
    return shuffled


def ensure_dir(path: str):
    os.makedirs(path, exist_ok=True)


def save_json(data, path: str):
    ensure_dir(os.path.dirname(path))
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
