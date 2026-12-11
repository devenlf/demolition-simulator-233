// 楼 / 地块对拍测试（level-site、street、interior、sequence…）共用的小工具
import assert from 'node:assert/strict'

/**
 * 深比较 TS 结果 a 和 Lua 结果 b：null / undefined 视为相同；Lua 的空表 {} 和空数组相同；
 * 数字默认要逐位相等，给 tol 时按相对误差比（三角函数在 V8 和 C 库里个别输入可能差最后一位）
 */
export function same(a, b, path, tol = 0) {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return
  if (typeof a === 'number' && typeof b === 'number') {
    if (a === b) return
    if (tol > 0 && Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b))) return
    throw new assert.AssertionError({ message: `${path}: ${a} != ${b}`, actual: a, expected: b })
  }
  if (Array.isArray(b) && a && typeof a === 'object' && !Array.isArray(a) && Object.keys(a).length === 0 && b.length === 0) return
  if (Array.isArray(a) && b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).length === 0 && a.length === 0) return
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) throw new Error(`${path}: 类型不同 ${JSON.stringify(a).slice(0, 300)} / ${JSON.stringify(b).slice(0, 300)}`)
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) same(a[k], b[k], `${path}.${k}`, tol)
    return
  }
  if (a !== b) throw new assert.AssertionError({ message: `${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`, actual: a, expected: b })
}

/** JS 值 → Lua 表字面量 */
export function luaTable(v) {
  if (Array.isArray(v)) return '{' + v.map(luaTable).join(',') + '}'
  if (v && typeof v === 'object') return '{' + Object.entries(v).map(([k, x]) => `[${JSON.stringify(k)}]=${luaTable(x)}`).join(',') + '}'
  if (v === undefined || v === null) return 'nil'
  return JSON.stringify(v)
}

/** Lua 的空表 {} → [] */
export const arr = v => Array.isArray(v) ? v : []

/** TS 场景清单 → 和 Lua 记录（stubs-levels.lua 的 DumpScene）同形：去掉 group、空长方体 */
export function normScene(scene) {
  const okBox = b => b[3] > b[0] && b[4] > b[1] && b[5] > b[2]
  return {
    parts: scene.parts.map(p => ({ model: p.model, pos: p.pos, size: p.size, mat: p.mat, castShadows: p.castShadows })),
    batches: scene.batches.map(b => ({ name: b.name, groups: b.groups.map(g => ({ boxes: g.boxes.filter(okBox), mat: g.mat })) })),
    decor: scene.decor.map(d => ({ model: d.model, x: d.x, y: d.y, z: d.z, yaw: d.yaw, scale: d.scale, castShadows: d.castShadows })),
    proxies: scene.proxies.map(p => ({ model: p.model, x: p.x, z: p.z, rot: p.rot, mirror: p.mirror, pal: p.pal, castShadows: p.castShadows })),
    colliders: scene.colliders.map(c => ({ minx: c.minx, minz: c.minz, maxx: c.maxx, maxz: c.maxz, tag: c.tag })),
  }
}

/** Lua 场景记录：零件的父节点名字只用来换算局部坐标，比之前去掉 */
export function stripParent(scene, offsets = {}) {
  for (const p of arr(scene.parts)) {
    const o = offsets[p.parent]
    if (o) p.pos = [p.pos[0] + o[0], p.pos[1] + o[1], p.pos[2] + o[2]]
    delete p.parent
  }
  return scene
}

/** 道具实例 → 可比较的字段 */
export function propFields(p) {
  return { name: p.name, x: p.x, z: p.z, yaw: p.yaw, scale: p.scale, y: p.y, hp: p.hp, tag: p.tag,
    minx: p.minx, miny: p.miny, minz: p.minz, maxx: p.maxx, maxy: p.maxy, maxz: p.maxz }
}
