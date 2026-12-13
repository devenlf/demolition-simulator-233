// 已移植的超级武器模块（≈ 原版 Game/Arsenal/<id>.lua 的函数部分）：注册表 TowerArsenal.ensureLoaded 从导出数据建好模块对象后，
// 有实现的按 id 调 install(W) 把 Fire / Swing / Update / HasActive / Release / Clear / SyncStats / AimText 挂上去（同原版 require 进来的 W）。
// M4a：链锤 / 集束枪 / 链枷 / 轨道炮 / 打桩机；M4b（空袭 / 黑洞 / 核爆 / 龙卷风）照同样写一个 install、在这里加一行。
// 不在这张表里的武器只有数据（注册表照常加载、超武列表照常显示），解锁 / 装备 / 试用在界面层拦下（main/tower-views.ts towerSuperPorted）。
import type { ArsenalWeapon } from '../tower-arsenal'
import { installChainHammer } from './chain_hammer'
import { installClusterGun } from './cluster_gun'
import { installFlail } from './flail'
import { installQuakePiler } from './quake_piler'
import { installRailgun } from './railgun'

export const ARSENAL_IMPLS: Record<string, (W: ArsenalWeapon) => void> = {
  chain_hammer: installChainHammer,
  cluster_gun: installClusterGun,
  flail: installFlail,
  railgun: installRailgun,
  quake_piler: installQuakePiler,
}

/** 这把超级武器已经移植（能解锁、装备、试用） */
export function arsenalPorted(id: string | null | undefined): boolean {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(ARSENAL_IMPLS, id)
}
