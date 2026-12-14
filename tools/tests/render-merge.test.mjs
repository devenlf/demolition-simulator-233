// 渲染层合批（纯计算部分）：光照烘焙、缓冲分份（≤ 65535 顶点）、分块拼接、场景清单合批（街道 / 大地块，打印顶点数和耗时）、
// 程序模型摊平、特效实例每帧合批。
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { load } from './_bundle.mjs'

const R = await load([
  'assets/scripts/render/light', 'assets/scripts/render/look', 'assets/scripts/render/merge', 'assets/scripts/render/prims', 'assets/scripts/render/wallgeo',
  'assets/scripts/render/scene-build', 'assets/scripts/render/model-geo',
  'assets/scripts/game/synty', 'assets/scripts/game/street', 'assets/scripts/game/level-site', 'assets/scripts/game/scene-spec',
  'assets/scripts/game/art/index', 'assets/scripts/game/geom',
])
R.setLoader((dir, name) => { const p = `assets/resources/synty/${dir}/${name}.bin`; return existsSync(p) ? new Uint8Array(readFileSync(p)) : null })
const close = (a, b, e = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= e, `${msg} ${a} ≠ ${b}`)
const report = []

// ---------------------------------------------------------------- 顶点属性编码（light.ts）+ 低画质烘焙公式（和 chailou.effect 顶点着色器同一个公式）
for (const v of [0, 0.001, 0.2, 0.5, 0.73, 1]) close(R.srgbToLin(R.linToSrgb(v)), v, 1e-9)
assert.equal(R.linToSrgb(2), 1)
assert.equal(R.linToSrgb(-1), 0)
{
  const m = R.fromSceneMat(R.matColor(0.5, 0.4, 0.3))
  const L = R.LOOK_DAY
  const up = R.lowLinear(m, 0, 1, 0, [0, 0, 0]), down = R.lowLinear(m, 0, -1, 0, [0, 0, 0])
  const sun = R.sunFromUrhoDir(L.sunDirUrho)
  const toSun = R.lowLinear(m, sun[0], sun[1], sun[2], [0, 0, 0]), away = R.lowLinear(m, -sun[0], 0, -sun[2], [0, 0, 0])
  assert.ok(up[0] > down[0] && toSun[0] > away[0], '朝上 / 朝太阳的面更亮')
  const u = R.fromSceneMat(R.matUnlit(0.2, 0.3, 0.4))
  const ul = R.lowLinear(u, 0, -1, 0, [0, 0, 0])
  ul.forEach((v, i) => close(v, [0.2, 0.3, 0.4][i], 0.004))
  // 金属：底色乘环境反射，背光面也不是黑的
  const metal = R.fromArtMat(R.color(0.78, 0.81, 0.85, 0.18, 0.94))
  assert.ok(R.lowLinear(metal, -sun[0], 0, -sun[2], [0, 0, 0])[2] > 0)
  // 夜班比白天暗（同一个面）
  const night = R.lowLinear(m, 0, 1, 0, [0, 0, 0], R.LOOK_NIGHT)
  assert.ok(night[1] < up[1] * 0.7, '夜班暗')
  const road = R.lowScreen(R.fromSceneMat(R.matColor(0.25, 0.26, 0.29)), 0, 1, 0)
  const walk = R.lowScreen(R.fromSceneMat(R.matColor(0.71, 0.69, 0.65)), 0, 1, 0)
  report.push(`低画质（逐顶点，同一张参数表）：马路朝上 ${road.join(', ')}、人行道 ${walk.join(', ')}（原版电脑截图 158/170/182、215/217/219，有 SSAO + LUT）`)
  // 顶点属性：法线 + 粗糙度、√底色 + 透明度、材质（金属 / 高光 / 自发光 / 种类）
  const col = new Uint8Array(4), nrm = new Uint8Array(4), mat = new Uint8Array(4)
  R.encodeVertex(col, nrm, mat, 0, R.fromSceneMat(R.matAlpha(0.25, 1, 1, 0.5)), 0, 1, 0)
  assert.equal(col[3], 128)
  assert.equal(col[0], 128, '底色开平方存：0.25 → 0.5')
  assert.equal(nrm[1], 255); assert.equal(nrm[3], 255, '粗糙度 1')
  assert.equal(mat[1], Math.round(0.1 * 255), 'Mat.Alpha 高光 0.1')
  R.encodeVertex(col, nrm, mat, 0, R.fromArtMat(R.glow(1, 0.5, 0.2, 0.6)), 0, 1, 0)
  assert.equal(mat[3], R.KIND_GLOW * 64, 'Mat.Glow：种类 2（自发光 = 底色 ×(1.1, 0.75, 0.3)）')
  R.encodeVertex(col, nrm, mat, 0, R.fromArtMat(R.emissiveAlpha(0.2, 0.9, 1.0, 0.5, 0.2 * 1.6, 0.9 * 1.6, 1.0 * 1.6)), 0, 1, 0)
  assert.equal(mat[3], R.KIND_EMIT * 64); close(mat[2] / 255 * 8, 1.6, 0.04)
  R.encodeVertex(col, nrm, mat, 0, R.fromArtMat(R.additive(0.52, 0.28, 1.0)), 0, 1, 0)
  assert.equal(mat[3], R.KIND_UNLIT * 64, '叠加不受光')
  R.encodeVertex(col, nrm, mat, 0, R.TEX_MAT, 0, 1, 0)
  assert.deepEqual([...col], [255, 255, 255, 255], '贴图集底色白')
  // 格子墙：VoxelPBR 高光 0.5、粗糙度下限 0.04
  const wm = R.fromCellMat({ kind: 'color', r: 0.5, g: 0.5, b: 0.5, a: 1, roughness: 0.01, metallic: 0.55, spec: 0.3, emissive: null }, true)
  assert.equal(wm.spec, 0.5); assert.equal(wm.rough, 0.04)
  // 混合方式：叠加是真叠加（原版 NoTextureAdd），不再改成半透明
  assert.equal(R.blendOf(R.fromArtMat(R.additive(0.52, 0.28, 1.0))), 'add')
  assert.equal(R.blendOf(R.fromArtMat(R.alpha(1, 0, 0, 0.4))), 'alpha')
  assert.equal(R.blendOf(R.fromArtMat(R.glow(1, 0, 0, 0.6))), 'alpha')
  assert.equal(R.blendOf(R.fromArtMat(R.unlit(1, 0, 0))), 'opaque')
  // 不透明自发光（爬塔武器 glow 槽）：顶点里不带自发光（种类 0），自发光色走通道 → 单独一份网格（渲染层单独一个材质、uniform）
  const ch = R.glowChannel('test.glow', [0.98, 0.14, 0.10], 1.25)
  const og = R.opaqueGlow(ch, 0.98, 0.10, 0.08, 0.32, 0.05, 0.245)
  assert.equal(R.opaqueGlow(R.glowChannel('test.glow', [0, 0, 0]), 0.98, 0.10, 0.08, 0.32, 0.05, 0.245), og, '同通道同参数同一个材质')
  R.encodeVertex(col, nrm, mat, 0, R.fromArtMat(og), 0, 1, 0)
  assert.equal(mat[3], R.KIND_LIT * 64, '不透明自发光：顶点种类 0（自发光不进顶点）')
  assert.equal(mat[2], 0)
  const box = R.primitiveMesh('Box', R.color(0.2, 0.2, 0.2)).parts[0]
  const geos = R.builtMeshGeos({ parts: [box, { ...box, material: og }, { ...box, material: R.additive(1, 1, 1) }] })
  assert.deepEqual(geos.map(g => [g.blend, g.glow ? g.glow.key : '']), [['opaque', ''], ['add', ''], ['opaque', 'test.glow']], '带通道的段单独一份')
  assert.deepEqual(R.glowWarm(1, 0.5, 0.2).map(v => +v.toFixed(3)), [1.1, 0.375, 0.06], 'Mat.Glow 的偏暖自发光 (r×1.1, g×0.75, b×0.3)')
}

// ---------------------------------------------------------------- 参数表（look.ts）：SH 搬到 Cocos 坐标、ACES 反函数、天色
{
  const sh = R.DAYTIME_SH
  assert.equal(sh.length, 27)
  close(sh[0], 0.6882, 1e-4); close(sh[18], 0.8220, 1e-4)
  const U = R.shUniforms()
  // 随机方向：打包后的二次型（Cocos 法线）= 原版求值（z 取反、转环境角）
  const a = R.DAYTIME_ENV_ANGLE * Math.PI / 180, S = Math.sin(a), C = Math.cos(a)
  for (let i = 0; i < 50; i++) {
    let x = Math.sin(i * 1.7), y = Math.cos(i * 0.9), z = Math.sin(i * 2.3 + 1)
    const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l
    const zu = -z
    const ref = R.shEvalUrho(sh, zu * S + x * C, y, zu * C - x * S)
    const got = R.shEvalPacked(U, x, y, z)
    for (let k = 0; k < 3; k++) close(got[k], ref[k], 1e-5, 'SH')
  }
  // 朝上：偏蓝的天（≈ 0.84, 1.05, 1.24），朝下：暗的暖地面
  const upE = R.shEvalPacked(U, 0, 1, 0), dnE = R.shEvalPacked(U, 0, -1, 0)
  assert.ok(upE[2] > upE[0] && upE[1] > 0.9 && dnE[1] < 0.5, 'SH 朝上亮蓝、朝下暗')
  for (const y of [0, 0.05, 0.3, 0.8, 0.95, 0.99]) close(R.aces(R.acesInv(y)), y, 1e-6, 'ACES 反函数')
  assert.equal(R.acesInv(1), 8)
  // 天色 = ACES(曝光 0.75 × 雾色)：手机真机（资料/手机实录-原版/adb，纯清屏色）(205, 213, 218)；夜班没有手机参照 ≈ (75, 92, 135)
  const sky = R.clearColorOf(R.LOOK_DAY).map(v => Math.round(v * 255))
  const night = R.clearColorOf(R.LOOK_NIGHT).map(v => Math.round(v * 255))
  assert.ok(Math.abs(sky[0] - 205) <= 2 && Math.abs(sky[1] - 213) <= 2 && Math.abs(sky[2] - 218) <= 4, `白天天色 ${sky}（手机 205, 213, 218）`)
  assert.ok(night[2] > night[0] && night[2] > 100 && night[2] < 170, `夜班天色 ${night}`)
  // 高画质马路朝上（不算阴影、高光）：(SH × 0.9 + 太阳 1.6/π × N·L) × 底色 × 曝光 → ACES → sRGB；手机受光马路 (159, 168, 180)
  const road = [0.25, 0.26, 0.29]
  const sun = R.sunFromUrhoDir(R.LOOK_DAY.sunDirUrho)
  const lin = road.map((c, i) => c * (upE[i] * 0.9 + R.LOOK_DAY.sunColor[i] * 1.6 / Math.PI * sun[1]))
  const roadScr = R.toScreen(lin, R.LOOK_DAY.exposure).map(v => Math.round(v * 255))
  assert.ok(Math.abs(roadScr[0] - 159) <= 6 && Math.abs(roadScr[2] - 180) <= 6, `受光马路 ${roadScr}（手机 159, 168, 180）`)
  report.push(`高画质预测：马路朝上 ${roadScr.join(', ')}（手机 159, 168, 180）；白天天色 ${sky}（手机 205, 213, 218）、夜班 ${night}`)
  // 环境图亮区（球面高斯）：方向在太阳那一侧、地平线上方
  const lobe = R.envLobeDir(R.LOOK_DAY)
  close(Math.hypot(...lobe), 1, 1e-9, '亮区方向单位向量')
  assert.ok(lobe[1] > 0.1 && lobe[0] * sun[0] + lobe[2] * sun[2] > 0, '亮区在地平线上方、和太阳同一侧')
  const ul = R.lookUniforms(R.LOOK_DAY)
  assert.equal(ul.envLobe[3], R.LOOK_DAY.envLobe.sharpness)
  assert.equal(ul.texParams[2], R.BLEND.alphaM0); assert.equal(ul.sunDir[3], R.BLEND.addPow); assert.equal(ul.fogParams[3], 1 / R.BLEND.alphaW)
  assert.equal(ul.texParams[0], R.BLEND.addDim, '叠加背景压暗系数在 texParams.x')
  assert.deepEqual(ul.envGround, [...R.LOOK_DAY.envGround.color, R.LOOK_DAY.envGround.width], '环境高光地面项')
  // 地面项：暗钢（破城巨锤 dark_steel）朝下的面，环境反射是暖褐色的地面（原版环境图），不是 SH 外推的蓝灰
  {
    const ds = R.fromArtMat(R.color(0.14, 0.16, 0.20, 0.36, 0.86))
    const noGroundLook = { ...R.LOOK_DAY, envGround: { color: [0, 0, 0], width: 1e6 } }
    for (const [nx, ny, nz] of [[0, -1, 0], [0.87, -0.5, 0], [0, -0.5, 0.87], [-0.87, -0.5, 0]]) {
      const g = R.lowLinear(ds, nx, ny, nz, [0, 0, 0]), o = R.lowLinear(ds, nx, ny, nz, [0, 0, 0], noGroundLook)
      // 正下方 SH 外推本来就截成 0（不加地面项是黑的）：加了是暖褐色；斜下 30° 不加地面项是偏亮的蓝灰：加了更暗、蓝的比例更低
      const ok = ny < -0.9 ? g[0] > g[2] : g[2] < o[2] && g[2] / g[0] < o[2] / o[0]
      assert.ok(ok, `暗钢朝下 (${nx}, ${ny}, ${nz})：${g.map(v => v.toFixed(3))}（不加地面项 ${o.map(v => v.toFixed(3))}）`)
    }
  }
  // 叠加近似（chailou.effect：out = src(1 - dst) + dst(1 - k·max(src))，src = ACES(0.75c)^q）对原版「HDR 相加 → ×0.75 → ACES」：
  // 巨锤冲击环 (1.0, 0.55, 0.12) 盖在中亮背景 (218, 219, 203) 上，原版 ≈ (240, 235, 213)，旧 screen 近似 (254, 243, 216) 偏亮
  {
    const E = R.LOOK_DAY.exposure, T = x => R.encodeSrgb(R.aces(x * E)), Ti = d => R.acesInv(R.decodeSrgb(d)) / E
    const bg = [218, 219, 203].map(v => v / 255), c = [1.0, 0.55, 0.12]
    const truth = bg.map((d, i) => T(Ti(d) + c[i]) * 255)
    const blend = (q, k) => { const s = c.map(v => Math.pow(R.aces(v * E), q)); const a = k * Math.max(...s); return bg.map((d, i) => (s[i] * (1 - d) + d * (1 - a)) * 255) }
    const now = blend(R.BLEND.addPow, R.BLEND.addDim), old = blend(0.65, 0)
    const err = v => Math.max(...v.map((x, i) => Math.abs(x - truth[i])))
    assert.ok(err(now) < 6 && err(now) < err(old) * 0.65, `叠加近似 ${now.map(Math.round)} / 旧 ${old.map(Math.round)} / 原版 ${truth.map(Math.round)}`)
    report.push(`叠加近似（冲击环盖在中亮背景上）：原版 ${truth.map(Math.round).join(', ')}、现在 ${now.map(Math.round).join(', ')}、改前 ${old.map(Math.round).join(', ')}`)
  }
  const u = R.lookUniforms(R.LOOK_NIGHT)
  assert.ok(u.lampParams[0] > 0 && u.envParams[0] === 0.48, '夜班：头灯开、环境 0.48')
  assert.equal(R.lookUniforms(R.LOOK_DAY).lampParams[0], 0)
  // 三档都是逐像素 PBR，低画质只关阴影（原版 Prefs.ApplyQuality 低 = 关阴影；port/quality）
  for (const q of ['low', 'mid', 'high']) assert.equal(R.QUALITY[q].lit, true, `${q}：逐像素 PBR`)
  assert.equal(R.QUALITY.low.shadows, false); assert.equal(R.QUALITY.mid.shadows, true); assert.equal(R.QUALITY.high.shadows, true)
  assert.equal(R.QUALITY.mid.shadowMapSize * 2, R.QUALITY.high.shadowMapSize)
}

// ---------------------------------------------------------------- 发光件光晕（port/glowbloom）：画质分档、原版亮部、合成近似、哪些 Mat.Glow 进
{
  assert.equal(R.QUALITY.high.glow, true); assert.equal(R.QUALITY.mid.glow, true); assert.equal(R.QUALITY.low.glow, false, '高 / 中开、低不开')
  assert.equal(R.GLOW.threshold, 1); assert.equal(R.GLOW.weight, 0.25)
  // 原版亮部 HDR × max(L-1, 0)/L：L ≤ 1 一点不进
  assert.deepEqual(R.brightPass([0.9, 0.9, 0.9]), [0, 0, 0])
  const b = R.brightPass([2, 2, 2]); b.forEach(v => close(v, 1, 1e-9))
  // 合成：screen 系数按底下亮度算，亮度 d 的灰色上正好 = 原版 ACES(场景 + 泛光 × 权重)；暗钢 / 天 / 马路 / 红墙逐通道 ≤ 5 级，
  // 金色（蓝通道远低于亮度）在亮一点的光晕里蓝通道差得多（≤ 9 级）
  const T = x => R.encodeSrgb(R.aces(x)), Ti = d => R.acesInv(R.decodeSrgb(d))
  const tint = [1, 0.76, 0.2]
  for (const [name, rgb] of [['暗钢', [40, 41, 37]], ['天', [205, 213, 218]], ['马路', [156, 167, 180]], ['红墙', [95, 57, 67]], ['金', [178, 144, 47]]]) {
    const d = rgb.map(v => v / 255), L = 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2]
    for (const k of [0.02, 0.06, 0.15]) {
      const delta = tint.map(t => t * k), s = R.glowScreen(L, delta)
      const err = Math.max(...d.map((v, c) => Math.abs((v + s[c] * (1 - v)) - T(Ti(v) + delta[c])) * 255))
      assert.ok(err <= (name === '金' ? 9 : 5), `${name} Δ ${k}：screen 近似差 ${err.toFixed(1)} 级`)
    }
  }
  // 原版里合成后够亮才进光晕的半透明 Mat.Glow：只有 Lv30 震裂区圆盘；火球 / 金箱光柱 / 光罩 / 爬塔信标 / 气泡（原版几乎不过阈值，手机上看不出）不进
  const fire = [0.85, 0.65, 0.45, 0.25, 0.1].map((a, i) => R.glow(1.0, 0.42 + 0.06 * (i + 1), 0.08 + 0.05 * (i + 1), a))
  for (const m of fire) assert.equal(R.matGlowBloom(m), false, `火球 ${m.key} 不进光晕`)
  for (const m of [R.glow(1.0, 0.84, 0.22, 0.30), R.glow(1.0, 0.85, 0.3, 0.22), R.glow(1.0, 0.84, 0.22, 0.36), R.glow(0.3, 0.8, 1.0, 0.42), R.glow(1.0, 0.8, 0.3, 0.42)]) {
    assert.equal(R.matGlowBloom(m), false, `${m.key} 不进光晕`)
  }
  const quake = R.glow(1.00, 0.68, 0.14, 0.78)
  assert.equal(R.matGlowBloom(quake), true, '震裂区圆盘进光晕')
  assert.equal(R.bloomOf(R.fromArtMat(quake)), true)
  // 光墙（自定自发光，种类 3）、不透明的、叠加的都不进
  assert.equal(R.bloomOf(R.fromArtMat(R.emissiveAlpha(0.78, 0.96, 1.0, 0.3, 0.62, 0.77, 0.8))), false, '光墙不进')
  assert.equal(R.bloomOf(R.fromArtMat(R.additive(1, 0.9, 0.5))), false)
  // 合批：进光晕的半透明单独一份（bloom）
  const box = R.primitiveMesh('Box', R.color(0.2, 0.2, 0.2)).parts[0]
  const geos = R.builtMeshGeos({ parts: [{ ...box, material: R.glow(1.0, 0.84, 0.22, 0.30) }, { ...box, material: quake }] })
  assert.deepEqual(geos.map(g => [g.blend, !!g.bloom]), [['alpha', false], ['alpha', true]], '震裂区圆盘单独一份')
  const fx = new R.FxMerger()
  const inst = (mat, x) => ({ visible: true, model: 'Box', material: mat, px: x, py: 0, pz: 0, qw: 1, qx: 0, qy: 0, qz: 0, sx: 1, sy: 1, sz: 1 })
  const out = fx.build('towerfx', [inst(quake, 0), inst(fire[0], 1), inst(R.additive(1, 1, 1), 2)], null)
  assert.deepEqual([out.opaque.length, out.alpha.length, out.add.length, out.bloom.length], [0, 1, 1, 1], '特效合批：震裂区圆盘进 bloom 那份')
  report.push(`发光件光晕：合成近似（screen，系数按底下亮度）在暗钢 / 天 / 马路 / 红墙上 ≤ 5 级（金色蓝通道 ≤ 9 级）；半透明 Mat.Glow 只有震裂区圆盘进光晕`)
}

// ---------------------------------------------------------------- 发光件光晕：9 把超级武器（含 M4b 四把）的 glow 槽都自动是发光件
// （Body_Glow 合批出带自发光通道的那份 → ModelView 给它单独渲染器并 addGlowEmitter；M4b 的特效全是 NoTextureAdd 叠加，不进光晕，见上）
{
  const { readWeaponGlb } = await import('./_glb.mjs')
  const A = await load(['assets/scripts/render/model-geo', 'assets/scripts/game/tower/tower-arsenal', 'assets/scripts/game/tower/arsenal/index',
    'assets/scripts/game/tower/arsenal/view', 'assets/scripts/game/art/tower-weapon-model', 'assets/scripts/game/art/index'])
  const P = A.palette()
  const ids = Object.keys(A.WEAPON_GLB).filter(id => id !== 'tower_hammer')
  assert.equal(ids.length, 9)
  for (const id of ids) {
    const W = A.TowerArsenal.get(id)
    const data = readWeaponGlb(`assets/resources/weapons/${A.WEAPON_GLB[id]}.glb`, id)
    const m = W.viewSpec ? A.buildArsenalMeshView(W.viewSpec, A.node('vm'), P, data) : W.BuildView(A.node('vm'), P, data)
    const g = m.children.find(c => c.name === 'Body_Glow')
    const geos = g && g.mesh ? A.builtMeshGeos(g.mesh) : []
    assert.ok(geos.length > 0 && geos.every(x => x.blend === 'opaque' && x.glow && x.glow.key === id + '.glow'), `${id}：glow 槽合批成自发光通道那份（发光件）`)
  }
  report.push(`发光件光晕：9 把超级武器（M4a 5 把 + M4b 黑洞 / 空袭 / 龙卷风 / 核爆）的 glow 槽都合批成自发光通道（自动进光晕）`)
}

// ---------------------------------------------------------------- 分份：一份 ≤ 65535 顶点
{
  const set = new R.BuilderSet()
  const box = R.primGeo('Box')   // 24 顶点
  const lit = R.fromSceneMat(R.matColor(0.5, 0.5, 0.5))
  for (let i = 0; i < 6000; i++) set.add('k', false, box, R.xform(i, 0, 0), lit)
  const out = set.finish()
  assert.equal(out.length, 3)
  assert.ok(out.every(o => o.geo.positions.length / 3 <= 65535))
  assert.equal(out.reduce((s, o) => s + o.geo.positions.length / 3, 0), 6000 * 24)
  // 索引都在本份里
  for (const o of out) { let mx = 0; for (const i of o.geo.indices) mx = Math.max(mx, i); assert.ok(mx < o.geo.positions.length / 3) }
  // 一份就超过上限的源网格自动拆开
  const big = { positions: new Float32Array(70000 * 3), normals: new Float32Array(70000 * 3).fill(1), indices: Array.from({ length: 69999 }, (_, i) => i) }
  const s2 = new R.BuilderSet()
  s2.add('b', false, big, null, lit)
  const o2 = s2.finish()
  assert.ok(o2.length >= 2 && o2.every(o => o.geo.positions.length / 3 <= 65535))
  assert.equal(o2.reduce((s, o) => s + o.geo.indices.length, 0), 69999)
}

// ---------------------------------------------------------------- 格子块：按段的材质烘、拼接偏移索引
{
  const buf = new R.MeshBuf({ color: true })
  buf.reserve(8, 12)
  const a = buf.vertex(0, 0, 0, 0, 0, -1), b = buf.vertex(1, 0, 0, 0, 0, -1), c = buf.vertex(1, 1, 0, 0, 0, -1)
  for (const v of [a, b, c]) buf.color(v, 0.6, 0.2, 0.1, 1)
  buf.tri(a, b, c)
  buf.groups.push({ start: 0, count: 3, spec: { key: 'x', kind: 'color', r: 0.6, g: 0.2, b: 0.1, a: 1, roughness: 0.9, metallic: 0, spec: 0.3, emissive: null } })
  const d = buf.vertex(0, 0, 1, 0, 1, 0), e = buf.vertex(1, 0, 1, 0, 1, 0), f = buf.vertex(1, 0, 2, 0, 1, 0)
  for (const v of [d, e, f]) buf.color(v, 0.6, 0.8, 0.9, 0.4)
  buf.tri(d, e, f)
  buf.groups.push({ start: 3, count: 3, spec: { key: 'g', kind: 'alpha', r: 0.6, g: 0.8, b: 0.9, a: 0.4, roughness: 1, metallic: 0, spec: 0.1, emissive: null } })
  const md = buf.finish()
  const g = R.chunkGeo(md, false)
  assert.equal(g.nv, 6)
  assert.equal(g.colors[3 * 4 + 3], 102)        // 玻璃 0.4 透明度
  assert.deepEqual([...g.positions.slice(0, 3)], [0, 0, -0])
  assert.deepEqual([...g.indices.slice(0, 3)], [0, 2, 1])   // 绕序翻了
  const cat = R.concatGeos([g, null, g])
  assert.equal(cat.length, 1)
  assert.deepEqual([...cat[0].indices.slice(6, 9)], [6, 8, 7])
}

// ---------------------------------------------------------------- 合并重复顶点：三角形一个不少、每个角的位置 / uv 不变，顶点数少一半左右
{
  const md = R.decorMesh('SM_Veh_Car_Taxi_01')
  const w = R.weld(md)
  assert.equal(w.indexCount, md.indexCount)
  assert.ok(w.vertexCount < md.vertexCount * 0.75, `合并后 ${w.vertexCount} / ${md.vertexCount}`)
  for (let i = 0; i < md.indexCount; i += 7) {
    const a = md.indices[i], b = w.indices[i]
    for (let k = 0; k < 3; k++) close(md.positions[a * 3 + k], w.positions[b * 3 + k], 1e-6)
    for (let k = 0; k < 2; k++) close(md.uvs[a * 2 + k], w.uvs[b * 2 + k], 1e-6)
  }
  report.push(`合并重复顶点：出租车 ${md.vertexCount} → ${w.vertexCount} 顶点（${md.indexCount / 3} 三角形）`)
}

// ---------------------------------------------------------------- 场景清单合批：街道 + 第三 / 四 / 五章大地块（含夜班 #77）
{
  const rows = []
  const one = (label, spec) => {
    const { batches, stats } = R.buildScene(spec, 'scene')
    assert.equal(stats.missing.length, 0, `${label} 缺数据：${stats.missing.slice(0, 5).join(', ')}`)
    assert.ok(batches.every(b => b.geo.positions.length / 3 <= 65535))
    // 中心化之后包围盒对称
    for (const b of batches) close(b.geo.min[0] + b.geo.max[0], 0, 1e-3)
    rows.push(`${label}：零件 ${stats.parts} / 长方体 ${stats.boxes} / 装饰 ${stats.decor} / 代理 ${stats.proxies} → ${stats.batches} 份网格、${stats.verts} 顶点、${stats.tris} 三角形，合批 ${stats.ms.toFixed(0)} ms`)
    return stats
  }
  one('街道', R.streetBuild())
  for (const no of [21, 30, 40, 41, 50, 60, 61, 70, 77, 80]) {
    const r = R.levelSiteLoad(no, {})
    one(`#${no} ${r.info.level.name}${r.info.level.special ? '（' + r.info.level.special + '）' : ''}`, r.scene)
  }
  report.push('场景合批（node 里）：\n  ' + rows.join('\n  '))
}

// ---------------------------------------------------------------- 程序模型：BuiltMesh 按混合方式合并、整棵摊平
{
  const g = R.buildGrinder()
  const flat = R.flattenModel(g)
  let tris = 0
  const count = n => { if (n.mesh) for (const p of n.mesh.parts) tris += p.indices.length / 3; if (n.part) tris += R.modelGeo(n.part.model).indices.length / 3; n.children.forEach(count) }
  count(g)
  assert.equal(flat.reduce((s, b) => s + b.geo.indices.length / 3, 0), tris)
  assert.ok(flat.length <= 3, '一个模型最多三种混合方式')
  report.push(`粉碎机摊平：${tris} 三角形 → ${flat.length} 份（${flat.map(b => b.blend).join(' / ')}）`)
  // 手持工具：每把的网格节点数（= addModel 后的绘制次数上限）
  const rows = []
  for (const id of R.VIEWMODEL_IDS) {
    const m = R.buildViewModel(id)
    let draws = 0, nodes = 0
    const walk = n => { nodes++; if (n.mesh) draws += R.builtMeshGeos(n.mesh).length; if (n.part) draws += R.partGeos(n.part.model, n.part.material).length; n.children.forEach(walk) }
    walk(m)
    rows.push(`${id} ${draws}`)
  }
  report.push('手持工具绘制次数：' + rows.join('、'))
}

// ---------------------------------------------------------------- 特效：吸渣旋风三档每帧合批
{
  const merger = new R.FxMerger()
  const rows = []
  for (const tier of [1, 2, 3]) {
    const fx = new R.VacuumFx()
    for (let t = 0; t < 0.8; t += 1 / 60) fx.update(1 / 60, true, tier, [0, 1.4, 0], [0, 0, 1], 7.0, 3.2)
    const list = fx.all()
    const t0 = performance.now()
    let out
    for (let k = 0; k < 60; k++) out = merger.build('vacuum', list, { x: 0, y: 1.6, z: -1 })
    const ms = (performance.now() - t0) / 60
    const vis = list.filter(i => i.visible).length
    const verts = Object.values(out).flat().reduce((s, g) => s + g.positions.length / 3, 0)
    const draws = Object.values(out).flat().length
    assert.ok(draws <= 3)
    rows.push(`${tier} 档 ${vis} 个实例 → ${draws} 次绘制、${verts} 顶点、每帧合批 ${ms.toFixed(2)} ms`)
  }
  report.push('吸渣旋风：' + rows.join('；'))
}

console.log('render-merge 通过\n' + report.join('\n'))
