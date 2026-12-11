#!/bin/sh
# 打 233 发布包并做结构检查（迁移方案 P9，照农场 tools/pack.sh）：
#   233 check → Cocos 构建（走 tools/locked-build.sh 串行锁）→ 兼容复查（tools/compat-check.mjs）→ 包卫生 → bundle-pack → bundle-check
#   sh tools/pack.sh                 # 包在 build/233/game-<时间>.zip，最后打印路径、字节数、MD5
#   SKIP_BUILD=1 sh tools/pack.sh    # 不重新构建，直接打现有的 build/web-mobile
#   PREVIEW=1 sh tools/pack.sh       # 打完起 233 横屏预览（端口 18591），再跑 node tools/acceptance/preview233.mjs
# 包里不能有：sourcemap、.ts 源码、Mock SDK（Mock 只在 tools/browser/run.mjs 里）、中文路径、store-assets/ 上架素材。
# 不会上传、不会发布：upload-build / publish / game/* 要用户确认后另外手动跑。
set -e
cd "$(dirname "$0")/.."
./.233-agent/233 check >/dev/null
if [ "${SKIP_BUILD:-0}" != 1 ]; then
  sh tools/locked-build.sh
fi
node tools/compat-check.mjs build/web-mobile
# 包卫生：上架素材 / 源码 / 本地工具产物不进包（build/web-mobile 是 Cocos 产物目录，正常不会有，这里再兜一层）
bad=$(cd build/web-mobile && find . \( -name '*.map' -o -name '*.ts' -o -name '*.mjs' -o -name '*.md' -o -name 'store-assets' -o -name '.DS_Store' -o -name 'chars.txt' \) -print)
if [ -n "$bad" ]; then echo "包里不该有：$bad"; exit 1; fi
ZIP="build/233/game-$(date +%Y%m%d-%H%M%S).zip"
mkdir -p build/233
./.233-agent/233 bundle-pack build/web-mobile "$ZIP"
./.233-agent/233 bundle-check "$ZIP"
echo "zip=$ZIP"
echo "bytes=$(wc -c < "$ZIP" | tr -d ' ')"
echo "md5=$(md5 -q "$ZIP" 2>/dev/null || md5sum "$ZIP" | cut -d' ' -f1)"
if [ "${PREVIEW:-0}" = 1 ]; then
  pkill -f '233 preview build/233/' 2>/dev/null || true
  exec ./.233-agent/233 preview "$ZIP" --orientation landscape --port 18591
fi
