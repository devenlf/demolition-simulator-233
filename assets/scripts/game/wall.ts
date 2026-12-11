// ≈ 原版 scripts/Game/Wall.lua（施工中：先放 synty.ts 要用的类型）
import type { SyntyData } from './synty'

/** 蓝图里放一格：mat 为材质键，false / null = 这格挖空 */
export type WallSetFn = (x: number, y: number, z: number, mat: string | false | null) => void

/** Wall 的定义（≈ Wall.new 的 def；Synty.blueprint、Buildings、Gen 都产出这个） */
export interface WallDef {
  name: string
  label?: string
  /** 格子原点（最小角，世界坐标米） */
  origin: { x: number; y: number; z: number }
  nx: number
  ny: number
  nz: number
  material?: string
  pattern?: string
  patterns?: Record<string, string>
  seed?: number
  contract?: boolean
  protected?: boolean
  /** 格子边长（米，默认 CONFIG.CELL = 0.25） */
  cell?: number
  build?: (set: WallSetFn) => void
  /** 城市包外壳 */
  skin?: SyntyData
  jitter?: number
  innerMat?: string
  [k: string]: any
}
