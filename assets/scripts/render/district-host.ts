// 按栋激活（game/district.ts）的集成层 DistrictHost，用 GameWorld 实现（不 import 'cc'；预览和主循环都能用）。
// ≈ 原版 District.lua 里直接调 Synty / Wall / Gen 建节点的那些地方：
//   代理 = Synty.PlaceProxy（placeSynty kind 'proxy'）；生成楼的代理 = Gen.SkinModel（placeMesh 整栋外壳）；
//   可拆的楼 = Wall.new + 分帧 BuildChunk（applyChunk 一块一块交给渲染层，不在一帧里建整栋）；冻结 = 当前网格留作静态外观。
import * as Synty from '../game/synty'
import { Wall } from '../game/wall'
import type { ChunkMesh } from '../game/wall'
import type { DistrictHost, DistrictWall } from '../game/district'
import type { GameWorld } from '../world-api'

/** applyChunk 现在是 GameWorld 的必需方法（主循环合并后加的），这里保留旧名字给预览 / 测试用 */
export type DistrictWorld = GameWorld

export function makeDistrictHost(world: DistrictWorld, opts: { group?: string; log?: (m: string) => void } = {}): DistrictHost {
  const group = opts.group ?? 'district'
  return {
    loadVariant: (m, v) => Synty.loadVariant(m, v),
    loadSynty: m => Synty.load(m),
    blueprint: (m, def) => Synty.blueprint(m, def),
    newWall: bp => new Wall(bp) as unknown as DistrictWall,
    applyChunk: (w, _ch, mesh) => { if (world.applyChunk) world.applyChunk(w as unknown as Wall, mesh as ChunkMesh) },
    setWallEnabled: (w, on) => world.setWallVisible(w as unknown as Wall, on),
    destroyWall: w => world.removeWall(w as unknown as Wall),
    freezeWall: w => world.freezeWall(w as unknown as Wall),
    placeProxy: (model, x, z, v) => {
      const p = Synty.proxyPlacement(model, x, z, v as any)
      return world.placeSynty({ kind: 'proxy', model, x: p.x, y: p.y, z: p.z, yaw: p.yaw, scale: p.scale, mirror: p.mirror, pal: p.pal, group })
    },
    placeGenProxy: (d, origin) => {
      const mesh = Synty.skinMesh(d as any)
      return mesh ? world.placeMesh(mesh, origin, true, group) : null
    },
    setNodeEnabled: (n, on) => { if (n) world.setVisible(n, on) },
    removeNode: n => { if (n) world.remove(n) },
    isSyntyLoaded: k => Synty.isLoaded(k),
    releaseSynty: k => Synty.release(k),
    log: opts.log,
  }
}
