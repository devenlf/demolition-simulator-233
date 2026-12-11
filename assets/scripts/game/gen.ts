// ≈ Game/Gen.lua：程序生成的楼（M3）入口：按关卡数据里的 gen 名字调生成器，输出和城市包楼一样的数据（带缓存）。
//   通用件（gen/parts）：canopy 钢棚 / cylinder 圆柱 / crane 塔吊 / link 连廊 / deck 桥面 / pier 桥墩 / box 小盒子 / tree 古树
//   定制主楼（gen/mains）：tower 塔楼 / podium 裙楼 / shaped 异形板楼 / stand 看台环 / hall 大跨钢结构 / cooling 冷却塔 / clock 钟楼 / stage 古戏台
// 原版的 Gen.SkinModel（整栋外壳做成静态模型当远处代理）是渲染：渲染层拿 GenData 的 vx/vy/vz/vu/vv/tri 全部碎块建一个网格即可。
import { luaNumStr } from './lua-compat'
import * as Core from './gen/core'
import type { GenData } from './gen/core'
import * as Parts from './gen/parts'
import type { GenMade, GenMats } from './gen/parts'
import * as Mains from './gen/mains'

export { Core }
export type { GenData, GenMats }

type Maker = (p: any, cell: number, seed: number) => GenMade

const MAKERS: Record<string, Maker> = {
  canopy: Parts.canopy, cylinder: Parts.cylinder, crane: Parts.crane, link: Parts.link, deck: Parts.deck,
  pier: Parts.pier, box: Parts.box, tree: Parts.tree,
  tower: Mains.tower, podium: Mains.podium, shaped: Mains.shaped, stand: Mains.stand, hall: Mains.hall,
  cooling: Mains.cooling, clock: Mains.clock, stage: Mains.stage,
}
export const GEN_PARTS = ['canopy', 'cylinder', 'crane', 'link', 'deck', 'pier', 'box', 'tree']
export const GEN_MAINS = ['tower', 'podium', 'shaped', 'stand', 'hall', 'cooling', 'clock', 'stage']

/** 生成结果：d 楼的数据；place 格子原点（世界米，相对关卡原点）；mats 材质组（Synty.RegisterMaterials 的 opts） */
export interface GenBuilt {
  d: GenData
  place: { x: number, y: number, z: number }
  mats: GenMats
}

const cache_ = new Map<string, GenBuilt>()

export function genHas(name: string): boolean {
  return MAKERS[name] !== undefined
}

/**
 * 缓存键：同样的参数 + 种子 → 同样的楼（≈ Gen.Key）
 * 注：原版 tostring 分得出整数 8 和浮点 8.0，导出的关卡表分不出，所以个别键的写法可能和原版不同（只当键用，不影响结果）
 */
export function genKey(p: any, seed?: number): string {
  const parts: string[] = [p.gen, luaNumStr(seed ?? 1), luaNumStr(p.grid ?? 0.25)]
  for (const k of ['x', 'y', 'w', 'd', 'f', 'h', 'z0', 'cx', 'cy', 'r', 'r0', 'r1', 'style', 'form', 'label', 'baseY']) {
    parts.push(luaNumStr(p[k]))
  }
  if (Array.isArray(p.polys) && p.polys.length > 0) {
    parts.push(p.polys.length + ':' + luaNumStr(p.polys[0][0][0]) + ':' + luaNumStr(p.polys[0][0][1]))
  }
  if (p.steps) parts.push('s' + (Array.isArray(p.steps) ? p.steps.length : 0))
  return 'gen:' + parts.join(',')
}

/** 只跑生成器、不打包（对拍 / 调试用：拿到打包前带颜色的格子） */
export function genMake(p: any, seed?: number): GenMade {
  const f = MAKERS[p.gen]
  if (!f) throw new Error('没有这种生成器：' + String(p.gen))
  return f(p, p.grid ?? 0.25, seed ?? 1)
}

/** 生成一栋（带缓存；≈ Gen.Build） */
export function genBuild(p: any, seed?: number): GenBuilt {
  const key = genKey(p, seed)
  const hit = cache_.get(key)
  if (hit) return hit
  const f = MAKERS[p.gen]
  if (!f) throw new Error('没有这种生成器：' + String(p.gen))
  const m = f(p, p.grid ?? 0.25, seed ?? 1)
  const d = m.g.finish(key)
  const out: GenBuilt = { d, place: m.place, mats: m.mats }
  cache_.set(key, out)
  return out
}

export function genRelease(key: string): void {
  cache_.delete(key)
}

export function genIsLoaded(key: string): boolean {
  return cache_.has(key)
}

/** 站在裙楼上的塔楼：底在裙楼屋面（原版直接改关卡数据里这一块的 baseY） */
export function genSetOnPodium(tower: any, podium: any): void {
  tower.baseY = Mains.podiumTop(podium, podium.grid ?? 0.5)
}
