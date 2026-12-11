// ≈ Game/Districts.lua：多栋楼的地块布局（按栋激活用）。M2 的 28 栋小镇片区样机（性能闸口）、换色 / 镜像 / 朝向样机，
// 以及给每栋城市包楼挑变体（AssignVariants）。另带城市包楼变体的几个纯算术函数（≈ Synty.VariantKey / VariantDims / VariantPoint）。
import { SYNTY_INDEX } from './data/synty-index'
import { SYNTY_VARIANTS } from './data/synty-variants'

const C = 0.25

/** 城市包换色：6 套目标配色（下标 0 起；变体里的 pal 是 1–6，0 = 原色） */
export const PALETTES: { id: string, name: string, u: number, v: number, rgb: number[] }[] = SYNTY_VARIANTS.palettes

/** 变体参数 */
export interface Variant { rot?: number, mirror?: boolean, pal?: number }

/** 变体参数规整：rot 0/90/180/270，mirror，pal 0–6（≈ Synty 里的 variantParts） */
export function variantParts(v?: Variant | null): [number, boolean, number] {
  if (!v) return [0, false, 0]
  const steps = ((Math.floor((v.rot ?? 0) / 90 + 0.5) % 4) + 4) % 4
  let pal = Math.floor(v.pal ?? 0)
  if (pal < 0 || pal > PALETTES.length) pal = 0
  return [steps, !!v.mirror, pal]
}

/** 变体的缓存键：原样（不转、不镜像、原色）就是模型名（≈ Synty.VariantKey） */
export function variantKey(name: string, v?: Variant | null): string {
  const [steps, mir, pal] = variantParts(v)
  if (steps === 0 && !mir && pal === 0) return name
  return `${name}|r${steps * 90}${mir ? 'm' : ''}|p${pal}`
}

/** 变体的占地（格，x 方向、z 方向）：转 90° / 270° 宽深互换（≈ Synty.VariantDims） */
export function variantDims(nx: number, nz: number, v?: Variant | null): [number, number] {
  const steps = variantParts(v)[0]
  if (steps % 2 === 1) return [nz, nx]
  return [nx, nz]
}

/** 格子坐标系里的一个点（米）经过变体变换后的位置（≈ Synty.VariantPoint） */
export function variantPoint(nx: number, nz: number, x: number, z: number, v?: Variant | null, cell?: number): [number, number] {
  const [steps, mir] = variantParts(v)
  const c = cell ?? 0.25
  const Wm = nx * c, Dm = nz * c
  if (mir) x = Wm - x
  if (steps === 1) return [z, Wm - x]
  else if (steps === 2) return [Wm - x, Dm - z]
  else if (steps === 3) return [Dm - z, x]
  return [x, z]
}

/** 地块里的一栋城市包楼（District.Load 的列表项） */
export interface SynSlotDef extends Variant {
  model: string
  /** 转过之后的格子原点 = 占地的西南角（世界米） */
  x: number
  z: number
  label?: string
  keep?: boolean
  main?: boolean
  contract?: boolean
  /** 主楼朝马路，不随机转向 */
  fixRot?: boolean
  materials?: any
}

/** 按行排：每行从 x0 往 +x 摆，楼间隔 gap 米，摆满 width 米换下一行，行距 = 这一行最深的楼 + street 米 */
function rows(models: string[], x0: number, z0: number, width: number, gap: number, street: number): SynSlotDef[] {
  const list: SynSlotDef[] = []
  let x = x0, z = z0, depth = 0
  for (const m of models) {
    const ix = SYNTY_INDEX[m]
    const w = ix.nx * C, d = ix.nz * C
    if (x > x0 && x + w > x0 + width) {
      x = x0
      z = z + depth + street
      depth = 0
    }
    list.push({ model: m, x, z, label: m.replace(/SM_Bld_/g, '') })
    x = x + w + gap
    depth = Math.max(depth, d)
  }
  return list
}

/** 28 栋的小镇片区样机（性能闸口）：民宅、铺面、小公寓混排，4 行，楼间 4 米、行间 8 米路 */
export function town28(): SynSlotDef[] {
  const m = [
    'SM_Bld_House_01', 'SM_Bld_House_02', 'SM_Bld_House_03', 'SM_Bld_Shop_01', 'SM_Bld_House_04', 'SM_Bld_House_05',
    'SM_Bld_Apartments_01', 'SM_Bld_House_06', 'SM_Bld_House_07',
    'SM_Bld_Shop_02', 'SM_Bld_House_08', 'SM_Bld_House_09', 'SM_Bld_House_10', 'SM_Bld_Apartments_02',
    'SM_Bld_House_01', 'SM_Bld_Shop_03',
    'SM_Bld_House_03', 'SM_Bld_House_05', 'SM_Bld_Apartments_03', 'SM_Bld_House_02', 'SM_Bld_House_06',
    'SM_Bld_House_04', 'SM_Bld_Apartments_04',
    'SM_Bld_House_09', 'SM_Bld_House_07', 'SM_Bld_Shop_01', 'SM_Bld_House_10', 'SM_Bld_House_08',
  ]
  return assignVariants(rows(m, -60.0, 18.0, 120.0, 4.0, 8.0), 28)
}

/**
 * 简单的确定性随机数（同一个种子每次摆出来一样，读档才对得上）；返回 1..n
 * 原版 st = (st * 1103515245 + 12345) & 0x7fffffff（64 位整数），只要低 31 位，所以用 Math.imul
 */
export function districtRng(seed: number): (n: number) => number {
  let st = (Math.imul(seed | 0, 1103515245) + 12345) & 0x7fffffff
  return (n: number) => {
    st = (Math.imul(st, 1103515245) + 12345) & 0x7fffffff
    return (st >> 8) % n + 1
  }
}

/**
 * 给一块地的每栋城市包楼挑变体：随机配色（0 原色 + 6 套）、左右镜像、朝向（保持占地：0↔180、90↔270）。
 * 规则：相邻（6 米内）的两栋不用同一模型同一配色。已经写了 pal / mirror 的不动；fixRot 的不转向（主楼朝马路）。
 * 原地改 list，返回 list（≈ Districts.AssignVariants）
 */
export function assignVariants<T extends SynSlotDef>(list: T[], seed: number): T[] {
  const R = districtRng(seed)
  const npal = PALETTES.length
  const box: number[][] = []
  list.forEach((b, i) => {
    const ix = SYNTY_INDEX[b.model]
    const [NX, NZ] = variantDims(ix.nx, ix.nz, b)
    box[i] = [b.x, b.z, b.x + NX * C, b.z + NZ * C]
  })
  const near = (i: number, j: number) => {
    const a = box[i], b = box[j]
    return a[0] < b[2] + 6 && b[0] < a[2] + 6 && a[1] < b[3] + 6 && b[1] < a[3] + 6
  }
  list.forEach((b, i) => {
    if (b.mirror === undefined || b.mirror === null) b.mirror = R(2) === 2
    const flip = R(2) === 2
    if (!b.fixRot) b.rot = ((b.rot ?? 0) + (flip ? 180 : 0)) % 360
    if (b.pal === undefined || b.pal === null) {
      let pick = 0
      for (let t = 0; t < 12; t++) {
        pick = R(npal + 1) - 1
        let clash = false
        for (let j = 0; j < i; j++) {
          if (list[j].model === b.model && list[j].pal === pick && near(i, j)) { clash = true; break }
        }
        if (!clash) break
      }
      b.pal = pick
    }
  })
  return list
}

/** 换色 / 镜像 / 朝向样机：一排同一栋楼（原色 + 6 套配色），第二排 4 个朝向 × 镜像 */
export function variantsShowcase(model?: string, ox?: number): SynSlotDef[] {
  model = model || 'SM_Bld_House_07'
  ox = ox ?? 0
  const ix = SYNTY_INDEX[model]
  const w = ix.nx * C, d = ix.nz * C
  const list: SynSlotDef[] = []
  let x = -((w + 3) * (PALETTES.length + 1)) / 2
  for (let p = 0; p <= PALETTES.length; p++) {
    list.push({ model, x: ox + x, z: 18.0, pal: p, label: p === 0 ? '原色' : PALETTES[p - 1].name })
    x = x + w + 3
  }
  x = -((Math.max(w, d) + 3) * 8) / 2
  for (let k = 0; k <= 7; k++) {
    const rot = (k % 4) * 90, mir = k >= 4
    list.push({ model, x: ox + x, z: 18.0 + d + 10, rot, mirror: mir, label: `${rot}°${mir ? ' 镜像' : ''}` })
    x = x + Math.max(w, d) + 3
  }
  return list
}

/** 按布局名取地块（存档里的 District.name；原版 Districts[name]()） */
export const DISTRICTS: Record<string, () => SynSlotDef[]> = {
  town28,
  variants: () => variantsShowcase(),
}
