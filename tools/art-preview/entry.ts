// 程序模型预览：把 assets/scripts/game/art/* 的模型 / 特效摊成世界坐标三角形，走 meshkit.toRightHanded 换到右手系，
// 用最简单的 WebGL（Lambert + 一点高光，叠加 / 半透明另画）画出来。shots.mjs 打包本文件、开 index.html#场景名 截图。
// 第一人称场景照原版摆：相机在原点看 +z（左手系），fov 72°，用 tools.ts 跑出待机姿态再 poseViewModel 摆到节点上。
//   node tools/art-preview/shots.mjs [场景名过滤…]   → .cache/art-shots/<场景名>.png（--build-only 只打包，浏览器开 .cache/art-preview/index.html 翻看）
import {
  Builder, Geometry, ModelNode, Quat, V3T, Vec3, IDENTITY, euler, findChild, node, nodeQuat, primitiveMesh, toRightHanded, v3,
} from '../../assets/scripts/game/art/meshkit'
import { MatSpec, color } from '../../assets/scripts/game/art/mat-spec'
import { VIEWMODEL_IDS, buildViewModel, poseViewModel } from '../../assets/scripts/game/art/viewmodels'
import { buildGrinder, grinderPlace } from '../../assets/scripts/game/art/grinder-model'
import { buildHazardTape } from '../../assets/scripts/game/art/hazard-tape'
import { BUBBLE_GOLD, buildBubble, buildCrateFx, buildCrateVisual, poseBubble, poseCrateFx } from '../../assets/scripts/game/art/crates-model'
import { LIGHT_ON, buildCharge, fireballFrame } from '../../assets/scripts/game/art/blast-model'
import { buildSiteMarkers } from '../../assets/scripts/game/art/site-marks'
import { STREET_GRINDER_POS, buildStreet } from '../../assets/scripts/game/art/street-model'
import { FxInst } from '../../assets/scripts/game/art/fx-common'
import { VacuumFx, vacChunkGeometry, vacRingGeometry } from '../../assets/scripts/game/art/vacuum-fx'
import { AdWeaponFx, adRingGeometry, buildBurst, buildProjectile } from '../../assets/scripts/game/art/ad-weapon-fx'
import { POSES, Tools, VIEW_FIT } from '../../assets/scripts/game/tools'

interface DrawItem { pos: Float32Array; nrm: Float32Array; mat: MatSpec; center: V3T }
interface Scene { items: DrawItem[]; eye: V3T; target: V3T; fov: number; bg: V3T; title: string }

// ---------------------------------------------------------------- 摊平（左手系世界坐标 → toRightHanded → 去索引）

const primCache = new Map<string, Geometry>()
function primGeom(model: string): Geometry {
  let g = primCache.get(model)
  if (!g) { g = primitiveMesh(model as any, color(1, 1, 1)).parts[0]; primCache.set(model, g) }
  return g
}

function pushGeom(items: DrawItem[], g: Geometry, mat: MatSpec, pos: Vec3, rot: Quat, scale: Vec3) {
  const n = g.positions.length / 3
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const w = pos.add(rot.rotate(v3(g.positions[i * 3] * scale.x, g.positions[i * 3 + 1] * scale.y, g.positions[i * 3 + 2] * scale.z)))
    const nn = rot.rotate(v3(g.normals[i * 3] / scale.x, g.normals[i * 3 + 1] / scale.y, g.normals[i * 3 + 2] / scale.z)).normalized()
    P.set([w.x, w.y, w.z], i * 3); N.set([nn.x, nn.y, nn.z], i * 3)
  }
  // 渲染层的换算：z 镜像 + 绕序反过来（meshkit.toRightHanded），再按索引展开
  const rh = toRightHanded({ parts: [{ material: mat, positions: P, normals: N, indices: g.indices }] }).parts[0]
  const pos2 = new Float32Array(rh.indices.length * 3), nrm2 = new Float32Array(rh.indices.length * 3)
  let cx = 0, cy = 0, cz = 0
  rh.indices.forEach((ix, k) => {
    pos2.set(rh.positions.subarray(ix * 3, ix * 3 + 3), k * 3)
    nrm2.set(rh.normals.subarray(ix * 3, ix * 3 + 3), k * 3)
    cx += rh.positions[ix * 3]; cy += rh.positions[ix * 3 + 1]; cz += rh.positions[ix * 3 + 2]
  })
  const m = rh.indices.length || 1
  items.push({ pos: pos2, nrm: nrm2, mat, center: [cx / m, cy / m, cz / m] })
}

function addNode(items: DrawItem[], n: ModelNode, ring: Geometry, pPos = v3(), pRot: Quat = IDENTITY, pScale = v3(1, 1, 1)) {
  const lp = v3(n.position[0] * pScale.x, n.position[1] * pScale.y, n.position[2] * pScale.z)
  const pos = pPos.add(pRot.rotate(lp))
  const rot = pRot.mul(nodeQuat(n))
  const scale = v3(pScale.x * n.scale[0], pScale.y * n.scale[1], pScale.z * n.scale[2])
  if (n.mesh) for (const p of n.mesh.parts) pushGeom(items, p, p.material, pos, rot, scale)
  if (n.part) pushGeom(items, n.part.model === 'Ring' ? ring : primGeom(n.part.model), n.part.material, pos, rot, scale)
  for (const c of n.children) addNode(items, c, ring, pos, rot, scale)
}

function addInst(items: DrawItem[], i: FxInst, geoms: Record<string, Geometry>) {
  if (!i.visible) return
  const g = geoms[i.model] ?? primGeom(i.model)
  pushGeom(items, g, i.material, v3(i.px, i.py, i.pz), new Quat(i.qw, i.qx, i.qy, i.qz), v3(i.sx, i.sy, i.sz))
}

/** 地面 / 墙之类的陪衬方块 */
function addBox(items: DrawItem[], c: V3T, s: V3T, mat: MatSpec) {
  const mb = new Builder()
  mb.box(mat, v3(...c), v3(...s))
  const p = mb.build().parts[0]
  pushGeom(items, p, mat, v3(), IDENTITY, v3(1, 1, 1))
}

/** 包围盒取景（右手系坐标里算，dirLH 是从目标指向相机的方向，左手系） */
function frame(items: DrawItem[], dirLH: V3T, fov: number, pad = 1.15): { eye: V3T; target: V3T } {
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
  for (const it of items) for (let i = 0; i < it.pos.length; i += 3) for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], it.pos[i + k]); mx[k] = Math.max(mx[k], it.pos[i + k])
  }
  const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2]
  const r = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2
  const d = v3(dirLH[0], dirLH[1], -dirLH[2]).normalized()
  const dist = r * pad / Math.sin((fov * Math.PI / 180) / 2)
  // 输出回左手系（render 统一换）
  return { eye: [c[0] + d.x * dist, c[1] + d.y * dist, -(c[2] + d.z * dist)], target: [c[0], c[1], -c[2]] }
}

// ---------------------------------------------------------------- 场景

const SKY: V3T = [0.62, 0.76, 0.88]
const ground = color(0.52, 0.50, 0.47, 0.9)
const wallMat = color(0.70, 0.66, 0.60, 0.9)

/** 第一人称：相机在原点看 +z；用 tools.ts 跑 0.6 秒待机（不走动），再用 poseViewModel 摆到节点上（和游戏里一样） */
function viewModelNode(id: string): ModelNode {
  const root = node('ViewModel')
  const m = buildViewModel(id)
  const t = new Tools(() => {}, () => {})
  t.rand = () => 0.5
  t.equip(id)
  for (let k = 0; k < 36; k++) t.update(1 / 60, false, 0, 0, false)
  poseViewModel(root, m, t.cur, t.pose)
  root.children.push(m)
  return root
}

function muzzleWorld(id: string): V3T {
  const fit = VIEW_FIT[id], pose = POSES[id].idle
  const m = buildViewModel(id)
  const mz = findChild(m, 'muzzle')
  const local = v3(...mz.position)
  return v3(pose[0], pose[1], pose[2]).add(euler(pose[3], pose[4], pose[5]).rotate(local)).mul(fit.base).toArray()
}

function fpScene(id: string, extra?: (items: DrawItem[]) => void): Scene {
  const items: DrawItem[] = []
  addBox(items, [0, -1.75, 6], [40, 0.2, 40], ground)
  addBox(items, [0, 1, 7.5], [16, 6, 0.4], wallMat)
  addNode(items, viewModelNode(id), adRingGeometry())
  extra?.(items)
  return { items, eye: [0, 0, 0], target: [0, 0, 1], fov: 72, bg: SKY, title: id + ' 第一人称' }
}

function detailScene(id: string): Scene {
  const items: DrawItem[] = []
  const m = buildViewModel(id)
  m.scale = [1, 1, 1]
  const spin = findChild(m, 'spin')
  if (spin && id !== 'cutter') spin.rotation = [90, 0, 0]
  addNode(items, m, adRingGeometry())
  const vehicle = ['excavator', 'longarm', 'ball'].includes(id)
  const f = frame(items, vehicle ? [1.3, 0.8, -0.9] : [1.0, 0.45, 0.55], 40, 1.05)
  return { items, ...f, fov: 40, bg: [0.20, 0.22, 0.25], title: id }
}

const SCENES: Record<string, () => Scene> = {}
for (const id of VIEWMODEL_IDS) {
  SCENES[id] = () => detailScene(id)
  SCENES[id + '_fp'] = () => fpScene(id)
}

SCENES.grinder = () => {
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 0], [12, 0.1, 12], ground)
  const g = buildGrinder()
  addNode(items, g, adRingGeometry())
  return { items, eye: [4.6, 3.6, 5.4], target: [0, 1.1, 0], fov: 45, bg: SKY, title: '粉碎机（出币口朝 +z）' }
}
SCENES.grinder_back = () => {
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 0], [12, 0.1, 12], ground)
  addNode(items, buildGrinder(), adRingGeometry())
  return { items, eye: [-4.4, 4.2, -5.0], target: [0, 1.2, 0], fov: 45, bg: SKY, title: '粉碎机背面' }
}

SCENES.crates = () => {
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 0], [12, 0.1, 12], ground)
  const kinds = ['wood', 'toolbox', 'safe', 'gold'] as const
  kinds.forEach((t, k) => {
    const prop = node('Prop', [-2.1 + k * 1.4, 0, 0])
    const fx = buildCrateFx(t)
    poseCrateFx(t, fx, 1.0 + k * 0.37)
    prop.children.push(buildCrateVisual(t), fx.fx)
    addNode(items, prop, adRingGeometry())
  })
  const b1 = buildBubble('buff', [0.3, 0.8, 1.0]), b2 = buildBubble('weapon', BUBBLE_GOLD)
  poseBubble(b1, -1.2, 1.9, -0.6, 0.4); poseBubble(b2, 1.4, 2.1, -0.6, 0.4)
  addNode(items, b1, adRingGeometry()); addNode(items, b2, adRingGeometry())
  return { items, eye: [0.6, 2.2, 4.6], target: [0, 0.8, 0], fov: 50, bg: SKY, title: '木箱 / 工具箱 / 保险柜 / 金色军火箱 + 气泡' }
}

SCENES.blast = () => {
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 0], [12, 0.1, 12], ground)
  addBox(items, [0, 1.5, 0.6], [6, 3, 0.4], wallMat)
  for (let g = 1; g <= 5; g++) {
    const c = buildCharge([-1.6 + (g - 1) * 0.8, 1.2, 0.4], [0, 0, -1], g)
    if (g % 2 === 0) c.children[1].part!.material = LIGHT_ON
    addNode(items, c, adRingGeometry())
  }
  const ff = fireballFrame(0.12)
  const fire = node('Fire', [1.8, 0.6, -0.5], [0, 0, 0], ff.scale)
  fire.part = { model: 'Sphere', material: ff.material }
  addNode(items, fire, adRingGeometry())
  return { items, eye: [0.4, 1.5, -1.9], target: [0, 1.15, 0.4], fov: 55, bg: SKY, title: '炸药包 5 个编组色（偶数组指示灯亮）+ 火球' }
}

SCENES.hazard_tape = () => {
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 6], [40, 0.1, 40], ground)
  addNode(items, buildHazardTape(-6.3, 0.35, 7.1, 12.4, { gateX: 0.4, gateW: 5.4 }), adRingGeometry())
  return { items, eye: [-3, 4.2, -7.5], target: [0.5, 0.6, 5], fov: 55, bg: SKY, title: '工地警示条（南边留入口）' }
}

SCENES.site_marks = () => {
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 8], [40, 0.1, 40], ground)
  addBox(items, [0.5, 1.5, 6.5], [9, 3, 9], wallMat)
  const m = buildSiteMarkers([{ bounds: [-4, 0, 2, 5, 8, 11] }, { bounds: [6, 0, 3, 9, 6, 9], protected: true }],
    { x0: -3, z0: 12, x1: 4, z1: 20 }, [{ x: 0, y: 0.8, z: 1.99, nx: 0, nz: -1 }, { x: 2, y: 0.8, z: 1.99, nx: 0, nz: -1 }])
  addNode(items, m, adRingGeometry())
  return { items, eye: [-9, 9, -6], target: [1, 0, 9], fov: 55, bg: SKY, title: '场地标记：警示条、倒向区域、炸药红叉' }
}

SCENES.street = () => {
  const items: DrawItem[] = []
  addNode(items, buildStreet(), adRingGeometry())
  const g = buildGrinder()
  const pl = grinderPlace(STREET_GRINDER_POS, 90)
  g.position = pl.position; g.rotation = pl.rotation
  addNode(items, g, adRingGeometry())
  return { items, eye: [-6, 24, -34], target: [0, 0, 0], fov: 55, bg: SKY, title: '街道方块 + 粉碎机 + 工具棚' }
}

/** 吸渣器第一人称 + 旋风（跑 secs 秒后的样子） */
function vacScene(id: string, tier: number, secs: number): Scene {
  const fx = new VacuumFx()
  const mz = muzzleWorld(id)
  for (let t = 0; t < secs; t += 1 / 60) fx.update(1 / 60, true, tier, mz, [0, 0, 1], 7.1, 2.4 + tier * 0.6)
  const geoms = { Ring: vacRingGeometry(), Chunk: vacChunkGeometry() }
  return fpScene(id, items => { for (const i of fx.all()) addInst(items, i, geoms) })
}
SCENES.vac_fx_1 = () => vacScene('vac_basic', 1, 0.7)
SCENES.vac_fx_2 = () => vacScene('vac_mid', 2, 0.7)
SCENES.vac_fx_3 = () => vacScene('vac_pro', 3, 0.7)
SCENES.vac_fx_side = () => {
  const fx = new VacuumFx()
  for (let t = 0; t < 0.8; t += 1 / 60) fx.update(1 / 60, true, 3, [0, 1.4, 0], [0, 0, 1], 7.0, 3.2)
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 4], [20, 0.1, 20], ground)
  const geoms = { Ring: vacRingGeometry(), Chunk: vacChunkGeometry() }
  for (const i of fx.all()) addInst(items, i, geoms)
  return { items, eye: [5.5, 3.2, 2.2], target: [0, 1.4, 3.6], fov: 50, bg: [0.20, 0.22, 0.25], title: '高级吸渣旋风侧视' }
}

SCENES.ad_plasma_beam = () => {
  const fx = new AdWeaponFx({ rand: () => 0.5 })
  const mz = muzzleWorld('ad_plasma')
  fx.update(0.37)
  fx.setPlasmaBeam(true, mz, [0.05, 0.1, 7.3])
  const ring = adRingGeometry()
  return fpScene('ad_plasma', items => {
    for (const i of [fx.beam.core, fx.beam.outer, fx.beam.hitOrb, ...fx.beam.rings]) addInst(items, i, { Ring: ring })
  })
}
SCENES.ad_pulse_flash = () => {
  const fx = new AdWeaponFx()
  fx.pulseFlash([0.05, 0, 7.25])
  fx.update(0.02)
  return fpScene('ad_pulse', items => addInst(items, fx.pulse, {}))
}
SCENES.ad_projectiles = () => {
  const fx = new AdWeaponFx({ rand: () => 0.5 })
  fx.launch('rocket', [-0.7, 1.5, 0], [0, 0, 1], 30, null, null)
  for (let i = 0; i < 2; i++) fx.update(1 / 60)
  fx.launch('singularity', [0.8, 1.5, 0], [0, 0, 1], 30, null, null)
  for (let i = 0; i < 4; i++) fx.update(1 / 60)
  const items: DrawItem[] = []
  addBox(items, [0, -0.05, 4], [20, 0.1, 20], ground)
  const ring = adRingGeometry()
  for (const p of fx.projectiles) {
    const n = buildProjectile(p.kind)
    n.position = p.pos.toArray(); n.quat = p.rot.toArray()
    addNode(items, n, ring)
  }
  // 两个爆炸（火箭火球 / 奇点紫蓝震爆）各取 40% 进度
  for (const [violet, x] of [[false, -4.5], [true, 5.5]] as [boolean, number][]) {
    const b = buildBurst(violet)
    const k = 0.22, maxR = violet ? 5.2 : 3.0
    const os = Math.max(0.05, maxR * 0.65 * Math.sin(k * Math.PI)), rs = maxR * (0.25 + 0.95 * (1 - (1 - k) * (1 - k)))
    b.position = [x, 1.2, 14]; b.children[0].scale = [os, os, os]; b.children[1].scale = [rs, rs, Math.max(0.04, 0.32 * (1 - k))]
    addNode(items, b, ring)
  }
  return { items, eye: [2.6, 2.3, 0.4], target: [0, 1.5, 3.4], fov: 55, bg: [0.20, 0.22, 0.25], title: '火箭弹（左）/ 奇点坍缩弹（右）/ 远处爆炸火球与冲击波' }
}

// ---------------------------------------------------------------- WebGL

const VS = `attribute vec3 p; attribute vec3 n; uniform mat4 vp; varying vec3 vn; varying vec3 vw;
void main(){ vn = n; vw = p; gl_Position = vp * vec4(p, 1.0); }`
const FS = `precision mediump float; varying vec3 vn; varying vec3 vw;
uniform vec4 col; uniform vec3 emis; uniform float unlit; uniform float metal; uniform float rough; uniform vec3 eye; uniform vec3 L;
void main(){
  if (unlit > 0.5) { gl_FragColor = col; return; }
  vec3 N = normalize(vn);
  float d = max(dot(N, L), 0.0);
  float hemi = 0.5 + 0.5 * N.y;
  vec3 base = col.rgb;
  vec3 V = normalize(eye - vw); vec3 H = normalize(L + V);
  float sp = pow(max(dot(N, H), 0.0), mix(80.0, 6.0, rough)) * (1.0 - rough) * mix(0.10, 0.85, metal);
  // 近似原版 PBR 的环境光：非金属 Lambert（天空半球环境 + 太阳），金属多一层按天空颜色的环境反射
  vec3 env = mix(vec3(0.55, 0.52, 0.48), vec3(0.95, 1.0, 1.08), hemi);
  vec3 dif = base * (0.42 * env + 0.85 * d) * (1.0 - metal * 0.5);
  vec3 refl = base * env * metal * mix(0.95, 0.55, rough) + vec3(0.06) * metal;
  vec3 c = (dif + refl) * 1.12 + sp * mix(vec3(1.0), base, metal) + emis;
  gl_FragColor = vec4(c, col.a);
}`

type M4 = Float32Array
function persp(fovY: number, aspect: number, near: number, far: number): M4 {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far)
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0])
}
function lookAt(e: number[], t: number[], up: number[]): M4 {
  const z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]])
  const x = norm(cross(up, z)), y = cross(z, x)
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -dot(x, e), -dot(y, e), -dot(z, e), 1])
}
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]
    o[c * 4 + r] = s
  }
  return o
}

function render(name: string) {
  const mk = SCENES[name]
  if (!mk) throw new Error('没有场景 ' + name)
  const sc = mk()
  const canvas = document.getElementById('c') as HTMLCanvasElement
  const dpr = window.devicePixelRatio || 1
  canvas.width = window.innerWidth * dpr; canvas.height = window.innerHeight * dpr
  canvas.style.width = window.innerWidth + 'px'; canvas.style.height = window.innerHeight + 'px'
  const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true })!
  const sh = (t: number, src: string) => {
    const s = gl.createShader(t)!; gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || '')
    return s
  }
  const pg = gl.createProgram()!
  gl.attachShader(pg, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pg, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pg)
  gl.useProgram(pg)
  const U = (n: string) => gl.getUniformLocation(pg, n)
  const aP = gl.getAttribLocation(pg, 'p'), aN = gl.getAttribLocation(pg, 'n')
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.clearColor(sc.bg[0], sc.bg[1], sc.bg[2], 1)
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
  gl.enable(gl.DEPTH_TEST)
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW)   // 只画正面：绕序换错了会镂空
  // 相机：左手系 → 右手系（z 取反）
  const eye = [sc.eye[0], sc.eye[1], -sc.eye[2]], tgt = [sc.target[0], sc.target[1], -sc.target[2]]
  const vp = mul(persp(sc.fov * Math.PI / 180, canvas.width / canvas.height, 0.02, 600), lookAt(eye, tgt, [0, 1, 0]))
  gl.uniformMatrix4fv(U('vp'), false, vp)
  gl.uniform3fv(U('eye'), eye)
  gl.uniform3fv(U('L'), norm([-0.45, 0.8, 0.4]))
  const draw = (it: DrawItem) => {
    const m = it.mat
    const b1 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b1); gl.bufferData(gl.ARRAY_BUFFER, it.pos, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0)
    const b2 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b2); gl.bufferData(gl.ARRAY_BUFFER, it.nrm, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(aN); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 0, 0)
    gl.uniform4f(U('col'), m.r, m.g, m.b, m.a)
    gl.uniform3fv(U('emis'), m.emissive ?? [0, 0, 0])
    gl.uniform1f(U('unlit'), m.unlit ? 1 : 0)
    gl.uniform1f(U('metal'), m.metallic); gl.uniform1f(U('rough'), m.roughness)
    gl.drawArrays(gl.TRIANGLES, 0, it.pos.length / 3)
  }
  const opaque = sc.items.filter(i => !i.mat.alpha), trans = sc.items.filter(i => i.mat.alpha)
  for (const it of opaque) draw(it)
  const d2 = (c: V3T) => (c[0] - eye[0]) ** 2 + (c[1] - eye[1]) ** 2 + (c[2] - eye[2]) ** 2
  trans.sort((a, b) => d2(b.center) - d2(a.center))
  gl.enable(gl.BLEND); gl.depthMask(false)
  for (const it of trans) {
    if (it.mat.additive) gl.blendFunc(gl.ONE, gl.ONE)
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    draw(it)
  }
  gl.depthMask(true); gl.disable(gl.BLEND)
  const tris = sc.items.reduce((s, i) => s + i.pos.length / 9, 0)
  document.getElementById('t')!.textContent = `${sc.title} · ${tris} 三角形`
  ;(window as any).__ready = true
}

;(window as any).ART = { render, scenes: Object.keys(SCENES) }
