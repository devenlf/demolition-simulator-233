// 自动玩：瞄准墙格砸、走过去吸碎渣、去粉碎机倒料（主循环整局测试用）。只通过「站位 + 朝向 + 按住出手」玩，
// 伤害、塌落、碎渣、进账都走真的出手流程（onImpact → applyDamage → settleStructure → Debris → Grinder）。
export function aimAt(g, x, y, z) {
  const e = g.player.eyePos()
  const dx = x - e[0], dy = y - e[1], dz = z - e[2]
  g.player.yaw = Math.atan2(dx, dz) * 180 / Math.PI
  g.player.pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI
}

const DIRS = [[0, 0, -1], [-1, 0, 0], [1, 0, 0], [0, 0, 1]]

/** 一格外露的实心格（够得着的高度），返回 { c: 格子中心, n: 外露面法线 } */
export function findFaceCell(g, w, opts = {}) {
  const maxY = opts.maxY ?? 2.0
  const rnd = opts.random ?? Math.random
  const N = w.nx * w.ny * w.nz
  const tries = 4000
  for (let k = 0; k < tries; k++) {
    const i = Math.floor(rnd() * N)
    if (!(w.hp[i] > 0)) continue
    const x = i % w.nx, y = Math.floor(i / w.nx) % w.ny, z = Math.floor(i / (w.nx * w.ny))
    const c = w.cellCenter(x, y, z)
    if (c.y > maxY || c.y < 0.2) continue
    for (const d of DIRS) {
      const xx = x + d[0], zz = z + d[2]
      const out = xx < 0 || zz < 0 || xx >= w.nx || zz >= w.nz
      if (!out && w.hp[xx + w.nx * (y + w.ny * zz)] > 0) continue
      return { c: { ...c }, n: d }
    }
  }
  return null
}

/** 站到这格外面、对准、按住出手 sec 秒；返回打掉了几格（主楼） */
export function hitCell(T, g, w, cell, sec = 1.2, dist = 1.3) {
  const { c, n } = cell
  g.player.teleport(c.x + n[0] * dist, c.z + n[2] * dist, 0)
  aimAt(g, c.x, c.y, c.z)
  const before = w.solid
  T.run(g, sec, inp => { inp.fire = true; aimAt(g, c.x, c.y, c.z) })
  return before - w.solid
}

/** 在楼四周转一圈吸碎渣（磁吸半径内自动吸）；返回袋子里多少块 */
export function collectAround(T, g, w, sec = 6) {
  const [x0, , z0, x1, , z1] = w.bounds()
  const pts = []
  const pad = 1.2
  for (let t = 0; t < 1; t += 0.08) {
    pts.push([x0 - pad + (x1 - x0 + 2 * pad) * t, z0 - pad])
    pts.push([x1 + pad, z0 - pad + (z1 - z0 + 2 * pad) * t])
    pts.push([x0 - pad, z0 - pad + (z1 - z0 + 2 * pad) * t])
  }
  const per = sec / pts.length
  for (const [x, z] of pts) {
    g.player.teleport(x, z, 0)
    T.run(g, per)
  }
  return T.M.State.bag.count
}

/** 拿上碎渣堆：传到每堆碎渣跟前（磁吸） */
export function collectPieces(T, g, maxSteps = 60) {
  const D = T.M.Debris
  let steps = 0
  while (steps < maxSteps && !T.M.State.bagFull()) {
    const p = D.pieces.find(q => q.state !== 3)
    if (!p) break
    g.player.teleport(p.x, p.z - 0.6, 0)
    T.run(g, 0.4)
    steps++
  }
  return T.M.State.bag.count
}

/** 去粉碎机倒料，等袋子倒空、粉碎机处理完 */
export function deposit(T, g, maxSec = 30) {
  const h = g.grinder.hopperPos()
  g.player.teleport(h.x + 2.2, h.z, 0)
  let t = 0
  while (t < maxSec && (T.M.State.bag.count > 0 || g.grinder.queue > 0 || T.M.Debris.flyers.length > 0)) {
    T.run(g, 0.5)
    t += 0.5
  }
  T.run(g, 1.0)
  return t
}
