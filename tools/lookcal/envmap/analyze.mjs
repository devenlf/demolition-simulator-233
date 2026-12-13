// raw.json（decode.mjs 浏览器读回的原始 RGBA）→ RGBM 解码方式 / 朝向用 Daytime SH 定 → cube.json；再用 envmap.mjs 出报告 report.txt。
// 用法：node analyze.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const W = path.resolve(HERE, '../../..')
const { DAYTIME_SH, shEvalUrho } = await import(pathToFileURL(path.join(W, 'assets/scripts/render/look.ts')).href)
const OUT = path.resolve(HERE, '../../../.cache/fxcolor/envmap')
const raw = JSON.parse(fs.readFileSync(path.join(OUT, 'raw.json'), 'utf8'))
const SH = (d) => shEvalUrho(DAYTIME_SH, d[0], d[1], d[2])

const lines = []
const log = (...a) => { const s = a.join(' '); lines.push(s); console.log(s) }
const f3 = (c, n = 3) => c.map(v => v.toFixed(n)).join(', ')
const DEG = Math.PI / 180

// ---------------------------------------------------------------- GL 立方体约定
const faceDir = (f, sc, tc) => [[1, -tc, -sc], [-1, -tc, sc], [sc, 1, tc], [sc, -1, -tc], [sc, -tc, 1], [-sc, -tc, -1]][f]
function dirFace(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
  if (ax >= ay && ax >= az) return x > 0 ? [0, -z / ax, -y / ax] : [1, z / ax, -y / ax]
  if (ay >= az) return y > 0 ? [2, x / ay, z / ay] : [3, x / ay, -z / ay]
  return z > 0 ? [4, x / az, -y / az] : [5, -x / az, -y / az]
}
const norm = d => { const l = Math.hypot(...d) || 1; return d.map(v => v / l) }
const A = (x, y) => Math.atan2(x * y, Math.sqrt(x * x + y * y + 1))

// 一级 mip 的纹素表（GL 坐标方向、立体角、原始 RGBA）
function texTable(m) {
  const lv = raw.mips[m], { w, h } = lv
  const T = []
  for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = norm(faceDir(f, 2 * (i + 0.5) / w - 1, 2 * (j + 0.5) / h - 1))
    const x0 = 2 * i / w - 1, x1 = 2 * (i + 1) / w - 1, y0 = 2 * j / h - 1, y1 = 2 * (j + 1) / h - 1
    const o = (j * w + i) * 4, F = lv.faces[f]
    T.push({ f, i, j, d, dw: A(x0, y0) - A(x0, y1) - A(x1, y0) + A(x1, y1), rgba: [F[o], F[o + 1], F[o + 2], F[o + 3]] })
  }
  return T
}

// ---------------------------------------------------------------- RGBM 解码候选
const srgb = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
const DECODERS = {
  'rgb·a·6': ([r, g, b, a]) => [r * a * 6, g * a * 6, b * a * 6],
  'rgb²·a·6': ([r, g, b, a]) => [r * r * a * 6, g * g * a * 6, b * b * a * 6],
  '(rgb·a)²·6': ([r, g, b, a]) => [(r * a) ** 2 * 6, (g * a) ** 2 * 6, (b * a) ** 2 * 6],
  'sRGB(rgb)·a·6': ([r, g, b, a]) => [srgb(r) * a * 6, srgb(g) * a * 6, srgb(b) * a * 6],
  'rgb·a²·6': ([r, g, b, a]) => [r * a * a * 6, g * a * a * 6, b * a * a * 6],
  'rgb·a^2.2·6（Unity 线性空间）': ([r, g, b, a]) => { const k = 6 * a ** 2.2; return [r * k, g * k, b * k] },
  '(rgb·a·6)^2.2（Unity 伽马→线性）': ([r, g, b, a]) => [(r * a * 6) ** 2.2, (g * a * 6) ** 2.2, (b * a * 6) ** 2.2],
}

function convolve(T, dec, n) { // (1/π)∫ L max(0, n·ω) dω，n 是 GL 坐标
  const out = [0, 0, 0]
  for (const t of T) {
    const c = n[0] * t.d[0] + n[1] * t.d[1] + n[2] * t.d[2]
    if (c <= 0) continue
    const L = dec(t.rgba), w = c * t.dw / Math.PI
    out[0] += L[0] * w; out[1] += L[1] * w; out[2] += L[2] * w
  }
  return out
}

// 方向集：26 个（立方体面心 6 + 棱中 12 + 角 8）；搜索另用 400 个 Fibonacci 均匀方向
const DIR26 = []
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIR26.push(norm([x, y, z]))
const FIB = []
for (let k = 0; k < 400; k++) { const y = 1 - 2 * (k + 0.5) / 400, r = Math.sqrt(1 - y * y), p = k * Math.PI * (3 - Math.sqrt(5)); FIB.push([r * Math.cos(p), y, r * Math.sin(p)]) }

// 候选变换 T：n_sh = R(θ) · F · n_gl（F：y / z 取反；R(θ) 绕 y、yaw φ → φ + θ，yaw 0 = +z、90 = +x）
const applyT = (n, th, fy, fz) => {
  const x = n[0], y = fy ? -n[1] : n[1], z = fz ? -n[2] : n[2]
  const c = Math.cos(th * DEG), s = Math.sin(th * DEG)
  return [x * c + z * s, y, -x * s + z * c]
}
function search(E, dirs) { // E[k] = 余弦卷积（GL 方向 dirs[k]）
  const res = []
  for (const fy of [false, true]) for (const fz of [false, true]) for (let th = 0; th < 360; th++) {
    let s2 = 0, se = 0, ee = 0
    for (let k = 0; k < dirs.length; k++) {
      const s = SH(applyT(dirs[k], th, fy, fz))
      for (let c = 0; c < 3; c++) { s2 += (s[c] - E[k][c]) ** 2; se += s[c] * E[k][c]; ee += E[k][c] ** 2 }
    }
    const kfit = se / ee
    let s2k = 0
    for (let k = 0; k < dirs.length; k++) { const s = SH(applyT(dirs[k], th, fy, fz)); for (let c = 0; c < 3; c++) s2k += (s[c] - kfit * E[k][c]) ** 2 }
    res.push({ th, fy, fz, rms: Math.sqrt(s2 / (dirs.length * 3)), kfit, rmsK: Math.sqrt(s2k / (dirs.length * 3)) })
  }
  return res
}
const tName = r => `${r.fy ? 'y 取反 + ' : ''}${r.fz ? 'z 取反 + ' : ''}绕 y 转 ${r.th}°`

log('# 原版 DaySpecularHDR_QualityLow 解码 / 朝向验证', new Date().toISOString())
log('GPU:', raw.gpu, '| ASTC profiles:', raw.astcProfiles.join(','))
log('KTX 头:', JSON.stringify(raw.header))

// alpha / rgb 分布
{
  const T0 = texTable(0)
  const a = T0.map(t => t.rgba[3]).sort((p, q) => p - q), mx = T0.map(t => Math.max(...t.rgba.slice(0, 3))).sort((p, q) => p - q)
  const pct = (arr, p) => arr[Math.floor(p * (arr.length - 1))]
  log(`mip0 原始 alpha 分位（0/5/50/95/100%）: ${[0, .05, .5, .95, 1].map(p => pct(a, p).toFixed(3)).join(' / ')}；max(rgb) 分位: ${[0, .05, .5, .95, 1].map(p => pct(mx, p).toFixed(3)).join(' / ')}`)
  log(`立体角总和 ${(T0.reduce((s, t) => s + t.dw, 0) / Math.PI).toFixed(6)} π`)
}

// ---------------------------------------------------------------- 1) 解码方式 × 变换：用 mip 0 的余弦卷积对 SH
log('\n## 1. RGBM 解码方式 × 变换（mip 0 余弦卷积 vs shEvalUrho，400 个均匀方向，RMS 是三通道合起来的绝对误差）')
const T0 = texTable(0), T1 = texTable(1)
const results = {}
for (const [name, dec] of Object.entries(DECODERS)) {
  const E = FIB.map(n => convolve(T0, dec, n))
  const res = search(E, FIB)
  const best = res.reduce((p, q) => q.rms < p.rms ? q : p)
  const bestK = res.reduce((p, q) => q.rmsK < p.rmsK ? q : p)
  results[name] = { best, bestK }
  log(`  ${name.padEnd(28)} 最佳 ${tName(best).padEnd(22)} RMS ${best.rms.toFixed(4)}（该变换下最小二乘增益 ${best.kfit.toFixed(3)}，乘上后 RMS ${best.rmsK.toFixed(4)}）；允许增益时最佳 ${tName(bestK)} 增益 ${bestK.kfit.toFixed(3)} RMS ${bestK.rmsK.toFixed(4)}`)
}
const decName = Object.keys(results).reduce((p, q) => results[q].best.rms < results[p].best.rms ? q : p)
const DEC = DECODERS[decName]
log(`→ 解码方式取 ${decName}`)

// ---------------------------------------------------------------- 2) 该解码方式下逐变换细看
log(`\n## 2. ${decName} 下各变换族的最佳角（增益固定 1；400 个均匀方向，另列 mip 0 的 26 方向）`)
const fams = (res) => [[false, false], [false, true], [true, false], [true, true]].map(([fy, fz]) => res.filter(r => r.fy === fy && r.fz === fz).reduce((p, q) => q.rms < p.rms ? q : p))
const RM = raw.mips.map((_, m) => { const Tm = m === 0 ? T0 : m === 1 ? T1 : texTable(m); return search(FIB.map(n => convolve(Tm, DEC, n)), FIB) })
const R26 = search(DIR26.map(n => convolve(T0, DEC, n)), DIR26)
RM.forEach((R, m) => log(`  mip ${m}/400: ` + fams(R).map(r => `${tName(r)} RMS ${r.rms.toFixed(4)}`).join(' | ')))
log(`  mip 0/26:  ` + fams(R26).map(r => `${tName(r)} RMS ${r.rms.toFixed(4)}`).join(' | '))
const R0 = RM[0]
const BEST0 = R0.reduce((p, q) => q.rms < p.rms ? q : p)
// 亚度精修（抛物线插值）
const famOf = (R, b) => R.filter(r => r.fy === b.fy && r.fz === b.fz)
const subdeg = (R, b) => { const f = famOf(R, b), at = th => f[((th % 360) + 360) % 360].rms; const ym = at(b.th - 1), y0 = at(b.th), yp = at(b.th + 1); return b.th + 0.5 * (ym - yp) / (ym - 2 * y0 + yp) }
log(`  mip 0 单独的最佳：${tName(BEST0)}（抛物线精修 ${subdeg(R0, BEST0).toFixed(2)}°），RMS ${BEST0.rms.toFixed(4)}`)
// 联合：mip 0–3（mip 0 / 1 里太阳核心 RGBM 饱和在 6，2 / 3 级没有饱和但预滤波更糊；四级 RMS² 相加）
const JOINT = R0.map((r, k) => ({ ...r, rms: Math.sqrt([0, 1, 2, 3].reduce((s, m) => s + RM[m][k].rms ** 2, 0) / 4) }))
const BEST = JOINT.reduce((p, q) => q.rms < p.rms ? q : p)
const sub = subdeg(JOINT, BEST)
log(`→ 最佳变换（mip 0–3 联合）：${tName(BEST)}（抛物线精修 ${sub.toFixed(2)}°），联合 RMS ${BEST.rms.toFixed(4)}；mip 0 在这个角的 RMS ${R0[JOINT.indexOf(BEST)].rms.toFixed(4)}`)
{
  const f = famOf(JOINT, BEST), at = th => f[((th % 360) + 360) % 360].rms
  log(`  联合 RMS 随角度：` + [-20, -10, -5, -2, -1, 0, 1, 2, 5, 10, 20].map(d => `${d >= 0 ? '+' : ''}${d}°:${at(BEST.th + d).toFixed(4)}`).join(' '))
}
log(`  其他变换族的联合最佳：` + fams(JOINT).filter(r => !(r.fy === BEST.fy && r.fz === BEST.fz)).map(r => `${tName(r)} ${r.rms.toFixed(4)}`).join(' | '))
const jz = JOINT.filter(r => !r.fy && r.fz)
log(`  z 取反、不转（前一个 Agent 设想的「引擎 z 轴反着」）联合 RMS ${jz[0].rms.toFixed(4)}；不取反转 180° ${JOINT.filter(r => !r.fy && !r.fz)[180].rms.toFixed(4)}`)

// ---------------------------------------------------------------- 3) 接缝检查（面序 / 面内朝向）
log('\n## 3. 接缝检查（GL 约定下面边纹素 vs 邻面紧挨的纹素；对照：面内相邻纹素差、以及把每面上下 / 左右翻转后的接缝差）')
function seam(m, mode) {
  const lv = raw.mips[m], { w, h } = lv
  const get = (f, i, j) => {
    if (mode === 'flipV') j = h - 1 - j
    if (mode === 'flipH') i = w - 1 - i
    const o = (j * w + i) * 4; return DEC(lv.faces[f].slice(o, o + 4))
  }
  const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  let sd = 0, sn = 0, id = 0, inn = 0
  for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i2 = i + di, j2 = j + dj
      if (i2 >= 0 && j2 >= 0 && i2 < w && j2 < h) { id += Math.abs(lum(get(f, i, j)) - lum(get(f, i2, j2))); inn++; continue }
      const d = faceDir(f, 2 * (i2 + 0.5) / w - 1, 2 * (j2 + 0.5) / h - 1)
      const [ff, sc, tc] = dirFace(...d)
      const ii = Math.min(w - 1, Math.max(0, Math.floor((sc + 1) / 2 * w))), jj = Math.min(h - 1, Math.max(0, Math.floor((tc + 1) / 2 * h)))
      sd += Math.abs(lum(get(f, i, j)) - lum(get(ff, ii, jj))); sn++
    }
  }
  return { seam: sd / sn, inner: id / inn }
}
for (const m of [0, 1, 2]) {
  const g = seam(m, 'GL'), v = seam(m, 'flipV'), hh = seam(m, 'flipH')
  log(`  mip ${m}: 面内相邻平均差 ${g.inner.toFixed(4)} | 接缝平均差 GL 约定 ${g.seam.toFixed(4)} | 每面上下翻 ${v.seam.toFixed(4)} | 每面左右翻 ${hh.seam.toFixed(4)}`)
}

// ---------------------------------------------------------------- 4) 写 cube.json
const r4 = v => Math.round(v * 1e4) / 1e4
const cube = {
  source: raw.src,
  size: raw.size,
  decode: `${decName}（原始 RGBA 为 ASTC 6x6 LDR 解码后的 0–1 值；linear = rgb × a × 6，rgb 当线性用、不平方）`,
  faceOrder: ['+X', '-X', '+Y', '-Y', '+Z', '-Z'],
  layout: 'mips[m].faces[f] 是 w×h 个纹素的 [r,g,b] 连排，下标 (j*w + i)*3；j = KTX / GL 数据里的第 j 行（第 0 行 = t 最小），i = 列（s）。' +
    '纹素中心 sc = 2(i+0.5)/w - 1、tc = 2(j+0.5)/h - 1，GL 坐标方向（未归一化）：+X (1, -tc, -sc)、-X (-1, -tc, sc)、+Y (sc, 1, tc)、-Y (sc, -1, -tc)、+Z (sc, -tc, 1)、-Z (-sc, -tc, -1)。',
  transform: {
    flipY: BEST.fy, flipZ: BEST.fz, yawDeg: BEST.th, yawDegRefined: r4(sub),
    desc: `shEvalUrho 坐标 n_sh = R(${BEST.th}°) · ${BEST.fz ? 'diag(1,1,-1)' : 'I'} · n_gl；R(θ)：x' = x cosθ + z sinθ、z' = -x sinθ + z cosθ（yaw φ → φ + θ，yaw 0 = +z、90 = +x）。` +
      `反过来 n_gl = ${BEST.fz ? 'diag(1,1,-1) · ' : ''}R(-${BEST.th}°) · n_sh。envmap.mjs 的 sampleEnv / irradiance 已经按这个换算，直接传 shEvalUrho 坐标。` +
      `选法：rgb·a·6 解码后各级 mip 的余弦卷积 E/π 和 shEvalUrho(T n) 比（400 个均匀方向，绕 y 0–359° 步长 1° × y / z 是否取反），mip 0–3 的 RMS² 相加取最小。`,
    rmsJointMip0to3: r4(BEST.rms),
    perMip: RM.map((R, m) => { const b = R.reduce((p, q) => q.rms < p.rms ? q : p), fz = R.filter(r => !r.fy && r.fz).reduce((p, q) => q.rms < p.rms ? q : p); return { mip: m, best: tName(b), rms: r4(b.rms), bestWithFlipZ: tName(fz), rmsFlipZ: r4(fz.rms) } }),
  },
  mips: raw.mips.map(lv => ({
    w: lv.w, h: lv.h,
    faces: lv.faces.map(F => { const o = []; for (let k = 0; k < F.length; k += 4) o.push(...DEC(F.slice(k, k + 4)).map(r4)); return o }),
  })),
}
fs.writeFileSync(path.join(OUT, 'cube.json'), JSON.stringify(cube))
log(`\n写了 cube.json（${(fs.statSync(path.join(OUT, 'cube.json')).size / 1024).toFixed(0)} KB）`)

// ---------------------------------------------------------------- 5) 用 envmap.mjs 出报告的数
const env = await import(pathToFileURL(path.join(HERE, 'envmap.mjs')).href + '?t=' + Date.now())
const yawDir = (yaw, el) => [Math.sin(yaw * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(yaw * DEG) * Math.cos(el * DEG)]

log('\n## 4. 逐方向匹配误差（26 方向，shEvalUrho 坐标；irradiance = envmap.mjs 的 mip 0 余弦卷积；差 = irradiance - SH）')
let sse = [0, 0, 0], sabs = [0, 0, 0], mxe = [0, 0, 0]
for (const d of DIR26) {
  const e = env.irradiance(d, 0), s = SH(d), df = e.map((v, c) => v - s[c])
  df.forEach((v, c) => { sse[c] += v * v; sabs[c] += Math.abs(v); mxe[c] = Math.max(mxe[c], Math.abs(v)) })
  const yaw = (Math.atan2(d[0], d[2]) / DEG + 360) % 360, el = Math.asin(d[1]) / DEG
  log(`  (${f3(d, 2).padEnd(19)}) yaw ${yaw.toFixed(0).padStart(3)} 仰 ${el.toFixed(0).padStart(3)} | 图 ${f3(e)} | SH ${f3(s)} | 差 ${df.map(v => (v >= 0 ? '+' : '') + v.toFixed(3)).join(', ')} | 相对 ${df.map((v, c) => (100 * v / s[c]).toFixed(1) + '%').join(', ')}`)
}
log(`  RMS ${sse.map(v => Math.sqrt(v / 26).toFixed(4)).join(' / ')}，平均 |差| ${sabs.map(v => (v / 26).toFixed(4)).join(' / ')}，最大 |差| ${mxe.map(v => v.toFixed(4)).join(' / ')}（R / G / B）`)
// 其他级也算一遍
for (let m = 1; m < cube.mips.length; m++) {
  let s2 = [0, 0, 0], mx = [0, 0, 0]
  for (const d of DIR26) { const e = env.irradiance(d, m), s = SH(d); e.forEach((v, c) => { s2[c] += (v - s[c]) ** 2; mx[c] = Math.max(mx[c], Math.abs(v - s[c])) }) }
  log(`  （mip ${m} 余弦卷积：RMS ${s2.map(v => Math.sqrt(v / 26).toFixed(4)).join(' / ')}，最大 |差| ${mx.map(v => v.toFixed(4)).join(' / ')}）`)
}
// envmap.sampleEnv 自检：纹素中心方向取回来应该就是纹素值
{
  let mx = 0
  for (let m = 0; m < cube.mips.length; m++) {
    const { w, h, faces } = cube.mips[m]
    for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const v = env.sampleEnv(env.fromGL(faceDir(f, 2 * (i + 0.5) / w - 1, 2 * (j + 0.5) / h - 1)), m), o = (j * w + i) * 3
      for (let c = 0; c < 3; c++) mx = Math.max(mx, Math.abs(v[c] - faces[f][o + c]))
    }
  }
  log(`  自检：sampleEnv(纹素中心方向, 该级) 和 cube.json 纹素值最大差 ${mx.toExponential(2)}`)
}

log('\n## 5. 每级 mip 整体平均色（按立体角加权的平均辐射度；括号里是简单纹素平均）')
for (let m = 0; m < cube.mips.length; m++) {
  const lv = cube.mips[m], { w, h } = lv
  const s = [0, 0, 0], p = [0, 0, 0]; let sw = 0, n = 0
  for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x0 = 2 * i / w - 1, x1 = 2 * (i + 1) / w - 1, y0 = 2 * j / h - 1, y1 = 2 * (j + 1) / h - 1
    const dw = A(x0, y0) - A(x0, y1) - A(x1, y0) + A(x1, y1), o = (j * w + i) * 3
    for (let c = 0; c < 3; c++) { s[c] += lv.faces[f][o + c] * dw; p[c] += lv.faces[f][o + c] }
    sw += dw; n++
  }
  log(`  mip ${m}（${w}×${h}）: ${f3(s.map(v => v / sw))}（${f3(p.map(v => v / n))}）`)
}
log(`  对照：SH 的 L0 项（球面平均 E/π = 平均辐射度）R/G/B = ${f3([0, 1, 2].map(c => DAYTIME_SH[c * 9]))}（c0：shEvalUrho 在球面上的平均 = c0 - c6 + 3c6·⟨z²⟩ = c0；余弦卷积不改变球面平均，所以它应等于平均辐射度）`)

log('\n## 6. 太阳光晕（shEvalUrho 坐标）')
for (let m = 0; m <= 3; m++) {
  const lv = cube.mips[m], { w, h } = lv
  let best = null
  for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = (j * w + i) * 3, c = lv.faces[f].slice(o, o + 3), L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    if (!best || L > best.L) best = { L, c, f, i, j }
  }
  const dg = norm(faceDir(best.f, 2 * (best.i + 0.5) / w - 1, 2 * (best.j + 0.5) / h - 1)), d = env.fromGL(dg)
  // 亮度加权质心（亮度 > 峰值一半的纹素）
  let cx = [0, 0, 0]
  for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = (j * w + i) * 3, c = lv.faces[f].slice(o, o + 3), L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    if (L < best.L / 2) continue
    const x0 = 2 * i / w - 1, x1 = 2 * (i + 1) / w - 1, y0 = 2 * j / h - 1, y1 = 2 * (j + 1) / h - 1
    const dw = A(x0, y0) - A(x0, y1) - A(x1, y0) + A(x1, y1)
    const q = env.fromGL(norm(faceDir(f, 2 * (i + 0.5) / w - 1, 2 * (j + 0.5) / h - 1)))
    for (let k = 0; k < 3; k++) cx[k] += q[k] * (L - best.L / 2) * dw
  }
  cx = norm(cx)
  const ye = v => `yaw ${((Math.atan2(v[0], v[2]) / DEG + 360) % 360).toFixed(1)}°、仰角 ${(Math.asin(v[1]) / DEG).toFixed(1)}°`
  const gy = ((Math.atan2(dg[0], dg[2]) / DEG + 360) % 360).toFixed(1)
  log(`  mip ${m}: 最亮纹素 ${['+X', '-X', '+Y', '-Y', '+Z', '-Z'][best.f]}(${best.i},${best.j}) 颜色 ${f3(best.c)}，方向 ${ye(d)}（GL 坐标 yaw ${gy}°）；半峰以上亮度加权质心 ${ye(cx)}`)
  // 饱和区（三通道都 ≥ 5.99，RGBM 顶到 6）：质心、立体角、等效半径
  let sc = [0, 0, 0], sw = 0, ns = 0
  for (let f = 0; f < 6; f++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = (j * w + i) * 3
    if (Math.min(lv.faces[f][o], lv.faces[f][o + 1], lv.faces[f][o + 2]) < 5.99) continue
    const x0 = 2 * i / w - 1, x1 = 2 * (i + 1) / w - 1, y0 = 2 * j / h - 1, y1 = 2 * (j + 1) / h - 1
    const dw = A(x0, y0) - A(x0, y1) - A(x1, y0) + A(x1, y1)
    const q = env.fromGL(norm(faceDir(f, 2 * (i + 0.5) / w - 1, 2 * (j + 0.5) / h - 1)))
    for (let k = 0; k < 3; k++) sc[k] += q[k] * dw
    sw += dw; ns++
  }
  if (ns) log(`         饱和（= 6.0）纹素 ${ns} 个，立体角 ${sw.toFixed(4)} sr（等效圆盘半径 ${(Math.acos(1 - sw / (2 * Math.PI)) / DEG).toFixed(1)}°），质心 ${ye(norm(sc))}`)
}

log('\n## 7. 方向采样（envmap.sampleEnv，shEvalUrho 坐标；每格 r,g,b）')
const YAWS = [0, 45, 90, 135, 180, 225, 270, 315], ELS = [60, 30, 0, -30, -60]
for (const m of [0, 1, 2, 3, 4, 5, 6]) {
  log(`  mip ${m}:  正上 ${f3(env.sampleEnv([0, 1, 0], m), 2)} | 正下 ${f3(env.sampleEnv([0, -1, 0], m), 2)}`)
  log(`    仰角\\yaw ` + YAWS.map(y => String(y).padStart(17)).join(''))
  for (const el of ELS) log(`    ${String(el).padStart(4)}°   ` + YAWS.map(y => f3(env.sampleEnv(yawDir(y, el), m), 2).padStart(17)).join(''))
}
log('\n## 8. 对照：同样方向的 shEvalUrho（E/π，不是辐射度，只作参考）')
log(`  正上 ${f3(SH([0, 1, 0]), 2)} | 正下 ${f3(SH([0, -1, 0]), 2)}`)
log(`    仰角\\yaw ` + YAWS.map(y => String(y).padStart(17)).join(''))
for (const el of ELS) log(`    ${String(el).padStart(4)}°   ` + YAWS.map(y => f3(SH(yawDir(y, el)), 2).padStart(17)).join(''))

fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n') + '\n')
console.log('\n写了 report.txt')
