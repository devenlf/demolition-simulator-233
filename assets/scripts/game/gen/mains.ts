// ≈ Game/Gen/Mains.lua：8 种定制主楼（M3，第 5.2 节）：塔楼、裙楼、异形板楼（多边形 / 内院 / 拼合 / 弧形 / 退台）、看台环、
// 大跨钢结构、冷却塔、钟楼、古戏台。外观统一用城市包色板（core.SW）；楼里有楼板、房间、柱网、楼梯（0.5 米格以下），能进能爬。
// 每个函数：(p 关卡里这一块的参数, cell, seed) → { g, place, mats }
import { arr } from '../lua-compat'
import { grid, K, maskPolys, maskRect, mod, WALLS } from './core'
import { GenMade, GenMats, pick, ringShell } from './parts'

const STOREY = 3.3

/** 楼体材质（混凝土框架楼）。楼板 / 屋面跨度放大到 40（支撑按格子横走、斜着算两步，6 米柱网的板中间才撑得住） */
const FRAME: GenMats = {
  wall: { base: 'concrete', span: 14, name: '外墙' }, slab: { base: 'rc', span: 40, name: '楼板' },
  roof: { base: 'rc', span: 40, name: '屋面' }, col: { base: 'rc', name: '柱' }, stair: { base: 'concrete', span: 20 },
}

/** 多边形外接框 */
function bbox(polys: number[][][]): [number, number, number, number] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  for (const r of polys) {
    for (const pt of r) {
      if (pt[0] < x0) x0 = pt[0]
      if (pt[0] > x1) x1 = pt[0]
      if (pt[1] < z0) z0 = pt[1]
      if (pt[1] > z1) z1 = pt[1]
    }
  }
  return [x0, z0, x1, z1]
}

/** 把世界坐标的多边形挪到格子原点（ox, oz）下 */
function shift(polys: number[][][], ox: number, oz: number): number[][][] {
  return arr<number[][]>(polys).map(r => r.map(pt => [pt[0] - ox, pt[1] - oz]))
}

//////////////////////////////////////////////////////////////// 塔楼
export function tower(p: any, cell: number, seed: number): GenMade {
  const f = p.f ?? 12
  const pad = 1.0                      // 南面阳台挑出 1 米
  const hTop = f * STOREY + 4.5        // 屋顶机房
  const g = grid(Math.floor(p.w / cell + 0.5), Math.floor(hTop / cell + 0.5) + 2, Math.floor((p.d + pad) / cell + 0.5), cell)
  const pz = g.c(pad)
  const m = maskRect(g, 0, pad, p.w, p.d)
  const wall = pick(seed, WALLS)
  const info = g.shell(m, { floors: f, wall, roof: 'roofDark', cols: 6.0, stairs: cell <= 0.5 ? f : 0,
    doors: 2, winEvery: 2.6, winW: 1.4 })
  // 阳台：南面每层每隔一扇窗一个，楼板挑出、前面一道矮墙
  const S = info.storey
  const P = g.c(2.6, 3) * 2
  const half = Math.floor(P / 2)
  for (let fl = 1; fl <= f - 1; fl++) {
    const yb = fl * S
    for (let x = 1; x <= g.nx - 2; x++) {
      const xm = x % P
      if (xm >= 1 && xm <= half) {
        for (let z = 0; z < pz; z++) g.set(x, yb, z, K.SLAB, 'trim')
        g.set(x, yb + 1, 0, K.WALL, 'white')
        if (xm === 1 || xm === half) { for (let z = 0; z < pz; z++) g.set(x, yb + 1, z, K.WALL, 'white') }
      }
    }
  }
  // 屋顶机房（压在楼梯间上）
  const st = info.stair
  const mx0 = (st ? st.x : Math.floor(g.nx / 2) - 3) - 1, mz0 = (st ? st.z : pz + 2) - 1
  const mx1 = mx0 + (st ? st.w : 6) + 1, mz1 = mz0 + (st ? st.l : 6) + 1
  const yt = info.top
  const mh = g.c(3.0, 3)
  g.box(mx0, mx1, yt + 1, yt + mh, mz0, mz1, K.WALL, 'trim')
  g.box(mx0 + 1, mx1 - 1, yt + 1, yt + mh - 1, mz0 + 1, mz1 - 1, K.AIR)
  g.box(mx0, mx1, yt + mh + 1, yt + mh + 1, mz0, mz1, K.ROOF, 'roofDark')
  // 原版：(p.z0 or 0) > 0 and p.baseY or 0（baseY 没有时也是 0）
  return { g, place: { x: p.x, y: (p.z0 ?? 0) > 0 ? (p.baseY ?? 0) : 0, z: p.y - pad }, mats: FRAME }
}

//////////////////////////////////////////////////////////////// 裙楼（3 层商场，一楼整面橱窗）
export function podium(p: any, cell: number, seed: number): GenMade {
  const f = p.f ?? 3
  const S = 4.5
  const g = grid(Math.floor(p.w / cell + 0.5), Math.floor((f * S + 1.5) / cell + 0.5), Math.floor(p.d / cell + 0.5), cell)
  const m = maskRect(g, 0, 0, p.w, p.d)
  g.shell(m, { floors: f, storey: g.c(S, 4), wall: pick(seed, ['stone', 'beige', 'cream', 'cement']), roof: 'roofDark',
    cols: 6.0, shopFront: true, winEvery: 4.0, winW: 3.0, winH: 1.8, doors: 2, stairs: cell <= 0.5 ? f : 0 })
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: FRAME }
}

/** 裙楼屋顶的高度（米）：站在上面的塔楼从这里起（≈ Mains.PodiumTop） */
export function podiumTop(pod: any, cell: number): number {
  const S = Math.max(4, Math.floor(4.5 / cell + 0.5))
  return ((pod.f ?? 3) * S + 1) * cell
}

//////////////////////////////////////////////////////////////// 异形板楼：多边形 / 内院 / 拼合 / 弧形 / 退台
export function shaped(p: any, cell: number, seed: number): GenMade {
  const wall = pick(seed, WALLS)
  if (p.form === 'terrace') {
    // 退台：底座矩形 + 一阶阶更高的矩形（各自的层数），每格取最高的那一阶
    const steps = arr<any>(p.steps)
    let top = p.f
    for (const s of steps) if (s.f > top) top = s.f
    const g = grid(Math.floor(p.w / cell + 0.5), Math.floor((top * STOREY + 2) / cell + 0.5), Math.floor(p.d / cell + 0.5), cell)
    const m = maskRect(g, 0, 0, p.w, p.d)
    const fl = new Int32Array(g.nx * g.nz)
    for (const key of m.list) fl[key] = p.f
    for (const s of steps) {
      const sl = maskRect(g, s.x - p.x, s.y - p.y, s.w, s.d).list
      for (const key of sl) if (s.f > fl[key]) fl[key] = s.f
    }
    g.shell(m, { floorsAt: fl, wall, roof: 'roofDark', cols: 6.0, doors: 2, stairs: cell <= 0.5 ? top : 0 })
    return { g, place: { x: p.x, y: 0, z: p.y }, mats: FRAME }
  }
  const [x0, z0, x1, z1] = bbox(p.polys)
  const g = grid(Math.floor((x1 - x0) / cell + 0.5) + 1, Math.floor(((p.f ?? 5) * STOREY + 2) / cell + 0.5),
    Math.floor((z1 - z0) / cell + 0.5) + 1, cell)
  const holes = arr<number[][]>(p.holes)
  const m = maskPolys(g, shift(p.polys, x0, z0), holes.length > 0 ? shift(holes, x0, z0) : null)
  g.shell(m, { floors: p.f ?? 5, wall, roof: 'roofDark', cols: 6.0, doors: 2, stairs: cell <= 0.5 ? (p.f ?? 5) : 0 })
  return { g, place: { x: x0, y: 0, z: z0 }, mats: FRAME }
}

//////////////////////////////////////////////////////////////// 看台环：环形几层的大厅 + 顶上朝场心一级级降下去的座位
export function stand(p: any, cell: number, seed: number): GenMade {
  const f = p.f ?? 4
  const r0 = p.r0, r1 = p.r1
  const tierH = 0.45
  const tiers = Math.floor((r1 - r0) / 0.9)
  const H = f * STOREY + tiers * tierH + 2
  const D = r1 * 2
  const g = grid(Math.floor(D / cell + 0.5) + 1, Math.floor(H / cell + 0.5), Math.floor(D / cell + 0.5) + 1, cell)
  const cx = g.nx * cell / 2, cz = g.nz * cell / 2
  const circle = (r: number, n: number): number[][] => {
    const out: number[][] = []
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * i / n
      out.push([cx + r * Math.cos(a), cz + r * Math.sin(a)])
    }
    return out
  }
  const m = maskPolys(g, [circle(r1, 96)], [circle(r0, 96)])
  const info = g.shell(m, { floors: f, wall: pick(seed, ['cement', 'stone', 'white']), roof: 'concrete', cols: 6.0,
    doors: 2, stairs: cell <= 0.5 ? f : 0, parapet: false })
  // 座位：屋面以上一级级升高的踏步（只有踏面和踢面那一格），每 6 米一道实心肋墙从屋面撑到踏步
  const yt = info.top
  const rise = Math.max(1, g.c(tierH))
  const seat = pick(seed, ['red', 'blueGrey', 'green'])
  for (const key of m.list) {
    const x = key % g.nx, z = Math.floor(key / g.nx)
    const dx = (x + 0.5) * cell - cx, dz = (z + 0.5) * cell - cz
    const rr = Math.sqrt(dx * dx + dz * dz)
    const t = Math.floor((rr - r0) / 0.9)
    if (t >= 0) {
      const top = Math.min(g.ny - 1, yt + t * rise)
      const ang = Math.atan2(dz, dx) * rr
      const rib = mod(ang, 6.0) < cell * 1.5          // 角度可能是负的：Lua 取模
      const y0 = rib ? (yt + 1) : Math.max(yt + 1, top - rise)
      for (let y = y0; y <= top; y++) {
        g.set(x, y, z, rib ? K.COL : K.SLAB, (y === top && t % 2 === 1) ? seat : 'concrete')
      }
    }
  }
  return { g, place: { x: p.cx - cx, y: 0, z: p.cy - cz }, mats: FRAME }
}

//////////////////////////////////////////////////////////////// 大跨钢结构（车间 / 库房 / 大棚）：钢柱 + 桁架 + 铁皮墙 + 高窗 + 行车
export function hall(p: any, cell: number, seed: number): GenMade {
  const w = p.w, d = p.d, h = p.h ?? 12
  const g = grid(Math.floor(w / cell + 0.5), Math.floor((h + 1) / cell + 0.5), Math.floor(d / cell + 0.5), cell)
  const nx = g.nx, nz = g.nz
  const top = g.c(h) - 1
  const longX = w >= d
  const L = longX ? nx : nz, Sp = longX ? nz : nx       // 长向 / 跨向（格）
  const wallP = pick(seed, ['lightSteel', 'blueGrey', 'cream', 'cement'])
  // 外墙：下 1.2 米砖墙、上面铁皮、顶下一道高窗
  const dado = g.c(1.2, 1)
  const winY0 = top - g.c(2.2, 2), winY1 = top - g.c(0.8, 1)
  const winP = g.c(3.0, 3)
  const wallCell = (x: number, y: number, z: number, along: number) => {
    let kind = K.WALL, paint: string | null = wallP
    if (y < dado) paint = 'brick'
    if (y >= winY0 && y <= winY1 && (along % winP) !== 0) { kind = K.GLASS; paint = null }
    g.set(x, y, z, kind, paint)
  }
  for (let y = 0; y <= top - 1; y++) {
    for (let x = 0; x < nx; x++) { wallCell(x, y, 0, x); wallCell(x, y, nz - 1, x) }
    for (let z = 1; z <= nz - 2; z++) { wallCell(0, y, z, z); wallCell(nx - 1, y, z, z) }
  }
  g.box(1, nx - 2, 0, 0, 1, nz - 2, K.SLAB, 'concrete')
  g.box(1, nx - 2, 1, top - 1, 1, nz - 2, K.AIR)
  // 柱：墙上每 ≤10 米一根；跨度超过 24 米加中间柱列（三跨）
  const colStep = g.c(10.0, 4)
  const rows: number[] = [0, Sp - 1]
  const nSpan = Math.max(1, Math.ceil((Sp * cell) / 12.0))
  for (let k2 = 1; k2 <= nSpan - 1; k2++) rows.push(Math.floor(k2 * (Sp - 1) / nSpan + 0.5))
  const posL: number[] = []
  const nL = Math.ceil((L - 1) / colStep)
  for (let i = 0; i <= nL; i++) posL.push(Math.min(L - 1, i * colStep))
  for (const a of posL) {
    for (const b of rows) {
      const x = longX ? a : b, z = longX ? b : a
      g.box(x, x, 1, top - 1, z, z, K.COL, 'steel')
    }
    // 桁架：沿跨向一道，挂在柱顶下
    for (let b = 0; b < Sp; b++) {
      const x = longX ? a : b, z = longX ? b : a
      g.set(x, top - 1, z, K.COL, 'steel')
    }
  }
  // 行车：两条轨道梁（长向，0.7 高）+ 一台横跨的行车
  const ry = Math.floor(top * 0.7)
  const r1 = 1, r2 = Sp - 2
  for (let a = 0; a < L; a++) {
    for (const b of [r1, r2]) {
      const x = longX ? a : b, z = longX ? b : a
      g.set(x, ry, z, K.COL, 'steel')
    }
  }
  const ca = Math.floor(L / 3)
  for (let b = r1; b <= r2; b++) {
    for (let da = 0; da <= 1; da++) {
      const x = longX ? (ca + da) : b, z = longX ? b : (ca + da)
      g.set(x, ry + 1, z, K.PART, 'yellow')
    }
  }
  // 屋面
  g.box(0, nx - 1, top, top, 0, nz - 1, K.ROOF, pick(seed, ['rust', 'roofDark', 'blueGrey']))
  // 两头大门（4 米宽、5 米高）
  const dw = g.c(4.0, 2), dh = Math.min(top - 2, g.c(5.0, 3))
  const mid = Math.floor(Sp / 2)
  const b0 = mid - Math.floor(dw / 2)
  for (let y = 1; y <= dh; y++) {
    for (let b = b0; b <= b0 + dw - 1; b++) {
      if (longX) { g.set(0, y, b, K.OPEN); g.set(nx - 1, y, b, K.OPEN) }
      else { g.set(b, y, 0, K.OPEN); g.set(b, y, nz - 1, K.OPEN) }
    }
  }
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: {
    wall: { base: 'sheet', span: 16, name: '铁皮墙' }, col: { base: 'steel', span: 40, name: '钢柱 / 桁架' },
    roof: { base: 'sheet', span: 80, name: '屋面板' }, slab: { base: 'concrete' },
    part: { base: 'steel', span: 80, name: '行车' },
  } }
}

//////////////////////////////////////////////////////////////// 冷却塔：双曲线薄壳，底下一圈斜撑开口
export function cooling(p: any, cell: number, seed: number): GenMade {
  const r = p.r, h = p.h ?? 45
  const W = r * 2 + 1
  const g = grid(Math.floor(W / cell + 0.5), Math.floor(h / cell + 0.5) + 1, Math.floor(W / cell + 0.5), cell)
  const cx = g.nx * cell / 2, cz = g.nz * cell / 2
  const yt = Math.floor(h / cell + 0.5) - 1
  const rt = r * 0.62, rTop = r * 0.68
  const throat = yt * 0.78
  const rOf = (y: number): number => {
    if (y <= throat) {
      const k2 = (throat - y) / throat
      return rt + (r - rt) * k2 * k2
    }
    const k2 = (y - throat) / Math.max(1, yt - throat)
    return rt + (rTop - rt) * k2 * k2
  }
  const legs = g.c(4.0, 3)
  const t = g.c(0.9, 2)          // 壳至少 2 格厚：一层层的圆环才上下连得住
  const white = yt - g.c(2.0, 2)
  ringShell(g, cx, cz, rOf, legs, yt, t, K.WALL, (y) => y > white ? 'white' : 'concrete')
  // 底下的斜撑：一圈柱子，柱间是开口
  const n = Math.max(12, Math.floor(2 * Math.PI * r / 3.0))
  const rl = rOf(legs) - t * cell * 0.5          // 柱子立在壳壁正下方（和上面的壳连着）
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * i / n
    const x = Math.floor((cx + rl * Math.cos(a)) / cell)
    const z = Math.floor((cz + rl * Math.sin(a)) / cell)
    for (let y = 0; y < legs; y++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) g.set(x + dx, y, z + dz, K.COL, 'concrete')
      }
    }
  }
  return { g, place: { x: p.cx - cx, y: 0, z: p.cy - cz }, mats: { wall: { base: 'rc', span: 40, name: '塔壳' }, col: { base: 'rc', name: '斜撑' } } }
}

//////////////////////////////////////////////////////////////// 钟楼：方塔 + 四面钟 + 钟亭 + 尖顶
export function clock(p: any, cell: number, seed: number): GenMade {
  const f = p.f ?? 10
  const face = 2.2                     // 钟面半径（米，最多到墙宽一半）
  const H = f * STOREY + 4.0 + p.w * 0.7 + 1
  const g = grid(Math.floor(p.w / cell + 0.5), Math.floor(H / cell + 0.5), Math.floor(p.d / cell + 0.5), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const m = maskRect(g, 0, 0, p.w, p.d)
  const wall = pick(seed, ['brick', 'stone', 'cream'])
  const info = g.shell(m, { floors: f, wall, roof: 'trim', winEvery: 2.5, winW: 0.75, winH: 1.5, doors: 1,
    stairs: cell <= 0.5 ? f : 0, parapet: false, cols: 4.0 })
  const yb = info.top
  // 钟亭：四角柱 + 拱洞
  const bh = g.c(4.0, 4)
  const pier = g.c(2.0, 3)               // 每 2 米一根墩子，墩子之间是 1 米宽的拱洞
  for (let y = yb + 1; y <= yb + bh; y++) {
    const arch = y <= yb + bh - 2
    for (let x = 0; x < nx; x++) {
      for (const z of [0, nz - 1]) {
        const open = arch && x > 1 && x < nx - 2 && (x % pier) !== 0
        g.set(x, y, z, open ? K.OPEN : K.WALL, wall)
      }
    }
    for (let z = 1; z <= nz - 2; z++) {
      for (const x of [0, nx - 1]) {
        const open = arch && z > 1 && z < nz - 2 && (z % pier) !== 0
        g.set(x, y, z, open ? K.OPEN : K.WALL, wall)
      }
    }
  }
  g.box(1, nx - 2, yb + bh, yb + bh, 1, nz - 2, K.SLAB, 'trim')       // 钟亭顶板（尖顶坐在上面）
  // 四面钟（画在最上面一层的外墙上）：白钟面 + 两根指针
  const fr = Math.min(face, p.w * 0.5 - cell * 2)
  const cy = (yb - Math.floor(info.storey / 2)) * cell + cell / 2
  const clockFace = (get: (a: number) => [number, number]) => {   // get(a) → x, z（a 沿墙的格）
    const n = (nx >= nz) ? nx : nz
    const ca = n * cell / 2
    for (let a = 0; a < n; a++) {
      for (let y = yb - info.storey + 1; y <= yb - 1; y++) {
        const da = (a + 0.5) * cell - ca, dy = (y + 0.5) * cell - cy
        const [x, z] = get(a)
        if (da * da + dy * dy <= fr * fr) {
          const hand = (Math.abs(da) < cell * 0.6 && dy > 0 && dy < fr * 0.8) || (Math.abs(dy) < cell * 0.6 && da > 0 && da < fr * 0.6)
          g.set(x, y, z, K.WALL, hand ? 'dark' : 'white')
        }
      }
    }
  }
  clockFace(a => [a, 0])
  clockFace(a => [a, nz - 1])
  clockFace(a => [0, a])
  clockFace(a => [nx - 1, a])
  // 尖顶：一圈圈往里收（原版同一层画了两遍，结果一样）
  let y = yb + bh + 1, ring = 0
  const spire = pick(seed, ['green', 'roofDark', 'roofBrown'])
  while (ring * 2 < Math.min(nx, nz) && y < ny) {
    g.box(ring, nx - 1 - ring, y, y, ring, nz - 1 - ring, K.ROOF, spire)
    ring++
    y++
  }
  return { g, place: { x: p.x, y: 0, z: p.y }, mats: { wall: { base: 'brick', span: 16, name: '塔身' }, slab: { base: 'rc', span: 40 },
    roof: { base: 'concrete', span: 40, name: '尖顶' }, col: { base: 'rc' }, stair: { base: 'concrete', span: 20 } } }
}

//////////////////////////////////////////////////////////////// 古戏台（文物，保留）：石台基、红柱、后墙、檐口起翘的大屋顶
export function stage(p: any, cell: number, seed: number): GenMade {
  const pad = 1.2                       // 屋檐挑出
  const w = p.w, d = p.d
  const H = 1.2 + 3.6 + 3.5
  const g = grid(Math.floor((w + pad * 2) / cell + 0.5), Math.floor(H / cell + 0.5) + 1, Math.floor((d + pad * 2) / cell + 0.5), cell)
  const nx = g.nx, ny = g.ny, nz = g.nz
  const o = g.c(pad)
  const x0 = o, x1 = nx - 1 - o, z0 = o, z1 = nz - 1 - o
  const base = g.c(1.2, 2)
  // 台基：一圈石墙 + 台面 + 每 3 米一个墩子（不做实心，省格子）
  g.box(x0, x1, 0, base - 1, z0, z1, K.SLAB, 'stone')
  const pier = g.c(3.0, 4)
  for (let x = x0 + 1; x <= x1 - 1; x++) {
    for (let z = z0 + 1; z <= z1 - 1; z++) {
      if (!((x - x0) % pier === 0 && (z - z0) % pier === 0)) {
        for (let y = 0; y <= base - 2; y++) g.set(x, y, z, K.OUT)
      }
    }
  }
  const colH = base + g.c(3.6, 4)
  // 前排 4 根红柱、后墙（木板，带门）
  for (let i = 0; i <= 3; i++) {
    const x = x0 + Math.floor(i * (x1 - x0) / 3 + 0.5)
    g.box(x, x, base, colH, z0, z0, K.COL, 'red')
    g.box(x, x, base, colH, z1 - 2, z1 - 2, K.COL, 'red')
  }
  g.box(x0, x1, base, colH, z1, z1, K.WALL, 'wood')
  g.box(x0, x0, base, colH, z0 + 1, z1 - 1, K.WALL, 'wood')
  g.box(x1, x1, base, colH, z0 + 1, z1 - 1, K.WALL, 'wood')
  // 额枋（红梁一圈）
  g.box(x0, x1, colH + 1, colH + 1, z0, z1, K.WALL, 'red')
  g.box(x0 + 1, x1 - 1, colH + 1, colH + 1, z0 + 1, z1 - 1, K.SLAB, 'wood')
  // 屋顶：空心的一圈圈往里收（最下一圈从檐口一直盖到梁上），四角起翘（角上多一格）
  let y = colH + 2, ring = 0
  const band = (r: number, wdt: number, yy: number) => {
    for (let x = r; x <= nx - 1 - r; x++) {
      for (let z = r; z <= nz - 1 - r; z++) {
        if (x < r + wdt || x > nx - 1 - r - wdt || z < r + wdt || z > nz - 1 - r - wdt) g.set(x, yy, z, K.ROOF, 'roofDark')
      }
    }
  }
  while (ring * 2 < Math.min(nx, nz) - 2 && y < ny) {
    band(ring, ring === 0 ? (o + 2) : 2, y)
    if (ring === 0) {
      for (const cxz of [[0, 0], [nx - 1, 0], [0, nz - 1], [nx - 1, nz - 1]]) {
        g.set(cxz[0], y + 1, cxz[1], K.ROOF, 'roofDark')
      }
    }
    ring++
    y++
  }
  // 正脊
  g.box(ring, nx - 1 - ring, y, y, Math.floor(nz / 2), Math.floor(nz / 2), K.ROOF, 'roofDark')
  return { g, place: { x: p.x - pad, y: 0, z: p.y - pad }, mats: { slab: { base: 'wood', span: 40, name: '台基 / 天花' },
    col: { base: 'wood', span: 12, name: '红柱' }, wall: { base: 'wood', span: 20, name: '木构' },
    roof: { base: 'wood', span: 40, name: '瓦顶' } } }
}

