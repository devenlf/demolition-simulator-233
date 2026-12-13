// 爬塔武器特效 ≈ 原版 scripts/Game/TowerFx.lua（基线 2bf27d7，643 行全部搬过来，下面注释里的行号都指它）：
//   M2 破城巨锤：挥动拖尾 spawnSwingTrail、命中整套打击感 spawnHammerImpact（中心闪爆 spawnHammerHit + 贴墙冲击环 + 碎块火星 + 蓄满屏闪）、
//   落地冲击波 + 橙色余波环 spawnShockwave、Lv30 震裂区 spawnQuakeZone；超频脉冲钻 Lv30 短电弧 spawnArc、火箭筒 Lv20 子爆 spawnSubExplosion；
//   M4 超级武器共用的 spawnBurst / spawnRing / spawnBeam / spawnArcChain / spawnDebrisBurst（原版 Arsenal/*.lua 经 ctx.Fx 调）。
//
// 纯逻辑（不 import 'cc'）：原版每个特效建一个或几个场景节点，这里换成对象池里的 FxInst（game/art/fx-common），每帧原地改，不新建对象。
//   TowerFx.list() = 这一帧全部要画的实例（同一个数组对象，spawn / update / clear 后原地重排），渲染层每帧 drawFx('towerfx', TowerFx.list())。
//   节点 → 实例：拖尾 1 个 Box；爆点 / 命中闪爆 / 子爆 1 个 Sphere；冲击环（spawnRing / spawnShockwave）父节点 + OuterRing / InnerRing
//   → 2 个 Ring（父节点的位置 / 旋转 + 子节点的缩放，父节点缩放恒为 1、子节点无偏移无旋转，所以直接合成一个变换）；
//   震裂区父节点 + Rim（Ring）+ Disc（Cylinder）→ 2 个；电弧 / 折线电弧每段、光柱各 1 个 Cylinder。
//   list() 顺序：拖尾、爆点、冲击环（每个 Outer、Inner）、震裂区（每个 Rim、Disc）、电弧、光柱（各自按生成先后）。
//   程序圆环（原版 buildRingModel，59–97 行：24 段 × 6 边、R = 1、管径 0.055，躺在 XZ 平面）= towerRingGeometry()，
//   render/model-geo 的 modelGeo('Ring', 'towerfx') 用它。
//   材质：原版 makeAddMat / getAddMat（NoTextureAdd 叠加不受光）→ mat-spec 的 additive()；震裂区圆盘 Mat.Glow → glow()（半透明 + 自发光，唯一要排序的）。
//   原版特效颜色都不随时间变（淡出全靠缩放），所以没有按时间换材质；getAddMat 照原版按 %.2f 键缓存（同键沿用第一次的颜色）。
//
// 坐标：沿用原版 UrhoX 左手系（x 右、y 上、z 前，见 meshkit.ts 文件头），向量参数是 { x, y, z }（meshkit 的 Vec3 可直接传），
//   四元数是 { w, x, y, z }（meshkit 的 Quat 可直接传），FxInst 也是这套坐标，渲染层统一换 Cocos 右手系。
//
// 和原版的差异（只有接口层面，数值 / 时序 / 淘汰规则逐行一致，tools/tests/tower-fx.test.mjs 拿原版 Lua 逐帧对拍）：
//   · Init(scene) → init()：不需要场景；原版 Root()（返回特效根节点，Arsenal 的 cluster_gun / flail 往上挂自己的节点）没有对应，
//     M4 那两把要自己出 FxInst 列表。原版没有 Flash（_shared.lua 946 行 pcall 调的 ctx.Fx.Flash 在原版就是空操作）。
//   · 碎屑 / 粉尘：原版 Debris.SpawnChip / SpawnDust → 233 game/debris.ts 的 Debris.spawnChip / spawnDust（参数顺序一样），
//     可用 setDebris() 换掉（测试用）。原版 Debris 和这里共用 math.random，233 的 Debris 有自己的 random，所以两边随机数交错顺序不同（分布一样）。
//   · 随机数：原版 math.random → 模块级 rand（默认 Math.random，setRandom() 可换成固定序列）。
//   · getAddMat 的键用 toFixed(2)，只在恰好 .125 / .625 这种二进制精确的半值上和 C 的 %.2f 舍入不同（颜色差 0.005，可忽略）。
//   · 屏幕闪光：原版 TowerFx.ScreenFlash → setFlashHandler 注册的回调（原版 main.lua 4477 行注册的是 Hud.ScreenFlash）。
//
// 原版的毛病（照搬，没改）：
//   · 上限只在 SpawnBurst（24）/ SpawnRing（20）/ SpawnBeam（24）/ SpawnArcChain（32 段）/ SpawnQuakeZone（4）里查；
//     SpawnHammerHit / SpawnSubExplosion 往爆点表里加、SpawnShockwave 的主环往冲击环表里加、SpawnArc 往电弧表里加都不查上限，
//     拖尾没有上限，所以这几张表可以超过上限；超过以后 SpawnBurst 等每次也只淘汰最老的一个，所以和不查上限的混着刷时会一直高于上限
//     （测试里的压力场景：爆点到 30、电弧到 41）。
//   · 震裂区一帧最多打一次 onPulse（dt 比间隔大时余量累到后面几帧补）；到寿命那一帧先删、不再打，所以 3 秒 / 0.5 秒正常帧率是 5 次
//     不是 6 次（dt 0.0025 这种顿帧小步长累加误差会让第 6 次赶在删之前，原版也是 6 次）。
//   · Count() 数的是特效条目（一个冲击环 / 震裂区算 1 个，虽然各有 2 个实例），注释写的「节点总数」不准。
//
// 主循环接法（原版 main.lua）：
//   · update(dt)：dt = 主循环的游戏时间 dt = realDt × 时间缩放（realDt = min(帧间隔, 0.05)；顿帧 hitstop 时 ×0.05、慢动作 ×0.35），
//     每帧都调、不管有没有弹窗（5742 行；GameDebug.StepArsenal 5342 行按子步长另调）。所以顿帧时特效几乎定住，震裂区的 onPulse 也按游戏时间走。
//     原版顺序是先处理输入 / 开火（各种 spawn），再 Update，再渲染——spawn 出来的节点在 Update 之前是建节点时的缩放（爆点 / 冲击环是 1），
//     所以同一帧里要先 spawn、再 update、最后 drawFx（反过来的话新爆点会按 1 米大小闪一帧）。
//   · clear()：原版在开排行榜（onRank）、回首页（onCloseAll，两次）、切爬塔层（onLoadFloor，两次 / onSwitchFloor）、退出爬塔恢复模式（onRestoreMode）时调。
//   · setGroundFinder(fn)：原版 main.lua 324–328 行：
//       function(gx, gy, gz) local t = projectileRay(Vector3(gx, gy + 0.12, gz), Vector3(0, -1, 0), gy + 0.5)
//         if t then return gy + 0.12 - t + 0.06 end return 0.08 end
//     （从 (gx, gy + 0.12, gz) 往下打 gy + 0.5 米的射线，打到返回地面高度 + 0.06，打不到返回 0.08）。返回 null / undefined 也当 0.08。
//   · setFlashHandler(fn)：原版传 Hud.ScreenFlash(color, seconds, alpha)（Hud.lua 1803 行：color 是 0..1 或 0..255 的 [r, g, b]，
//     null = 白；时长夹到 0.05–0.45 秒、默认 0.22；不透明度夹到 0.05–0.85、默认 0.65；不拦点击，按真实时间淡出）。
import { Geometry, euler, fromTo, v3 } from './meshkit'
import { MatSpec, additive, glow } from './mat-spec'
import { FxInst, newInst, ringGeometry } from './fx-common'
import { Debris } from '../debris'

const { sin, min, max, abs, sqrt, PI: pi } = Math

/** 向量参数（meshkit 的 Vec3 可直接传） */
export interface TowerVec { x: number; y: number; z: number }
/** 四元数参数（meshkit 的 Quat 可直接传） */
export interface TowerQuat { w: number; x: number; y: number; z: number }
/** 颜色 [r, g, b]（0..1；缺的分量用各函数自己的默认值） */
export type TowerColor = readonly number[] | null | undefined
/** 地面查找：给 (x, y, z) 返回下方地面高度（null / undefined → 0.08） */
export type TowerGroundFinder = (x: number, y: number, z: number) => number | null | undefined
/** 屏幕闪光回调（≈ Hud.ScreenFlash(color, seconds, alpha)） */
export type TowerFlashFn = (color: readonly number[] | null, dur: number | null, alpha: number | null) => void
/** 震裂区每次震击回调（原版 onPulse(px, py, pz, r)） */
export type TowerPulseFn = (x: number, y: number, z: number, r: number) => void
/** 碎屑 / 粉尘出口（= game/debris.ts 的 DebrisSystem 的这两个方法） */
export interface TowerFxDebris {
  spawnChip(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, matKey: string, tone: number, spark: boolean): void
  spawnDust(x: number, y: number, z: number, size: number, matKey: string, vx?: number | null, vy?: number | null, vz?: number | null): void
}

/** 上限（34–37 行；震裂区 4 在 450 行） */
export const TOWER_FX_LIMITS = { arcs: 32, bursts: 24, shocks: 20, beams: 24, quakes: 4 } as const
const MAX_ARCS = TOWER_FX_LIMITS.arcs
const MAX_BURSTS = TOWER_FX_LIMITS.bursts
const MAX_SHOCKS = TOWER_FX_LIMITS.shocks
const MAX_BEAMS = TOWER_FX_LIMITS.beams
const MAX_QUAKES = TOWER_FX_LIMITS.quakes

/** 固定材质（原版 Init 的 mats_，109–115 行） */
export const TOWER_MATS = {
  goldCore: additive(0.95, 0.72, 0.18),
  goldOuter: additive(0.90, 0.48, 0.10),
  goldFlash: additive(0.62, 0.44, 0.12),
  cyanCore: additive(0.45, 0.94, 1.00),
  quakeRing: glow(1.00, 0.68, 0.14, 0.78),
}
const M = TOWER_MATS

/** 冲击环 / 震裂区边圈的网格（原版 buildRingModel，59–97 行）：单位半径、24 段 × 6 边、管径 0.055，躺在 XZ 平面（绕 y 轴）。
 *  fx-common 的 ringGeometry 是立在 XY 平面的（VacuumFx / AdWeaponFx 的环），这里把 y / z 对调成原版的 (r·cosθ, tr·sinφ, r·sinθ)；
 *  对调是镜像，(b-a)×(c-a) 跟着变号，所以法线是 -(nx, nz, ny)，和原版逐个顶点一样（顶点顺序也一样）。 */
export function towerRingGeometry(): Geometry {
  const g = ringGeometry(24, 6, 0.055)
  const p = g.positions, n = g.normals
  for (let i = 0; i < p.length; i += 3) {
    const py = p[i + 1]; p[i + 1] = p[i + 2]; p[i + 2] = py
    const nx = n[i], ny = n[i + 1], nz = n[i + 2]
    n[i] = -nx; n[i + 1] = -nz; n[i + 2] = -ny
  }
  return g
}

// ---------------------------------------------------------------- 状态（原版 9–50 行的模块局部变量）

interface Trail { inst: FxInst; t: number; life: number; bx: number; by: number; bz: number }
interface Burst { inst: FxInst; t: number; life: number; maxR: number }
interface Shock { r1: FxInst; r2: FxInst; t: number; life: number; maxR: number }
interface Quake {
  rim: FxInst; disc: FxInst
  x: number; y: number; z: number
  radius: number; t: number; life: number; interval: number; pulseAcc: number
  onPulse: TowerPulseFn | null
  /** 每次从池里取出来 +1（onPulse 回调里清掉 / 重建了震裂区时，原版接着改的是已删掉的节点，这里就不改） */
  gen: number
}
interface Arc { inst: FxInst; t: number; life: number }
interface Beam { inst: FxInst; t: number; life: number; baseR: number; len: number }

/** 原版 root_ / ringModel_ 建好了没有（Init 之前所有 spawn 都直接返回，SpawnDebrisBurst 除外） */
let inited = false
const trails: Trail[] = []
const bursts: Burst[] = []
const shocks: Shock[] = []
const quakes: Quake[] = []
const arcs: Arc[] = []
const beams: Beam[] = []
const freeTrails: Trail[] = []
const freeBursts: Burst[] = []
const freeShocks: Shock[] = []
const freeQuakes: Quake[] = []
const freeArcs: Arc[] = []
const freeBeams: Beam[] = []
/** getAddMat 的缓存（30 行 dynMats_，Init / Clear 都不清；键是 %.2f，颜色种类有限） */
const dynMats = new Map<string, MatSpec>()
let flashFn: TowerFlashFn | null = null
let groundFinder: TowerGroundFinder | null = null
let lastBurstLife = 0.0, lastBurstMaxR = 0.0, lastShockY = 0.0
let lastSubLife = 0.0, lastSubMaxR = 0.0
let rand: () => number = Math.random
let debris: TowerFxDebris = Debris
/** 这一帧要画的实例（list() 返回它） */
const out: FxInst[] = []

// ---------------------------------------------------------------- 小工具

/** 39–47 行 getAddMat：按 %.2f 键缓存叠加材质（同键返回第一次建的，颜色是第一次的原值） */
function getAddMat(r: number, g: number, b: number): MatSpec {
  const key = `${r.toFixed(2)}_${g.toFixed(2)}_${b.toFixed(2)}`
  let m = dynMats.get(key)
  if (!m) { m = additive(r, g, b); dynMats.set(key, m) }
  return m
}

/** 原地删第 i 个（table.remove(list, i)，不新建数组） */
function removeAt<T>(a: T[], i: number) {
  for (let j = i; j < a.length - 1; j++) a[j] = a[j + 1]
  a.pop()
}

/** 新建节点时的样子：位置、旋转（null = 单位）、缩放，可见 */
function place(i: FxInst, px: number, py: number, pz: number, q: TowerQuat | null, sx: number, sy: number, sz: number) {
  i.px = px; i.py = py; i.pz = pz
  if (q) { i.qw = q.w; i.qx = q.x; i.qy = q.y; i.qz = q.z } else { i.qw = 1; i.qx = 0; i.qy = 0; i.qz = 0 }
  i.sx = sx; i.sy = sy; i.sz = sz
  i.visible = true
}

/** 圆柱从 p0 拉到 p1 的朝向（211 / 253 / 491 行：几乎正朝下时用 Quaternion(180, 0, 0)，否则 Quaternion(UP, dir)） */
function cylRot(dx: number, dy: number, dz: number): TowerQuat {
  return dy < -0.9999 ? euler(180, 0, 0) : fromTo(v3(0, 1, 0), v3(dx, dy, dz))
}

function newTrail(): Trail { return { inst: newInst('Box', M.goldCore), t: 0, life: 0, bx: 1, by: 1, bz: 1 } }
function newBurst(): Burst { return { inst: newInst('Sphere', M.goldCore), t: 0, life: 0, maxR: 0 } }
function newShock(): Shock { return { r1: newInst('Ring', M.goldCore), r2: newInst('Ring', M.goldOuter), t: 0, life: 0, maxR: 0 } }
function newQuake(): Quake {
  return { rim: newInst('Ring', M.goldOuter), disc: newInst('Cylinder', M.quakeRing), x: 0, y: 0, z: 0, radius: 0, t: 0, life: 0,
    interval: 0, pulseAcc: 0, onPulse: null, gen: 0 }
}
function newArc(): Arc { return { inst: newInst('Cylinder', M.cyanCore), t: 0, life: 0 } }
function newBeam(): Beam { return { inst: newInst('Cylinder', M.cyanCore), t: 0, life: 0, baseR: 0, len: 0 } }

// node:Remove()：实例藏起来、条目回池
function freeTrail(e: Trail) { e.inst.visible = false; freeTrails.push(e) }
function freeBurst(e: Burst) { e.inst.visible = false; freeBursts.push(e) }
function freeShock(e: Shock) { e.r1.visible = false; e.r2.visible = false; freeShocks.push(e) }
function freeQuake(e: Quake) { e.rim.visible = false; e.disc.visible = false; e.onPulse = null; freeQuakes.push(e) }
function freeArc(e: Arc) { e.inst.visible = false; freeArcs.push(e) }
function freeBeam(e: Beam) { e.inst.visible = false; freeBeams.push(e) }

/** 重排 list()（spawn / update / clear 之后调，原地改同一个数组） */
function rebuild() {
  let n = 0
  for (let i = 0; i < trails.length; i++) out[n++] = trails[i].inst
  for (let i = 0; i < bursts.length; i++) out[n++] = bursts[i].inst
  for (let i = 0; i < shocks.length; i++) { out[n++] = shocks[i].r1; out[n++] = shocks[i].r2 }
  for (let i = 0; i < quakes.length; i++) { out[n++] = quakes[i].rim; out[n++] = quakes[i].disc }
  for (let i = 0; i < arcs.length; i++) out[n++] = arcs[i].inst
  for (let i = 0; i < beams.length; i++) out[n++] = beams[i].inst
  out.length = n
}

/** 全部条目回池（Init / Clear） */
function releaseAll() {
  for (let i = 0; i < trails.length; i++) freeTrail(trails[i])
  for (let i = 0; i < bursts.length; i++) freeBurst(bursts[i])
  for (let i = 0; i < shocks.length; i++) freeShock(shocks[i])
  for (let i = 0; i < quakes.length; i++) freeQuake(quakes[i])
  for (let i = 0; i < arcs.length; i++) freeArc(arcs[i])
  for (let i = 0; i < beams.length; i++) freeBeam(beams[i])
  trails.length = 0; bursts.length = 0; shocks.length = 0; quakes.length = 0; arcs.length = 0; beams.length = 0
}

/** 往爆点表里加一个 Sphere（SpawnBurst / SpawnHammerHit / SpawnSubExplosion 共用的建节点部分；缩放是新节点的 1） */
function pushBurst(pos: TowerVec, mat: MatSpec, life: number, maxR: number) {
  const e = freeBursts.pop() ?? newBurst()
  e.inst.material = mat
  place(e.inst, pos.x, pos.y, pos.z, null, 1, 1, 1)
  e.t = 0.0; e.life = life; e.maxR = maxR
  bursts.push(e)
}

/** 往冲击环表里加一个父节点 + OuterRing / InnerRing（SpawnRing / SpawnShockwave 共用；子节点缩放是新节点的 1） */
function pushShock(px: number, py: number, pz: number, q: TowerQuat | null, m1: MatSpec, m2: MatSpec, life: number, maxR: number) {
  const e = freeShocks.pop() ?? newShock()
  e.r1.material = m1; e.r2.material = m2
  place(e.r1, px, py, pz, q, 1, 1, 1)
  place(e.r2, px, py, pz, q, 1, 1, 1)
  e.t = 0.0; e.life = life; e.maxR = maxR
  shocks.push(e)
}

// ---------------------------------------------------------------- 对外

/** 99–102 行 SetGroundFinder：冲击波贴地用的地面查找（原版传的见文件头） */
function setGroundFinder(fn: TowerGroundFinder | null) {
  groundFinder = fn
}

/** 104–117 行 Init：建根节点 / 圆环模型 / 材质，清空各表（原版不删旧节点，这里回池） */
function init() {
  inited = true
  releaseAll()
  rebuild()
}

/** 119–122 行 SetFlashHandler */
function setFlashHandler(fn: TowerFlashFn | null) {
  flashFn = fn
}

/** 129–134 行 ScreenFlash：转给 setFlashHandler 注册的回调 */
function screenFlash(color?: readonly number[] | null, dur?: number | null, alpha?: number | null) {
  if (flashFn) flashFn(color ?? null, dur ?? null, alpha ?? null)
}

/** 136–158 行 SpawnBurst：通用紧凑爆点闪光（Sphere，半径夹到 0.18–2.2，寿命夹到 0.05–0.35 秒，满 24 个淘汰最老的） */
function spawnBurst(pos: TowerVec, maxRadius?: number | null, color?: TowerColor, life?: number | null) {
  if (!inited || !pos) return
  if (bursts.length >= MAX_BURSTS) freeBurst(bursts.shift()!)
  const c = color ?? [0.95, 0.72, 0.18]
  const mr = max(0.18, min(2.2, maxRadius ?? 0.45))
  const lf = max(0.05, min(0.35, life ?? 0.14))
  lastBurstLife = lf; lastBurstMaxR = mr
  pushBurst(pos, getAddMat(c[0] ?? 1.0, c[1] ?? 0.75, c[2] ?? 0.2), lf, mr)
  rebuild()
}

/** 160–190 行 SpawnRing：通用扩散冲击波环（两圈同色 Ring，任意高度 / 倾角 rot，满 20 个淘汰最老的；寿命默认 0.30、半径至少 0.4） */
function spawnRing(pos: TowerVec, maxRadius?: number | null, color?: TowerColor, life?: number | null, rot?: TowerQuat | null) {
  if (!inited || !pos) return
  if (shocks.length >= MAX_SHOCKS) freeShock(shocks.shift()!)
  const c = color ?? [0.95, 0.72, 0.18]
  const mat = getAddMat(c[0] ?? 1.0, c[1] ?? 0.75, c[2] ?? 0.2)
  pushShock(pos.x, pos.y, pos.z, rot ?? null, mat, mat, life ?? 0.30, max(0.4, maxRadius ?? 2.0))
  rebuild()
}

/** 192–219 行 SpawnBeam：通用光柱 / 拖尾射线（Cylinder 从 p0 拉到 p1，短于 0.05 米不画；半径默认 0.06、寿命 0.18，变细到 25%；满 24 根淘汰最老的） */
function spawnBeam(p0: TowerVec, p1: TowerVec, radius?: number | null, color?: TowerColor, life?: number | null) {
  if (!inited || !p0 || !p1) return
  const sx = p1.x - p0.x, sy = p1.y - p0.y, sz = p1.z - p0.z
  const len = sqrt(sx * sx + sy * sy + sz * sz)
  if (len < 0.05) return
  if (beams.length >= MAX_BEAMS) freeBeam(beams.shift()!)
  const c = color ?? [0.35, 0.86, 1.0]
  const e = freeBeams.pop() ?? newBeam()
  const r = radius ?? 0.06
  place(e.inst, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5, (p0.z + p1.z) * 0.5, cylRot(sx / len, sy / len, sz / len), r * 2.0, len, r * 2.0)
  e.inst.material = getAddMat(c[0] ?? 0.4, c[1] ?? 0.9, c[2] ?? 1.0)
  e.t = 0.0; e.life = life ?? 0.18; e.baseR = r * 2.0; e.len = len
  beams.push(e)
  rebuild()
}

/** 221–263 行 SpawnArcChain：折线电弧（1–6 段，中间折点随机抖 jitter，每段一根粗 0.055 的 Cylinder，短于 0.04 米的段跳过；
 *  电弧表满 32 段时每加一段淘汰最老的一段；寿命默认 0.18，不变形） */
function spawnArcChain(p0: TowerVec, p1: TowerVec, color?: TowerColor, segments?: number | null, jitter?: number | null, life?: number | null) {
  if (!inited || !p0 || !p1) return
  const segs = max(1, min(6, segments ?? 3))
  const jit = jitter ?? 0.28
  const c = color ?? [0.35, 0.92, 1.0]
  const mat = getAddMat(c[0] ?? 0.35, c[1] ?? 0.92, c[2] ?? 1.0)
  let prevX = p0.x, prevY = p0.y, prevZ = p0.z
  const spanX = p1.x - p0.x, spanY = p1.y - p0.y, spanZ = p1.z - p0.z
  const lf = life ?? 0.18
  for (let s = 1; s <= segs; s++) {
    const u = s / segs
    let ptX = p0.x + spanX * u, ptY = p0.y + spanY * u, ptZ = p0.z + spanZ * u
    if (s < segs) {
      const jx = (rand() - 0.5) * jit, jy = (rand() - 0.5) * jit, jz = (rand() - 0.5) * jit
      ptX = ptX + jx; ptY = ptY + jy; ptZ = ptZ + jz
    }
    const dx = ptX - prevX, dy = ptY - prevY, dz = ptZ - prevZ
    const len = sqrt(dx * dx + dy * dy + dz * dz)
    if (len >= 0.04) {
      if (arcs.length >= MAX_ARCS) freeArc(arcs.shift()!)
      const e = freeArcs.pop() ?? newArc()
      place(e.inst, (prevX + ptX) * 0.5, (prevY + ptY) * 0.5, (prevZ + ptZ) * 0.5, cylRot(dx / len, dy / len, dz / len), 0.055, len, 0.055)
      e.inst.material = mat
      e.t = 0.0; e.life = lf
      arcs.push(e)
    }
    prevX = ptX; prevY = ptY; prevZ = ptZ
  }
  rebuild()
}

/** 265–283 行 SpawnDebrisBurst：受控碎屑喷溅（1–10 块 Debris.spawnChip，速度默认 4.5，材质默认 concrete；不画实例，Init 前也能调） */
function spawnDebrisBurst(pos: TowerVec, count?: number | null, matKey?: string | null, spark?: boolean | null, speed?: number | null) {
  if (!pos) return
  const n = min(10, max(1, count ?? 4))
  const spd = speed ?? 4.5
  const mk = matKey ?? 'concrete'
  for (let k = 1; k <= n; k++) {
    const x = pos.x + (rand() - 0.5) * 0.4
    const y = max(0.12, pos.y + (rand() - 0.5) * 0.3)
    const z = pos.z + (rand() - 0.5) * 0.4
    const vx = (rand() - 0.5) * spd
    const vy = 1.5 + rand() * (spd * 0.65)
    const vz = (rand() - 0.5) * spd
    const size = 0.045 + rand() * 0.025
    debris.spawnChip(x, y, z, vx, vy, vz, size, mk, 1, spark === true)
  }
}

/** 285–314 行 SpawnSwingTrail：眼前挥出一道弧光（金色 Box 片：蓄满 5 片 0.055×0.42、寿命 0.22 秒，否则 3 片 0.036×0.28、0.16 秒；宽 / 厚随寿命收到 0） */
function spawnSwingTrail(startPos: TowerVec, dir: TowerVec, charged?: boolean | null) {
  if (!inited || !startPos || !dir) return
  const d = v3(dir.x, dir.y, dir.z).normalized()
  let right = v3(0, 1, 0).cross(d)
  if (right.len() < 0.01) right = v3(1, 0, 0); else right = right.normalized()
  const up = d.cross(right).normalized()
  const count = charged ? 5 : 3
  const qd = fromTo(v3(0, 0, 1), d)
  for (let i = 1; i <= count; i++) {
    const u = (i - 1) / max(1, count - 1)
    const e = freeTrails.pop() ?? newTrail()
    e.inst.material = (i % 2 === 1) ? M.goldCore : M.goldOuter
    const a = 0.28 - u * 0.54, b = 0.34 - u * 0.62, c = 0.35 + sin(u * pi) * 0.26
    const w = charged ? 0.055 : 0.036
    const h = charged ? 0.42 : 0.28
    place(e.inst,
      startPos.x + right.x * a + up.x * b + d.x * c,
      startPos.y + right.y * a + up.y * b + d.y * c,
      startPos.z + right.z * a + up.z * b + d.z * c,
      qd.mul(euler(0, 0, -38 + u * 30)), w, h, 0.018)
    e.t = 0.0; e.life = charged ? 0.22 : 0.16
    e.bx = w; e.by = h; e.bz = 0.018
    trails.push(e)
  }
  rebuild()
}

/** 316–333 行 SpawnHammerHit：巨锤命中中心闪爆（goldFlash Sphere；蓄满 0.09 秒、半径 radius×0.20 夹到 0.28–0.50，否则 0.07 秒、×0.16 夹到 0.22–0.38；不查上限） */
function spawnHammerHit(pos: TowerVec, radius: number, charged?: boolean | null) {
  if (!inited || !pos) return
  const life = charged ? 0.09 : 0.07
  const maxR = charged ? min(0.50, max(0.28, radius * 0.20)) : min(0.38, max(0.22, radius * 0.16))
  lastBurstLife = life; lastBurstMaxR = maxR
  pushBurst(pos, M.goldFlash, life, maxR)
  rebuild()
}

const RING_TAP = [1.0, 0.80, 0.28] as const
const RING_CHARGED_2 = [1.0, 0.55, 0.12] as const
const RING_CHARGED_3 = [0.95, 0.30, 0.08] as const
const RING_AFTERSHOCK = [1.0, 0.52, 0.12] as const

/** 335–371 行 SpawnHammerImpact：巨锤命中整套（中心闪爆 + 贴墙金环 r×1.35；蓄满再加橙 r×2.1、红 r×2.9 两圈和屏闪 (1, 0.78, 0.30) 0.16 秒 0.24；
 *  碎块 7 / 12 块（前 2 / 4 块是火星）沿法线朝外喷）。pos = 已沿法线外移一点的命中点，normal = 命中面法线（null → (0,0,-1)），
 *  radius = 本锤坑半径（米），charged = 蓄满（原版传 fullCharge or isCrit），matKey = 命中材质（碎块颜色，默认 concrete） */
function spawnHammerImpact(pos: TowerVec, normal: TowerVec | null | undefined, radius: number, charged?: boolean | null, matKey?: string | null) {
  if (!inited || !pos) return
  spawnHammerHit(pos, radius, charged)
  let nrm = normal ? v3(normal.x, normal.y, normal.z) : v3(0, 0, -1)
  if (nrm.len() < 0.01) nrm = v3(0, 0, -1)
  nrm = nrm.normalized()
  const rot = fromTo(v3(0, 1, 0), nrm)
  const ringPos = { x: pos.x + nrm.x * 0.04, y: pos.y + nrm.y * 0.04, z: pos.z + nrm.z * 0.04 }
  const r = max(0.6, radius ?? 0.9)
  spawnRing(ringPos, r * 1.35, RING_TAP, 0.20, rot)
  if (charged) {
    spawnRing(ringPos, r * 2.1, RING_CHARGED_2, 0.30, rot)
    spawnRing(ringPos, r * 2.9, RING_CHARGED_3, 0.40, rot)
    screenFlash([1.0, 0.78, 0.30], 0.16, 0.24)
  }
  const mk = matKey ?? 'concrete'
  const nChunks = charged ? 12 : 7
  const nSparks = charged ? 4 : 2
  const spd = charged ? 7.5 : 5.0
  for (let i = 1; i <= nChunks; i++) {
    const spark = i <= nSparks
    const x = pos.x + (rand() - 0.5) * r * 0.6
    const y = max(0.12, pos.y + (rand() - 0.5) * r * 0.5)
    const z = pos.z + (rand() - 0.5) * r * 0.6
    const vx = nrm.x * spd * (0.6 + rand() * 0.6) + (rand() - 0.5) * spd
    const vy = 1.2 + rand() * spd * 0.7
    const vz = nrm.z * spd * (0.6 + rand() * 0.6) + (rand() - 0.5) * spd
    const size = spark ? (0.03 + rand() * 0.02) : (0.05 + rand() * 0.04)
    debris.spawnChip(x, y, z, vx, vy, vz, size, mk, 1, spark)
  }
}

/** 373–389 行 SpawnSubExplosion：火箭筒子爆 / 远程爆破闪球（goldOuter Sphere，0.24 秒，半径 radius×0.9 夹到 0.65–2.0；不查上限） */
function spawnSubExplosion(pos: TowerVec, radius?: number | null) {
  if (!inited || !pos) return
  const life = 0.24
  const maxR = max(0.65, min(2.0, (radius ?? 1.0) * 0.90))
  lastSubLife = life; lastSubMaxR = maxR
  pushBurst(pos, M.goldOuter, life, maxR)
  rebuild()
}

/** 391–439 行 SpawnShockwave：贴地扩散冲击波（地面高度用 setGroundFinder 的函数找；金色双环 0.40 秒、半径至少 1.2，不查上限；
 *  再荡开一道橙色余波 spawnRing（半径 max(1.6, radius×1.45)、0.55 秒）；10 颗金色火星碎屑）。hitNormal：竖墙沿水平法线外移 0.38 再找地面，
 *  天花板（ny < -0.3）沿法线下移到楼板下方 */
function spawnShockwave(pos: TowerVec, radius: number, hitNormal?: TowerVec | null) {
  if (!inited || !pos) return
  let gx = pos.x, gy = pos.y, gz = pos.z
  if (hitNormal) {
    if (abs(hitNormal.x) + abs(hitNormal.z) > 0.1) {
      gx = pos.x + hitNormal.x * 0.38
      gz = pos.z + hitNormal.z * 0.38
    }
    if (hitNormal.y < -0.3) gy = max(0.08, pos.y + hitNormal.y * 0.38)
  }
  const found = groundFinder ? groundFinder(gx, gy, gz) : null
  const groundY = found ?? 0.08
  lastShockY = groundY
  pushShock(pos.x, groundY, pos.z, null, M.goldCore, M.goldOuter, 0.40, max(1.2, radius))
  spawnRing({ x: pos.x, y: groundY + 0.04, z: pos.z }, max(1.6, radius * 1.45), RING_AFTERSHOCK, 0.55)
  for (let k = 1; k <= 10; k++) {
    const x = pos.x + (rand() - 0.5) * 0.9
    const z = pos.z + (rand() - 0.5) * 0.9
    const vx = (rand() - 0.5) * 5.0
    const vy = 2.2 + rand() * 2.8
    const vz = (rand() - 0.5) * 5.0
    debris.spawnChip(x, groundY + 0.15, z, vx, vy, vz, 0.055, 'concrete', 1, true)
  }
  rebuild()
}

/** 441–478 行 SpawnQuakeZone：Lv30 震裂区（金边圈 Ring + 半透明发光圆盘 Cylinder，边圈 / 圆盘随时间轻微脉动、最后 0.5 秒压扁淡出；
 *  持续 duration 秒（默认 3），每 interval 秒（默认 0.5）回调一次 onPulse(x, y, z, radius) 并扬一团尘；最多同时 4 个，满了淘汰最老的） */
function spawnQuakeZone(pos: TowerVec, radius: number, duration?: number | null, interval?: number | null, onPulse?: TowerPulseFn | null) {
  if (!inited || !pos) return
  if (quakes.length >= MAX_QUAKES) freeQuake(quakes.shift()!)
  const e = freeQuakes.pop() ?? newQuake()
  e.gen++
  const py = max(0.06, pos.y)
  place(e.rim, pos.x, py, pos.z, null, radius, 0.25, radius)
  place(e.disc, pos.x, py, pos.z, null, radius * 1.9, 0.03, radius * 1.9)
  e.rim.material = M.goldOuter
  e.disc.material = M.quakeRing
  e.x = pos.x; e.y = pos.y; e.z = pos.z
  e.radius = radius; e.t = 0.0; e.life = duration ?? 3.0
  e.interval = interval ?? 0.5; e.pulseAcc = 0.0
  e.onPulse = onPulse ?? null
  quakes.push(e)
  rebuild()
}

/** 480–498 行 SpawnArc：短电弧线（超频脉冲钻 Lv30；cyanCore Cylinder 粗 0.04，0.14 秒，短于 0.05 米不画；不查上限） */
function spawnArc(p0: TowerVec, p1: TowerVec) {
  if (!inited || !p0 || !p1) return
  const sx = p1.x - p0.x, sy = p1.y - p0.y, sz = p1.z - p0.z
  const len = sqrt(sx * sx + sy * sy + sz * sz)
  if (len < 0.05) return
  const e = freeArcs.pop() ?? newArc()
  place(e.inst, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5, (p0.z + p1.z) * 0.5, cylRot(sx / len, sy / len, sz / len), 0.04, len, 0.04)
  e.inst.material = M.cyanCore
  e.t = 0.0; e.life = 0.14
  arcs.push(e)
  rebuild()
}

/** 500–600 行 Update：推进拖尾 / 爆点 / 冲击环 / 震裂区（含 onPulse）/ 电弧 / 光柱，到寿命的删掉。dt 见文件头（游戏时间，顿帧时很小） */
function update(dt: number) {
  let i = 0
  while (i < trails.length) {
    const tr = trails[i]
    tr.t = tr.t + dt
    const k = tr.t / tr.life
    if (k >= 1.0) {
      freeTrail(tr); removeAt(trails, i)
    } else {
      const f = 1.0 - k
      tr.inst.sx = tr.bx * f; tr.inst.sy = tr.by; tr.inst.sz = tr.bz * f
      i++
    }
  }

  i = 0
  while (i < bursts.length) {
    const b = bursts[i]
    b.t = b.t + dt
    const k = b.t / b.life
    if (k >= 1.0) {
      freeBurst(b); removeAt(bursts, i)
    } else {
      const s = max(0.04, b.maxR * sin(k * pi))
      b.inst.sx = s; b.inst.sy = s; b.inst.sz = s
      i++
    }
  }

  i = 0
  while (i < shocks.length) {
    const sw = shocks[i]
    sw.t = sw.t + dt
    const k = sw.t / sw.life
    if (k >= 1.0) {
      freeShock(sw); removeAt(shocks, i)
    } else {
      const ease = 1.0 - (1.0 - k) * (1.0 - k)
      const r = sw.maxR * (0.20 + 0.85 * ease)
      const h = max(0.02, 0.10 * (1.0 - k))
      sw.r1.sx = r; sw.r1.sy = h; sw.r1.sz = r
      const rIn = sw.maxR * (0.10 + 0.65 * ease)
      sw.r2.sx = rIn; sw.r2.sy = h * 0.8; sw.r2.sz = rIn
      i++
    }
  }

  i = 0
  while (i < quakes.length) {
    const q = quakes[i]
    q.t = q.t + dt
    if (q.t >= q.life) {
      freeQuake(q); removeAt(quakes, i)
    } else {
      q.pulseAcc = q.pulseAcc + dt
      if (q.pulseAcc >= q.interval) {
        q.pulseAcc = q.pulseAcc - q.interval
        // 回调里可能 clear / 新建震裂区（条目回池又被取走）：原版接着用的是这个震裂区自己的字段、改的是已删掉的节点，所以先记下来
        const gen = q.gen, qx = q.x, qy = q.y, qz = q.z, qr = q.radius
        if (q.onPulse) q.onPulse(qx, qy, qz, qr)
        debris.spawnDust(qx + (rand() - 0.5) * qr, max(0.2, qy + 0.15), qz + (rand() - 0.5) * qr, 0.75, 'concrete', 0, 0.6, 0)
        if (q.gen !== gen) { i++; continue }
      }
      const pulse = 0.92 + 0.08 * sin(q.t * 14.0)
      const fade = min(1.0, (q.life - q.t) / 0.5)
      q.rim.sx = q.radius * pulse; q.rim.sy = 0.25 * fade; q.rim.sz = q.radius * pulse
      q.disc.sx = q.radius * 1.9 * pulse; q.disc.sy = 0.03 * fade; q.disc.sz = q.radius * 1.9 * pulse
      i++
    }
  }

  i = 0
  while (i < arcs.length) {
    const a = arcs[i]
    a.t = a.t + dt
    if (a.t >= a.life) {
      freeArc(a); removeAt(arcs, i)
    } else {
      i++
    }
  }

  i = 0
  while (i < beams.length) {
    const bm = beams[i]
    bm.t = bm.t + dt
    const k = bm.t / bm.life
    if (k >= 1.0) {
      freeBeam(bm); removeAt(beams, i)
    } else {
      const w = bm.baseR * (1.0 - k * 0.75)
      bm.inst.sx = w; bm.inst.sy = bm.len; bm.inst.sz = w
      i++
    }
  }
  rebuild()
}

/** 602–605 行 QuakeCount */
function quakeCount() { return quakes.length }
/** 607–610 行 ShockwaveCount（spawnRing 和 spawnShockwave 的都算） */
function shockwaveCount() { return shocks.length }
/** 612–616 行 Count：活跃特效条目数（冲击环 / 震裂区各算 1 个） */
function count() { return trails.length + bursts.length + shocks.length + quakes.length + arcs.length + beams.length }

/** 618–632 行 DebugState */
function debugState() {
  return {
    lastBurstLife, lastBurstMaxR, lastSubLife, lastSubMaxR, lastShockY,
    shockCount: shocks.length, quakeCount: quakes.length, burstCount: bursts.length, arcCount: arcs.length, beamCount: beams.length,
  }
}

/** 634–641 行 Clear：删掉全部特效（不清 last* 调试值、不清地面查找 / 闪光回调） */
function clear() {
  releaseAll()
  rebuild()
}

/** 这一帧要画的全部实例（同一个数组对象，原地更新；渲染层 drawFx('towerfx', TowerFx.list())） */
function list(): readonly FxInst[] {
  return out
}

/** 换随机数（≈ 原版 math.random；null = Math.random） */
function setRandom(fn: (() => number) | null) {
  rand = fn ?? Math.random
}

/** 换碎屑 / 粉尘出口（null = game/debris.ts 的 Debris） */
function setDebris(d: TowerFxDebris | null) {
  debris = d ?? Debris
}

export const TowerFx = {
  init, clear, update, list,
  setGroundFinder, setFlashHandler, setRandom, setDebris,
  screenFlash,
  spawnBurst, spawnRing, spawnBeam, spawnArcChain, spawnDebrisBurst,
  spawnSwingTrail, spawnHammerHit, spawnHammerImpact, spawnSubExplosion, spawnShockwave, spawnQuakeZone, spawnArc,
  quakeCount, shockwaveCount, count, debugState,
}
