#!/bin/sh
# 红线区校验
#
# 为什么不用 md5 基线：早期记过一个 0e2ae027 的哈希，事后多种口径都复现不出来。
# 哈希依赖具体命令（find 还是 git ls-files、要不要含路径、排序方式），
# 换台机器或换个写法就误报。git 本身就有权威答案，不必自建基线。
#
# 三重校验：
#   1. 工作区干净 —— 没有未提交的改动
#   2. 本分支没改过 —— 分支历史里不涉及红线目录
#   3. 与基线分支一致 —— 逐文件对比
#
# 任何一项无法确认都算失败，不允许「静默通过」。

set -eu

REDLINE="src/core src/platforms src/selection src/gap src/pipeline"

# 回到仓库根目录；用 git 自己判断，不猜路径
ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "✖ 当前目录不在 git 仓库内，无法校验红线" >&2
  exit 1
}
cd "$ROOT"

# 红线目录必须真实存在，否则路径拼错会静默通过
missing=""
for d in $REDLINE; do
  [ -e "$d" ] || missing="$missing $d"
done
if [ -n "$missing" ]; then
  echo "✖ 红线目录不存在：$missing" >&2
  echo "  目录被改名或删除时，校验不能当作通过" >&2
  exit 1
fi

# 基线分支：优先 origin/main，其次本地 main
BASE=""
for ref in origin/main main; do
  if git rev-parse --verify --quiet "$ref" >/dev/null 2>&1; then
    BASE="$ref"
    break
  fi
done
if [ -z "$BASE" ]; then
  echo "✖ 找不到基线分支（origin/main 和 main 都不存在）" >&2
  exit 1
fi

fail=0

dirty=$(git status --porcelain -- $REDLINE)
if [ -n "$dirty" ]; then
  echo "✖ 红线区有未提交改动：" >&2
  echo "$dirty" >&2
  fail=1
fi

if ! changed=$(git log --oneline "$BASE"..HEAD -- $REDLINE); then
  echo "✖ 无法读取分支历史（基线 $BASE）" >&2
  fail=1
elif [ -n "$changed" ]; then
  echo "✖ 本分支改过红线区：" >&2
  echo "$changed" >&2
  fail=1
fi

if ! diffout=$(git diff "$BASE"..HEAD -- $REDLINE); then
  echo "✖ 无法与 $BASE 比对" >&2
  fail=1
elif [ -n "$diffout" ]; then
  echo "✖ 红线区与 $BASE 不一致：" >&2
  echo "$diffout" | head -20 >&2
  fail=1
fi

if [ "$fail" -eq 0 ]; then
  echo "✅ 红线区完整（工作区 / 分支历史 / 对 $BASE 逐文件比对）"
fi
exit "$fail"