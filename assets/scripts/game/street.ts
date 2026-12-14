// ≈ Game/Street.lua：街道场景（城市包）：东西向主街 + 东西两端南北向十字支路 + 背后次干道、人行道、路缘石、斑马线、
// 停车标线、两侧与远方装饰建筑群、行道树林带、工地围挡与出入口门柱、远景天际线；街边可砸道具每单开工重摆。
//
// 坐标：x 东西，z 南北（北为 +z）。主马路 z ∈ [-11, -2]；北人行道 z ∈ [-2, 0.6]；南人行道 z ∈ [-13.6, -11]。
// 合同楼的格子原点 z = LOT_FRONT_Z，x 居中。
// 这里不建节点：streetBuild() 返回场景清单（scene-spec.ts），streetProps() 返回要摆的可砸道具清单。
import { decorInfo, footprint } from './decor'
import { luaMod } from './lua-compat'
import { ColliderSpec, DecorSpec, emptyScene, matColor, MatSpec, SceneSpec } from './scene-spec'
import type { PropPlace } from './level-site'

export const LOT_FRONT_Z = 1.5
export const GRINDER_POS = { x: -9.0, y: 0, z: -4.6 }
export const GRINDER_YAW = 90.0
export const SHED_POS = { x: 9.6, y: 0, z: -9.0 }
export const PLAYER_START = { x: 0.0, y: 0, z: -7.2 }
/** 玩家活动范围 [minx, minz, maxx, maxz] */
export const BOUNDS = [-23.0, -12.9, 23.0, 17.6]
export const BUILDING_SCALE = 6.5

const ROAD_Z0 = -11.0, ROAD_Z1 = -2.0

/**
 * 一栋装饰楼（≈ Street.PlaceBuilding）：front 是正面所在的 z，faceNorth=true 正面朝北（南侧街面），否则正面朝南
 * @param collide 要不要碰撞盒（原版传了 addCollider 才加）
 * @returns 装饰 + 碰撞盒；没有这件装饰的数据 = null
 */
export function placeBuilding(name: string, x: number, front: number, faceNorth: boolean, collide: boolean, tag?: string,
  group?: string): { decor: DecorSpec, collider: ColliderSpec | null } | null {
  const d = decorInfo(name)
  if (!d) return null
  const s = BUILDING_SCALE
  const depth = d.size[2] * s
  const cz = faceNorth ? (front - depth * 0.5) : (front + depth * 0.5)
  const yaw = faceNorth ? 180.0 : 0.0
  const decor: DecorSpec = { model: name, x, y: 0, z: cz, yaw, scale: s, castShadows: true, group }
  let collider: ColliderSpec | null = null
  if (collide) {
    const [a, b, c, e] = footprint(name, x, cz, yaw, s, -0.1)
    collider = { minx: a, minz: b, maxx: c, maxz: e, tag }
  }
  return { decor, collider }
}

/** 街道整套场景（≈ Street.Build）；工具棚零件已经换成世界坐标（原版挂在 SHED_POS 的子节点下） */
export function streetBuild(): SceneSpec {
  const s = emptyScene()
  const G = 'street'
  // 地面、马路、人行道
  const grass = matColor(0.40, 0.54, 0.29, 0.95)
  const dirt = matColor(0.46, 0.40, 0.32, 0.95)
  const asphalt = matColor(0.25, 0.26, 0.29, 0.9)
  const walk = matColor(0.71, 0.69, 0.65, 0.9)
  const curb = matColor(0.56, 0.55, 0.53, 0.85)
  const yellow = matColor(0.95, 0.76, 0.15, 0.7)
  const white = matColor(0.92, 0.92, 0.90, 0.7)
  const pad = matColor(0.52, 0.50, 0.47, 0.9)
  const planter = matColor(0.58, 0.54, 0.48, 0.85)
  const soil = matColor(0.32, 0.25, 0.18, 0.95)
  const slab = (cx: number, cz: number, sx: number, sz: number, top: number, mat: MatSpec) => {
    s.parts.push({ model: 'Box', pos: [cx, top - 0.05, cz], size: [sx, 0.1, sz], mat, castShadows: false, group: G })
  }
  const part = (pos: number[], size: number[], mat: MatSpec, group = G) => {
    s.parts.push({ model: 'Box', pos, size, mat, castShadows: true, group })
  }
  const add = (minx: number, minz: number, maxx: number, maxz: number, tag?: string) => { s.colliders.push({ minx, minz, maxx, maxz, tag }) }

  slab(0, 0, 280, 280, -0.03, grass)
  // 东西主干道
  slab(0, (ROAD_Z0 + ROAD_Z1) * 0.5, 190, ROAD_Z1 - ROAD_Z0, 0.0, asphalt)
  slab(0, -0.7, 190, 2.6, 0.05, walk)
  slab(0, -12.3, 190, 2.6, 0.05, walk)
  slab(0, -2.0, 190, 0.22, 0.09, curb)
  slab(0, -11.0, 190, 0.22, 0.09, curb)
  // 东西两端南北向十字支路（x = ±27.5）与后街次干道，形成真实街区路网
  for (const rx of [-27.5, 27.5]) {
    slab(rx, 4.0, 8.0, 130, 0.002, asphalt)
    slab(rx - 5.1, 4.0, 2.2, 130, 0.045, walk)
    slab(rx + 5.1, 4.0, 2.2, 130, 0.045, walk)
    slab(rx - 4.0, 4.0, 0.2, 130, 0.085, curb)
    slab(rx + 4.0, 4.0, 0.2, 130, 0.085, curb)
    slab(rx, 32.0, 0.16, 62.0, 0.014, yellow)
    slab(rx, -37.0, 0.16, 48.0, 0.014, yellow)
    // 支路斑马线（主街南北两口）
    for (const cz of [ROAD_Z1 + 1.8, ROAD_Z0 - 1.8]) {
      for (let k = -2; k <= 2; k++) slab(rx + k * 1.25, cz, 0.52, 2.2, 0.015, white)
    }
  }
  // 北侧工地后方次干道 & 南侧背后平行街道
  slab(0, 29.0, 190, 7.2, 0.0, asphalt)
  slab(0, 24.4, 190, 2.0, 0.04, walk)
  slab(0, 33.6, 190, 2.0, 0.04, walk)
  slab(0, 29.0, 190, 0.16, 0.012, yellow)
  slab(0, -35.0, 190, 7.2, 0.0, asphalt)
  slab(0, -35.0, 190, 0.16, 0.012, yellow)
  slab(0, 9.5, 45, 17.8, -0.01, dirt)
  slab(0, 9.0, 26, 15.2, 0.0, pad) // 工地地坪
  // 主干道车道线：中间黄色虚线、两侧白实线、斑马线、路边停车位框
  for (let x = -88; x <= 88; x += 4) {
    if (Math.abs(x - 27.5) > 5 && Math.abs(x + 27.5) > 5) slab(x, -6.5, 2.2, 0.16, 0.012, yellow)
  }
  slab(0, -2.5, 190, 0.12, 0.012, white)
  slab(0, -10.5, 190, 0.12, 0.012, white)
  for (const cx of [-19.5, 19.5]) {
    for (let k = 0; k <= 7; k++) slab(cx, -10.0 + k * 1.1, 2.6, 0.55, 0.013, white)
  }
  // 南侧路边停车位标线
  for (const px of [-14.0, -3.2, 5.6, 19.0]) {
    slab(px, -8.35, 5.2, 0.1, 0.013, white)
    slab(px - 2.6, -9.4, 0.1, 2.1, 0.013, white)
    slab(px + 2.6, -9.4, 0.1, 2.1, 0.013, white)
  }
  // 工地围挡（蓝色彩钢板 + 顶部白红警示带 + 两侧立柱）：地块背面
  const blue = matColor(0.20, 0.42, 0.72, 0.6)
  const stripe = matColor(0.92, 0.84, 0.18, 0.6)
  const pillar = matColor(0.32, 0.34, 0.38, 0.7)
  for (let x = -21.25; x <= 21.25; x += 2.5) {
    part([x, 1.1, 17.4], [2.46, 2.2, 0.06], blue)
    part([x, 2.26, 17.4], [2.46, 0.14, 0.08], stripe)
    part([x - 1.24, 1.18, 17.4], [0.1, 2.36, 0.1], pillar)
  }
  add(-22.5, 17.3, 22.5, 17.6)
  // 街角花坛与树池
  for (const pt of [[-24, -12.6], [-11.5, -12.6], [12, -12.6], [25.5, -12.7], [-22.2, 0.2], [22.2, 0.2]]) {
    slab(pt[0], pt[1], 1.7, 1.7, 0.16, planter)
    slab(pt[0], pt[1], 1.4, 1.4, 0.18, soil)
  }
  const bld = (name: string, x: number, front: number, faceNorth: boolean, collide: boolean, cast: boolean) => {
    const r = placeBuilding(name, x, front, faceNorth, collide, undefined, G)
    if (!r) return
    r.decor.castShadows = cast
    s.decor.push(r.decor)
    if (r.collider) s.colliders.push(r.collider)
  }
  // 南侧街面（正面朝北）
  const south: [string, number][] = [
    ['SM_Bld_Apartments_04', -44], ['SM_Bld_Shop_02', -36], ['SM_Bld_House_05', -17.5],
    ['SM_Bld_OfficeRound_01', -6.5], ['SM_Bld_Shop_03', 5.5], ['SM_Bld_Church_01', 17.5],
    ['SM_Bld_Apartments_03', 38], ['SM_Bld_House_10', 49],
  ]
  for (const b of south) bld(b[0], b[1], -14.2, true, true, true)
  // 北侧与支路外围街区建筑群
  const north: [string, number][] = [
    ['SM_Bld_OfficeOctagon_01', -41], ['SM_Bld_House_07', -53],
    ['SM_Bld_CityHall_01', 42], ['SM_Bld_OfficeOld_Small_01', 55],
    ['SM_Bld_Apartments_02', -66], ['SM_Bld_Shop_02', 67],
  ]
  for (const b of north) bld(b[0], b[1], 1.2, false, true, true)
  // 北侧次干道对面与南侧后街外围背景楼群（填补远处视野空白）
  const farNorth: [string, number][] = [
    ['SM_Bld_Apartments_04', -38], ['SM_Bld_OfficeRound_01', -16],
    ['SM_Bld_Apartments_03', 6], ['SM_Bld_CityHall_01', 34],
    ['SM_Bld_House_10', 54], ['SM_Bld_OfficeOctagon_01', -58],
  ]
  for (const b of farNorth) bld(b[0], b[1], 35.5, false, false, false)
  const farSouth: [string, number][] = [
    ['SM_Bld_Apartments_02', -42], ['SM_Bld_House_07', -14],
    ['SM_Bld_Apartments_04', 12], ['SM_Bld_OfficeOld_Small_01', 40],
  ]
  for (const b of farSouth) bld(b[0], b[1], -40.0, true, false, false)
  // 丰富行道树与灌木绿化带
  const trees: [string, number, number][] = [
    ['SM_Env_Generic_Tree_01', -24, -12.6], ['SM_Env_Generic_Tree_05', -11.5, -12.6],
    ['SM_Env_Generic_Tree_01', 25.5, -12.7], ['SM_Env_Generic_Tree_05', 12, -12.6],
    ['SM_Env_Generic_Tree_03', -35, -12.6], ['SM_Env_Generic_Tree_01', 36, -12.6],
    ['SM_Env_Generic_Tree_05', -34, 0.2], ['SM_Env_Generic_Tree_01', 35, 0.2],
    ['SM_Env_Generic_Tree_03', -23.5, 19.5], ['SM_Env_Generic_Tree_05', -8, 22.5],
    ['SM_Env_Generic_Tree_01', 9, 22.5], ['SM_Env_Generic_Tree_03', 23.5, 19.5],
    ['SM_Env_Generic_Tree_05', -33.5, 14], ['SM_Env_Generic_Tree_01', 33.5, 14],
    ['SM_Env_Generic_Tree_03', -33.5, -24], ['SM_Env_Generic_Tree_05', 33.5, -24],
    ['SM_Env_Generic_Bush_01', -22.2, 0.2], ['SM_Env_Generic_Bush_01', 22.2, 0.2],
    ['SM_Env_Generic_Bush_01', -17.5, 22.0], ['SM_Env_Generic_Bush_01', 17.5, 22.0],
    ['SM_Env_Generic_Bush_01', -34, -2.5], ['SM_Env_Generic_Bush_01', 34, -2.5],
  ]
  for (const t of trees) {
    const d = decorInfo(t[0])
    if (d) {
      const h = t[0].includes('Bush') ? 1.1 : (5.0 + (Math.abs(Math.floor(t[1])) % 3) * 0.7)
      s.decor.push({ model: t[0], x: t[1], y: 0, z: t[2], yaw: luaMod(t[1] * 37 + t[2] * 13, 360), scale: h / d.size[1],
        castShadows: !(Math.abs(t[1]) > 26 || Math.abs(t[2]) > 18), group: G })
    }
  }
  // 远景天际线（四面环绕）
  for (const bg of [
    ['SM_Background_City_01', -60, 78, 0], ['SM_Background_City_02', 25, 82, 0],
    ['SM_Background_City_02', -30, -80, 180], ['SM_Background_City_01', 55, -78, 180],
    ['SM_Background_City_01', -92, 6, 90], ['SM_Background_City_02', 92, -8, 270],
  ] as [string, number, number, number][]) {
    if (decorInfo(bg[0])) s.decor.push({ model: bg[0], x: bg[1], y: 0, z: bg[2], yaw: bg[3], scale: 4.4, castShadows: false, group: G })
  }
  // 工地板房（升级站点）：零件位置 = SHED_POS + 局部
  const shedWall = matColor(0.86, 0.88, 0.90, 0.6)
  const roof = matColor(0.22, 0.45, 0.78, 0.6)
  const door = matColor(0.35, 0.37, 0.40, 0.5)
  const win = matColor(0.55, 0.75, 0.90, 0.15, 0.2)
  const sp = (x: number, y: number, z: number) => [SHED_POS.x + x, SHED_POS.y + y, SHED_POS.z + z]
  part(sp(0, 1.2, 0), [4.0, 2.4, 2.4], shedWall, 'shed')
  part(sp(0, 2.5, 0), [4.2, 0.2, 2.6], roof, 'shed')
  part(sp(1.1, 1.0, 1.21), [0.8, 2.0, 0.04], door, 'shed')
  part(sp(-0.8, 1.5, 1.21), [1.4, 0.8, 0.04], win, 'shed')
  part(sp(0, 2.85, 1.25), [2.6, 0.5, 0.06], matColor(0.95, 0.75, 0.15, 0.6), 'shed')
  add(SHED_POS.x - 4.2 * 0.5, SHED_POS.z - 2.6 * 0.5, SHED_POS.x + 4.2 * 0.5, SHED_POS.z + 2.6 * 0.5)
  // 粉碎机旁的黄线（Street.lua 第 225 行 GrinderLine 单独一个节点：爬塔里 Street.SetTowerMode 藏起来，这里单独一组 'grinder_line'）
  part([GRINDER_POS.x + 2.6, 0.015, GRINDER_POS.z], [0.12, 0.01, 4.0], yellow, 'grinder_line')
  return s
}

/** 街边可砸道具（每单开工时重新摆；≈ Street.PlaceProps 里的 Props.Spawn 清单，先 Props.Clear 由调用方做） */
export function streetProps(): PropPlace[] {
  const out: PropPlace[] = []
  const P = (name: string, x: number, z: number, yaw: number) => { out.push({ name, x, z, yaw }) }
  // 路灯：两侧人行道
  for (const x of [-21, -13, 13, 21]) P('SM_Prop_StreetLight_01', x, -0.2, 270)
  for (const x of [-18, -6, 6, 18]) P('SM_Prop_StreetLight_01', x, -12.9, 90)
  // 路口红绿灯
  P('SM_Prop_TrafficLight_01', -22.2, -1.0, 90)
  P('SM_Prop_TrafficLight_01', 22.2, -12.2, 270)
  // 南人行道：消防栓、长椅、垃圾桶、邮筒、电话亭、公交站、停车计时器
  P('SM_Prop_FireHydrant_01', -3.5, -12.2, 0)
  P('SM_Prop_ParkBench_01', -8.5, -12.9, 180)
  P('SM_Prop_ParkBench_01', 10.2, -12.9, 180)
  P('SM_Prop_RubbishBin_01', -10.2, -12.6, 0)
  P('SM_Prop_RubbishBin_01', 12.2, -12.6, 0)
  P('SM_Prop_MailBox_01', 3.2, -12.6, 180)
  P('SM_Prop_PhoneBooth_01', -15.5, -12.8, 180)
  P('SM_Prop_BusStop_01', 15.8, -12.85, 180)
  for (const x of [-12.5, -0.8, 7.5]) P('SM_Prop_ParkingMeter_01', x, -11.45, 0)
  // 北人行道：消防栓、配电箱、垃圾箱、垃圾桶
  P('SM_Prop_FireHydrant_01', 11.2, -1.3, 0)
  P('SM_Prop_PowerBox_01', -11.5, -0.5, 0)
  P('SM_Prop_Dumpster_Closed_01', 14.8, -0.4, 0)
  P('SM_Prop_RubbishBin_01', -16.8, -0.5, 0)
  // 停着的车（路边停车位）
  P('SM_Veh_Car_Sedan_01', -14.0, -9.6, 90)
  P('SM_Veh_Car_Taxi_01', -3.2, -9.6, 90)
  P('SM_Veh_Car_Van_01', 5.6, -9.6, 90)
  P('SM_Veh_Car_Small_01', 19.0, -9.6, 270)
  P('SM_Veh_Pickup_01', 17.0, -3.4, 270)
  // 路两头封路：路障 + 路锥
  for (const x of [-22.8, 22.8]) {
    for (const z of [-9.5, -6.5, -3.5]) P('SM_Prop_Barrier_01', x, z, 90)
  }
  for (const c of [[-8.0, -1.4], [8.0, -1.4], [-19.0, -8], [19.0, -5], [-15.5, 16.5], [15.5, 16.5]]) {
    P('SM_Prop_Roadcone_01', c[0], c[1], 0)
  }
  return out
}
