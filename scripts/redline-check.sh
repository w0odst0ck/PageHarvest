#!/bin/sh
# 红线校验：用 git 判定，不用 md5 基线（历史基线口径不可靠）
cd "$(dirname "$0")/.." 2>/dev/null || cd /home/zzz/workspace/projects/PageHarvest-extension
DIRS="src/core src/platforms src/selection src/gap src/pipeline"
fail=0
[ -n "$(git status --porcelain $DIRS)" ] && { echo "✖ 红线区工作区有未提交改动"; fail=1; }
[ -n "$(git log --oneline main..HEAD -- $DIRS)" ] && { echo "✖ 本分支改过红线区"; fail=1; }
[ -n "$(git diff main..HEAD -- $DIRS)" ] && { echo "✖ 红线区与 main 不一致"; fail=1; }
[ $fail -eq 0 ] && echo "✅ 红线区完整（git 三重校验：工作区 / 分支历史 / 对 main）"
exit $fail
