// ≈ Game/Interior.lua：室内废弃道具：用城市包贴图上的色块拼的简易家具（床垫、破沙发、桌椅、衣柜、冰箱、旧电视、货架、文件柜……）
// 注册成和城市包道具同格式的装饰模型，交给 props 管：能砸碎（每个零件是一块碎片）、掉金币、挡人、能站上去。
// furnish(wall)：按楼型（住宅 / 商店 / 车站 / 办公 / 仓库）在每层贴墙摆一批大件、配成套的小件、屋中间摆桌子、再散落几件，
//   留出门口和楼梯通道（每摆一件复核从门口 / 楼梯口还走得通）；furnishSlot：大地块的合同主楼激活时摆（原版 4b7df89）；
// update：楼板被打掉、脚下悬空的道具直接摔碎。
// 下标：wall.kinds / wall.hp 都是 0 基（x + nx*(y + ny*z)）。
import { DecorInfo, decorInfo, footprint, registerDecor } from './decor'
import { deg, rad, utf8Len } from './lua-compat'
import { PROP_TYPES, propsDamage, propsSpawn, PropInst } from './props'
import * as Synty from './synty'
import { runSteps, YieldBatch } from './synty'

const K_AIR = 1, K_OPEN = 3, K_PATH = 4, K_GLASS = 15

// 贴图集色块（城市包调色板上的纯色块中心，u 向右、v 向下）
const SW: Record<string, number[]> = {
  wood: [0.3008, 0.1211], wood_dark: [0.7930, 0.0820], wood_light: [0.7695, 0.5039],
  mattress: [0.0820, 0.1992], stain: [0.3555, 0.0352], fabric_green: [0.3164, 0.3789],
  fabric_red: [0.2227, 0.0820], fabric_blue: [0.5977, 0.0820], white: [0.7930, 0.4258],
  grey_light: [0.7070, 0.0352], grey: [0.3555, 0.2930], grey_dark: [0.1445, 0.8242],
  black: [0.1445, 0.4570], metal_blue: [0.5977, 0.6133], rust: [0.3164, 0.1289],
  orange: [0.3008, 0.0352], cardboard: [0.7695, 0.5039], brick: [0.2227, 0.0352],
  concrete: [0.6758, 0.6133], screen: [0.5977, 0.1680], yellow: [0.3867, 0.0664], cream: [0.1211, 0.2461],
}
/** 碎石颜色（材质主色） */
export const SWC: Record<string, number[]> = {
  wood: [0.50, 0.31, 0.19], wood_dark: [0.33, 0.19, 0.14], wood_light: [0.64, 0.48, 0.33],
  mattress: [0.79, 0.73, 0.58], fabric_green: [0.35, 0.38, 0.27], fabric_red: [0.51, 0.27, 0.22],
  white: [0.85, 0.85, 0.85], grey_light: [0.67, 0.70, 0.67], grey: [0.46, 0.49, 0.47],
  grey_dark: [0.25, 0.27, 0.28], black: [0.11, 0.12, 0.13], metal_blue: [0.29, 0.40, 0.49],
  rust: [0.50, 0.32, 0.20], cardboard: [0.64, 0.48, 0.33], brick: [0.58, 0.28, 0.25],
  concrete: [0.58, 0.56, 0.55], cream: [0.78, 0.75, 0.72],
}

/** 家具零件：[形状, 中心 x, 中心 y（离地）, 中心 z, 宽 x, 高 y, 深 z, 色块]；正面朝 +z，背面贴墙 */
type Part = [string, number, number, number, number, number, number, string]
export interface FurnDef { label: string, hp: number, power: number, coins: number, parts: Part[] }

// hp / power / coins：耐久、要几档威力、砸坏给多少钱
export const FURN: Record<string, FurnDef> = {
  mattress: { label: '破床垫', hp: 2, power: 1, coins: 10, parts: [
    ['box', 0, 0.11, 0, 0.95, 0.22, 1.9, 'mattress'], ['box', 0.15, 0.225, -0.3, 0.45, 0.012, 0.6, 'stain']] },
  bed: { label: '旧床', hp: 4, power: 1, coins: 20, parts: [
    ['box', 0, 0.2, 0.05, 1.0, 0.18, 1.9, 'wood'], ['box', 0, 0.37, 0.07, 0.92, 0.16, 1.8, 'mattress'],
    ['box', 0, 0.55, -0.92, 1.0, 0.9, 0.08, 'wood_dark'], ['box', -0.2, 0.47, -0.65, 0.45, 0.1, 0.3, 'cream']] },
  sofa: { label: '破沙发', hp: 4, power: 1, coins: 18, parts: [
    ['box', 0, 0.22, 0.03, 1.8, 0.44, 0.8, 'fabric_green'], ['box', 0, 0.66, -0.3, 1.8, 0.5, 0.2, 'fabric_green'],
    ['box', -0.82, 0.52, 0.03, 0.16, 0.2, 0.8, 'fabric_green'], ['box', 0.82, 0.52, 0.03, 0.16, 0.2, 0.8, 'fabric_green'],
    ['box', 0.35, 0.47, 0.08, 0.7, 0.07, 0.55, 'cream']] },
  table: { label: '木桌', hp: 3, power: 1, coins: 12, parts: [
    ['box', 0, 0.74, 0, 1.2, 0.06, 0.75, 'wood'],
    ['box', -0.54, 0.36, -0.3, 0.07, 0.72, 0.07, 'wood_dark'], ['box', 0.54, 0.36, -0.3, 0.07, 0.72, 0.07, 'wood_dark'],
    ['box', -0.54, 0.36, 0.3, 0.07, 0.72, 0.07, 'wood_dark'], ['box', 0.54, 0.36, 0.3, 0.07, 0.72, 0.07, 'wood_dark']] },
  chair: { label: '椅子', hp: 2, power: 1, coins: 6, parts: [
    ['box', 0, 0.46, 0, 0.46, 0.05, 0.46, 'wood'], ['box', 0, 0.78, -0.2, 0.46, 0.55, 0.05, 'wood'],
    ['box', -0.19, 0.22, 0.19, 0.05, 0.44, 0.05, 'wood_dark'], ['box', 0.19, 0.22, 0.19, 0.05, 0.44, 0.05, 'wood_dark'],
    ['box', -0.19, 0.22, -0.19, 0.05, 0.44, 0.05, 'wood_dark'], ['box', 0.19, 0.22, -0.19, 0.05, 0.44, 0.05, 'wood_dark']] },
  wardrobe: { label: '衣柜', hp: 5, power: 1, coins: 22, parts: [
    ['box', -0.25, 0.95, 0, 0.5, 1.9, 0.55, 'wood_light'], ['box', 0.25, 0.95, 0, 0.5, 1.9, 0.55, 'wood_light'],
    ['box', 0, 1.92, 0, 1.04, 0.06, 0.58, 'wood_dark'],
    ['box', -0.05, 1.0, 0.285, 0.03, 0.22, 0.02, 'black'], ['box', 0.05, 1.0, 0.285, 0.03, 0.22, 0.02, 'black']] },
  fridge: { label: '旧冰箱', hp: 6, power: 2, coins: 30, parts: [
    ['box', 0, 0.55, 0, 0.66, 1.1, 0.64, 'white'], ['box', 0, 1.4, 0, 0.66, 0.6, 0.64, 'white'],
    ['box', 0.24, 1.05, 0.33, 0.04, 0.4, 0.04, 'grey_dark'], ['box', -0.18, 0.3, 0.325, 0.22, 0.25, 0.01, 'rust']] },
  tv: { label: '旧电视', hp: 3, power: 1, coins: 25, parts: [
    ['box', 0, 0.25, 0, 0.9, 0.5, 0.45, 'wood_dark'], ['box', 0, 0.74, -0.03, 0.62, 0.48, 0.46, 'grey_dark'],
    ['box', 0, 0.75, 0.205, 0.5, 0.37, 0.02, 'screen']] },
  boxes: { label: '纸箱堆', hp: 1, power: 1, coins: 5, parts: [
    ['box', -0.25, 0.25, 0, 0.55, 0.5, 0.5, 'cardboard'], ['box', 0.32, 0.2, 0.05, 0.45, 0.4, 0.45, 'cardboard'],
    ['box', -0.05, 0.68, -0.02, 0.45, 0.36, 0.42, 'wood_light']] },
  rubble: { label: '碎砖堆', hp: 2, power: 1, coins: 6, parts: [
    ['box', -0.3, 0.12, 0.1, 0.5, 0.24, 0.42, 'concrete'], ['box', 0.22, 0.1, -0.12, 0.45, 0.2, 0.5, 'brick'],
    ['box', 0.02, 0.29, 0.0, 0.36, 0.16, 0.3, 'concrete'], ['box', 0.38, 0.06, 0.3, 0.26, 0.12, 0.25, 'brick']] },
  barrel: { label: '油桶', hp: 4, power: 2, coins: 15, parts: [
    ['cyl', 0, 0.45, 0, 0.6, 0.9, 0.6, 'rust'], ['cyl', 0, 0.28, 0, 0.62, 0.05, 0.62, 'grey_dark'],
    ['cyl', 0, 0.66, 0, 0.62, 0.05, 0.62, 'grey_dark']] },
  pallet: { label: '木托盘', hp: 2, power: 1, coins: 6, parts: [
    ['box', -0.45, 0.05, 0, 0.1, 0.1, 1.0, 'wood_light'], ['box', 0, 0.05, 0, 0.1, 0.1, 1.0, 'wood_light'],
    ['box', 0.45, 0.05, 0, 0.1, 0.1, 1.0, 'wood_light'],
    ['box', 0, 0.12, -0.4, 1.1, 0.04, 0.16, 'wood'], ['box', 0, 0.12, 0, 1.1, 0.04, 0.16, 'wood'],
    ['box', 0, 0.12, 0.4, 1.1, 0.04, 0.16, 'wood']] },
  shelf: { label: '货架', hp: 5, power: 2, coins: 24, parts: [
    ['box', -0.58, 0.9, -0.2, 0.05, 1.8, 0.05, 'metal_blue'], ['box', 0.58, 0.9, -0.2, 0.05, 1.8, 0.05, 'metal_blue'],
    ['box', -0.58, 0.9, 0.2, 0.05, 1.8, 0.05, 'metal_blue'], ['box', 0.58, 0.9, 0.2, 0.05, 1.8, 0.05, 'metal_blue'],
    ['box', 0, 0.15, 0, 1.2, 0.04, 0.45, 'grey_light'], ['box', 0, 0.62, 0, 1.2, 0.04, 0.45, 'grey_light'],
    ['box', 0, 1.09, 0, 1.2, 0.04, 0.45, 'grey_light'], ['box', 0, 1.56, 0, 1.2, 0.04, 0.45, 'grey_light'],
    ['box', -0.3, 0.8, 0, 0.35, 0.3, 0.3, 'cardboard'], ['box', 0.25, 1.24, 0.02, 0.4, 0.26, 0.3, 'fabric_red']] },
  counter: { label: '收银台', hp: 5, power: 1, coins: 28, parts: [
    ['box', 0, 0.5, 0, 1.6, 1.0, 0.6, 'wood_light'], ['box', 0, 1.02, 0, 1.7, 0.05, 0.7, 'grey_dark'],
    ['box', 0.45, 1.16, -0.02, 0.36, 0.22, 0.3, 'grey']] },
  freezer: { label: '冰柜', hp: 5, power: 2, coins: 26, parts: [
    ['box', 0, 0.45, 0, 1.4, 0.9, 0.7, 'white'], ['box', 0, 0.915, 0, 1.3, 0.03, 0.6, 'metal_blue']] },
  desk: { label: '办公桌', hp: 4, power: 1, coins: 18, parts: [
    ['box', 0, 0.74, 0, 1.4, 0.05, 0.7, 'grey_light'], ['box', -0.66, 0.36, 0, 0.05, 0.72, 0.66, 'grey'],
    ['box', 0.45, 0.42, 0.02, 0.42, 0.6, 0.6, 'grey'],
    ['box', -0.15, 0.97, -0.12, 0.45, 0.4, 0.36, 'cream'], ['box', -0.15, 0.98, 0.065, 0.36, 0.29, 0.01, 'screen']] },
  office_chair: { label: '办公椅', hp: 2, power: 1, coins: 8, parts: [
    ['box', 0, 0.48, 0, 0.5, 0.08, 0.5, 'black'], ['box', 0, 0.83, -0.22, 0.46, 0.55, 0.06, 'black'],
    ['box', 0, 0.25, 0, 0.06, 0.42, 0.06, 'grey_dark'], ['box', 0, 0.03, 0, 0.56, 0.06, 0.56, 'grey_dark']] },
  filing: { label: '文件柜', hp: 5, power: 2, coins: 20, parts: [
    ['box', 0, 0.66, 0, 0.5, 1.32, 0.6, 'grey_light'],
    ['box', 0, 0.38, 0.305, 0.44, 0.02, 0.01, 'grey_dark'], ['box', 0, 0.76, 0.305, 0.44, 0.02, 0.01, 'grey_dark'],
    ['box', 0, 1.12, 0.305, 0.44, 0.02, 0.01, 'grey_dark']] },
  cooler: { label: '饮水机', hp: 2, power: 1, coins: 12, parts: [
    ['box', 0, 0.55, 0, 0.34, 1.1, 0.34, 'white'], ['cyl', 0, 1.3, 0, 0.3, 0.4, 0.3, 'metal_blue']] },
  bookcase: { label: '书架', hp: 4, power: 1, coins: 16, parts: [
    ['box', 0, 0.9, -0.15, 0.9, 1.8, 0.05, 'wood'], ['box', -0.43, 0.9, 0, 0.04, 1.8, 0.34, 'wood'],
    ['box', 0.43, 0.9, 0, 0.04, 1.8, 0.34, 'wood'], ['box', 0, 0.6, 0, 0.86, 0.04, 0.32, 'wood'],
    ['box', 0, 1.2, 0, 0.86, 0.04, 0.32, 'wood'],
    ['box', -0.15, 0.78, 0, 0.5, 0.32, 0.26, 'fabric_red'], ['box', 0.12, 1.38, 0, 0.55, 0.32, 0.26, 'fabric_blue']] },
  vending: { label: '售货机', hp: 7, power: 2, coins: 40, parts: [
    ['box', 0, 0.95, 0, 0.86, 1.9, 0.75, 'fabric_red'], ['box', -0.1, 1.15, 0.38, 0.5, 1.0, 0.02, 'screen'],
    ['box', 0.3, 1.0, 0.38, 0.15, 0.6, 0.02, 'grey_dark']] },
  // ---------------------------------------------------------- 原版 4b7df89 加的（住宅 / 办公 / 仓库各添几样，成套摆）
  nightstand: { label: '床头柜', hp: 2, power: 1, coins: 8, parts: [
    ['box', 0, 0.25, 0, 0.45, 0.5, 0.4, 'wood'], ['box', 0, 0.32, 0.205, 0.32, 0.02, 0.01, 'wood_dark'],
    ['cyl', 0.08, 0.62, -0.05, 0.16, 0.24, 0.16, 'cream']] },
  coffee_table: { label: '茶几', hp: 2, power: 1, coins: 8, parts: [
    ['box', 0, 0.38, 0, 1.0, 0.05, 0.55, 'wood_dark'], ['box', 0, 0.12, 0, 0.9, 0.03, 0.45, 'wood'],
    ['box', -0.45, 0.18, -0.22, 0.05, 0.36, 0.05, 'wood_dark'], ['box', 0.45, 0.18, -0.22, 0.05, 0.36, 0.05, 'wood_dark'],
    ['box', -0.45, 0.18, 0.22, 0.05, 0.36, 0.05, 'wood_dark'], ['box', 0.45, 0.18, 0.22, 0.05, 0.36, 0.05, 'wood_dark'],
    ['box', 0.2, 0.44, 0.05, 0.3, 0.06, 0.22, 'fabric_red']] },
  stove: { label: '灶台', hp: 4, power: 1, coins: 18, parts: [
    ['box', 0, 0.42, 0, 1.4, 0.84, 0.6, 'white'], ['box', 0, 0.86, 0, 1.44, 0.04, 0.64, 'grey'],
    ['cyl', -0.3, 0.9, 0.02, 0.26, 0.04, 0.26, 'black'], ['cyl', 0.05, 0.9, 0.02, 0.26, 0.04, 0.26, 'black'],
    ['box', 0.45, 0.96, -0.05, 0.3, 0.16, 0.3, 'rust'], ['box', -0.3, 0.45, 0.305, 0.5, 0.4, 0.01, 'grey_dark']] },
  washer: { label: '洗衣机', hp: 4, power: 2, coins: 16, parts: [
    ['box', 0, 0.43, 0, 0.6, 0.86, 0.6, 'white'], ['cyl', 0, 0.42, 0.3, 0.38, 0.03, 0.38, 'grey_dark'],
    ['box', 0, 0.8, 0.29, 0.5, 0.08, 0.02, 'metal_blue']] },
  plant: { label: '盆栽', hp: 1, power: 1, coins: 5, parts: [
    ['cyl', 0, 0.2, 0, 0.36, 0.4, 0.36, 'brick'], ['box', 0, 0.62, 0, 0.42, 0.46, 0.42, 'fabric_green'],
    ['box', 0.06, 0.95, -0.04, 0.26, 0.24, 0.26, 'fabric_green']] },
  meeting: { label: '会议桌', hp: 5, power: 1, coins: 24, parts: [
    ['box', 0, 0.74, 0, 2.2, 0.06, 1.0, 'wood_dark'], ['box', -0.85, 0.36, 0, 0.12, 0.72, 0.6, 'grey_dark'],
    ['box', 0.85, 0.36, 0, 0.12, 0.72, 0.6, 'grey_dark'], ['box', 0.3, 0.8, 0.1, 0.32, 0.04, 0.24, 'white']] },
  whiteboard: { label: '白板', hp: 2, power: 1, coins: 8, parts: [
    ['box', 0, 1.3, 0, 1.4, 0.95, 0.04, 'white'], ['box', 0, 0.8, 0.04, 1.4, 0.04, 0.1, 'grey'],
    ['box', -0.66, 0.66, 0, 0.05, 1.32, 0.05, 'grey'], ['box', 0.66, 0.66, 0, 0.05, 1.32, 0.05, 'grey']] },
  copier: { label: '复印机', hp: 4, power: 2, coins: 22, parts: [
    ['box', 0, 0.45, 0, 0.7, 0.9, 0.6, 'grey_light'], ['box', 0, 0.95, -0.03, 0.66, 0.1, 0.54, 'grey_dark'],
    ['box', 0.38, 0.72, 0, 0.08, 0.04, 0.4, 'white'], ['box', -0.15, 0.6, 0.305, 0.3, 0.12, 0.01, 'screen']] },
  locker: { label: '储物柜', hp: 5, power: 2, coins: 18, parts: [
    ['box', -0.23, 0.9, 0, 0.44, 1.8, 0.5, 'metal_blue'], ['box', 0.23, 0.9, 0, 0.44, 1.8, 0.5, 'metal_blue'],
    ['box', -0.23, 1.5, 0.255, 0.3, 0.04, 0.01, 'grey_dark'], ['box', 0.23, 1.5, 0.255, 0.3, 0.04, 0.01, 'grey_dark']] },
  workbench: { label: '工作台', hp: 5, power: 2, coins: 20, parts: [
    ['box', 0, 0.88, 0, 1.6, 0.08, 0.7, 'wood'], ['box', -0.72, 0.42, 0, 0.08, 0.84, 0.6, 'grey_dark'],
    ['box', 0.72, 0.42, 0, 0.08, 0.84, 0.6, 'grey_dark'], ['box', 0, 0.2, 0, 1.4, 0.04, 0.6, 'grey'],
    ['box', 0.5, 1.0, 0.1, 0.24, 0.16, 0.2, 'grey_dark'], ['box', -0.35, 0.96, -0.1, 0.4, 0.08, 0.25, 'rust']] },
}

// 楼的类型 → 能摆什么（权重）；靠墙摆。带 SETS 的会顺手配上成套的小件（办公桌配椅子、床配床头柜……）
// （原版 4b7df89 Interior.lua：密度翻倍、加了 10 种、成套摆；仓库楼型给大跨车间）
const THEMES: Record<string, [string, number][]> = {
  house: [['bed', 3], ['mattress', 1], ['sofa', 2], ['wardrobe', 2], ['fridge', 1], ['tv', 2],
    ['stove', 1], ['washer', 1], ['bookcase', 1], ['plant', 1], ['boxes', 1]],
  shop: [['shelf', 5], ['counter', 1], ['freezer', 2], ['boxes', 2], ['pallet', 1], ['plant', 1]],
  station: [['vending', 2], ['counter', 1], ['locker', 2], ['boxes', 2], ['pallet', 1], ['barrel', 1],
    ['SM_Prop_ParkBench_01', 3], ['SM_Prop_RubbishBin_01', 2]],
  office: [['desk', 6], ['filing', 3], ['copier', 1], ['cooler', 1], ['bookcase', 2], ['whiteboard', 1],
    ['locker', 1], ['plant', 1]],
  warehouse: [['shelf', 4], ['workbench', 3], ['locker', 2], ['pallet', 3], ['barrel', 2], ['boxes', 3]],
}
// 屋子中间摆的（成套：餐桌配椅子、会议桌一圈椅子）和散落的
const CENTER: Record<string, string[]> = {
  house: ['table'], office: ['meeting'], shop: [], station: [], warehouse: ['workbench'],
}
const LOOSE: Record<string, string[]> = {
  house: ['boxes', 'rubble', 'chair', 'plant'], office: ['boxes', 'office_chair', 'plant', 'rubble'],
  shop: ['boxes', 'pallet', 'barrel', 'rubble'], station: ['boxes', 'barrel', 'pallet', 'rubble'],
  warehouse: ['pallet', 'barrel', 'boxes', 'rubble'],
}
/** 成套：[小件, 位置, 间距]。front：摆在正前方（离开 d 米，转过来朝大件）；ahead：正前方同朝向；side：贴墙摆在旁边；around：一圈 */
type SetItem = [string, 'front' | 'ahead' | 'side' | 'around', number?]
const SETS: Record<string, SetItem[]> = {
  desk: [['office_chair', 'front', 0.32]],
  bed: [['nightstand', 'side']],
  sofa: [['coffee_table', 'ahead', 0.45]],
  table: [['chair', 'around']],
  meeting: [['office_chair', 'around']],
  workbench: [['boxes', 'side']],
  counter: [['chair', 'front', 0.3]],
}

/**
 * 楼型（≈ Interior.ThemeFor）：按城市包模型名。开箱也用它定箱子种类（住宅多木箱、别的多工具箱；
 * 程序生成的楼按住宅算——原版注释：别改，改了开箱数值会变）
 */
export function themeFor(modelName: string): string {
  if (modelName.includes('Shop')) return 'shop'
  if (modelName.includes('Station')) return 'station'
  if (modelName.includes('Office') || modelName.includes('CityHall')) return 'office'
  return 'house'
}

/** 摆家具用的楼型（≈ furnThemeFor，原版 4b7df89 加）：程序生成的塔楼 / 裙楼 / 异形楼当写字楼，大跨车间当仓库 */
export function furnThemeFor(modelName: string): string {
  if (modelName.startsWith('gen:hall')) return 'warehouse'
  if (modelName.startsWith('gen:')) return 'office'
  return themeFor(modelName)
}

//////////////////////////////////////////////////////////////////////////// 造模型（注册成装饰数据）
/** 拼模型用的装饰数据（顶点 0 基；tri 每 3 个一组） */
export interface FurnMesh { vx: number[], vy: number[], vz: number[], vu: number[], vv: number[], tri: number[], nv: number }

/** 一个长方体零件（≈ Interior.EmitBox；开箱的碎片模型也用它） */
export function emitBox(d: FurnMesh, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, swatch: string): void {
  const uv = SW[swatch] || SW.grey
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2
  const faces: number[][][] = [
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]],
    [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0]],
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]],
    [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [0, -1, 0]],
    [[x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], [0, 0, 1]],
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1]],
  ]
  for (const f of faces) {
    const base = d.nv
    for (let k = 0; k < 4; k++) {
      const p = f[k]
      d.vx[d.nv] = p[0]; d.vy[d.nv] = p[1]; d.vz[d.nv] = p[2]; d.vu[d.nv] = uv[0]; d.vv[d.nv] = uv[1]
      d.nv++
    }
    // (b-a)×(c-a) 要和外法线同向
    const a = f[0], b = f[1], c = f[2]
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2]
    const n = f[4]
    const dot = (uy * wz - uz * wy) * n[0] + (uz * wx - ux * wz) * n[1] + (ux * wy - uy * wx) * n[2]
    if (dot >= 0) d.tri.push(base, base + 1, base + 2, base, base + 2, base + 3)
    else d.tri.push(base, base + 2, base + 1, base, base + 3, base + 2)
  }
}

/** 一个圆柱零件（10 边） */
function emitCyl(d: FurnMesh, cx: number, cy: number, cz: number, dx: number, h: number, _dz: number, swatch: string): void {
  const uv = SW[swatch] || SW.grey
  const r = dx / 2, N = 10
  const y0 = cy - h / 2, y1 = cy + h / 2
  const vert = (x: number, y: number, z: number) => {
    d.vx[d.nv] = x; d.vy[d.nv] = y; d.vz[d.nv] = z; d.vu[d.nv] = uv[0]; d.vv[d.nv] = uv[1]
    d.nv++
    return d.nv - 1
  }
  const tri = (a: number, b: number, c: number, nx: number, ny: number, nz: number) => {
    const ux = d.vx[b] - d.vx[a], uy = d.vy[b] - d.vy[a], uz = d.vz[b] - d.vz[a]
    const wx = d.vx[c] - d.vx[a], wy = d.vy[c] - d.vy[a], wz = d.vz[c] - d.vz[a]
    const dot = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz
    if (dot >= 0) d.tri.push(a, b, c); else d.tri.push(a, c, b)
  }
  for (let i = 0; i < N; i++) {
    const a0 = i / N * 2 * Math.PI, a1 = (i + 1) / N * 2 * Math.PI
    const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r, x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r
    const nx = Math.cos((a0 + a1) / 2), nz = Math.sin((a0 + a1) / 2)
    const p1 = vert(x0, y0, z0), p2 = vert(x1, y0, z1), p3 = vert(x1, y1, z1), p4 = vert(x0, y1, z0)
    tri(p1, p2, p3, nx, 0, nz); tri(p1, p3, p4, nx, 0, nz)
    const c1 = vert(cx, y1, cz), q1 = vert(x0, y1, z0), q2 = vert(x1, y1, z1)
    tri(c1, q1, q2, 0, 1, 0)
    const c2 = vert(cx, y0, cz), r1 = vert(x0, y0, z0), r2 = vert(x1, y0, z1)
    tri(c2, r1, r2, 0, -1, 0)
  }
}

let built_ = false

/** 把家具零件拼成装饰数据（每个零件一块碎片），注册给 decor / synty / props（≈ Interior.BuildModels；只做一次） */
export function buildModels(): void {
  if (built_) return
  built_ = true
  for (const id of Object.keys(FURN)) {
    const f = FURN[id]
    const name = 'Furn_' + id
    const m: FurnMesh = { vx: [], vy: [], vz: [], vu: [], vv: [], tri: [], nv: 0 }
    const pieces: DecorInfo['pieces'] = []
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]
    const colors: number[][] = []
    for (const p of f.parts) {
      const t0 = Math.floor(m.tri.length / 3)
      if (p[0] === 'cyl') emitCyl(m, p[1], p[2], p[3], p[4], p[5], p[6], p[7])
      else emitBox(m, p[1], p[2], p[3], p[4], p[5], p[6], p[7])
      const col = SWC[p[7]] || [0.5, 0.5, 0.5]
      colors.push(col)
      pieces.push({ triStart: t0, triCount: Math.floor(m.tri.length / 3) - t0, cx: p[1], cy: p[2], cz: p[3], color: col })
      mn[0] = Math.min(mn[0], p[1] - p[4] / 2); mn[1] = Math.min(mn[1], p[2] - p[5] / 2); mn[2] = Math.min(mn[2], p[3] - p[6] / 2)
      mx[0] = Math.max(mx[0], p[1] + p[4] / 2); mx[1] = Math.max(mx[1], p[2] + p[5] / 2); mx[2] = Math.max(mx[2], p[3] + p[6] / 2)
    }
    mn[1] = 0.0
    const d: DecorInfo = {
      name, pieces, min: mn, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], color: colors[0],
      vx: m.vx, vy: m.vy, vz: m.vz, vu: m.vu, vv: m.vv, tri: m.tri,
    }
    registerDecor(name, d)
    Synty.registerDecor(name, d as any)          // 渲染层用 synty.decorMesh(name) 拿网格
    PROP_TYPES[name] = { h: d.size[1], hp: f.hp, power: f.power, coins: f.coins, label: f.label, indoor: true }
  }
}

//////////////////////////////////////////////////////////////////////////// 摆放
let placed_: PropInst[] = []
/** 每件道具在哪栋楼里（大地块的楼冻结了就不查它脚下悬空）≈ wallOf_（弱表） */
let wallOf_ = new WeakMap<PropInst, InteriorWall>()
/** 大地块里已经摆过家具的楼 ≈ slotDone_ */
let slotDone_: Record<string, boolean> = {}
let checkT_ = 0.0
let groundFn_: ((x: number, z: number, yTop: number) => number) | null = null

export function interiorSetGround(fn: ((x: number, z: number, yTop: number) => number) | null): void {
  groundFn_ = fn
}

/** 简单的确定性随机（Park–Miller；s × 48271 < 2^47，double 里精确） */
function rng(seed: number): () => number {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 48271) % 2147483647
    return s / 2147483647
  }
}

/** 主题里的短名 → 道具名（家具注册成 Furn_xxx，城市包道具用原名） */
function propName(id: string): string {
  if (id.substring(0, 3) === 'SM_') return id
  return 'Furn_' + id
}

/** 道具的占地（局部米）：宽 x、高 y、深 z */
function dims(name: string): [number, number, number] {
  const d = decorInfo(name)
  if (!d) return [0.5, 0.5, 0.5]
  const def = PROP_TYPES[name]
  const s = def && def.h ? (def.h / d.size[1]) : 1
  return [d.size[0] * s, d.size[1] * s, d.size[2] * s]
}

/** 道具摆在 (x, z)（中心）、朝 yaw 时真正挡人的框（和 propsSpawn 同一套算法）≈ realBox；返回 [x0, z0, x1, z1] */
function realBox(name: string, x: number, z: number, yaw: number): [number, number, number, number] {
  const def = PROP_TYPES[name]
  const d = decorInfo(name)
  if (!def || !d) {
    const [w, , dp] = dims(name)
    return [x - w / 2, z - dp / 2, x + w / 2, z + dp / 2]
  }
  const scale = def.len ? (def.len / d.size[2]) : (def.h! / d.size[1])
  const ocx = (d.min[0] + d.size[0] * 0.5) * scale, ocz = (d.min[2] + d.size[2] * 0.5) * scale
  const r = rad(yaw)
  const ox = x - (ocx * Math.cos(r) + ocz * Math.sin(r))
  const oz = z - (-ocx * Math.sin(r) + ocz * Math.cos(r))
  return footprint(name, ox, oz, yaw, scale, 0)
}

/** furnish 要用到的格子墙字段（wall.ts 的 Wall；下标 0 基） */
export interface InteriorWall {
  kinds?: Uint8Array | null
  skin?: { ver?: number, name?: string, regions?: { name: string, x0: number, x1: number }[] } | null
  nx: number
  ny: number
  nz: number
  /** 格子边长（米）；不给 = 0.25（≈ wall.cell or 0.25） */
  cell?: number
  hp: { [i: number]: number }
  ox: number
  oy: number
  oz: number
  /** 大地块的楼：所在的槽（冻结后 district.wall 不再是这栋） */
  district?: { wall?: unknown } | null
}

export interface FurnishOpts {
  /** 整栋最多几件（不给：片区 100、单栋 70） */
  cap?: number
  /** 指定楼型（不给按模型名） */
  theme?: string
  /** 留空的格子 [x, z]（小卖部的保险柜位置）：周围 1 米不摆 */
  avoid?: number[][]
}

/** 给一栋（格子）楼摆室内道具；返回摆了几件（≈ Interior.Furnish；同步版，不让出） */
export function furnish(wall: InteriorWall | null, modelName: string, opts?: FurnishOpts): number {
  return runSteps(furnishSteps(wall, modelName, opts, null))
}

/**
 * ≈ Interior.Furnish（原版 4b7df89 重写）：
 *   密度翻倍（每层约 3.4 平米一件大件，再配成套的小件）；成套摆（办公桌 + 椅子、床 + 床头柜、沙发 + 茶几、餐桌 / 会议桌一圈椅子）；
 *   门洞、楼梯口（导出时标成通道）前后都不摆；每摆一件复核从门口 / 楼梯口出发按人的身材还走得通（不堵楼梯口、门洞、过道）；
 *   支持 0.5 米格子的程序生成楼。
 * 生成器版：ys 给了就按原版 Yield.tick 的单位攒够一批让出一次（大地块按栋激活时分帧摆）；ys = null 一口气跑完。结果和让不让出无关。
 */
export function* furnishSteps(wall: InteriorWall | null, modelName: string, opts: FurnishOpts | null | undefined,
  ys: YieldBatch | null): Generator<void, number, void> {
  buildModels()
  const o = opts || {}
  // 只有 v2 以上数据（导出时生成了房间、门窗、楼梯）才摆；水塔这类构筑物没有室内
  if (!wall || !wall.kinds || !wall.skin || (wall.skin.ver ?? 1) < 2) return 0
  const K = wall.kinds
  const nx = wall.nx, ny = wall.ny, nz = wall.nz
  const C = wall.cell || 0.25
  const hp = wall.hp
  const themeName = o.theme || furnThemeFor(modelName)
  const regions = wall.skin.regions
  // 片区：这格属于哪栋楼 → 用那栋楼的楼型
  const themeAt = (x: number): string => {
    if (regions) {
      for (const rg of regions) if (x >= rg.x0 && x <= rg.x1) return furnThemeFor(rg.name)
    }
    return themeName
  }
  const r = rng(utf8Len(modelName) * 7919 + nx * 131 + nz * 17 + 12345)
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z)
  const solid = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false
    const i = idx(x, y, z)
    return hp[i] > 0 && K[i] !== K_GLASS
  }
  const freeAir = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false
    const i = idx(x, y, z)
    return K[i] === K_AIR && hp[i] <= 0
  }
  /** ≈ Yield.tick(k)：攒够一批就让出 */
  const tick = (k: number) => ys !== null && ys.tick(k)
  const HEADC = Math.ceil(1.75 / C)            // 头顶要空几格（2 米）
  const cellM2 = C * C
  // 每层的地面格：房间空气、脚下是实心（或者是一楼地面），头顶 1.75 米都空
  const floors = new Map<number, number[][]>()
  for (let z = 1; z <= nz - 2; z++) {
    for (let x = 1; x <= nx - 2; x++) {
      if (tick(ny)) yield
      for (let y = 0; y <= ny - HEADC - 2; y++) {
        if (freeAir(x, y, z) && (y === 0 || solid(x, y - 1, z))) {
          let ok = true
          for (let yy = y + 1; yy <= y + HEADC; yy++) if (!freeAir(x, yy, z)) { ok = false; break }
          if (ok) {
            let l = floors.get(y)
            if (!l) { l = []; floors.set(y, l) }
            l.push([x, z])
          }
        }
      }
    }
  }
  const used = new Set<number>()
  const key = (x: number, y: number, z: number) => x + 4096 * (z + 4096 * y)
  let count = 0
  const capAll = o.cap || (regions ? 100 : 70)       // 手机上道具太多会掉帧：整栋封顶
  const ys_ = Array.from(floors.keys()).sort((a, b) => a - b)
  const NXZ = nx * nz
  for (const y of ys_) {
    const cells = floors.get(y)!
    if (!(cells.length * cellM2 >= 1.5 && count < capAll)) continue
    // 打乱（原版 1 基 for i = n, 2, -1：j = 1 + floor(r() * i)）
    for (let i = cells.length - 1; i >= 1; i--) {
      const j = Math.floor(r() * (i + 1))
      const t = cells[i]; cells[i] = cells[j]; cells[j] = t
    }
    const area = cells.length * cellM2
    // 走得通：这一层从门口 / 楼梯口 / 通道出发，按人的身材（站在格子中间占 3×3 格、头顶 1.75 米）能走到的地方，
    // 摆了家具以后除了家具自己占的那块，一处都不能少（不然家具把楼梯口、门洞、过道堵死了）
    // 下标 q = x + nx * z（原版同一种算法；越界的 x 会串到邻行，照搬——越界格本来就不是站位，结果一样）
    const walk2 = new Uint8Array(NXZ)
    for (let z = 0; z <= nz - 1; z++) {
      if (tick(nx)) yield
      for (let x = 0; x <= nx - 1; x++) {
        let ok = y === 0 || hp[idx(x, y - 1, z)] > 0
        if (ok) {
          for (let yy = y; yy <= Math.min(ny - 1, y + HEADC - 1); yy++) {
            if (hp[idx(x, yy, z)] > 0) { ok = false; break }
          }
        }
        walk2[x + nx * z] = ok ? 1 : 0
      }
    }
    // 站位表：valid[q] = 这格中心站得下人（3×3 都能站、没有家具）；摆家具时只改它周围一圈
    const valid = new Uint8Array(NXZ)
    for (let z = 1; z <= nz - 2; z++) {
      if (tick(nx)) yield
      for (let x = 1; x <= nx - 2; x++) {
        let ok = true
        for (let dz = -1; dz <= 1 && ok; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!walk2[(x + dx) + nx * (z + dz)]) { ok = false; break }
          }
        }
        if (ok) valid[x + nx * z] = 1
      }
    }
    const isValid = (q: number) => q >= 0 && q < NXZ && valid[q] === 1
    const anchors: number[] = []
    for (let z = 1; z <= nz - 2; z++) {
      for (let x = 1; x <= nx - 2; x++) {
        const k = K[idx(x, y, z)]
        if ((k === K_PATH || k === K_OPEN) && valid[x + nx * z]) anchors.push(x + nx * z)
      }
    }
    const NB = [1, -1, nx, -nx]
    /** 从门口 / 楼梯口 / 通道出发能走到几格、这些出入口分成了几片（本来连着的出入口摆完家具还得连着） */
    function* reachCount(): Generator<void, [number, Uint8Array, number], void> {
      const seen = new Uint8Array(NXZ)
      let n = 0, comps = 0
      for (const a0 of anchors) {
        if (!seen[a0] && valid[a0]) {
          comps++
          seen[a0] = 1
          const stack = [a0]
          while (stack.length > 0) {
            const i = stack.pop()!
            n++
            if ((n & 63) === 0 && tick(120)) yield
            for (const d of NB) {
              const q = i + d
              if (isValid(q) && !seen[q]) { seen[q] = 1; stack.push(q) }
            }
          }
        }
      }
      return [n, seen, comps]
    }
    let [baseN, baseSeen, baseComps] = yield* reachCount()
    /** 这几块（格子范围）摆上去以后还走得通吗：通的话记下新的基准 */
    function* keepsPaths(fps: number[][]): Generator<void, boolean, void> {
      if (anchors.length === 0) return true
      const changed: number[] = []
      for (const fp of fps) {
        for (let cz = fp[2] - 1; cz <= fp[3] + 1; cz++) {
          for (let cx = fp[0] - 1; cx <= fp[1] + 1; cx++) {
            const q = cx + nx * cz
            if (isValid(q)) { valid[q] = 0; changed.push(q) }
          }
        }
      }
      let nLost = 0
      for (const q of changed) if (baseSeen[q]) nLost++
      const [n, seen, comps] = yield* reachCount()
      if (n >= baseN - nLost && comps <= baseComps) {
        baseN = n; baseSeen = seen; baseComps = comps
        return true
      }
      for (const q of changed) valid[q] = 1
      return false
    }
    const want = Math.min(regions ? 40 : 22, Math.max(2, Math.floor(area / 3.4)))
    const centerWant = Math.max(0, Math.floor(area / 30))
    const loose = Math.max(1, Math.floor(want / 4))
    let placedHere = 0
    /** 这件东西（中心 wx, wz，朝向 yaw）占哪些格 [cx0, cx1, cz0, cz1]；放不下返回 null */
    function* fits(name: string, wx: number, wz: number, yaw: number, extra?: Set<number>): Generator<void, number[] | null, void> {
      const h = dims(name)[1]
      if (tick(40)) yield
      // 占地按游戏里真挡人的那个框算（和 propsSpawn 一样：模型包围盒转过 yaw、按中心摆）
      const [bx0, bz0, bx1, bz1] = realBox(name, wx, wz, yaw)
      const cx0 = Math.floor(bx0 / C), cx1 = Math.floor((bx1 - 1e-4) / C)
      const cz0 = Math.floor(bz0 / C), cz1 = Math.floor((bz1 - 1e-4) / C)
      if (o.avoid) {             // 留空的格子（保险柜位置）周围 1 米不摆
        const m4 = Math.ceil(1.0 / C)
        for (const a of o.avoid) {
          if (a[0] >= cx0 - m4 && a[0] <= cx1 + m4 && a[1] >= cz0 - m4 && a[1] <= cz1 + m4) return null
        }
      }
      const hc = Math.max(1, Math.ceil(h / C))
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          if (used.has(key(cx, y, cz)) || (extra && extra.has(key(cx, y, cz)))) return null
          for (let yy = y; yy <= y + hc - 1; yy++) if (!freeAir(cx, yy, cz)) return null
          if (y > 0 && !solid(cx, y - 1, cz)) return null
        }
      }
      // 门洞 / 破窗旁 0.5 米、通道（大门口、楼梯口、隔墙门洞前后，导出时标的）旁一格不摆
      const m = Math.max(1, Math.floor(0.5 / C + 0.5))
      for (let cz = cz0 - m; cz <= cz1 + m; cz++) {
        for (let cx = cx0 - m; cx <= cx1 + m; cx++) {
          if (cx >= 0 && cz >= 0 && cx < nx && cz < nz) {
            const k = K[idx(cx, y, cz)]
            if (k === K_OPEN) return null
            if (k === K_PATH && cx >= cx0 - 1 && cx <= cx1 + 1 && cz >= cz0 - 1 && cz <= cz1 + 1) return null
          }
        }
      }
      return [cx0, cx1, cz0, cz1]
    }
    const mark = (fp: number[], set: Set<number>, ring: number) => {
      for (let cz = fp[2] - ring; cz <= fp[3] + ring; cz++) {
        for (let cx = fp[0] - ring; cx <= fp[1] + ring; cx++) set.add(key(cx, y, cz))
      }
    }
    function* spawn(name: string, wx: number, wz: number, yaw: number): Generator<void, PropInst | null, void> {
      if (tick(200)) yield
      const p = propsSpawn(name, wall!.ox + wx, wall!.oz + wz, yaw, wall!.oy + y * C, true)
      if (p) {
        placed_.push(p)
        wallOf_.set(p, wall!)
        count++
      }
      return p
    }
    /** 成套的小件放哪：大件中心 (wx, wz)、朝向 yaw（正面朝 (sin, cos)）；[道具名, x, z, yaw] */
    const companions = (main: string, wx: number, wz: number, yaw: number): [string, number, number, number][] => {
      const out: [string, number, number, number][] = []
      const set = SETS[main]
      if (!set) return out
      const yr = rad(yaw)
      const fx = Math.sin(yr), fz = Math.cos(yr)          // 正前
      const rx = Math.cos(yr), rz = -Math.sin(yr)         // 右手
      const [mw, , md] = dims(propName(main))
      for (const e of set) {
        const name = propName(e[0]), how = e[1], gap = e[2] ?? 0.3
        const [cw, , cd] = dims(name)
        if (how === 'front') {          // 正前方，转过来朝大件（椅子）
          const d = md / 2 + cd / 2 + gap
          out.push([name, wx + fx * d, wz + fz * d, yaw + 180])
        } else if (how === 'ahead') {   // 正前方，同朝向（茶几）
          const d = md / 2 + cd / 2 + gap
          out.push([name, wx + fx * d, wz + fz * d, yaw])
        } else if (how === 'side') {    // 贴墙摆在左边或右边（床头柜：靠床头那头）
          const s = r() < 0.5 ? -1 : 1
          const d = mw / 2 + cw / 2 + 0.06
          const back = (md - cd) / 2
          out.push([name, wx + rx * d * s - fx * back, wz + rz * d * s - fz * back, yaw])
        } else if (how === 'around') {  // 一圈：长边两侧各一两把，短边各一把
          const n = mw > 1.6 ? 2 : 1
          for (let i = 1; i <= n; i++) {
            const t = n === 1 ? 0 : (i - 1.5) * (mw / 2)
            const d = md / 2 + cd / 2 + 0.12
            out.push([name, wx + rx * t + fx * d, wz + rz * t + fz * d, yaw + 180])
            out.push([name, wx + rx * t - fx * d, wz + rz * t - fz * d, yaw])
          }
          const d2 = mw / 2 + cd / 2 + 0.12
          out.push([name, wx + rx * d2, wz + rz * d2, yaw - 90])
          out.push([name, wx - rx * d2, wz - rz * d2, yaw + 90])
        }
      }
      return out
    }
    /** 放一件（连同成套的小件）：大件放不下就算了，小件能放几件放几件；占住（多留一圈走道） */
    function* placeGroup(short: string, wx: number, wz: number, yaw: number): Generator<void, boolean, void> {
      const name = propName(short)
      const fp = yield* fits(name, wx, wz, yaw)
      if (!fp) return false
      const tmp = new Set<number>()
      mark(fp, tmp, 0)
      let extras: [[string, number, number, number], number[]][] = []
      for (const c of companions(short, wx, wz, yaw)) {
        const cfp = yield* fits(c[0], c[1], c[2], c[3], tmp)
        if (cfp) {
          mark(cfp, tmp, 0)
          extras.push([c, cfp])
        }
      }
      // 连同小件一起摆不通就只摆大件；大件也不通就换地方
      const fps = [fp]
      for (const e of extras) fps.push(e[1])
      if (!(yield* keepsPaths(fps))) {
        extras = []
        if (!(yield* keepsPaths([fp]))) return false
      }
      if (!(yield* spawn(name, wx, wz, yaw))) return false
      mark(fp, used, 1)
      placedHere++
      for (const e of extras) {
        if (count < capAll && (yield* spawn(e[0][0], e[0][1], e[0][2], e[0][3]))) mark(e[1], used, 1)
      }
      return true
    }
    /** 背靠墙摆：格子 (x, z)，墙在 (backX, backZ) 那边 */
    function* tryWall(short: string, x: number, z: number, backX: number, backZ: number): Generator<void, boolean, void> {
      const [w, , dp] = dims(propName(short))
      // 正面朝 -back。0 - b 而不是 -b：避免 -0（原版整数没有 -0，atan2(-0, -1) 会差 360°）
      const yaw = deg(Math.atan2(0 - backX, 0 - backZ))
      const yr = rad(yaw)
      const ca = Math.abs(Math.cos(yr)), sa = Math.abs(Math.sin(yr))
      const ex = (w * ca + dp * sa) / 2, ez = (w * sa + dp * ca) / 2
      let wx = (x + 0.5) * C, wz = (z + 0.5) * C
      if (backX !== 0) wx = (backX > 0 ? (x + 1) * C : x * C) - backX * (ex + 0.02)
      if (backZ !== 0) wz = (backZ > 0 ? (z + 1) * C : z * C) - backZ * (ez + 0.02)
      return yield* placeGroup(short, wx, wz, yaw)
    }
    const pickShort = (list: [string, number][]): string => {
      let total = 0
      for (const e of list) total += e[1]
      let v = r() * total
      for (const e of list) {
        v -= e[1]
        if (v <= 0) return e[0]
      }
      return list[list.length - 1][0]
    }
    // 靠墙的大件（带成套小件）
    let tries = 0
    const wallH1 = Math.max(1, Math.floor(0.25 / C + 0.5)), wallH3 = Math.max(1, Math.floor(0.75 / C + 0.5))
    for (const c of cells) {
      if (placedHere >= want || tries > 600 || count >= capAll) break
      const x = c[0], z = c[1]
      for (const dir of DIRS4) {
        if (solid(x + dir[0], y + wallH3, z + dir[1]) && solid(x + dir[0], y + wallH1, z + dir[1])) {
          tries++
          const list = THEMES[themeAt(x)] || THEMES.house
          if (yield* tryWall(pickShort(list), x, z, dir[0], dir[1])) break
        }
      }
    }
    // 屋子中间的（餐桌 / 会议桌，配一圈椅子）：离墙至少 1 米
    let nCenter = 0
    const far = Math.max(2, Math.floor(1.0 / C + 0.5))
    for (let i = 0; i < cells.length; i++) {
      if (nCenter >= centerWant || count >= capAll) break
      const x = cells[i][0], z = cells[i][1]
      const list = CENTER[themeAt(x)] || []
      if (list.length > 0 && !solid(x + far, y + 1, z) && !solid(x - far, y + 1, z)
        && !solid(x, y + 1, z + far) && !solid(x, y + 1, z - far)) {
        const yaw = Math.floor(r() * 2) * 90
        if (yield* placeGroup(list[Math.floor(r() * list.length)], (x + 0.5) * C, (z + 0.5) * C, yaw)) nCenter++
      }
    }
    // 散落的
    let n = 0
    for (let i = cells.length - 1; i >= 0; i--) {
      if (n >= loose || count >= capAll) break
      const c = cells[i]
      const list = LOOSE[themeAt(c[0])] || LOOSE.house
      const yaw = Math.floor(r() * 4) * 90 + (r() - 0.5) * 30
      if (yield* placeGroup(list[Math.floor(r() * list.length)], (c[0] + 0.5) * C, (c[1] + 0.5) * C, yaw)) n++
    }
  }
  return count
}
const DIRS4: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

/** furnishSlot 要用到的槽字段（district.ts 的 DistrictSlot） */
export interface InteriorSlot {
  id: number
  key?: string
  model?: string
  label?: string
  origin?: { y: number } | null
  def?: { main?: boolean, keep?: boolean, contract?: boolean } | null
}

/**
 * 大地块（第 21 单起）一栋楼变成格子楼时：合同主楼摆家具（每栋只摆一次；冻结再复原不重摆）≈ Interior.FurnishSlot（原版 4b7df89 加）。
 * 架在别的楼上的（裙楼上的塔楼、连廊）、冷却塔 / 钟楼 / 看台 / 戏台这类没有屋子的生成楼不摆；整栋最多 48 件。
 * 生成器版（ys 给了分帧让出）；返回摆了几件。
 */
export function* furnishSlotSteps(s: InteriorSlot | null, w: InteriorWall | null, ys: YieldBatch | null): Generator<void, number, void> {
  if (!s || !w || !s.def || !s.def.main || s.def.keep || s.def.contract === false) return 0
  if (s.origin && s.origin.y > 0.01) return 0          // 架在别的楼上的（裙楼上的塔楼、连廊）：不摆
  const k = 's' + String(s.id) + ':' + String(s.key ?? 'nil')
  if (slotDone_[k]) return 0
  slotDone_[k] = true
  const name = (w.skin && w.skin.name) || s.model || ''
  if (name.startsWith('gen:') && !(name.startsWith('gen:tower') || name.startsWith('gen:podium') || name.startsWith('gen:shaped')
    || name.startsWith('gen:hall'))) {
    return 0                                            // 冷却塔、钟楼、看台、戏台这类：没有屋子
  }
  return yield* furnishSteps(w, name, { cap: 48 }, ys)
}

/** 同步版 ≈ Interior.FurnishSlot */
export function furnishSlot(s: InteriorSlot | null, w: InteriorWall | null): number {
  return runSteps(furnishSlotSteps(s, w, null))
}

/** 场地换楼时由 props 清空一起清掉；这里只清自己的列表（≈ Interior.Reset） */
export function interiorReset(): void {
  placed_ = []
  wallOf_ = new WeakMap()
  slotDone_ = {}
}

export function interiorCount(): number {
  let n = 0
  for (const p of placed_) if (p.alive) n++
  return n
}

export function interiorList(): PropInst[] {
  return placed_
}

/** 楼板被打掉、脚下悬空的道具摔碎（≈ Interior.Update）；大地块里那栋楼冻结了（格子数据不在）就不查 */
export function interiorUpdate(dt: number): void {
  checkT_ += dt
  if (checkT_ < 0.3 || !groundFn_) return
  checkT_ = 0.0
  for (const p of placed_) {
    const w = wallOf_.get(p)
    const frozen = w !== undefined && w.district != null && w.district.wall !== w
    if (p.alive && p.miny > 0.05 && !frozen) {
      const cx = (p.minx + p.maxx) * 0.5, cz = (p.minz + p.maxz) * 0.5
      const g = groundFn_(cx, cz, p.miny + 0.05)
      if (g < p.miny - 0.3) propsDamage(p, 999, 99, 0, 0)
    }
  }
}
