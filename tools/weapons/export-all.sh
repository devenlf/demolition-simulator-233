#!/bin/zsh
# 爬塔武器模型试导（不进包、不接游戏）：原版快照 assets_src/weapons/*.blend → .cache/weapons-glb/<id>.glb，
# 并逐个和原版 scripts/Data/WeaponMeshes/<id>.lua 逐三角形对比（每槽三角形数、槽顺序、包围盒、muzzle、绕序、法线）。
# 原版快照按 tools/parity/tower-pin.json（没有就先 node tools/export-tower.mjs 或跑一次爬塔测试解出来）。
# 输出节点：Body（不透明槽，每槽一个 primitive）/ Body_Glow（glow_* 槽）/ muzzle；坐标换成 Cocos 的 Y-up、武器朝 −Z（同 render/coords.ts）。
# 用法：zsh tools/weapons/export-all.sh [武器 id …]    （结果：.cache/weapons-glb/<id>.glb / .log / .verify.txt / summary.jsonl）
HERE="${0:A:h}"
ROOT="${HERE:h:h}"
PIN=$(sed -n 's/.*"commit": *"\([0-9a-f]*\)".*/\1/p' "$ROOT/tools/parity/tower-pin.json")
SNAP="$ROOT/.cache/maker-$PIN"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
OUT="$ROOT/.cache/weapons-glb"
if [[ ! -d "$SNAP/assets_src/weapons" ]]; then
  mkdir -p "$SNAP"
  git -C "$ROOT/../TapTap/maker工程" archive "$PIN" assets_src/weapons scripts/Data/WeaponMeshes | tar -x -C "$SNAP"
fi
mkdir -p "$OUT"
: > "$OUT/summary.jsonl"
ids=("$@")
if (( ${#ids} == 0 )); then ids=("$SNAP"/assets_src/weapons/*.blend(:t:r)); fi
for id in $ids; do
  blend="$SNAP/assets_src/weapons/$id.blend"
  # --factory-startup：不加载本机用户插件（有的插件会开端口、退出时报错）
  "$BLENDER" -b --factory-startup "$blend" --python "$HERE/export_weapon_glb.py" -- "$OUT/$id.glb" > "$OUT/$id.log" 2>&1
  rc=$?
  if [[ $rc -eq 0 && -f "$OUT/$id.glb" ]]; then
    python3 -I "$HERE/verify_glb.py" "$OUT/$id.glb" "$SNAP/scripts/Data/WeaponMeshes/$id.lua" > "$OUT/$id.verify.txt" 2>&1
    grep '^SUMMARY ' "$OUT/$id.verify.txt" | sed 's/^SUMMARY //' >> "$OUT/summary.jsonl"
    echo "[$id] 导出成功，$(grep -o '结论: .*' "$OUT/$id.verify.txt")"
  else
    echo "{\"glb\": \"$id.glb\", \"failed\": true, \"rc\": $rc}" >> "$OUT/summary.jsonl"
    echo "[$id] 导出失败 rc=$rc（看 $id.log）"
  fi
done
