// 环境高光的参数化模型（port/metalenv2）：对原版环境图 DaySpecularHDR_QualityLow 各级 mip 拟合，shader（chailou.effect envSpec）、
// look.ts envSpecEval 和这里同一个公式。
//
// 方向 d 用「envmap.mjs 坐标」（= shEvalUrho 坐标，原版左手系转过环境角）；水平方向 (cx, sx) = (d.z, d.x) / |d.xz|（方位 0 = +z、90 = +x）。
// m = 原版选的 mip（6 r (1.7 − 0.7 r)，夹 0–6），按整数级查表、级间线性插值（同 GPU 三线性）。
//
//   天的地平线色 Hs(φ) = Hs0 + Hs1 cosφ + Hs2 sinφ + Hs3 cos2φ + Hs4 sin2φ
//   地的地平线色 Hg(φ) = Hg0 + Hg1 cosφ + Hg2 sinφ
//   天 sky = mix(Hs(φ), Zs, max(y, 0)^ps)、地 gnd = mix(Hg(φ), Ng, max(−y, 0)^pg)
//   底 base = mix(gnd, sky, smoothstep((y − y0(m) + w(m)) / 2w(m)))，再 mix(·, Avg, k(m))（糊的级里上下趋同）
//   瓣 Σ A_i · (λ'_i / λ_i) · exp(λ'_i (d·a_i − 1))，λ'_i = λ_i λb(m) / (λ_i + λb(m))（两个球面高斯卷积，总能量不变）
//   最后每个通道夹在 0–6（原版图是 RGBM × 6，最亮就到 6）
export const MIPS = 7

/** P = { Hs: [5][3], Hg: [3][3], Zs, Ng, Avg: rgb, ps, pg, lam / w / y0 / k: [7], lobes: [{ yaw, el, lam, rgb }] } */
export function evalModel(P, d, m) {
  const mi = Math.min(MIPS - 1, Math.max(0, m))
  const i0 = Math.min(MIPS - 2, Math.floor(mi)), f = mi - i0
  const tab = t => t[i0] + (t[i0 + 1] - t[i0]) * f
  const lb = tab(P.lam), w = tab(P.w), y0 = tab(P.y0), kk = tab(P.k)
  const y = d[1]
  const r = Math.max(1e-3, Math.hypot(d[0], d[2])), cx = d[2] / r, sx = d[0] / r
  const c2 = cx * cx - sx * sx, s2 = 2 * sx * cx
  const ys = Math.pow(Math.max(y, 0), P.ps), yg = Math.pow(Math.max(-y, 0), P.pg)
  let t = Math.min(1, Math.max(0, (y - y0 + w) / (2 * w)))
  t = t * t * (3 - 2 * t)
  const out = [0, 0, 0]
  for (let c = 0; c < 3; c++) {
    const hs = P.Hs[0][c] + P.Hs[1][c] * cx + P.Hs[2][c] * sx + P.Hs[3][c] * c2 + P.Hs[4][c] * s2
    const hg = P.Hg[0][c] + P.Hg[1][c] * cx + P.Hg[2][c] * sx
    const sky = hs + (P.Zs[c] - hs) * ys
    const gnd = hg + (P.Ng[c] - hg) * yg
    const b = gnd + (sky - gnd) * t
    out[c] = b + (P.Avg[c] - b) * kk
  }
  for (const L of P.lobes) {
    const ly = L.yaw * Math.PI / 180, le = L.el * Math.PI / 180
    const a = [Math.sin(ly) * Math.cos(le), Math.sin(le), Math.cos(ly) * Math.cos(le)]
    const lp = L.lam * lb / (L.lam + lb)
    const g = (lp / L.lam) * Math.exp(lp * (d[0] * a[0] + d[1] * a[1] + d[2] * a[2] - 1))
    for (let c = 0; c < 3; c++) out[c] += L.rgb[c] * g
  }
  for (let c = 0; c < 3; c++) out[c] = Math.min(6, Math.max(0, out[c]))
  return out
}

/** 参数 ↔ 扁平向量（拟合用）；kinds[i] = 这个分量是什么（给步长 / 约束用） */
export function flatten(P) {
  const v = [], kinds = []
  const push = (x, k) => { v.push(x); kinds.push(k) }
  P.Hs.forEach((h, i) => h.forEach(x => push(x, i ? 'harm' : 'col')))
  P.Hg.forEach((h, i) => h.forEach(x => push(x, i ? 'harm' : 'col')))
  for (const key of ['Zs', 'Ng', 'Avg']) P[key].forEach(x => push(x, 'col'))
  push(P.ps, 'exp'); push(P.pg, 'exp')
  P.lam.forEach(x => push(x, 'lam')); P.w.forEach(x => push(x, 'w')); P.y0.forEach(x => push(x, 'y0')); P.k.forEach(x => push(x, 'k'))
  for (const L of P.lobes) { push(L.yaw, 'ang'); push(L.el, 'ang'); push(L.lam, 'lam'); L.rgb.forEach(x => push(x, 'lcol')) }
  return { v, kinds }
}
export function unflatten(v, nLobes) {
  let i = 0
  const take = n => { const r = v.slice(i, i + n); i += n; return r }
  const P = { Hs: [0, 1, 2, 3, 4].map(() => take(3)), Hg: [0, 1, 2].map(() => take(3)), Zs: take(3), Ng: take(3), Avg: take(3), ps: v[i++], pg: v[i++],
    lam: take(MIPS), w: take(MIPS), y0: take(MIPS), k: take(MIPS), lobes: [] }
  for (let j = 0; j < nLobes; j++) { const [yaw, el, lam, r, g, b] = take(6); P.lobes.push({ yaw, el, lam, rgb: [r, g, b] }) }
  return P
}
