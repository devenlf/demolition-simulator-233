// 由 tools/export-tower.lua 从原版 Maker 工程导出，勿手改（原版改了以后 node tools/export-tower.mjs 重新导出）
// ≈ Data/TowerTune.lua 的全部非函数字段；公式在 game/tower/tower-tune.ts
/* eslint-disable */
export const TOWER_TUNE: any = {
  "AFFIXES": [
    {
      "desc": "墙体耐久 ×1.5",
      "hud": "钢筋加固",
      "id": "reinforced",
      "kind": "bad",
      "name": "钢筋加固",
      "short": "加固"
    },
    {
      "desc": "承重减伤多算 1 层",
      "hud": "承重加厚",
      "id": "heavy_load",
      "kind": "bad",
      "name": "承重加厚",
      "short": "重压"
    },
    {
      "desc": "本层限时 -25%",
      "hud": "限时抢工",
      "id": "rush_time",
      "kind": "bad",
      "name": "限时抢工",
      "short": "限时"
    },
    {
      "desc": "爆炸伤害 -40%",
      "hud": "防爆墙",
      "id": "blast_proof",
      "kind": "bad",
      "name": "防爆墙",
      "short": "防爆"
    },
    {
      "desc": "坍塌更频繁，砸晕 ×1.5",
      "hud": "危楼",
      "id": "rickety",
      "kind": "bad",
      "name": "危楼",
      "short": "危楼"
    },
    {
      "desc": "拆除金币 ×2",
      "hud": "金币楼×2",
      "id": "coin_floor",
      "kind": "good",
      "name": "金币楼",
      "short": "双金"
    },
    {
      "desc": "多 3 个箱子",
      "hud": "宝箱楼",
      "id": "crate_floor",
      "kind": "good",
      "name": "宝箱楼",
      "short": "宝箱"
    },
    {
      "desc": "开局送加速卡 30 秒",
      "hud": "开局加速",
      "id": "rush_start",
      "kind": "good",
      "name": "开局加速",
      "short": "加速"
    }
  ],
  "ARCH_TIME_MUL": {
    "assembly": 1.35,
    "assembly_elite": 2.2,
    "cooling": 1,
    "highrise": 1,
    "hotel3": 1,
    "link2": 1.25,
    "supertall": 1.15
  },
  "BIG_SITE_CELLS": 184000,
  "BIG_SITE_TIME_MUL": 1.33,
  "BOSS_TARGET_CAP": 78000,
  "CLEAR_BONUS": 0.0427,
  "CLEAR_KIND_MUL": {
    "boss": 5,
    "elite": 1.5,
    "fragile": 1.2,
    "gold_rush": 1.5,
    "normal": 1
  },
  "COIN_BUY": 2,
  "COIN_PER_CELL": 0.122,
  "COIN_TOOLS": [
    {
      "baseRate": 50,
      "desc": "初始免费近战，蓄力重锤",
      "id": "sledge",
      "kind": "base",
      "name": "大锤",
      "unlockFloor": 0
    },
    {
      "baseRate": 72,
      "desc": "高频连续钻凿混凝土",
      "id": "drill",
      "kind": "coin",
      "name": "电锤",
      "unlockFloor": 3
    },
    {
      "baseRate": 95,
      "desc": "强力冲击破碎钢筋结构",
      "id": "jackhammer",
      "kind": "coin",
      "name": "风镐",
      "unlockFloor": 8
    },
    {
      "baseRate": 125,
      "desc": "高速火花，专克钢梁铁皮",
      "id": "cutter",
      "kind": "coin",
      "name": "切割机",
      "unlockFloor": 15
    },
    {
      "baseRate": 160,
      "desc": "重型抓斗直破底层承重",
      "id": "excavator",
      "kind": "coin",
      "name": "挖掘机",
      "unlockFloor": 25
    },
    {
      "baseRate": 195,
      "desc": "30米高空直取顶层",
      "id": "longarm",
      "kind": "coin",
      "name": "长臂拆楼机",
      "short": "长臂机",
      "unlockFloor": 40
    },
    {
      "baseRate": 235,
      "desc": "巨型铁球大范围撞墙",
      "id": "ball",
      "kind": "coin",
      "name": "铁球吊车",
      "short": "铁球车",
      "unlockFloor": 60
    }
  ],
  "DAILY_FREE_UP_CAP": 6,
  "EXP_RATE_F10": 9,
  "EXP_RATE_F4": 18,
  "EXP_RATE_GROWTH_CAP": 2.75,
  "EXP_RATE_GROWTH_DIV": 15.5,
  "EXP_RATE_HIGH_SCALE": 1.22,
  "EXP_RATE_LATE_SCALE": 1.11,
  "EXP_RATE_MID_SCALE": 0.78,
  "EXP_RATE_SEG_SCALE": {
    "10": 1.17,
    "4": 1.28,
    "5": 1.1,
    "6": 1.62,
    "7": 1.25,
    "9": 0.87
  },
  "FLOOR_COIN": 1.0088,
  "FRAGILE_RATE_MUL": 3.5,
  "FRAGILE_TARGET_SLOPE": 0.45,
  "FRAGILE_TIME_MAX": 78,
  "FRAGILE_TIME_MIN": 45,
  "FRAGILE_TIME_SLACK": 1.25,
  "FREE_UP_MAX_STOCK": 3,
  "FULL_CLEAR": 0.96,
  "GOLD_RUSH_TIME": 45,
  "HAMMER_STAGE_TUNE": [
    {
      "cdMul": 1,
      "dmgMul": 0.95,
      "radiusMul": 1,
      "shockMul": 0.7
    },
    {
      "cdMul": 1,
      "dmgMul": 0.95,
      "radiusMul": 1,
      "shockMul": 0.85
    },
    {
      "cdMul": 1,
      "dmgMul": 1,
      "radiusMul": 1,
      "shockMul": 1
    }
  ],
  "HARD_GROWTH": 1.0545,
  "INF_CYCLE_MUL": 2.5,
  "LOW_TIME_WARN": 15,
  "M1_MAX_FLOOR": 120,
  "M2_SUPER_IDS": ["ad_pulse","ad_rocket","ad_plasma"],
  "MAX_TOOLBAR_SLOTS": 9,
  "REGION_BUMP": {
    "21": 1.12,
    "41": 1.61,
    "61": 1.12,
    "81": 1.18
  },
  "REGION_RAMP": 3,
  "REVIVE_SECONDS": 30,
  "SAVE_COIN_THRESHOLD": 50,
  "SAVE_FLUSH_SEC": 4,
  "SKILLS": [
    {
      "baseCost": 1310,
      "desc": "每级所有武器伤害 +8%",
      "growth": 1.48,
      "id": "strength",
      "maxLv": 20,
      "name": "臂力"
    },
    {
      "baseCost": 1790,
      "desc": "每级出手冷却 -2.5%",
      "growth": 1.52,
      "id": "speed",
      "maxLv": 10,
      "name": "手速"
    },
    {
      "baseCost": 1970,
      "desc": "每级命中半径 +5%",
      "growth": 1.52,
      "id": "area",
      "maxLv": 10,
      "name": "爆破范围"
    },
    {
      "baseCost": 2060,
      "desc": "每级承重减伤 -6%",
      "growth": 1.52,
      "id": "load",
      "maxLv": 10,
      "name": "承重克星"
    },
    {
      "baseCost": 2430,
      "desc": "每级暴击率 +2%（伤害×2）",
      "growth": 1.48,
      "id": "crit",
      "maxLv": 15,
      "name": "暴击"
    },
    {
      "baseCost": 1500,
      "desc": "每级拆除金币 +10%",
      "growth": 1.48,
      "id": "fortune",
      "maxLv": 20,
      "name": "招财"
    },
    {
      "baseCost": 2250,
      "desc": "每级每层限时 +4 秒",
      "growth": 1.6,
      "id": "overtime",
      "maxLv": 10,
      "name": "加时"
    },
    {
      "baseCost": 2990,
      "desc": "每级移动速度 +6%",
      "growth": 1.8,
      "id": "boots",
      "maxLv": 5,
      "name": "劳保鞋"
    },
    {
      "baseCost": 3760,
      "desc": "箱子 +1 / 好道具概率 +5%",
      "growth": 1.6,
      "id": "luck",
      "maxLv": 10,
      "name": "宝箱运气"
    }
  ],
  "SOFT_TARGET_CAP": 60800,
  "SOFT_TARGET_SLOPE": 0.345,
  "SUPER_WEAPONS": [
    {
      "baseRate": 95,
      "costAnchorFloor": 5,
      "id": "tower_hammer",
      "kind": "ad",
      "name": "破城巨锤",
      "note": "近战冲击波 · 三段保留",
      "unlockFloor": 0
    },
    {
      "baseRate": 130,
      "id": "ad_pulse",
      "kind": "ad",
      "name": "超频脉冲破壁钻",
      "note": "高频蓝电横扫整墙",
      "short": "脉冲钻",
      "unlockFloor": 10
    },
    {
      "baseRate": 165,
      "id": "ad_rocket",
      "kind": "ad",
      "name": "重型爆破火箭筒",
      "note": "32米高爆轰断承重柱",
      "short": "火箭筒",
      "unlockFloor": 20
    },
    {
      "baseRate": 200,
      "id": "chain_hammer",
      "kind": "ad",
      "name": "雷霆链锤",
      "note": "中程甩链引4道电弧",
      "short": "链锤",
      "unlockFloor": 30
    },
    {
      "baseRate": 235,
      "id": "ad_plasma",
      "kind": "ad",
      "name": "超载蓝焰拆楼炮",
      "note": "等离子光束+奇点大招",
      "short": "蓝焰炮",
      "unlockFloor": 40
    },
    {
      "baseRate": 270,
      "id": "cluster_gun",
      "kind": "ad",
      "name": "集束爆破枪",
      "note": "粘性连环引爆集群",
      "short": "集束枪",
      "unlockFloor": 50
    },
    {
      "baseRate": 305,
      "id": "flail",
      "kind": "ad",
      "name": "巨型铁球链枷",
      "note": "双向甩锤横扫楼面",
      "short": "铁链枷",
      "unlockFloor": 60
    },
    {
      "baseRate": 340,
      "id": "black_hole",
      "kind": "ad",
      "name": "黑洞坍缩器",
      "note": "剥蚀吸渣后内爆清场",
      "short": "黑洞器",
      "unlockFloor": 70
    },
    {
      "baseRate": 375,
      "id": "railgun",
      "kind": "ad",
      "name": "电磁轨道炮",
      "note": "贯通楼体加横切冲击波",
      "short": "轨道炮",
      "unlockFloor": 80
    },
    {
      "baseRate": 410,
      "id": "airstrike",
      "kind": "ad",
      "name": "空袭信标",
      "note": "呼叫8枚航弹地毯轰炸",
      "short": "空袭信标",
      "unlockFloor": 90
    },
    {
      "baseRate": 445,
      "id": "quake_piler",
      "kind": "ad",
      "name": "地震打桩机",
      "note": "震波专攻底层承重",
      "short": "打桩机",
      "unlockFloor": 100
    },
    {
      "baseRate": 480,
      "id": "tornado",
      "kind": "ad",
      "name": "龙卷风发生器",
      "note": "直行风柱沿路撕碎楼体",
      "short": "龙卷风",
      "unlockFloor": 110
    },
    {
      "baseRate": 520,
      "id": "nuke",
      "kind": "ad",
      "name": "微型核爆弹",
      "note": "分圈冲击波平推大楼",
      "short": "核爆弹",
      "unlockFloor": 120
    }
  ],
  "TIER_LAG": 10,
  "TIME_BOSS_MUL": 1.32,
  "TIME_FINAL_MAX": 560,
  "TIME_MAX_BOSS": 470,
  "TIME_MAX_NORM": 470,
  "TIME_MIN_EARLY": 160,
  "TIME_MIN_LATE": 35,
  "TIME_SLACK": 1.92,
  "UP_BASE": 2.8,
  "WEAKEN_EXTRA_STEP": 0.06,
  "WEAKEN_MAX_CUT": 0.5,
  "WEAKEN_MAX_STEPS": 3,
  "WEAKEN_PER_STEP": 0.12,
  "WEAKEN_STEP_FAILS": 2,
  "WEAPON_LV_GROWTH": 1.34,
  "WEAPON_LV_MAX": 30,
  "WEAPON_TUNE": {
    "ad_plasma": {
      "cdMul": 4.35,
      "dmgMul": 3.2,
      "radiusMul": 0.76,
      "shockMul": 1,
      "ultCdMul": 16,
      "ultDmgMul": 0.78,
      "ultRadiusMul": 0.76
    },
    "ad_pulse": {
      "cdMul": 2.85,
      "dmgMul": 0.64,
      "radiusMul": 0.76,
      "shockMul": 1
    },
    "ad_rocket": {
      "cdMul": 3.68,
      "dmgMul": 0.56,
      "radiusMul": 0.76,
      "shockMul": 1
    },
    "airstrike": {
      "cdMul": 3.35,
      "dmgMul": 0.62,
      "radiusMul": 0.78,
      "shockMul": 1,
      "ultCdMul": 18.17,
      "ultDmgMul": 0.55,
      "ultRadiusMul": 0.76
    },
    "ball": {
      "cdMul": 1.481,
      "dmgMul": 3.6,
      "radiusMul": 0.78,
      "shockMul": 1
    },
    "black_hole": {
      "cdMul": 3.45,
      "dmgMul": 0.72,
      "radiusMul": 0.8,
      "shockMul": 1,
      "ultCdMul": 12.25,
      "ultDmgMul": 0.65,
      "ultRadiusMul": 0.76
    },
    "chain_hammer": {
      "cdMul": 1.776,
      "dmgMul": 0.9,
      "radiusMul": 0.8,
      "shockMul": 1,
      "ultCdMul": 1,
      "ultDmgMul": 1
    },
    "cluster_gun": {
      "cdMul": 1.05,
      "dmgMul": 0.4,
      "radiusMul": 0.88,
      "shockMul": 1,
      "ultCdMul": 1,
      "ultDmgMul": 1
    },
    "cutter": {
      "cdMul": 0.22,
      "dmgMul": 13,
      "radiusMul": 1.125,
      "shockMul": 1
    },
    "drill": {
      "cdMul": 0.44,
      "dmgMul": 14,
      "radiusMul": 1.06,
      "shockMul": 1
    },
    "excavator": {
      "cdMul": 1.145,
      "dmgMul": 7.2,
      "radiusMul": 0.98,
      "shockMul": 1
    },
    "flail": {
      "cdMul": 1.762,
      "dmgMul": 0.195,
      "radiusMul": 0.92,
      "shockMul": 1,
      "ultCdMul": 1,
      "ultDmgMul": 1
    },
    "jackhammer": {
      "cdMul": 0.38,
      "dmgMul": 15,
      "radiusMul": 0.775,
      "shockMul": 1
    },
    "longarm": {
      "cdMul": 0.902,
      "dmgMul": 6.9,
      "radiusMul": 1.12,
      "shockMul": 1
    },
    "nuke": {
      "cdMul": 3,
      "dmgMul": 0.135,
      "radiusMul": 0.78,
      "shockMul": 1,
      "ultCdMul": 32,
      "ultDmgMul": 0.5,
      "ultRadiusMul": 1
    },
    "quake_piler": {
      "cdMul": 0.378,
      "dmgMul": 0.146,
      "radiusMul": 1,
      "shockMul": 1,
      "ultCdMul": 1,
      "ultDmgMul": 1
    },
    "railgun": {
      "cdMul": 4.1,
      "dmgMul": 0.3,
      "radiusMul": 0.76,
      "shockMul": 1,
      "ultCdMul": 1,
      "ultDmgMul": 1
    },
    "sledge": {
      "cdMul": 1.135,
      "dmgMul": 2.8,
      "radiusMul": 1.04,
      "shockMul": 1
    },
    "tornado": {
      "cdMul": 3.54,
      "dmgMul": 0.55,
      "radiusMul": 0.78,
      "shockMul": 1,
      "ultCdMul": 24,
      "ultDmgMul": 0.65,
      "ultRadiusMul": 1
    },
    "tower_hammer": {
      "cdMul": 1,
      "dmgMul": 0.36,
      "radiusMul": 0.76,
      "shockMul": 0.92
    }
  }
}
