// ≈ Game/TrainYard.lua：新手训练场的场地：街边一排小构筑物，一站教一样（步骤在 training.ts / 原版 Game/Training.lua）
//   练习墙（主楼，左边红砖、右边混凝土）· 砖柱门架（两根砖柱架一道木梁，砸断左柱上面会塌）· 开箱区（地上摆箱子）·
//   混凝土岗亭（电锤 / 挖掘机 / 试用武器的靶子）· 水泥墩（贴炸药，红叉）· 保留小仓库（别碰坏）
// 坐标：世界米，x 沿街（西负东正），z 朝北；街边地块正面 z = 1.5，玩家从马路上（0, -7.2）出发，粉碎机在左边（-9, -4.6）
// 引入本模块就会把 "train_yard" 注册进 buildings（和原版 require 时注册一样）。
import { Blueprint, registerBuilding } from './buildings'
import type { WallSetFn } from './wall'

function box(set: WallSetFn, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: string | false) {
  for (let z = z0; z <= z1; z++) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) set(x, y, z, m)
    }
  }
}

// 各站的位置（世界坐标）
/** 第 1 站：走到这个黄圈 */
export const MOVE_MARK = { x: -4.6, z: -3.4, r: 1.1 }
/** 练习墙：x0..brickX1 红砖，往右混凝土 */
export const WALL = { x0: -8.0, x1: -3.0, z: 3.0, brickX1: -4.5 }
/** 砖柱门架中心（左柱在 x -1.0..-0.5） */
export const PAVILION = { x: 0.5, z: 5.0 }
/** 开箱区（地上） */
export const CRATES = {
  wood: { x: 4.0, z: 2.7 },
  toolbox: { x: 5.4, z: 2.7 },
  safe: { x: 6.8, z: 2.7 },
  gold: { x: 8.2, z: 2.4 },
}
/** 岗亭中心 */
export const BOOTH = { x: 11.0, z: 5.5 }
/** 水泥墩中心 */
export const PIER = { x: 15.25, z: 4.75 }
/** 保留小仓库中心 */
export const KEEP = { x: 20.5, z: 5.5 }
export const CHARGES = [
  { x: 14.95, y: 0.8, z: 3.97, nx: 0, nz: -1 },
  { x: 15.55, y: 0.8, z: 3.97, nx: 0, nz: -1 },
]

/** 训练场蓝图（Site.Load("train_yard")）：主楼 = 练习墙，其余是 extras */
export function trainYard(): Blueprint {
  // 练习墙：5 米宽、2.5 米高、0.5 米厚；左边 3.5 米红砖，右边 1.5 米混凝土（羊角锤砸不动）
  const def: Blueprint = {
    name: 'train_wall', label: '练习墙', contract: true, seed: 41,
    origin: { x: WALL.x0, y: 0, z: WALL.z }, nx: 20, ny: 10, nz: 2,
    material: 'brick', patterns: { concrete: 'concrete' },
    build: (set) => {
      box(set, 0, 13, 0, 9, 0, 1, 'brick')
      box(set, 14, 19, 0, 9, 0, 1, 'concrete')
    },
    charges: CHARGES,
  }
  def.extras = [
    // 砖柱门架：两根 0.5 米见方、2.5 米高的砖柱，顶上架一道 3 米长的木梁；砸断左柱，左柱上半截和梁头没了支撑就塌
    {
      name: 'train_pavilion', label: '砖柱门架', contract: true, seed: 43,
      origin: { x: PAVILION.x - 1.5, y: 0, z: PAVILION.z - 0.25 }, nx: 12, ny: 12, nz: 2,
      material: 'brick', patterns: { wood: 'floor' },
      build: (set) => {
        box(set, 0, 1, 0, 9, 0, 1, 'brick')
        box(set, 10, 11, 0, 9, 0, 1, 'brick')
        box(set, 0, 11, 10, 11, 0, 1, 'wood')
      },
    },
    // 混凝土岗亭：3 米见方、2.75 米高，正面开门；手工工具砸不动，电锤 / 挖掘机 / 试用武器的靶子
    {
      name: 'train_booth', label: '混凝土岗亭', contract: true, seed: 47,
      origin: { x: BOOTH.x - 1.5, y: 0, z: BOOTH.z - 1.5 }, nx: 12, ny: 11, nz: 12,
      material: 'concrete', patterns: { concrete: 'concrete' },
      build: (set) => {
        for (let z = 0; z <= 11; z++) {
          for (let x = 0; x <= 11; x++) {
            if (x === 0 || z === 0 || x === 11 || z === 11) box(set, x, x, 0, 9, z, z, 'concrete')
          }
        }
        box(set, 4, 7, 0, 7, 0, 0, false)            // 门洞
        box(set, 0, 11, 10, 10, 0, 11, 'concrete')   // 顶板
      },
    },
    // 水泥墩：1.5 × 1.5 米、2.5 米高；正面两个红叉贴炸药（没有 build：Wall 整块填满 material）
    {
      name: 'train_pier', label: '水泥墩', contract: true, seed: 53,
      origin: { x: PIER.x - 0.75, y: 0, z: PIER.z - 0.75 }, nx: 6, ny: 10, nz: 6,
      material: 'concrete', patterns: { concrete: 'concrete' },
    },
    // 保留小仓库：要保留，碰坏一格扣钱（第 14 站讲精准拆除用）
    {
      name: 'train_keep', label: '保留：小仓库', protected: true, seed: 59,
      origin: { x: KEEP.x - 1.5, y: 0, z: KEEP.z - 1.5 }, nx: 12, ny: 11, nz: 12,
      material: 'plaster', patterns: { wood: 'floor' },
      build: (set) => {
        for (let z = 0; z <= 11; z++) {
          for (let x = 0; x <= 11; x++) {
            if (x === 0 || z === 0 || x === 11 || z === 11) box(set, x, x, 0, 9, z, z, 'plaster')
          }
        }
        box(set, 4, 7, 0, 7, 0, 0, false)
        box(set, 0, 11, 10, 10, 0, 11, 'wood')      // 木屋顶压在四面墙上
      },
    },
  ]
  return def
}

registerBuilding('train_yard', trainYard)
