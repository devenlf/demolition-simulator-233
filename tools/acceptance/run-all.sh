#!/bin/sh
# 一次跑完全部浏览器验收（构建产物 build/web-mobile，无头 Chrome）：激励视频（支持 / 不支持）、存档、出错兜底、统计与外网请求、
# 蒙层与按钮（844×390 / 568×320 / 1024×768）、性能。每项日志在 .cache/acceptance/logs/<名字>.log，最后打印每项退出码。
#   sh tools/acceptance/run-all.sh          # 先 sh tools/locked-build.sh 构建
# 要跑十几分钟：Agent 环境里放后台跑、看日志。
cd "$(dirname "$0")/../.." || exit 1
mkdir -p .cache/acceptance/logs
R=tools/browser/run.mjs
S=tools/browser/scenarios
fail=0
run() {
  name=$1; shift
  node "$@" > ".cache/acceptance/logs/$name.log" 2>&1
  rc=$?
  [ $rc -ne 0 ] && fail=1
  echo "$name rc=$rc"
  grep -E "^通过：|^== |^启动|^\[|帧率|SCENARIO FAILED|AssertionError" ".cache/acceptance/logs/$name.log" | head -30 | sed 's/^/    /'
}
run ads          $R $S/ads.mjs --gpu
run ads-none     $R $S/ads.mjs --gpu --ad none --out .cache/browser/ads-none
run persist      $R $S/persist.mjs --gpu
run fatal        $R $S/fatal.mjs --gpu
run analytics    $R $S/analytics.mjs --gpu
for sz in 844x390 568x320 1024x768; do
  run masks-$sz  $R tools/acceptance/masks.mjs --gpu --size ${sz}@2 --out .cache/acceptance/masks-$sz
done
run perf         $R $S/perf.mjs --gpu --size 844x390@3 --out .cache/acceptance/perf
exit $fail
