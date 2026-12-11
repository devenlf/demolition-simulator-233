// ≈ Game/Gen/Parts.lua：6 种通用件（M3，第 5.3 节）：钢棚（车棚 / 料棚 / 雨棚 / 看台 / 宣传栏 / 传送廊 / 景观亭）、
// 圆柱（烟囱 / 储罐 / 粮仓 / 灯塔 / 广告塔）、塔吊、连廊、桥段（桥面 + 桥墩）、小盒子（板房 / 岗亭）；另有保留古树。
// 每个函数：(p 关卡里这一块的参数, cell 格子尺寸, seed) → { g: 格子, place: { x, y, z 格子原点（世界米）}, mats: 材质组 }
import { grid, GenGrid, K, maskRect } from './core'

/** 生成器的输出（原版返回 grid, place, materials 三个值） */
export interface GenMade {
  g: GenGrid
  place: { x: number, y: number, z: number }
  mats: GenMats
}
/** 材质组：种类名（wall / roof / slab / part / col / stair）→ { base 基础材质键, span 支撑跨度（格）, name 显示名 } */
export type GenMats = Record<string, { base?: string, span?: number, name?: string }>

const ROOFS = ['lightSteel', 'rust', 'green', 'blueGrey', 'red', 'roofDark']

/** 按种子挑一个（原版 list[(seed % #list) + 1]；种子都是正数） */
export function pick(seed: number, list: string[]): string {
  return list[seed % list.length]
}

/** 沿 [0, n-1] 均匀放柱子：间距不超过 step 格，两头必有 */
function spaced(n: number, step: number): number[] {
  const k = Math.max(1, Math.ceil((n - 1) / step))
  const out: number[] = []
  for (let i = 0; i <= k; i++) out.push(Math.floor(i * (n - 1) / k + 0.5))
  return out
}

//////////////////////////////////////////////////////////////// 钢棚家族
/** 平顶钢棚：钢柱（长边每 ≤4 米一根，进深大时中间加排），顶板一格厚 */
function canopyFlat(p: any, cell: number, seed: number): GenMade {
  const w = p.w, d = p.d, h = p.h ?? 3
  const g = grid(Math.max(2, Math.floor(w / cell + 0.5)), Math.max(3, Math.floor(h / cell + 0.5)) + 1,
    Math.max(2, Math.floor(d / cell + 0.5)), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const top = ny - 1
  const roof = pick(seed, ROOFS)
  const xs = spaced(nx, g.c(4.0, 2))
  const zs = (d > 4.5) ? spaced(nz, g.c(5.0, 2)) : [0, nz - 1]
  for (const x of xs) {
    for (const z of zs) g.box(x, x, 0, top - 1, z, z, K.COL, 'steel')
  }
  g.box(0, nx - 1, top, top, 0, nz - 1, K.ROOF, roof)
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: { col: { base: 'steel', name: '钢柱' }, roof: { base: 'sheet', span: 24, name: '棚顶' } } }
}

/** 看台：阶梯混凝土座位朝南，后排柱子撑一片雨棚 */
function bleacher(p: any, cell: number, seed: number): GenMade {
  const w = p.w, d = p.d, h = p.h ?? 4
  const g = grid(Math.floor(w / cell + 0.5), Math.floor(h / cell + 0.5) + 1, Math.floor(d / cell + 0.5), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const alongX = nx >= nz                 // 座位排沿长边，台阶朝短边方向升高
  const L = alongX ? nx : nz, Dn = alongX ? nz : nx
  /** 长边 a、短边 b 的盒子 */
  const box = (a0: number, a1: number, y0: number, y1: number, b0: number, b1: number, kind: number, paint?: string) => {
    if (alongX) g.box(a0, a1, y0, y1, b0, b1, kind, paint); else g.box(b0, b1, y0, y1, a0, a1, kind, paint)
  }
  const depth = g.c(0.8, 1), rise = g.c(0.4, 1)
  const tiers = Math.max(1, Math.floor(Dn / depth))
  for (let t = 0; t < tiers; t++) {
    const b0 = t * depth
    const yt = Math.min(ny - 3, (t + 1) * rise - 1)
    box(0, L - 1, 0, yt, b0, Math.min(Dn - 1, b0 + depth - 1), K.SLAB, (t % 2 === 0) ? 'concrete' : 'trim')
  }
  const top = ny - 1
  for (const a of spaced(L, g.c(4.0, 2))) box(a, a, 0, top - 1, Dn - 1, Dn - 1, K.COL, 'steel')
  box(0, L - 1, top, top, Math.max(0, Dn - g.c(4.0, 2)), Dn - 1, K.ROOF, pick(seed, ROOFS))
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: { slab: { base: 'concrete', name: '看台' }, col: { base: 'steel' },
    roof: { base: 'sheet', span: 24, name: '棚顶' } } }
}

/** 宣传栏：两三根柱子撑一块板，上面一道小檐 */
function billboard(p: any, cell: number, seed: number): GenMade {
  const w = p.w, h = p.h ?? 2.5
  const g = grid(Math.floor(w / cell + 0.5), Math.floor(h / cell + 0.5) + 1, Math.max(2, Math.floor((p.d ?? 1) / cell + 0.5)), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const zc = Math.floor(nz / 2)
  const b0 = g.c(0.8, 1)
  for (const x of spaced(nx, g.c(2.5, 2))) g.box(x, x, 0, ny - 2, zc, zc, K.COL, 'steel')
  g.box(0, nx - 1, b0, ny - 2, zc, zc, K.WALL, pick(seed, ['white', 'red', 'yellow', 'blueGrey']))
  g.box(0, nx - 1, ny - 1, ny - 1, 0, nz - 1, K.ROOF, 'roofDark')
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: { wall: { base: 'wood', span: 12, name: '宣传板' }, col: { base: 'steel' },
    roof: { base: 'sheet', span: 16 } } }
}

/** 传送廊：钢架撑起来的封闭廊道（上半截），每 5 米一榀 */
function gallery(p: any, cell: number, seed: number): GenMade {
  const w = p.w, d = p.d, h = p.h ?? 8
  const g = grid(Math.floor(w / cell + 0.5), Math.floor(h / cell + 0.5), Math.floor(d / cell + 0.5), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const bh = g.c(2.6, 3)
  const yb = ny - bh
  for (const x of spaced(nx, g.c(5.0, 2))) {
    g.box(x, x, 0, yb - 1, 0, 0, K.COL, 'steel')
    g.box(x, x, 0, yb - 1, nz - 1, nz - 1, K.COL, 'steel')
  }
  g.box(0, nx - 1, yb, yb, 0, nz - 1, K.SLAB, 'steel')
  g.box(0, nx - 1, yb + 1, ny - 2, 0, 0, K.WALL, 'lightSteel')
  g.box(0, nx - 1, yb + 1, ny - 2, nz - 1, nz - 1, K.WALL, 'lightSteel')
  g.box(0, 0, yb + 1, ny - 2, 1, nz - 2, K.WALL, 'lightSteel')
  g.box(nx - 1, nx - 1, yb + 1, ny - 2, 1, nz - 2, K.WALL, 'lightSteel')
  g.box(1, nx - 2, yb + 1, ny - 2, 1, nz - 2, K.AIR)
  g.box(0, nx - 1, ny - 1, ny - 1, 0, nz - 1, K.ROOF, pick(seed, ['rust', 'blueGrey', 'lightSteel']))
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: { col: { base: 'steel' }, slab: { base: 'steel', span: 24 },
    wall: { base: 'sheet', span: 20, name: '廊道铁皮' }, roof: { base: 'sheet', span: 20 } } }
}

/** 景观亭：四根柱子、尖顶（一圈圈往里收） */
function pavilion(p: any, cell: number, seed: number): GenMade {
  const w = p.w, d = p.d, h = p.h ?? 4
  const pad = 0.5
  const g = grid(Math.floor((w + pad * 2) / cell + 0.5), Math.floor((h + 2.0) / cell + 0.5), Math.floor((d + pad * 2) / cell + 0.5), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const o = g.c(pad, 1)
  const post = g.c(h * 0.62, 3)
  for (const x of [o, nx - 1 - o]) {
    for (const z of [o, nz - 1 - o]) g.box(x, x, 0, post, z, z, K.COL, 'red')
  }
  g.box(o, nx - 1 - o, 0, 0, o, nz - 1 - o, K.SLAB, 'stone')
  let y = post + 1, ring = 0
  while (ring * 2 < Math.min(nx, nz) && y < ny) {
    g.box(ring, nx - 1 - ring, y, y, ring, nz - 1 - ring, K.ROOF, pick(seed, ['roofDark', 'green', 'roofBrown']))
    ring++
    y++
  }
  return { g, place: { x: p.x - pad, y: 0, z: p.y - pad }, mats: { col: { base: 'wood', name: '亭柱' }, roof: { base: 'wood', span: 16, name: '亭顶' },
    slab: { base: 'concrete' } } }
}

/** 钢棚（按名字分：看台 / 宣传栏 / 传送廊 / 景观亭 / 其他平顶棚） */
export function canopy(p: any, cell: number, seed: number): GenMade {
  const name: string = p.label || ''
  if (name.includes('看台')) return bleacher(p, cell, seed)
  if (name.includes('宣传栏')) return billboard(p, cell, seed)
  if (name.includes('传送廊')) return gallery(p, cell, seed)
  if (name.includes('景观亭')) return pavilion(p, cell, seed)
  return canopyFlat(p, cell, seed)
}

//////////////////////////////////////////////////////////////// 圆柱家族
/** 圆环壳：半径 r(y)（米）、壁厚 t（格）（≈ Parts.RingShell） */
export function ringShell(g: GenGrid, cx: number, cz: number, rOf: (y: number) => number, y0: number, y1: number, t: number,
  kind: number, paintOf?: ((y: number, x: number, z: number) => string) | null): void {
  const c = g.cell
  for (let y = y0; y <= y1; y++) {
    const r = rOf(y)
    const ri = r - t * c
    const x0 = Math.max(0, Math.floor((cx - r) / c)), x1 = Math.min(g.nx - 1, Math.floor((cx + r) / c))
    const z0 = Math.max(0, Math.floor((cz - r) / c)), z1 = Math.min(g.nz - 1, Math.floor((cz + r) / c))
    for (let z = z0; z <= z1; z++) {
      const dz = (z + 0.5) * c - cz
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5) * c - cx
        const d2 = dx * dx + dz * dz
        if (d2 <= r * r && d2 > ri * ri) g.set(x, y, z, kind, paintOf ? paintOf(y, x, z) : null)
      }
    }
  }
}

/** 实心圆盘（每层；≈ Parts.Disc） */
export function disc(g: GenGrid, cx: number, cz: number, r: number, y: number, kind: number, paint?: string): void {
  const c = g.cell
  const z0 = Math.max(0, Math.floor((cz - r) / c)), z1 = Math.min(g.nz - 1, Math.floor((cz + r) / c))
  const x0 = Math.max(0, Math.floor((cx - r) / c)), x1 = Math.min(g.nx - 1, Math.floor((cx + r) / c))
  for (let z = z0; z <= z1; z++) {
    const dz = (z + 0.5) * c - cz
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5) * c - cx
      if (dx * dx + dz * dz <= r * r) g.set(x, y, z, kind, paint)
    }
  }
}

export function cylinder(p: any, cell: number, seed: number): GenMade {
  const style = p.style ?? 'tank'
  const r = p.r, h = p.h
  if (style === 'pole') {
    // 灯塔 / 广告塔：一根空心方钢杆，顶上一块灯架 / 广告牌
    const head = (p.label || '').includes('广告') ? { w: 4.0, h: 2.5, paint: pick(seed, ['red', 'yellow', 'white']) }
      : { w: 3.0, h: 1.5, paint: 'white' }
    const W = Math.max(r * 2, head.w) + 0.5
    const g = grid(Math.floor(W / cell + 0.5), Math.floor((h + 0.5) / cell + 0.5), Math.floor(W / cell + 0.5), cell)
    const nx = g.nx, ny = g.ny, nz = g.nz
    const s = Math.max(2, g.c(Math.min(1.2, r * 2)))
    const x0 = Math.floor((nx - s) / 2), z0 = Math.floor((nz - s) / 2)
    const hy = ny - g.c(head.h, 2) - 1
    for (let y = 0; y <= hy; y++) {
      for (let k2 = 0; k2 < s; k2++) {
        g.set(x0 + k2, y, z0, K.COL, 'steel'); g.set(x0 + k2, y, z0 + s - 1, K.COL, 'steel')
        g.set(x0, y, z0 + k2, K.COL, 'steel'); g.set(x0 + s - 1, y, z0 + k2, K.COL, 'steel')
      }
    }
    const hw = g.c(head.w / 2, 1)
    const cxg = Math.floor(nx / 2)
    g.box(cxg - hw, cxg + hw - 1, hy + 1, ny - 1, z0, z0 + s - 1, K.WALL, head.paint)
    return { g, place: { x: p.cx - W / 2, y: 0, z: p.cy - W / 2 }, mats: { col: { base: 'steel', span: 24, name: '钢杆' },
      wall: { base: 'sheet', span: 40, name: '灯架' } } }
  }
  const pad = 0.25
  const W = r * 2 + pad * 2
  const g = grid(Math.floor(W / cell + 0.5) + 1, Math.floor((h + 1.5) / cell + 0.5), Math.floor(W / cell + 0.5) + 1, cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const cx = nx * cell / 2, cz = nz * cell / 2
  const hy = Math.floor(h / cell + 0.5) - 1
  let mats: GenMats
  if (style === 'chimney') {
    // 烟囱：下粗上细，顶上红白相间的箍
    const t = g.c(0.45, 1)
    const body = pick(seed, ['brick', 'concrete', 'rust'])
    const band = g.c(2.0, 2)
    ringShell(g, cx, cz, (y) => r * (1.0 - 0.3 * y / Math.max(1, hy)), 0, hy, t, K.WALL,
      (y) => {
        if (y > hy * 0.75) return (Math.floor(y / band) % 2 === 0) ? 'red' : 'white'
        return body
      })
    disc(g, cx, cz, r, 0, K.SLAB, 'concrete')
    mats = { wall: { base: h > 40 ? 'rc' : 'brick', span: 12, name: '烟囱壁' }, slab: { base: 'concrete' } }
  } else {
    // 储罐 / 粮仓：直筒 + 锥顶
    const t = g.c(style === 'silo' ? 0.4 : 0.25, 1)
    const body = style === 'silo' ? pick(seed, ['concrete', 'stone', 'white']) : pick(seed, ['white', 'lightSteel', 'cream'])
    const roofY = Math.floor(hy * 0.86)
    ringShell(g, cx, cz, () => r, 0, roofY, t, K.WALL, () => body)
    disc(g, cx, cz, r, 0, K.SLAB, 'concrete')
    let rr = r
    let y = roofY + 1
    while (rr > cell && y < ny) {
      disc(g, cx, cz, rr, y, K.ROOF, style === 'silo' ? 'roofDark' : 'lightSteel')
      rr = rr - cell * 1.6
      y++
    }
    // 里面不是房间：中间那些格子保持屋外（0），砸穿了才看得见；大罐 / 粮仓中间一根柱子撑顶
    if (r > 2.5) {
      disc(g, cx, cz, 0.4, 0, K.COL, 'concrete')
      for (let yy = 1; yy <= y; yy++) disc(g, cx, cz, 0.4, yy, K.COL, 'concrete')
    }
    mats = style === 'silo' ? { wall: { base: 'concrete', span: 14, name: '仓壁' }, roof: { base: 'concrete', span: 16 } }
      : { wall: { base: 'sheet', span: 20, name: '罐壁' }, roof: { base: 'sheet', span: 20 } }
  }
  return { g, place: { x: p.cx - nx * cell / 2, y: 0, z: p.cy - nz * cell / 2 }, mats }
}

//////////////////////////////////////////////////////////////// 塔吊
export function crane(p: any, cell: number, seed: number): GenMade {
  cell = Math.max(cell, 0.5)               // 起重臂要伸 18 米：0.25 米格撑不到（支撑最多传 40 格）
  const h = p.h ?? 40
  const jib = Math.min(18.0, h * 0.5)
  const cjib = Math.min(8.0, h * 0.2)
  const mast = 1.6
  const W = jib + cjib + mast
  const g = grid(Math.floor(W / cell + 0.5) + 1, Math.floor((h + 4) / cell + 0.5), Math.max(4, Math.floor(2.4 / cell + 0.5)), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const ms = g.c(mast, 2)
  const mx0 = g.c(cjib)
  const mz0 = Math.floor((nz - ms) / 2)
  const ytop = g.c(h) - 1
  // 塔身：空心方格架（四条边），每 2 米一道横杆
  const tie = g.c(2.0, 2)
  for (let y = 0; y <= ytop; y++) {
    for (let k2 = 0; k2 < ms; k2++) {
      if (k2 === 0 || k2 === ms - 1 || y % tie === 0) {
        g.set(mx0 + k2, y, mz0, K.COL, 'yellow'); g.set(mx0 + k2, y, mz0 + ms - 1, K.COL, 'yellow')
        g.set(mx0, y, mz0 + k2, K.COL, 'yellow'); g.set(mx0 + ms - 1, y, mz0 + k2, K.COL, 'yellow')
      }
    }
  }
  // 起重臂（朝东）+ 平衡臂（朝西，带配重）+ 司机室 + 塔帽
  const jy = ytop + 1
  g.box(0, nx - 1, jy, jy + 1, mz0, mz0 + ms - 1, K.COL, 'yellow')
  g.box(0, g.c(2.5, 2), jy + 2, jy + 1 + g.c(1.5, 2), mz0, mz0 + ms - 1, K.WALL, 'concrete')      // 配重压在平衡臂上
  g.box(mx0 + ms, mx0 + ms + g.c(1.6, 2), jy - g.c(2.2, 3), jy - 1, mz0, mz0 + ms - 1, K.WALL, 'white')   // 司机室贴着塔身
  g.box(mx0, mx0 + ms - 1, jy + 2, Math.min(ny - 1, jy + g.c(3.0, 3)), mz0, mz0 + ms - 1, K.COL, 'yellow')
  return { g, place: { x: p.cx - (mx0 + ms / 2) * cell, y: 0, z: p.cy - nz * cell / 2 },
    mats: { col: { base: 'steel', span: 80, name: '塔吊钢架' }, wall: { base: 'concrete', span: 40, name: '配重' } } }
}

//////////////////////////////////////////////////////////////// 连廊 / 桥面 / 桥墩
/** 连廊：架在两栋楼之间的一截封闭走廊（底在 z0 层高） */
export function link(p: any, cell: number, seed: number): GenMade {
  const S = 3.3
  const h = (p.f ?? 1) * S
  const g = grid(Math.floor(p.w / cell + 0.5), Math.floor(h / cell + 0.5) + 2, Math.floor(p.d / cell + 0.5), cell)
  const m = maskRect(g, 0, 0, p.w, p.d)
  g.shell(m, { floors: p.f ?? 1, wall: pick(seed, ['white', 'cream', 'blueGrey']), roof: 'roofDark', doors: 0,
    winEvery: 2.0, winW: 1.5, stairs: 0, parapet: false })
  // 连廊两头是通的（接楼）：长边方向的两端墙开成门洞
  const along = p.w >= p.d
  const S2 = g.c(S, 3)
  for (let f = 0; f < (p.f ?? 1); f++) {
    for (let y = f * S2 + 1; y <= f * S2 + S2 - 1; y++) {
      if (along) {
        for (let z = 1; z <= g.nz - 2; z++) { g.set(0, y, z, K.OPEN); g.set(g.nx - 1, y, z, K.OPEN) }
      } else {
        for (let x = 1; x <= g.nx - 2; x++) { g.set(x, y, 0, K.OPEN); g.set(x, y, g.nz - 1, K.OPEN) }
      }
    }
  }
  // 连廊两头挂在两边楼上（District 跨楼支撑），中间靠跨度撑：跨度 40 → 0.25 米格能伸 10 米，20 米以内的连廊两头够得着
  return { g, place: { x: p.x, y: (p.z0 ?? 1) * S, z: p.y }, mats: { wall: { base: 'concrete', span: 40, name: '连廊' },
    slab: { base: 'rc', span: 40, name: '连廊楼板' }, roof: { base: 'rc', span: 40 } } }
}

/** 桥面：一块厚板 + 两边护栏（底在 z0 层高） */
export function deck(p: any, cell: number, seed: number): GenMade {
  const S = 3.3
  const th = p.h ?? 1.5
  const g = grid(Math.floor(p.w / cell + 0.5), Math.floor((th + 1.1) / cell + 0.5), Math.floor(p.d / cell + 0.5), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const ty = g.c(th, 1) - 1
  g.box(0, nx - 1, 0, ty, 0, nz - 1, K.SLAB, 'concrete')
  g.box(0, nx - 1, ty, ty, 1, nz - 2, K.ROOF, 'dark')
  // 中间一道黄线
  const along = p.w >= p.d
  if (along) g.box(0, nx - 1, ty, ty, Math.floor(nz / 2), Math.floor(nz / 2), K.ROOF, 'yellow')
  else g.box(Math.floor(nx / 2), Math.floor(nx / 2), ty, ty, 0, nz - 1, K.ROOF, 'yellow')
  if (along) {
    g.box(0, nx - 1, ty + 1, ny - 1, 0, 0, K.WALL, 'concrete'); g.box(0, nx - 1, ty + 1, ny - 1, nz - 1, nz - 1, K.WALL, 'concrete')
  } else {
    g.box(0, 0, ty + 1, ny - 1, 0, nz - 1, K.WALL, 'concrete'); g.box(nx - 1, nx - 1, ty + 1, ny - 1, 0, nz - 1, K.WALL, 'concrete')
  }
  return { g, place: { x: p.x, y: (p.z0 ?? 0) * S, z: p.y }, mats: { slab: { base: 'rc', span: 40, name: '桥面' }, roof: { base: 'rc', span: 40 },
    wall: { base: 'concrete', name: '护栏' } } }
}

/** 桥墩：实心混凝土墩 */
export function pier(p: any, cell: number, seed: number): GenMade {
  const h = (p.f ?? 2) * 3.3
  const g = grid(Math.floor(p.w / cell + 0.5), Math.floor(h / cell + 0.5), Math.floor(p.d / cell + 0.5), cell)
  g.box(0, g.nx - 1, 0, g.ny - 1, 0, g.nz - 1, K.COL, 'concrete')
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: { col: { base: 'rc', name: '桥墩' } } }
}

//////////////////////////////////////////////////////////////// 小盒子：板房 / 岗亭
export function box(p: any, cell: number, seed: number): GenMade {
  const w = p.w, d = p.d
  const f = p.f ?? 1
  const small = w * d < 10
  const S = small ? Math.max(2.6, (p.h ?? 3) - 0.3) : 3.0
  const g = grid(Math.floor(w / cell + 0.5), Math.floor((f * S + 0.6) / cell + 0.5) + 1, Math.floor(d / cell + 0.5), cell)
  const m = maskRect(g, 0, 0, w, d)
  const wall = small ? 'white' : pick(seed, ['white', 'blueGrey', 'cream', 'lightSteel'])
  g.shell(m, { floors: f, storey: g.c(S, 3), wall, roof: small ? 'red' : 'blueGrey',
    winEvery: small ? 1.0 : 2.4, winW: small ? 0.75 : 1.2, winH: 1.0, stairs: 0, parapet: false })
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: { wall: { base: 'sheet', span: 16, name: '彩钢板' }, roof: { base: 'sheet', span: 20 },
    slab: { base: 'wood', span: 16 } } }
}

//////////////////////////////////////////////////////////////// 保留古树（精准拆除的保护对象）
export function tree(p: any, cell: number, seed: number): GenMade {
  const r = p.r ?? 2.5
  const h = r * 2 + 3.0
  const W = r * 2 + 0.5
  const g = grid(Math.floor(W / cell + 0.5), Math.floor(h / cell + 0.5), Math.floor(W / cell + 0.5), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const cx = nx * cell / 2, cz = nz * cell / 2
  const trunkH = g.c(3.0, 4)
  for (let y = 0; y <= trunkH + 2; y++) disc(g, cx, cz, 0.45, y, K.COL, 'wood')
  const cy = (trunkH + (ny - trunkH) / 2) * cell
  for (let y = trunkH; y < ny; y++) {
    const dy = (y + 0.5) * cell - cy
    const rr2 = r * r - dy * dy * 1.6
    if (rr2 > 0) disc(g, cx, cz, Math.sqrt(rr2), y, K.WALL, 'green')
  }
  return { g, place: { x: p.cx - nx * cell / 2, y: 0, z: p.cy - nz * cell / 2 }, mats: { col: { base: 'wood', span: 12, name: '树干' },
    wall: { base: 'wood', span: 16, name: '树冠' } } }
}
