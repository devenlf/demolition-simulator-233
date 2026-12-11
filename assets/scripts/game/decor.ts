// 城市包装饰（路灯、车、树、装饰楼……）和程序生成的室内家具的「包围盒 + 碎片表」：摆放和道具逻辑只要这些。
// ≈ Synty.LoadDecor / Synty.RegisterDecor / Synty.Footprint 里和网格无关的部分（网格由渲染层读 resources/synty/decor/*.bin）。
// 城市包装饰的数据由 tools/export-decor.mjs 从原版导出（data/synty-decor.ts）；家具由 interior.ts 生成后 registerDecor。
import { SYNTY_DECOR } from './data/synty-decor'
import { rad } from './lua-compat'

export interface DecorPiece {
  triStart?: number
  triCount: number
  /** 碎片中心（模型原始单位） */
  cx: number
  cy: number
  cz: number
  color: number[]
}

export interface DecorInfo {
  name?: string
  /** 包围盒最小角（原始单位，引擎坐标） */
  min: number[]
  size: number[]
  /** 主色 */
  color: number[]
  pieces: DecorPiece[]
  /** 程序生成的装饰（家具）带网格：顶点 / 三角形（和城市包装饰同格式，渲染层直接用） */
  vx?: number[]
  vy?: number[]
  vz?: number[]
  vu?: number[]
  vv?: number[]
  tri?: number[]
}

const registered_: Record<string, DecorInfo> = {}

/** 一件装饰的包围盒和碎片（没有 = null；≈ Synty.LoadDecor 的非网格部分） */
export function decorInfo(name: string): DecorInfo | null {
  return registered_[name] || (SYNTY_DECOR[name] as DecorInfo) || null
}

/** 注册程序生成的装饰（室内家具），之后和城市包道具一样用（≈ Synty.RegisterDecor） */
export function registerDecor(name: string, d: DecorInfo): void {
  registered_[name] = d
}

/**
 * 装饰在地面上的占地（世界 XZ，按朝向取轴对齐外接框；≈ Synty.Footprint）
 * @returns [minx, minz, maxx, maxz]
 */
export function footprint(name: string, x: number, z: number, yaw: number, scale: number, pad?: number): [number, number, number, number] {
  const d = decorInfo(name)
  if (!d) return [x, z, x, z]
  pad = pad ?? 0
  const hx = d.size[0] * 0.5 * scale, hz = d.size[2] * 0.5 * scale
  const cx = (d.min[0] + d.size[0] * 0.5) * scale, cz = (d.min[2] + d.size[2] * 0.5) * scale
  const r = rad(yaw)
  const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r))
  const ex = hx * c + hz * s, ez = hx * s + hz * c
  const wx = x + cx * Math.cos(r) + cz * Math.sin(r)
  const wz = z - cx * Math.sin(r) + cz * Math.cos(r)
  return [wx - ex - pad, wz - ez - pad, wx + ex + pad, wz + ez + pad]
}
