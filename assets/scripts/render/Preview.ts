// 渲染预览（开发用，不进正式流程）：网址带 ?preview=<场景> 时 Boot 直接进这里，不跑主循环。
//   ?preview=street                  街道全景 + 街边道具 + 粉碎机 + 工具棚 + 路边小平房（格子楼）
//   ?preview=level&no=77             大地块（第三至五章），按栋激活：出生点附近的楼建成格子楼、远处是整栋代理；夜班自动开夜色 + 头灯
//   ?preview=train                   新手训练场（练习墙、砖柱门架、岗亭、水泥墩、小仓库、开箱区、炸药红叉）
//   ?preview=models&item=hammer_fp   程序模型：<工具>_fp 第一人称（18 把）、grinder、crates、blast、vac_fx_1..3、vac_fx_side、
//                                    ad_plasma_beam、ad_pulse_flash、ad_projectiles（会动：粉碎机齿辊、开箱动画、旋风、弹道）
//   公共参数：cam=x,y,z,pitch,yaw[,fov]（原版坐标）、night=1、fire=1（第一人称按住出手）、hud=0（不显示统计）、
//            quality=low|mid|high（画质，默认 high）、light=<json>（look.ts Look 的部分字段，调参）
// 页面上挂 globalThis.__preview：setCam / lookAt / perf(帧数) / stats() / relight(光照参数) / quality(画质) / show(item) / ready，
// tools/render-preview/shots.mjs 用它摆相机、截图、量帧率。
import { Director, ResolutionPolicy, director, view } from 'cc'
import type { World } from './World'
import { streetBuild, streetProps, GRINDER_POS, GRINDER_YAW, LOT_FRONT_Z, PLAYER_START } from '../game/street'
import { levelSiteLoad, levelSitePlaceProps } from '../game/level-site'
import { trainYard, CRATES as TY_CRATES, CHARGES as TY_CHARGES } from '../game/train-yard'
import { propsInit, propsSpawn, propsClear } from '../game/props'
import { District } from '../game/district'
import { Wall } from '../game/wall'
import { CONFIG } from '../game/data/config'
import * as Synty from '../game/synty'
import { emptyScene, matColor } from '../game/scene-spec'
import type { SceneSpec } from '../game/scene-spec'
import type { ModelNode } from '../game/art/meshkit'
import { euler, findChild, node, v3 } from '../game/art/meshkit'
import { VIEWMODEL_IDS, buildViewModel, poseViewModel } from '../game/art/viewmodels'
import { GrinderAnim, buildGrinder, grinderPlace, rollerRotation } from '../game/art/grinder-model'
import { BUBBLE_GOLD, buildBubble, buildCrateFx, buildCrateVisual, cratePhase0, poseBubble, poseCrateFx } from '../game/art/crates-model'
import type { CrateKind } from '../game/art/crates-model'
import { LIGHT_OFF, LIGHT_ON, buildCharge, fireballFrame } from '../game/art/blast-model'
import { buildSiteMarkers } from '../game/art/site-marks'
import { VacuumFx } from '../game/art/vacuum-fx'
import { AdWeaponFx, buildBurst, buildProjectile } from '../game/art/ad-weapon-fx'
import { POSES, Tools, VIEW_FIT } from '../game/tools'
import { makeDistrictHost } from './district-host'
import { sceneAssetNames } from './scene-build'
import { cloneLook, LOOK_DAY, LOOK_NIGHT, Look, QualityName } from './look'
import type { CameraPose } from '../game/player'

const MAT_HOUSE = {
  wall: { base: 'brick', span: 12, name: '砖墙' }, roof: { base: 'wood', span: 14, name: '木屋顶' },
  slab: { base: 'wood', span: 14, name: '木楼板' }, part: { base: 'wood', span: 10, name: '木隔墙' },
  col: { base: 'wood', span: 10, name: '木柱' },
}

/** 网址里有 ?preview= 就返回全部参数，没有返回 null（Boot.start 最前面判断） */
export function previewParams(): Record<string, string> | null {
  if (typeof location === 'undefined') return null
  const q = new URLSearchParams(location.search)
  if (!q.get('preview')) return null
  const out: Record<string, string> = {}
  q.forEach((v, k) => { out[k] = v })
  return out
}

type Tick = (dt: number, t: number) => void

interface PreviewApi {
  ready: boolean
  scene: string
  buildMs: number
  info: any
  setCam(x: number, y: number, z: number, pitch: number, yaw: number, fov?: number): void
  lookAt(eye: number[], target: number[], fov?: number): void
  perf(frames?: number): Promise<any>
  stats(): any
  relight(patch: Partial<Look> | null): Promise<number>
  quality(q: QualityName): void
  show(item: string): Promise<void>
  items: string[]
  world: World
  error?: string
}

export async function runPreview(world: World, params: Record<string, string>) {
  view.setDesignResolutionSize(1280, 720, ResolutionPolicy.SHOW_ALL)
  const pose: CameraPose = { x: PLAYER_START.x, y: 1.62, z: PLAYER_START.z, pitch: 6, yaw: 0, roll: 0, fov: 72 }
  const ticks: Tick[] = []
  let elapsed = 0
  let last = performance.now()
  // 帧计时（perf 用）：frameTimes = 两帧间隔（受刷新率封顶）；busyTimes = 一帧里引擎真正在忙的时间（更新 + 提交绘制，不含等 GPU / 等刷新）
  const frameTimes: number[] = []
  const busyTimes: number[] = []
  let busy0 = 0
  director.on(Director.EVENT_BEFORE_UPDATE, () => { busy0 = performance.now() })
  director.on(Director.EVENT_AFTER_DRAW, () => {
    busyTimes.push(performance.now() - busy0)
    if (busyTimes.length > 600) busyTimes.shift()
  })
  director.on(Director.EVENT_AFTER_UPDATE, () => {
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    frameTimes.push(now - last)
    if (frameTimes.length > 600) frameTimes.shift()
    last = now
    elapsed += dt
    for (const f of ticks) f(dt, elapsed)
    world.setCamera(pose)
    world.sync(dt)
  })
  const api: PreviewApi = {
    ready: false, scene: params.preview, buildMs: 0, info: null, items: [], world,
    setCam(x, y, z, pitch, yaw, fov) { pose.x = x; pose.y = y; pose.z = z; pose.pitch = pitch; pose.yaw = yaw; if (fov) pose.fov = fov },
    lookAt(eye, target, fov) {
      const dx = target[0] - eye[0], dy = target[1] - eye[1], dz = target[2] - eye[2]
      pose.x = eye[0]; pose.y = eye[1]; pose.z = eye[2]
      pose.yaw = Math.atan2(dx, dz) * 180 / Math.PI
      pose.pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI
      if (fov) pose.fov = fov
    },
    async perf(frames = 120) {
      frameTimes.length = 0
      busyTimes.length = 0
      while (frameTimes.length < frames) await new Promise(r => setTimeout(r, 50))
      const a = frameTimes.slice(5).sort((x, y) => x - y)
      const b = busyTimes.slice(5).sort((x, y) => x - y)
      const avg = a.reduce((s, v) => s + v, 0) / a.length
      const busy = b.reduce((s, v) => s + v, 0) / Math.max(1, b.length)
      return { avgMs: +avg.toFixed(2), p95Ms: +a[Math.floor(a.length * 0.95)].toFixed(2), fps: +(1000 / avg).toFixed(1),
        busyMs: +busy.toFixed(2), busyP95Ms: +(b[Math.floor(b.length * 0.95)] ?? 0).toFixed(2), ...world.stats() }
    },
    stats: () => world.stats(),
    relight: async () => 0,
    quality: (q: QualityName) => world.setQuality(q),
    show: async () => {},
  }
  ;(globalThis as any).__preview = api
  hud(world, params.hud !== '0')

  if (params.quality === 'low' || params.quality === 'mid' || params.quality === 'high') world.setQuality(params.quality)
  // 光照覆盖（调参）：light=<json>（Look 的部分字段）
  let rigPatch: Partial<Look> | null = null
  if (params.light) { try { rigPatch = JSON.parse(params.light) } catch { /* 忽略 */ } }
  const applyLight = (night: boolean) => {
    const look = cloneLook(night ? LOOK_NIGHT : LOOK_DAY)
    if (rigPatch) Object.assign(look, rigPatch)
    world.night = night
    world.applyLook(look)
  }

  let rebuild: (() => Promise<void>) | null = null
  try {
    const kind = params.preview
    const t0 = performance.now()
    if (kind === 'street') rebuild = await previewStreet(world, pose, params, applyLight, ticks)
    else if (kind === 'level') rebuild = await previewLevel(world, pose, params, applyLight, ticks)
    else if (kind === 'train') rebuild = await previewTrain(world, pose, params, applyLight)
    else if (kind === 'models') rebuild = await previewModels(world, pose, params, applyLight, ticks, api)
    else throw new Error('没有这个预览：' + kind)
    api.buildMs = Math.round(performance.now() - t0)
  } catch (e: any) {
    console.error('[preview]', e)
    api.error = String(e?.stack || e)
  }
  api.relight = async (patch) => {
    rigPatch = patch
    const t0 = performance.now()
    if (rebuild) await rebuild()
    return performance.now() - t0
  }
  if (params.cam) {
    const c = params.cam.split(',').map(Number)
    api.setCam(c[0], c[1], c[2], c[3] ?? 0, c[4] ?? 0, c[5])
  }
  // 等两帧（网格上传完）再说准备好了
  await new Promise(r => setTimeout(r, 300))
  api.ready = true
}

// ---------------------------------------------------------------- 左上角统计

function hud(world: World, on: boolean) {
  if (!on || typeof document === 'undefined') return
  const d = document.createElement('div')
  d.style.cssText = 'position:fixed;left:6px;top:6px;color:#fff;font:12px monospace;text-shadow:0 0 3px #000;z-index:99;pointer-events:none;white-space:pre'
  document.body.appendChild(d)
  let frames = 0, acc = 0, last = performance.now()
  director.on(Director.EVENT_AFTER_DRAW, () => {
    const now = performance.now()
    acc += now - last; last = now; frames++
    if (acc < 500) return
    const s = world.stats()
    d.textContent = `FPS ${(frames * 1000 / acc).toFixed(0)} · 绘制 ${s.drawCalls} · 三角形 ${s.tris}\n` +
      `墙 ${s.walls} 栋 ${s.wallDraws} 次 ${s.wallVerts} 顶点 · 场景 ${s.sceneDraws} 次 ${s.sceneVerts} 顶点 · 摆件 ${s.synty} · 模型 ${s.models} · 特效 ${s.fxDraws} · 材质 ${s.materials}`
    frames = 0; acc = 0
  })
}

// ---------------------------------------------------------------- 公用

/** 一栋格子楼（照 Game.loadShack：城市包楼按合同蓝图建、放在 origin） */
function syntyWall(model: string, name: string, origin: { x: number; y: number; z: number }, materials: any, seed: number): Wall | null {
  const d = Synty.load(model)
  if (!d) return null
  const bp = Synty.blueprint(model, { name, label: name, contract: true, seed, materials, origin } as any)
  return bp ? new Wall(bp) : null
}

function grinderAt(world: World, pos: [number, number, number], yaw: number, ticks?: Tick[]) {
  const g = buildGrinder()
  const pl = grinderPlace(pos, yaw)
  g.position = pl.position
  g.rotation = pl.rotation
  const h = world.addModel(g)
  if (ticks) {
    const anim = new GrinderAnim()
    const body = findChild(g, 'Body')!, r1 = findChild(g, 'Roller1'), r2 = findChild(g, 'Roller2')
    ticks.push((dt) => {
      anim.step(dt, true)
      if (r1) r1.rotation = rollerRotation(anim, 0)
      if (r2) r2.rotation = rollerRotation(anim, 1)
      body.position = [anim.bodyOffset[0], anim.bodyOffset[1], anim.bodyOffset[2]]
      world.updateModel(h, g)
    })
  }
  return h
}

function spawnProps(world: World, list: { name: string; x: number; z: number; yaw: number }[]) {
  propsInit({
    placeProp: p => world.placeSynty({ kind: 'decor', model: p.name, x: p.x, y: p.y, z: p.z, yaw: p.yaw, scale: p.scale, group: 'props' }),
    removeNode: n => world.remove(n),
  })
  propsClear()
  let n = 0
  for (const p of list) if (propsSpawn(p.name, p.x, p.z, p.yaw)) n++
  return n
}

const PROP_NAMES = () => {
  const s = new Set<string>()
  for (const p of streetProps()) s.add(p.name)
  for (const n of ['SM_Veh_Car_Sedan_01', 'SM_Veh_Car_Taxi_01', 'SM_Veh_Car_Van_01', 'SM_Veh_Pickup_01', 'SM_Veh_Car_Small_01',
    'SM_Prop_PowerBox_01', 'SM_Prop_Dumpster_Closed_01', 'SM_Prop_FireHydrant_01', 'SM_Prop_Barrier_01', 'SM_Prop_RubbishBin_01',
    'SM_Prop_BusStop_01', 'SM_Prop_ParkBench_01', 'SM_Prop_PhoneBooth_01', 'SM_Prop_MailBox_01', 'SM_Prop_StreetLight_01',
    'SM_Prop_TrafficLight_01', 'SM_Prop_Roadcone_01']) s.add(n)
  return Array.from(s)   // 注意：Cocos 构建是宽松模式，[...Set] 会变成 [Set]，一律用 Array.from
}

// ---------------------------------------------------------------- 街道

async function previewStreet(world: World, pose: CameraPose, params: Record<string, string>, applyLight: (n: boolean) => void, ticks: Tick[]) {
  const spec = streetBuild()
  const names = sceneAssetNames(spec)
  await world.preload({ decor: [...names.decor, ...PROP_NAMES()], bld: ['SM_Bld_House_01'] })
  const build = async () => {
    applyLight(params.night === '1')
    world.unloadScene('street')
    world.loadScene(spec, 'street')
  }
  await build()
  ;(globalThis as any).__preview.info = { scene: world.scene.sceneStats('street'), props: spawnProps(world, streetProps()) }
  grinderAt(world, [GRINDER_POS.x, GRINDER_POS.y, GRINDER_POS.z], GRINDER_YAW, ticks)
  // 路边小平房（第一单的合同楼）
  const d = Synty.load('SM_Bld_House_01')
  if (d) {
    const w = syntyWall('SM_Bld_House_01', 'syn_shack', { x: -d.nx * CONFIG.CELL * 0.5, y: 0, z: LOT_FRONT_Z }, MAT_HOUSE, 11)
    if (w) world.addWall(w)
  }
  pose.x = PLAYER_START.x; pose.z = PLAYER_START.z; pose.yaw = -90; pose.pitch = 0
  return build
}

// ---------------------------------------------------------------- 大地块

async function previewLevel(world: World, pose: CameraPose, params: Record<string, string>, applyLight: (n: boolean) => void, ticks: Tick[]) {
  const no = Number(params.no || 61)
  const r = levelSiteLoad(no, {})
  if (!r) throw new Error('没有第 ' + no + ' 单')
  const { info, scene } = r
  const names = sceneAssetNames(scene)
  const slotModels = info.list.filter(s => s.model).map(s => s.model!)
  await world.preload({ decor: [...names.decor, ...PROP_NAMES()], proxy: [...names.proxy, ...slotModels], bld: slotModels })
  const night = params.night ? params.night === '1' : info.level.special === 'night'
  const build = async () => {
    applyLight(night)
    world.unloadScene('level')
    world.loadScene(scene, 'level')
  }
  const t0 = performance.now()
  await build()
  const sceneMs = performance.now() - t0
  // 按栋激活：出生点附近的建成格子楼，其余整栋代理
  const walls: Wall[] = []
  const dist = new District()
  dist.init(makeDistrictHost(world), walls as any)
  dist.frameMs = 1e9
  const t1 = performance.now()
  dist.load(info.list, 'level:' + no)
  const proxyMs = performance.now() - t1
  const t2 = performance.now()
  const near = Number(params.activate ?? 1)
  if (near) for (let k = 0; k < 40; k++) dist.update(1 / 30, info.start.x, info.start.z)
  const activateMs = performance.now() - t2
  const props = spawnProps(world, levelSitePlaceProps(info))
  for (const c of info.crushers) grinderAt(world, [c.x, c.y, c.z], 90, ticks)
  ;(globalThis as any).__preview.info = {
    no, name: info.level.name, map: info.level.map, special: info.level.special || '', slots: info.list.length,
    active: dist.slots().filter(s => s.state === 'active').length, props, scene: world.scene.sceneStats('level'),
    sceneMs: Math.round(sceneMs), proxyMs: Math.round(proxyMs), activateMs: Math.round(activateMs), start: info.start, region: info.region,
    main: (() => { const m = dist.slots().find(s => s.def && s.def.main); return m ? { x0: m.x0, z0: m.z0, x1: m.x1, z1: m.z1, y1: m.y1, label: m.label } : null })(),
    tall: (() => { let m: any = null; for (const s of dist.slots()) if (!m || s.y1 > m.y1) m = s; return m ? { x0: m.x0, z0: m.z0, x1: m.x1, z1: m.z1, y1: m.y1, label: m.label } : null })(),
  }
  // 相机：出生点，朝地块中心
  const cx = (info.region[0] + info.region[2]) * 0.5, cz = (info.region[1] + info.region[3]) * 0.5
  pose.x = info.start.x; pose.y = 1.62; pose.z = info.start.z
  pose.yaw = Math.atan2(cx - info.start.x, cz - info.start.z) * 180 / Math.PI
  pose.pitch = 2
  return build
}

// ---------------------------------------------------------------- 训练场

async function previewTrain(world: World, pose: CameraPose, params: Record<string, string>, applyLight: (n: boolean) => void) {
  const spec = streetBuild()
  const names = sceneAssetNames(spec)
  await world.preload({ decor: [...names.decor, ...PROP_NAMES()] })
  const build = async () => {
    applyLight(params.night === '1')
    world.unloadScene('street')
    world.loadScene(spec, 'street')
  }
  await build()
  const bp = trainYard()
  const walls: Wall[] = []
  for (const def of [bp, ...(bp.extras || [])]) {
    const w = new Wall(def)
    walls.push(w)
    world.addWall(w)
  }
  grinderAt(world, [GRINDER_POS.x, GRINDER_POS.y, GRINDER_POS.z], GRINDER_YAW)
  // 开箱区的箱子
  for (const k of ['wood', 'toolbox', 'safe', 'gold'] as CrateKind[]) {
    const c = TY_CRATES[k]
    const prop = node('Prop', [c.x, 0, c.z])
    const fx = buildCrateFx(k)
    poseCrateFx(k, fx, 1.0)
    prop.children.push(buildCrateVisual(k), fx.fx)
    world.addModel(prop)
  }
  // 场地标记：警示条范围 + 炸药红叉
  const boxes = walls.map(w => {
    const b = w.bounds()
    return { bounds: b, protected: !!(w as any).protected }
  })
  world.addStaticModel(buildSiteMarkers(boxes as any, null, TY_CHARGES), 'site')
  pose.x = 2; pose.y = 1.62; pose.z = -6.5; pose.yaw = 0; pose.pitch = 8
  void spec
  return build
}

// ---------------------------------------------------------------- 程序模型

/** 第一人称：相机在 eye，看 +z；用 tools.ts 跑出待机（或出手）姿态再 poseViewModel 摆到节点上（和游戏里一样） */
function fpTool(world: World, id: string, ticks: Tick[], fire: boolean) {
  const root = node('ViewModel')
  const m = buildViewModel(id)!
  root.children.push(m)
  const t = new Tools(() => {}, () => {})
  t.rand = () => 0.5
  t.equip(id)
  for (let k = 0; k < 36; k++) t.update(1 / 60, false, 0, 0, false)
  poseViewModel(root, m, t.cur, t.pose)
  const h = world.addModel(root, 'camera')
  ticks.push((dt) => {
    t.update(dt, fire, 0, 0, false)
    poseViewModel(root, m, t.cur, t.pose)
    world.updateModel(h, root)
  })
  return { root, m, tools: t, h }
}

/** 炮口 / 吸口在相机坐标里的位置（≈ Tools.MuzzleWorldPos，待机姿态） */
function muzzleLocal(id: string): [number, number, number] {
  const fit = VIEW_FIT[id], p = POSES[id].idle
  const m = buildViewModel(id)!
  const mz = findChild(m, 'muzzle')
  const local = v3(...(mz ? mz.position : [0, 0, 0.5] as [number, number, number]))
  return v3(p[0], p[1], p[2]).add(euler(p[3], p[4], p[5]).rotate(local)).mul(fit.base).toArray()
}

function backdrop(): SceneSpec {
  const s = emptyScene()
  s.parts.push({ model: 'Box', pos: [0, -0.05, 6], size: [40, 0.1, 40], mat: matColor(0.52, 0.50, 0.47, 0.9), castShadows: false, group: 'bg' })
  s.parts.push({ model: 'Box', pos: [0, 2.6, 7.5], size: [16, 6, 0.4], mat: matColor(0.70, 0.66, 0.60, 0.9), castShadows: false, group: 'bg' })
  return s
}

async function previewModels(world: World, pose: CameraPose, params: Record<string, string>, applyLight: (n: boolean) => void, ticks: Tick[], api: PreviewApi) {
  const items = [...VIEWMODEL_IDS.map(id => id + '_fp'), 'grinder', 'crates', 'blast', 'vac_fx_1', 'vac_fx_2', 'vac_fx_3', 'vac_fx_side',
    'ad_plasma_beam', 'ad_pulse_flash', 'ad_projectiles']
  api.items = items
  const handles: any[] = []
  const cleanups: (() => void)[] = []
  let current = params.item || 'hammer_fp'
  const fire = params.fire === '1'
  const EYE = 1.62
  const clear = () => {
    for (const h of handles) world.remove(h)
    handles.length = 0
    for (const f of cleanups) f()
    cleanups.length = 0
    ticks.length = 0
    world.drawFx('vacuum', [])
    world.drawFx('adfx', [])
    world.unloadScene('bg')
  }
  const show = async (item: string) => {
    current = item
    clear()
    applyLight(params.night === '1')
    world.loadScene(backdrop(), 'bg')
    pose.x = 0; pose.y = EYE; pose.z = 0; pose.pitch = 0; pose.yaw = 0; pose.fov = 72
    const add = (n: ModelNode, parent: 'world' | 'camera' = 'world') => { const h = world.addModel(n, parent); handles.push(h); return h }
    if (item.endsWith('_fp')) {
      const r = fpTool(world, item.slice(0, -3), ticks, fire)
      handles.push(r.h)
    } else if (item === 'grinder') {
      handles.push(grinderAt(world, [0, 0, 3], 200, ticks))
      api.lookAt([4.6, 3.6, -2.4], [0, 1.1, 3], 45)
    } else if (item === 'crates') {
      const kinds: CrateKind[] = ['wood', 'toolbox', 'safe', 'gold']
      const all = kinds.map((k, i) => {
        const prop = node('Prop', [-2.1 + i * 1.4, 0, 3])
        const fx = buildCrateFx(k)
        prop.children.push(buildCrateVisual(k), fx.fx)
        return { k, prop, fx, h: add(prop), ph: cratePhase0(i) }
      })
      const b1 = buildBubble('buff', [0.3, 0.8, 1.0]), b2 = buildBubble('weapon', BUBBLE_GOLD)
      const hb1 = add(b1), hb2 = add(b2)
      ticks.push((dt, t) => {
        for (const c of all) { c.ph += dt; poseCrateFx(c.k, c.fx, c.ph); world.updateModel(c.h, c.prop) }
        poseBubble(b1, -1.2, 1.9, 2.4, t); poseBubble(b2, 1.4, 2.1, 2.4, t)
        world.updateModel(hb1, b1); world.updateModel(hb2, b2)
      })
      api.lookAt([0.6, 2.2, -1.6], [0, 0.8, 3], 50)
    } else if (item === 'blast') {
      world.loadScene((() => { const s = backdrop(); s.parts.push({ model: 'Box', pos: [0, 1.5, 4.6], size: [6, 3, 0.4], mat: matColor(0.70, 0.66, 0.60, 0.9), castShadows: false, group: 'bg' }); return s })(), 'bg')
      const charges = [1, 2, 3, 4, 5].map(g => {
        const c = buildCharge([-1.6 + (g - 1) * 0.8, 1.2, 4.4], [0, 0, -1], g)
        return { c, h: add(c) }
      })
      const fire = node('Fire', [1.8, 0.6, 3.5])
      fire.part = { model: 'Sphere', material: fireballFrame(0).material }
      const hf = add(fire)
      ticks.push((_dt, t) => {
        charges.forEach(({ c, h }, i) => {
          const on = Math.floor(t * 3 + i) % 2 === 0
          c.children[1].part!.material = on ? LIGHT_ON : LIGHT_OFF
          world.updateModel(h, c)
        })
        const ff = fireballFrame((t % 0.6) * 0.75)
        fire.scale = ff.scale
        fire.part!.material = ff.material
        world.updateModel(hf, fire)
      })
      api.lookAt([0.4, 1.5, 2.1], [0, 1.15, 4.4], 55)
    } else if (item.startsWith('vac_fx_') && item !== 'vac_fx_side') {
      const tier = Number(item.slice(-1))
      const id = ['vac_basic', 'vac_mid', 'vac_pro'][tier - 1]
      const r = fpTool(world, id, ticks, false)
      handles.push(r.h)
      const fx = new VacuumFx()
      const ml = muzzleLocal(id)
      ticks.push((dt) => {
        fx.update(dt, true, tier, [ml[0], EYE + ml[1], ml[2]], [0, 0, 1], 7.1, 2.4 + tier * 0.6)
        world.drawFx('vacuum', fx.all())
      })
    } else if (item === 'vac_fx_side') {
      const fx = new VacuumFx()
      ticks.push((dt) => {
        fx.update(dt, true, 3, [0, 1.4, 2], [0, 0, 1], 7.0, 3.2)
        world.drawFx('vacuum', fx.all())
      })
      api.lookAt([5.5, 3.2, 4.2], [0, 1.4, 5.6], 50)
    } else if (item === 'ad_plasma_beam') {
      const r = fpTool(world, 'ad_plasma', ticks, false)
      handles.push(r.h)
      const fx = new AdWeaponFx({ rand: () => 0.5 })
      const ml = muzzleLocal('ad_plasma')
      ticks.push((dt) => {
        fx.update(dt)
        fx.setPlasmaBeam(true, [ml[0], EYE + ml[1], ml[2]], [0.05, EYE + 0.1, 7.3])
        world.drawFx('adfx', [fx.beam.core, fx.beam.outer, fx.beam.hitOrb, ...fx.beam.rings])
      })
    } else if (item === 'ad_pulse_flash') {
      const r = fpTool(world, 'ad_pulse', ticks, false)
      handles.push(r.h)
      const fx = new AdWeaponFx()
      let k = 0
      ticks.push((dt) => {
        if ((k++ % 20) === 0) fx.pulseFlash([0.05, EYE, 7.25])
        fx.update(dt)
        world.drawFx('adfx', [fx.pulse])
      })
    } else if (item === 'ad_projectiles') {
      const fx = new AdWeaponFx({ rand: () => 0.5 })
      const models = new Map<number, { n: ModelNode; h: any }>()
      const bursts = new Map<number, { n: ModelNode; h: any }>()
      let next = 0
      ticks.push((dt, t) => {
        if (t >= next) {
          next = t + 1.2
          fx.launch('rocket', [-0.7, 1.5, 0], [0, 0, 1], 16, null, null)
          fx.launch('singularity', [0.8, 1.5, 0], [0, 0, 1], 22, null, null)
        }
        fx.update(dt)
        const alive = new Set<number>()
        for (const p of fx.projectiles) {
          alive.add(p.id)
          let m = models.get(p.id)
          if (!m) { const n = buildProjectile(p.kind); m = { n, h: world.addModel(n) }; models.set(p.id, m) }
          world.placeModel(m.h, p.pos.toArray(), p.rot.toArray())
        }
        for (const [id, m] of models) if (!alive.has(id)) { world.remove(m.h); models.delete(id) }
        const aliveB = new Set<number>()
        for (const b of fx.bursts) {
          aliveB.add(b.id)
          let m = bursts.get(b.id)
          if (!m) { const n = buildBurst(b.violet); m = { n, h: world.addModel(n) }; bursts.set(b.id, m) }
          m.n.position = b.pos
          m.n.children[0].scale = b.orbScale
          m.n.children[1].scale = b.waveScale
          world.updateModel(m.h, m.n)
        }
        for (const [id, m] of bursts) if (!aliveB.has(id)) { world.remove(m.h); bursts.delete(id) }
      })
      cleanups.push(() => {
        for (const [, m] of models) world.remove(m.h)
        for (const [, m] of bursts) world.remove(m.h)
      })
      api.lookAt([2.6, 2.3, -3.6], [0, 1.5, 8], 55)
    }
    // 等几帧让动画跑起来
    await new Promise(r => setTimeout(r, 400))
  }
  api.show = show
  await world.preload({})
  await show(current)
  return async () => { await show(current) }
}
