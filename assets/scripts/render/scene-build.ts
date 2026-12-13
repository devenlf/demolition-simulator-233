// 场景清单（game/scene-spec.ts 的 SceneSpec）→ 合批好的静态网格（纯计算，不 import 'cc'；World.loadScene 再建节点）。
// 原版每个零件 / 装饰 / 代理一个 StaticModel 节点（街道几百个、大地块上千个）；这里全部摊成世界坐标，
// 按（分组、混合方式、有没有贴图、投不投影、所在 64 米格子）合成大网格——同一格同一种材质一次绘制，远处的格子整块被视锥剔除。
// 投影照清单里的 castShadows（原版 StaticModel.castShadows；地面、马路、合批长方体、远景剪影不投影），分开合，阴影图里少画一大半。
//   parts（内置模型 Box / Cylinder）、batches（合批长方体，不投影）：顶点属性写材质颜色 / 粗糙度 / 金属度
//   decor（城市包装饰）、proxies（整栋代理）：贴图集（底色白，颜色来自贴图）
import * as Synty from '../game/synty'
import type { SceneSpec, Box6 } from '../game/scene-spec'
import { blendOf, BlendMode, fromSceneMat, TEX_MAT } from './light'
import { BuilderSet, eulerQuat, MergedGeo, SrcGeo, weld, xform, yawQuat } from './merge'
import { primGeo } from './prims'

/** 一份合好的静态网格 */
export interface SceneBatch {
  group: string
  blend: BlendMode
  tex: boolean
  /** 投影（清单里 castShadows） */
  cast: boolean
  /** 网格中心（Cocos 坐标；顶点已减去它，节点摆在这里——半透明排序、调试都方便） */
  center: [number, number, number]
  geo: MergedGeo
}

export interface SceneBuildStats {
  parts: number
  boxes: number
  decor: number
  proxies: number
  /** 缺数据没摆上的装饰 / 代理 */
  missing: string[]
  verts: number
  tris: number
  batches: number
  ms: number
}

/** 分格边长（米） */
export const CELL = 64

/** 城市包网格合并重复顶点（按 decorMesh 返回的对象缓存：同一个模型 + 变体只合一次） */
const welded_ = new WeakMap<object, SrcGeo>()
export function weldedDecor(md: object & SrcGeo): SrcGeo {
  let w = welded_.get(md)
  if (!w) { w = weld(md); welded_.set(md, w) }
  return w
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function key(group: string, blend: BlendMode, tex: boolean, cast: boolean, cx: number, cz: number): string {
  return `${group}|${blend}|${tex ? 't' : ''}|${cast && blend === 'opaque' ? 'c' : ''}|${Math.floor(cx / CELL)},${Math.floor(cz / CELL)}`
}

/** 场景清单 → 合批网格（defaultGroup：清单里没写 group 的归哪组） */
export function buildScene(spec: SceneSpec, defaultGroup = 'scene'): { batches: SceneBatch[]; stats: SceneBuildStats } {
  const t0 = now()
  const set = new BuilderSet()
  const stats: SceneBuildStats = { parts: 0, boxes: 0, decor: 0, proxies: 0, missing: [], verts: 0, tris: 0, batches: 0, ms: 0 }
  // 内置模型零件
  for (const p of spec.parts) {
    const m = fromSceneMat(p.mat)
    const blend = blendOf(m)
    const q = p.rot ? eulerQuat(p.rot[0], p.rot[1], p.rot[2]) : null
    set.add(key(p.group || defaultGroup, blend, false, p.castShadows, p.pos[0], p.pos[2]), false, primGeo(p.model),
      xform(p.pos[0], p.pos[1], p.pos[2], q, p.size[0], p.size[1], p.size[2]), m)
    stats.parts++
  }
  // 合批长方体：按长方体中心分格
  for (const b of spec.batches) {
    for (const g of b.groups) {
      const m = fromSceneMat(g.mat)
      const blend = blendOf(m)
      const byCell = new Map<string, Box6[]>()
      for (const bx of g.boxes) {
        const k = key(b.group || defaultGroup, blend, false, false, (bx[0] + bx[3]) * 0.5, (bx[2] + bx[5]) * 0.5)
        let l = byCell.get(k)
        if (!l) { l = []; byCell.set(k, l) }
        l.push(bx)
      }
      const box = primGeo('Box')
      for (const [k, boxes] of byCell) {
        // 一个长方体 = 单位方块按尺寸缩放（24 顶点带索引，比 boxesToMesh 的 36 个独立顶点省三分之一）；空长方体跳过（同 boxesToMesh）
        for (const bx of boxes) {
          if (!(bx[3] > bx[0] && bx[4] > bx[1] && bx[5] > bx[2])) continue
          set.add(k, false, box, xform((bx[0] + bx[3]) * 0.5, (bx[1] + bx[4]) * 0.5, (bx[2] + bx[5]) * 0.5, null,
            bx[3] - bx[0], bx[4] - bx[1], bx[5] - bx[2]), m)
          stats.boxes++
        }
      }
    }
  }
  // 城市包装饰
  for (const d of spec.decor) {
    const md = Synty.decorMesh(d.model)
    if (!md) { stats.missing.push(d.model); continue }
    set.add(key(d.group || defaultGroup, 'opaque', true, d.castShadows, d.x, d.z), true, weldedDecor(md),
      xform(d.x, d.y, d.z, yawQuat(d.yaw), d.scale), TEX_MAT)
    stats.decor++
  }
  // 整栋代理
  for (const p of spec.proxies) {
    const pl = Synty.proxyPlacement(p.model, p.x, p.z, { rot: p.rot, mirror: p.mirror, pal: p.pal })
    const md = Synty.decorMesh(p.model, null, 'Proxy', pl.mirror, pl.pal)
    if (!md) { stats.missing.push('Proxy/' + p.model); continue }
    set.add(key(p.group || defaultGroup, 'opaque', true, p.castShadows, p.x, p.z), true, weldedDecor(md),
      xform(pl.x, pl.y, pl.z, yawQuat(pl.yaw), pl.scale), TEX_MAT)
    stats.proxies++
  }
  const batches: SceneBatch[] = []
  for (const { key: k, geo } of set.finish()) {
    const [group, blend, tex, cast] = k.split('|')
    const center = recenter(geo)
    batches.push({ group, blend: blend as BlendMode, tex: tex === 't', cast: cast === 'c', center, geo })
    stats.verts += geo.positions.length / 3
    stats.tris += geo.indices.length / 3
  }
  stats.batches = batches.length
  stats.ms = now() - t0
  return { batches, stats }
}

/** 顶点减去包围盒中心（原地），返回中心 */
export function recenter(geo: MergedGeo): [number, number, number] {
  const c: [number, number, number] = [
    (geo.min[0] + geo.max[0]) * 0.5, (geo.min[1] + geo.max[1]) * 0.5, (geo.min[2] + geo.max[2]) * 0.5,
  ]
  const P = geo.positions
  for (let i = 0; i < P.length; i += 3) { P[i] -= c[0]; P[i + 1] -= c[1]; P[i + 2] -= c[2] }
  for (let k = 0; k < 3; k++) { geo.min[k] -= c[k]; geo.max[k] -= c[k] }
  return c
}

/** 一份清单要用到的城市包数据名（World.preload 用：{ decor, proxy }） */
export function sceneAssetNames(spec: SceneSpec): { decor: string[]; proxy: string[] } {
  const decor = new Set<string>(), proxy = new Set<string>()
  for (const d of spec.decor) decor.add(d.model)
  for (const p of spec.proxies) proxy.add(p.model)
  // Cocos 构建是宽松模式：[...Set] 会变成 [Set]，要用 Array.from
  return { decor: Array.from(decor), proxy: Array.from(proxy) }
}
