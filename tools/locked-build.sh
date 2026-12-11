#!/bin/sh
# Cocos 构建串行锁（迁移方案 P1「构建一律串行」）：同一台机器上几个工程 / 几个 worktree 同时开 Cocos 构建会互相抢导入，
# 这里用 $W/.locks/cocos-build 目录锁排队（锁里记 pid，持锁进程没了就清掉）。
#   sh tools/locked-build.sh            # 日志 .cache/build.log，最后打印 PASS / EXIT
# 必须带 COCOS_REAL_ROOT（Agent 后台环境经 open 跑 Cocos，见 tools/build.mjs），这里自动设成本工程的真实路径。
cd "$(dirname "$0")/.." || exit 1
ROOT="$(pwd -P)"
W="$(cd "$ROOT/../.." && pwd -P)"
LOCK="$W/.locks/cocos-build"
mkdir -p "$W/.locks" .cache
until mkdir "$LOCK" 2>/dev/null; do
  pid=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then rm -rf "$LOCK"; fi
  sleep 15
done
echo $$ > "$LOCK/pid"
COCOS_REAL_ROOT="$ROOT" node tools/build.mjs > .cache/build.log 2>&1
rc=$?
echo "EXIT=$rc" >> .cache/build.log
rm -rf "$LOCK"
grep -E "^PASS|EXIT=|\[build\]|Error|error" .cache/build.log | tail -8
exit $rc
