// ≈ Game/Buildings.lua：合同建筑的蓝图（格子坐标，每格 0.25 m；z = 0 是朝向玩家的正面）。
// 每个蓝图返回 Wall 能用的定义（WallDef：origin / nx / ny / nz / material / patterns / build(set) / skin…），外加场地附属：
// 保留建筑（extras）、装饰邻楼（decor）、落点区域（zone）、炸药标记（charges）、高耸结构倾倒参数（topple）、保险柜位置（safes）。
//   · 程序蓝图（早期 8 栋）：shack / oldhouse / shop / tube / factory / mall / chimney / tower
//   · 城市包楼（第一、二章 20 单用的 syn_*）：主楼摆在街道北侧正中的地块，左右是邻楼（可拆的保留建筑或装饰楼）
// 城市包楼要先 synty.setLoader 接好数据（.bin），否则 syn_* 拿不到楼，按原版回退到 oldhouse。
// 下标：toppleParams 的 layerBase 键是层号 y；findSafeSpots / chargeSpots 返回的是格子坐标 / 世界坐标，不涉及 0/1 基。
import { decorInfo } from './decor'
import * as Synty from './synty'
import type { SyntyData, KindMatOpts } from './synty'
import type { WallDef, WallSetFn } from './wall'

/** 蓝图里的 set：mat 为材质键，false = 挖空 */
type SetFn = WallSetFn

function box(set: SetFn, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: string | false) {
  for (let z = z0; z <= z1; z++) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) set(x, y, z, m)
    }
  }
}

/** 外圈墙（1 格厚） */
function ring(set: SetFn, nx: number, nz: number, y0: number, y1: number, m: string | false) {
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      if (x === 0 || z === 0 || x === nx - 1 || z === nz - 1) {
        for (let y = y0; y <= y1; y++) set(x, y, z, m)
      }
    }
  }
}

const v3 = (x: number, y: number, z: number) => ({ x, y, z })

/** 合同蓝图（WallDef + 场地附属） */
export interface Blueprint extends WallDef {
  /** 保留建筑 / 附属小构筑物（各自一个 Wall） */
  extras?: WallDef[]
  /** 装饰邻楼（不可拆）：街道上按 Street.placeBuilding 摆，正面在 front */
  decor?: { model: string, x: number, front: number }[]
  /** 炸药标记（世界坐标；nx / nz 是贴的那一面朝外的方向） */
  charges?: { x: number, y: number, z: number, nx: number, nz: number }[]
  /** 高耸结构倾倒参数 */
  topple?: ToppleParams
  /** 倒向区域（世界坐标，米） */
  zone?: { x0: number, x1: number, z0: number, z1: number }
  /** 楼里的保险柜位置（格子坐标 [x, z]，一楼） */
  safes?: number[][]
}

export interface ToppleParams {
  minY: number
  maxY: number
  ratio: number
  ringCells: number
  axisX: number
  axisZ: number
  /** 每层初始格数（键 = 层号 y） */
  layerBase?: Record<number, number>
  radius?: number
}

//////////////////////////////////////////////////////////////////////////// 1 路边小平房（教程）
function shack(): Blueprint {
  const NX = 16, NY = 12, NZ = 12
  return {
    name: 'shack', label: '路边小平房', contract: true, seed: 3,
    origin: v3(-2.0, 0, 4.0), nx: NX, ny: NY, nz: NZ,
    material: 'brick', patterns: { wood: 'floor' },
    build: (set) => {
      ring(set, NX, NZ, 0, 10, 'brick')
      box(set, 1, NX - 2, 10, 10, 1, NZ - 2, 'wood')      // 木屋顶
      // 木门、玻璃窗
      box(set, 6, 9, 0, 7, 0, 0, 'wood'); box(set, 5, 10, 8, 8, 0, 0, 'wood')
      box(set, 11, 13, 4, 6, 0, 0, 'glass'); box(set, 10, 14, 7, 7, 0, 0, 'wood')
      box(set, 3, 6, 4, 6, NZ - 1, NZ - 1, 'glass'); box(set, 2, 7, 7, 7, NZ - 1, NZ - 1, 'wood')
      box(set, NX - 1, NX - 1, 4, 6, 4, 7, 'glass'); box(set, NX - 1, NX - 1, 7, 7, 3, 8, 'wood')
    },
  }
}

//////////////////////////////////////////////////////////////////////////// 2 两层老宅
function oldhouse(): Blueprint {
  const NX = 32, NY = 25, NZ = 24
  return {
    name: 'oldhouse', label: '两层老宅', contract: true, seed: 11,
    origin: v3(-4.0, 0, 3.5), nx: NX, ny: NY, nz: NZ,
    material: 'brick', patterns: { wood: 'floor' },
    build: (set) => {
      ring(set, NX, NZ, 0, 24, 'brick')
      box(set, 1, NX - 2, 12, 12, 1, NZ - 2, 'wood')      // 二楼楼板
      box(set, 1, NX - 2, 23, 23, 1, NZ - 2, 'wood')      // 屋顶
      box(set, 16, 16, 0, 11, 1, NZ - 2, 'brick')         // 隔墙
      box(set, 16, 16, 13, 22, 1, NZ - 2, 'brick')
      const hole = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => box(set, x0, x1, y0, y1, z0, z1, false)
      const lintel = (x0: number, x1: number, y: number, z: number) => box(set, x0, x1, y, y, z, z, 'wood')
      hole(14, 17, 0, 8, 0, 0); lintel(13, 18, 9, 0)
      hole(4, 9, 4, 8, 0, 0); lintel(3, 10, 9, 0)
      hole(22, 27, 4, 8, 0, 0); lintel(21, 28, 9, 0)
      hole(4, 9, 16, 20, 0, 0); hole(22, 27, 16, 20, 0, 0); hole(14, 17, 16, 20, 0, 0)
      hole(6, 11, 4, 8, NZ - 1, NZ - 1); hole(20, 25, 4, 8, NZ - 1, NZ - 1)
      hole(6, 11, 16, 20, NZ - 1, NZ - 1); hole(20, 25, 16, 20, NZ - 1, NZ - 1)
      hole(0, 0, 4, 8, 10, 13); hole(NX - 1, NX - 1, 4, 8, 10, 13)
      hole(0, 0, 16, 20, 10, 13); hole(NX - 1, NX - 1, 16, 20, 10, 13)
      hole(16, 16, 0, 8, 3, 6); hole(16, 16, 13, 20, 3, 6)
    },
  }
}

//////////////////////////////////////////////////////////////////////////// 3 废弃小卖部
function shop(): Blueprint {
  const NX = 24, NY = 15, NZ = 20
  return {
    name: 'shop', label: '废弃小卖部', contract: true, seed: 17,
    origin: v3(-3.0, 0, 3.5), nx: NX, ny: NY, nz: NZ,
    material: 'brick', patterns: { wood: 'plank' },
    build: (set) => {
      ring(set, NX, NZ, 0, 14, 'brick')
      box(set, 1, NX - 2, 13, 13, 1, NZ - 2, 'cement')   // 预制板屋顶
      // 玻璃橱窗 + 门 + 钢过梁
      box(set, 2, NX - 3, 2, 10, 0, 0, 'glass')
      box(set, 10, 13, 0, 9, 0, 0, false)
      box(set, 1, NX - 2, 11, 11, 0, 0, 'steel')
      // 侧窗、后门
      box(set, 0, 0, 5, 9, 8, 11, 'glass'); box(set, 0, 0, 10, 10, 7, 12, 'wood')
      box(set, 15, 18, 0, 8, NZ - 1, NZ - 1, false); box(set, 14, 19, 9, 9, NZ - 1, NZ - 1, 'wood')
      // 货架、收银台、冰柜
      box(set, 4, 17, 0, 6, 8, 8, 'wood')
      box(set, 4, 17, 0, 6, 13, 13, 'wood')
      box(set, 17, 21, 0, 3, 3, 4, 'wood')
      box(set, 2, 4, 0, 6, 15, 18, 'sheet')
      // 店中间的砖柱（顶着屋顶中部）
      box(set, 11, 12, 0, 12, 9, 10, 'brick')
      // 两个保险箱
      box(set, 19, 20, 0, 1, 6, 7, 'safe')
      box(set, 20, 21, 0, 1, 16, 17, 'safe')
    },
  }
}

//////////////////////////////////////////////////////////////////////////// 4 老筒子楼（4 层）
function tube(): Blueprint {
  const NX = 32, NY = 49, NZ = 24
  return {
    name: 'tube', label: '老筒子楼', contract: true, seed: 23,
    origin: v3(-4.0, 0, 3.5), nx: NX, ny: NY, nz: NZ,
    material: 'brick', patterns: { cement: 'block' },
    build: (set) => {
      ring(set, NX, NZ, 0, 48, 'brick')
      for (let f = 0; f <= 3; f++) {
        const b = f * 12
        box(set, 1, NX - 2, b + 11, b + 11, 1, NZ - 2, 'cement')       // 预制板楼板
        box(set, 16, 16, b, b + 10, 1, NZ - 2, 'brick')                // 纵墙
        box(set, 1, 15, b, b + 10, 12, 12, 'brick')                    // 横墙
        box(set, 17, NX - 2, b, b + 10, 12, 12, 'brick')
        box(set, 16, 16, b, b + 8, 3, 6, false)                         // 门洞
        box(set, 6, 9, b, b + 8, 12, 12, false)
        box(set, 22, 25, b, b + 8, 12, 12, false)
        // 窗洞与水泥过梁
        const win = (x0: number, x1: number, z: number) => {
          box(set, x0, x1, b + 4, b + 8, z, z, false)
          box(set, x0 - 1, x1 + 1, b + 9, b + 9, z, z, 'cement')
        }
        win(3, 7, 0); win(24, 28, 0)
        if (f === 0) {
          box(set, 14, 17, 0, 8, 0, 0, false); box(set, 13, 18, 9, 9, 0, 0, 'cement')
        } else {
          win(13, 18, 0)
        }
        win(4, 8, NZ - 1); win(13, 18, NZ - 1); win(23, 27, NZ - 1)
        box(set, 0, 0, b + 4, b + 8, 10, 13, false); box(set, NX - 1, NX - 1, b + 4, b + 8, 10, 13, false)
      }
    },
  }
}

//////////////////////////////////////////////////////////////////////////// 5 废弃工厂车间（钢结构）
function factory(): Blueprint {
  const NX = 48, NY = 25, NZ = 32
  return {
    name: 'factory', label: '废弃工厂车间', contract: true, seed: 29,
    origin: v3(-6.0, 0, 3.5), nx: NX, ny: NY, nz: NZ,
    material: 'sheet',
    build: (set) => {
      // 铁皮墙 + 高窗玻璃带
      ring(set, NX, NZ, 0, 21, 'sheet')
      for (let x = 1; x <= NX - 2; x++) {
        box(set, x, x, 16, 18, 0, 0, 'glass'); box(set, x, x, 16, 18, NZ - 1, NZ - 1, 'glass')
      }
      // 大门 + 钢过梁
      box(set, 18, 29, 0, 15, 0, 0, false)
      box(set, 17, 30, 16, 16, 0, 0, 'steel')
      // 钢柱
      for (const cx of [0, 15, 31, 46]) {
        for (const cz of [0, 15, 30]) box(set, cx, cx + 1, 0, 21, cz, cz + 1, 'steel')
      }
      // 屋架（沿 z）与檐梁（沿 x）
      for (const cx of [0, 15, 31, 46]) box(set, cx, cx + 1, 22, 23, 0, NZ - 1, 'steel')
      box(set, 0, NX - 1, 22, 23, 0, 1, 'steel'); box(set, 0, NX - 1, 22, 23, NZ - 2, NZ - 1, 'steel')
      // 铁皮屋顶
      box(set, 0, NX - 1, 24, 24, 0, NZ - 1, 'sheet')
      // 机床：混凝土底座 + 钢机身
      for (const m of [[8, 10], [22, 19], [36, 10]]) {
        box(set, m[0], m[0] + 3, 0, 1, m[1], m[1] + 3, 'concrete')
        box(set, m[0] + 1, m[0] + 2, 2, 5, m[1] + 1, m[1] + 2, 'steel')
      }
      box(set, 43, 44, 0, 1, 26, 27, 'safe')   // 车间主任的保险箱
    },
  }
}

//////////////////////////////////////////////////////////////////////////// 6 烂尾商场 + 保留的居民楼
function mall(): Blueprint {
  const NX = 48, NY = 27, NZ = 32
  const def: Blueprint = {
    name: 'mall', label: '烂尾商场', contract: true, seed: 31,
    origin: v3(-6.0, 0, 3.5), nx: NX, ny: NY, nz: NZ,
    material: 'concrete',
    build: (set) => {
      // 一楼混凝土外墙（大开间铺面）
      ring(set, NX, NZ, 0, 11, 'concrete')
      box(set, 3, 13, 0, 9, 0, 0, false); box(set, 18, 29, 0, 9, 0, 0, false); box(set, 34, 44, 0, 9, 0, 0, false)
      box(set, 0, 0, 3, 9, 4, 11, false); box(set, 0, 0, 3, 9, 19, 26, false)
      box(set, NX - 1, NX - 1, 3, 9, 4, 11, false); box(set, NX - 1, NX - 1, 3, 9, 19, 26, false)
      box(set, 20, 27, 0, 9, NZ - 1, NZ - 1, false)
      // 二楼只砌了一半（烂尾）
      box(set, 0, 23, 13, 24, 0, 0, 'concrete')
      box(set, 0, NX - 1, 13, 24, NZ - 1, NZ - 1, 'concrete')
      box(set, 0, 0, 13, 24, 0, 15, 'concrete')
      box(set, 4, 9, 16, 21, 0, 0, false); box(set, 14, 19, 16, 21, 0, 0, false)
      // 钢筋混凝土楼板与柱
      box(set, 0, NX - 1, 12, 12, 0, NZ - 1, 'rc')
      box(set, 0, NX - 1, 25, 25, 0, NZ - 1, 'rc')
      for (const cx of [0, 15, 31, 46]) {
        for (const cz of [0, 15, 30]) box(set, cx, cx + 1, 0, 25, cz, cz + 1, 'rc')
      }
    },
  }
  // 隔壁居民楼：三层，粉刷墙 + 预制板，要保留
  const HX = 16, HY = 37, HZ = 20
  def.extras = [{
    name: 'neighbor', label: '保留：隔壁居民楼', protected: true, seed: 5,
    origin: v3(6.6, 0, 4.0), nx: HX, ny: HY, nz: HZ, material: 'plaster',
    build: (set) => {
      ring(set, HX, HZ, 0, 36, 'plaster')
      for (let f = 0; f <= 2; f++) {
        const b = f * 12
        box(set, 1, HX - 2, b + 11, b + 11, 1, HZ - 2, 'cement')
        box(set, 3, 6, b + 4, b + 8, 0, 0, 'glass'); box(set, 9, 12, b + 4, b + 8, 0, 0, 'glass')
        box(set, 4, 9, b + 4, b + 8, HZ - 1, HZ - 1, 'glass')
        box(set, HX - 1, HX - 1, b + 4, b + 8, 7, 12, 'glass')
      }
      box(set, 1, HX - 2, 35, 35, 1, HZ - 2, 'cement')
    },
  }]
  return def
}

//////////////////////////////////////////////////////////////////////////// 7 老烟囱 + 门卫亭 + 倒向区域
function chimney(): Blueprint {
  const NX = 12, NY = 68, NZ = 12
  const def: Blueprint = {
    name: 'chimney', label: '老烟囱', contract: true, seed: 37,
    origin: v3(-7.5, 0, 5.0), nx: NX, ny: NY, nz: NZ,
    material: 'brick', patterns: { concrete: 'concrete' },
    build: (set) => {
      box(set, 0, NX - 1, 0, 3, 0, NZ - 1, 'concrete')                 // 混凝土基座
      for (let y = 4; y <= NY - 1; y++) {
        const m = (y >= NY - 4) ? 'cement' : 'brick'
        for (let z = 2; z <= 9; z++) {
          for (let x = 2; x <= 9; x++) {
            if (!(x >= 4 && x <= 7 && z >= 4 && z <= 7)) set(x, y, z, m)
          }
        }
      }
    },
    // 倾倒判定：在 y = 4..20 之间任意一层剩余不到一半，就从这一层起整体倾倒
    topple: { minY: 4, maxY: 20, ratio: 0.5, ringCells: 48, axisX: 6.0, axisZ: 6.0 },
    zone: { x0: 2.5, x1: 13.5, z0: 3.2, z1: 9.8 },   // 世界坐标（米）
  }
  const BX = 14, BY = 12, BZ = 10
  def.extras = [{
    name: 'booth', label: '保留：门卫亭', protected: true, seed: 7,
    origin: v3(-8.5, 0, 11.6), nx: BX, ny: BY, nz: BZ, material: 'plaster',
    patterns: { wood: 'floor' },
    build: (set) => {
      ring(set, BX, BZ, 0, 10, 'plaster')
      box(set, 1, BX - 2, 10, 10, 1, BZ - 2, 'wood')
      box(set, 5, 8, 0, 7, 0, 0, false)
      box(set, 10, 12, 4, 7, 0, 0, 'glass')
    },
  }]
  return def
}

//////////////////////////////////////////////////////////////////////////// 8 烂尾大厦（八层框架）
function tower(): Blueprint {
  const NX = 24, NY = 96, NZ = 24
  const cols = [0, 11, 22]
  const def: Blueprint = {
    name: 'tower', label: '烂尾大厦', contract: true, seed: 41,
    origin: v3(-3.0, 0, 4.0), nx: NX, ny: NY, nz: NZ,
    material: 'rc',
    build: (set) => {
      for (const cx of cols) {
        for (const cz of cols) box(set, cx, cx + 1, 0, NY - 1, cz, cz + 1, 'rc')
      }
      for (let f = 0; f <= 7; f++) box(set, 0, NX - 1, f * 12 + 11, f * 12 + 11, 0, NZ - 1, 'rc')
      // 一二层砌了砖（其余楼层只有框架）
      for (let f = 0; f <= 1; f++) {
        const b = f * 12
        ring(set, NX, NZ, b, b + 10, 'brick')
        for (const cx of cols) {
          for (const cz of cols) box(set, cx, cx + 1, b, b + 10, cz, cz + 1, 'rc')
        }
        box(set, 3, 8, b + 4, b + 8, 0, 0, false); box(set, 14, 19, b + 4, b + 8, 0, 0, false)
        box(set, 3, 8, b + 4, b + 8, NZ - 1, NZ - 1, false); box(set, 14, 19, b + 4, b + 8, NZ - 1, NZ - 1, false)
        box(set, 0, 0, b + 4, b + 8, 4, 8, false); box(set, NX - 1, NX - 1, b + 4, b + 8, 14, 19, false)
      }
      box(set, 4, 7, 0, 8, 0, 0, false)                                // 大门
    },
  }
  // 炸药标记：一楼 9 根柱子朝外的一面（世界坐标）
  const o = def.origin
  const C = 0.25
  def.charges = []
  for (const cx of cols) {
    for (const cz of cols) {
      const px = o.x + (cx + 1) * C, pz = o.z + (cz + 1) * C
      let nxv = 0, nzv = -1
      if (cz === 22) nzv = 1; else if (cz === 11) nzv = -1
      if (cx === 0 && cz === 11) { nxv = -1; nzv = 0 } else if (cx === 22 && cz === 11) { nxv = 1; nzv = 0 }
      def.charges.push({ x: px + nxv * 0.26, y: 1.0, z: pz + nzv * 0.26, nx: nxv, nz: nzv })
    }
  }
  return def
}

//////////////////////////////////////////////////////////////// 城市包建筑（外壳 + 自动内部结构），摆在街道北侧正中的地块
const LOT_FRONT_Z = 1.5       // 与 Street.LOT_FRONT_Z 一致（避免循环引用）
const BSCALE = 6.5

// 常用材质组合（外墙/屋顶跨度放长：有圈梁；楼板搭在墙和柱子上）
const MAT_BRICK: KindMatOpts = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'brick', span: 16, name: '屋面' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'plaster', span: 10, name: '隔墙' },
  col: { base: 'brick', span: 10, name: '砖柱' },
}
const MAT_HOUSE: KindMatOpts = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'wood', span: 10, name: '木隔墙' },
  col: { base: 'wood', span: 10, name: '木柱' },
}
const MAT_SHOP: KindMatOpts = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'cement', span: 16, name: '预制板屋顶' },
  slab: { base: 'cement', span: 16, name: '预制板' }, part: { base: 'plaster', span: 10, name: '隔墙' },
  col: { base: 'brick', span: 10, name: '砖柱' },
}
const MAT_STATION: KindMatOpts = {
  wall: { base: 'sheet', span: 14, name: '铁皮墙' }, roof: { base: 'sheet', span: 18, name: '铁皮屋顶' },
  slab: { base: 'concrete', span: 16, name: '混凝土楼板' }, part: { base: 'plaster', span: 10, name: '隔墙' },
  col: { base: 'steel', span: 20, name: '钢柱' },
}
const MAT_RC: KindMatOpts = {
  wall: { base: 'concrete', span: 14, name: '混凝土墙' }, roof: { base: 'rc', span: 18, name: '屋面' },
  slab: { base: 'rc', span: 20, name: '钢筋混凝土楼板' }, part: { base: 'plaster', span: 10, name: '隔墙' },
  col: { base: 'rc', span: 10, name: '钢筋混凝土柱' },
}
const MAT_TOWER: KindMatOpts = {
  wall: { base: 'brick', span: 14, name: '水塔外壁' }, roof: { base: 'wood', span: 16, name: '水箱顶' },
  slab: { base: 'wood', span: 16, name: '水箱隔板' }, part: { base: 'wood', span: 12, name: '水箱隔板' },
  col: { base: 'brick', span: 12, name: '支架' },
}
/** 材质组（Crates / 测试也许用得到） */
export const MATS = { MAT_BRICK, MAT_HOUSE, MAT_SHOP, MAT_STATION, MAT_RC, MAT_TOWER }

const CELL = 0.25

/** 主楼蓝图：格子原点让楼在 x 上居中、正面贴着地块前沿 */
export function lotBlueprint(model: string, def: any): [Blueprint | null, SyntyData | null] {
  const d = Synty.load(model)
  if (!d) return [null, null]
  def.origin = v3(-d.nx * CELL * 0.5, 0, LOT_FRONT_Z)
  return [Synty.blueprint(model, def) as Blueprint | null, d]
}

/**
 * 左右邻楼：protected=true 做成可破坏的保留建筑（Wall），否则摆成装饰楼
 * @param side -1 左 / 1 右
 */
export function addNeighbor(bp: Blueprint, d: SyntyData, side: number,
  n: { model: string, protected?: boolean, gap?: number, label?: string, materials?: KindMatOpts }): void {
  const gap = n.gap ?? 0.8
  const x0 = bp.origin.x + CELL                      // 主楼格子四周各留了一格
  const x1 = bp.origin.x + (d.nx - 1) * CELL
  if (n.protected) {
    const nd = Synty.load(n.model)
    if (!nd) return
    const ox = side < 0 ? (x0 - gap - (nd.nx - 1) * CELL) : (x1 + gap - CELL)
    const w = Synty.blueprint(n.model, {
      name: 'keep_' + (side < 0 ? 'l' : 'r'), label: n.label ?? '保留建筑', protected: true, seed: 5,
      origin: v3(ox, 0, LOT_FRONT_Z), materials: n.materials ?? MAT_BRICK,
    })
    if (w) {
      bp.extras = bp.extras || []
      bp.extras.push(w)
    }
  } else {
    const dd = decorInfo(n.model)
    if (!dd) return
    const w = dd.size[0] * BSCALE
    bp.decor = bp.decor || []
    bp.decor.push({ model: n.model, x: side < 0 ? (x0 - gap - w * 0.5) : (x1 + gap + w * 0.5), front: LOT_FRONT_Z + 0.25 })
  }
}

/** 在楼里一层找一块 2×2 的空地放保险箱（格子坐标 [x, z]） */
export function findSafeSpots(d: SyntyData, count: number): number[][] {
  const nx = d.nx, ny = d.ny
  const K = d.kinds
  const air = (x: number, y: number, z: number) => {
    if (x < 0 || z < 0 || x >= nx || z >= d.nz) return false
    return K[x + nx * (y + ny * z)] === Synty.K_AIR
  }
  const spots: number[][] = []
  for (let z = d.nz - 2; z >= 1; z--) {
    for (let x = 2; x <= nx - 3; x++) {
      if (spots.length >= count) return spots
      let ok = true
      for (let dx = 0; dx <= 1; dx++) {
        for (let dz = 0; dz <= 1; dz++) {
          for (let y = 0; y <= 1; y++) {
            if (!air(x + dx, y, z - dz)) ok = false
          }
        }
      }
      // 两个保险箱离远一点
      for (const s of spots) {
        if (Math.abs(s[0] - x) < Math.floor(nx / 3)) ok = false
      }
      if (ok) spots.push([x, Math.floor(z - 1)])
    }
  }
  return spots
}

/** 高耸结构的倾倒参数：从下往上数“细”的层（支架），每层记初始格数 */
export function toppleParams(d: SyntyData): ToppleParams {
  const nx = d.nx, ny = d.ny
  const counts = new Float64Array(ny), sx = new Float64Array(ny), sz = new Float64Array(ny)
  const dk = d.kinds
  for (let i = 0; i < dk.length; i++) {
    if (dk[i] >= Synty.K_WALL) {
      const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny))
      counts[y] += 1
      sx[y] += x + 0.5
      sz[y] += z + 0.5
    }
  }
  let maxc = 0
  for (let y = 0; y < ny; y++) maxc = Math.max(maxc, counts[y])
  let top = 2
  for (let y = 1; y < ny; y++) {
    if (counts[y] > 0 && counts[y] < 0.3 * maxc) top = y
    else if (y > 2) break
  }
  const minY = 2, maxY = Math.max(3, top - 2)
  const ax = sx[minY] / Math.max(1, counts[minY]), az = sz[minY] / Math.max(1, counts[minY])
  let radius = 0
  for (let i = 0; i < dk.length; i++) {
    if (dk[i] >= Synty.K_WALL) {
      const y = Math.floor(i / nx) % ny
      if (y === minY) {
        const x = i % nx + 0.5, z = Math.floor(i / (nx * ny)) + 0.5
        radius = Math.max(radius, Math.sqrt((x - ax) ** 2 + (z - az) ** 2))
      }
    }
  }
  const base: Record<number, number> = {}
  for (let y = minY; y <= maxY; y++) base[y] = counts[y]
  return { minY, maxY, ratio: 0.5, ringCells: counts[minY], layerBase: base,
    axisX: ax, axisZ: az, radius: Math.max(2, radius * 0.85) }
}

/** 定向爆破的炸药点位：一楼外墙外侧每 4 米一个 + 每根柱子 + 中间隔墙（世界坐标） */
export function chargeSpots(d: SyntyData, origin: { x: number, z: number }): { x: number, y: number, z: number, nx: number, nz: number }[] {
  const nx = d.nx, ny = d.ny, nz = d.nz
  const K = d.kinds
  const y0 = 4
  const kindAt = (x: number, z: number) => K[x + nx * (y0 + ny * z)]
  const solid = (x: number, z: number) => kindAt(x, z) >= Synty.K_WALL
  const spots: { x: number, y: number, z: number, nx: number, nz: number }[] = []
  const add = (cx: number, cz: number, nxv: number, nzv: number) => {
    spots.push({ x: origin.x + cx * CELL, y: 1.0, z: origin.z + cz * CELL, nx: nxv, nz: nzv })
  }
  let x0 = nx, x1 = -1, z0 = nz, z1 = -1
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      if (solid(x, z)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
    }
  }
  if (x1 < 0) return spots
  const STEP = 16
  for (let x = x0 + 4; x <= x1 - 2; x += STEP) {
    for (let z = 0; z < nz; z++) if (solid(x, z)) { add(x + 0.5, z - 0.3, 0, -1); break }
    for (let z = nz - 1; z >= 0; z--) if (solid(x, z)) { add(x + 0.5, z + 1.3, 0, 1); break }
  }
  for (let z = z0 + 4 + Math.floor(STEP / 2); z <= z1 - 4; z += STEP) {
    for (let x = 0; x < nx; x++) if (solid(x, z)) { add(x - 0.3, z + 0.5, -1, 0); break }
    for (let x = nx - 1; x >= 0; x--) if (solid(x, z)) { add(x + 1.3, z + 0.5, 1, 0); break }
  }
  // 柱子、隔墙
  const cols = new Map<string, { x: number, z: number, n: number, minz: number }>()
  const parts: number[][] = []
  let stair: { x0: number, x1: number, z0: number, z1: number } | null = null
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const k = kindAt(x, z)
      if (k === Synty.K_COL) {
        const key = Math.floor((x + 4) / 16) + ':' + Math.floor((z + 4) / 16)
        let c = cols.get(key)
        if (!c) { c = { x: 0, z: 0, n: 0, minz: z }; cols.set(key, c) }
        c.x += x + 0.5; c.z += z + 0.5; c.n += 1; c.minz = Math.min(c.minz, z)
      } else if (k === Synty.K_PART) {
        parts.push([x, z])
      } else if (k === Synty.K_STAIR) {
        stair = stair || { x0: x, x1: x, z0: z, z1: z }
        stair.x0 = Math.min(stair.x0, x); stair.x1 = Math.max(stair.x1, x)
        stair.z0 = Math.min(stair.z0, z); stair.z1 = Math.max(stair.z1, z)
      }
    }
  }
  // 楼梯从地面通到顶，是承重的芯筒：两头各贴一包
  if (stair) {
    if (stair.x1 - stair.x0 >= stair.z1 - stair.z0) {
      const cz = (stair.z0 + stair.z1) * 0.5 + 0.5
      add(stair.x0 + 2.5, cz, 0, -1)
      add(stair.x1 - 1.5, cz, 0, -1)
    } else {
      const cx = (stair.x0 + stair.x1) * 0.5 + 0.5
      add(cx, stair.z0 + 2.5, 0, -1)
      add(cx, stair.z1 - 1.5, 0, -1)
    }
  }
  const colList = Array.from(cols.values())
  colList.sort((a, b) => (a.x / a.n * 1000 + a.z / a.n) - (b.x / b.n * 1000 + b.z / b.n))
  for (const c of colList) add(c.x / c.n, c.minz - 0.3, 0, -1)
  // 隔墙：按 2.5 米网格每格一包（横竖两个方向的隔墙都照顾到）
  const pc = new Map<number, { x: number, z: number, n: number, key: number }>()
  for (const p of parts) {
    const key = Math.floor(p[0] / 10) * 1000 + Math.floor(p[1] / 10)
    let c = pc.get(key)
    if (!c) { c = { x: 0, z: 0, n: 0, key }; pc.set(key, c) }
    c.x += p[0] + 0.5; c.z += p[1] + 0.5; c.n += 1
  }
  const pl = Array.from(pc.values()).filter(c => c.n >= 4)
  pl.sort((a, b) => a.key - b.key)
  for (const c of pl) {
    if (spots.length >= 24) break
    add(c.x / c.n, c.z / c.n - 0.3, 0, -1)
  }
  while (spots.length > 24) spots.pop()
  return spots
}

function synShack(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_House_01', { name: 'syn_shack', label: '路边小平房', contract: true, seed: 11, materials: MAT_HOUSE })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_03', gap: 3.0 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_04', gap: 3.0 })
  return bp
}

function synApartment(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_Apartments_01', { name: 'syn_apartment', label: '老公寓', contract: true, seed: 21, materials: MAT_BRICK })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_10', gap: 2.5 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_Apartments_04', gap: 2.5 })
  return bp
}

function synShop(): Blueprint | null {
  const d = Synty.load('SM_Bld_Shop_01')
  if (!d) return null
  // 原来两个保险箱是楼体材质（safe）；楼内开箱上线后并入「保险柜」箱子，就摆在这两个位置（Crates 读 bp.safes）
  const spots = findSafeSpots(d, 2)
  const [bp] = lotBlueprint('SM_Bld_Shop_01', { name: 'syn_shop', label: '废弃小卖部', contract: true, seed: 31, materials: MAT_SHOP })
  if (!bp) return null
  bp.safes = spots
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_05', gap: 2.5 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_Shop_03', gap: 2.5 })
  return bp
}

function synTube(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_Apartments_Block_01', { name: 'syn_tube', label: '老筒子楼', contract: true, seed: 41, materials: MAT_BRICK })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_04', gap: 1.5 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_03', gap: 1.5 })
  return bp
}

function synStation(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_Station_02', { name: 'syn_station', label: '废弃车站', contract: true, seed: 51, materials: MAT_STATION })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_Shop_02', gap: 2.0 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_07', gap: 2.0 })
  return bp
}

function synMall(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_OfficeSquare_01', { name: 'syn_mall', label: '烂尾写字楼', contract: true, seed: 61, materials: MAT_RC })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_Apartments_02', protected: true, gap: 0.6, label: '保留：左边居民楼' })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_Apartments_03', protected: true, gap: 0.6, label: '保留：右边居民楼' })
  return bp
}

function synWaterTower(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Prop_WaterTower_01', { name: 'syn_tower_water', label: '老水塔', contract: true, seed: 71, materials: MAT_TOWER, jitter: 0.04 })
  if (!bp || !d) return null
  bp.topple = toppleParams(d)
  // 倒向区域：正前方的马路（世界坐标）
  bp.zone = { x0: -4.2, x1: 4.2, z0: -14.0, z1: -2.4 }
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_04', protected: true, gap: 2.5, label: '保留：左边民宅', materials: MAT_HOUSE })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_Shop_02', protected: true, gap: 2.5, label: '保留：右边商店', materials: MAT_SHOP })
  return bp
}

function synOffice(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_OfficeOld_Large_01', { name: 'syn_office', label: '烂尾大厦', contract: true, seed: 81, materials: MAT_RC })
  if (!bp || !d) return null
  bp.charges = chargeSpots(d, bp.origin)
  addNeighbor(bp, d, -1, { model: 'SM_Bld_Apartments_02', gap: 3.0 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_10', gap: 3.0 })
  return bp
}

//////////////////////////////////////////////////////////////////////////// 第一章新增的单栋
function synBungalow(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_House_05', { name: 'syn_bungalow', label: '老平房', contract: true, seed: 15, materials: MAT_HOUSE })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_03', gap: 3.0 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_10', gap: 3.0 })
  return bp
}

function synVilla(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_House_11', { name: 'syn_villa', label: '旧别墅', contract: true, seed: 25, materials: MAT_BRICK })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_05', gap: 2.5 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_04', gap: 2.5 })
  return bp
}

//////////////////////////////////////////////////////////////////////////// 第二章：片区（几栋楼并排拼成一块地）
/** 按顺序从左到右摆，楼之间留 gap 米；正面都贴着地块前沿 */
export function comboBlueprint(key: string, names: string[], gap: number, def: any): [Blueprint | null, SyntyData | null] {
  const parts: [string, number, number][] = []
  let x = 0
  for (const n of names) {
    const d = Synty.load(n)
    if (!d) return [null, null]
    parts.push([n, x, 0])
    x = x + d.nx + Math.floor(gap / CELL + 0.5)
  }
  const data = Synty.combine(key, parts)
  if (!data) return [null, null]
  def.data = data
  def.origin = v3(-data.nx * CELL * 0.5, 0, LOT_FRONT_Z)
  return [Synty.blueprint(key, def) as Blueprint | null, data]
}

/** 每栋楼的材质组（住宅木结构 / 商店预制板 / 其余砖混、混凝土） */
export function matsFor(names: string[]): Record<string, KindMatOpts> {
  const t: Record<string, KindMatOpts> = {}
  for (const n of names) {
    if (n.includes('House')) t[n] = MAT_HOUSE
    else if (n.includes('Shop')) t[n] = MAT_SHOP
    else if (n.includes('Station')) t[n] = MAT_STATION
    else if (n.includes('Office') || n.includes('CityHall')) t[n] = MAT_RC
    else t[n] = MAT_BRICK
  }
  return t
}

export function area(id: string, label: string, names: string[], gap: number, seed: number): () => Blueprint | null {
  return () => comboBlueprint(id, names, gap, {
    name: id, label, contract: true, seed, materials: MAT_BRICK, regionMaterials: matsFor(names),
  })[0]
}

const synRow = area('syn_row', '一排平房', ['SM_Bld_House_02', 'SM_Bld_House_09', 'SM_Bld_House_03'], 1.5, 111)
const synCorner = area('syn_corner', '街角商铺', ['SM_Bld_Shop_02', 'SM_Bld_Shop_03'], 1.5, 121)
const synVillage = area('syn_village', '城中村', ['SM_Bld_House_04', 'SM_Bld_House_06', 'SM_Bld_House_05'], 1.25, 131)
const synEstate = area('syn_estate', '老旧小区', ['SM_Bld_Apartments_02', 'SM_Bld_Apartments_03', 'SM_Bld_Apartments_04'], 1.5, 141)
const synCompound = area('syn_compound', '旧机关大院', ['SM_Bld_House_10', 'SM_Bld_OfficeOld_Small_01', 'SM_Bld_House_09'], 2.0, 151)
const synHall = area('syn_hall', '老礼堂片区', ['SM_Bld_House_07', 'SM_Bld_Church_01'], 2.0, 161)
const synGov = area('syn_gov', '旧区政府', ['SM_Bld_CityHall_01', 'SM_Bld_OfficeRound_01'], 2.0, 181)

/** 长途汽车站（29 米宽，一栋占满地块） */
function synBusStation(): Blueprint | null {
  return lotBlueprint('SM_Bld_Station_01', { name: 'syn_busstation', label: '长途汽车站', contract: true, seed: 171, materials: MAT_STATION })[0]
}

/** 新村整排（20 米宽的大筒子楼） */
function synBlock2(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_Apartments_Block_02', { name: 'syn_block2', label: '新村整排', contract: true, seed: 191, materials: MAT_BRICK })
  if (!bp || !d) return null
  addNeighbor(bp, d, -1, { model: 'SM_Bld_House_04', gap: 2.0 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_03', gap: 2.0 })
  return bp
}

/** 八角大楼：第二章收官，定向爆破 */
function synOctagon(): Blueprint | null {
  const [bp, d] = lotBlueprint('SM_Bld_OfficeOctagon_01', { name: 'syn_octagon', label: '八角大楼', contract: true, seed: 201, materials: MAT_RC })
  if (!bp || !d) return null
  bp.charges = chargeSpots(d, bp.origin)
  addNeighbor(bp, d, -1, { model: 'SM_Bld_Apartments_02', gap: 3.0 })
  addNeighbor(bp, d, 1, { model: 'SM_Bld_House_10', gap: 3.0 })
  return bp
}

const MAKERS: Record<string, () => Blueprint | null> = {
  shack, oldhouse, shop, tube,
  factory, mall, chimney, tower,
  syn_shack: synShack, syn_apartment: synApartment, syn_shop: synShop, syn_tube: synTube,
  syn_station: synStation, syn_mall: synMall, syn_water: synWaterTower, syn_office: synOffice,
  syn_bungalow: synBungalow, syn_villa: synVilla,
  syn_row: synRow, syn_corner: synCorner, syn_village: synVillage, syn_estate: synEstate,
  syn_compound: synCompound, syn_hall: synHall, syn_busstation: synBusStation, syn_gov: synGov,
  syn_block2: synBlock2, syn_octagon: synOctagon,
}

/** 注册额外的楼（测试 / 训练场 / 程序生成的大楼用；≈ Buildings.Register） */
export function registerBuilding(id: string, fn: () => Blueprint | null): void {
  MAKERS[id] = fn
}

/** 有没有这栋楼（不回退到默认楼） */
export function hasBuilding(id: string): boolean {
  return MAKERS[id] !== undefined
}

/** 取蓝图（每次新做一份）；没有这栋 / 城市包数据缺了 → 两层老宅（≈ Buildings.Get） */
export function getBuilding(id: string): Blueprint {
  const f = MAKERS[id] || MAKERS.oldhouse
  return f() || MAKERS.oldhouse()!
}

/** 全部蓝图 id（测试用） */
export function buildingIds(): string[] {
  return Object.keys(MAKERS)
}
