// 由 tools/export-tower.lua 从原版 Maker 工程导出，勿手改（原版改了以后 node tools/export-tower.mjs 重新导出）
// ≈ Game/TowerWeapons.lua 的 LIST / EVO_DESCS（只导原表）+ Game/AdService.lua 的 TOWER_PLACEMENTS
/* eslint-disable */
export const TOWER_WEAPONS: any = {
  "EVO_DESCS": {
    "ad_plasma": ["Lv10 等离子光束加粗横扫","Lv20 奇点炮冷却缩短 30%","Lv30 奇点炮分裂 3 发齐射"],
    "ad_pulse": ["Lv10 双束脉冲同时破壁","Lv20 穿透表面并击穿后 1 格","Lv30 击碎墙体连锁电弧跳跃"],
    "ad_rocket": ["Lv10 双发火箭齐射","Lv20 命中裂出 3 枚子母爆弹","Lv30 三连发高爆齐射"],
    "tower_hammer": ["Lv10 冲击波范围 +50%","Lv20 每 2 锤触发一次冲击波","Lv30 落地留 3 秒震裂区持续伤害"]
  },
  "LIST": [
    {
      "charge": 0.85,
      "chargeDamageMul": 1.8,
      "chargeRadiusMul": 1.5,
      "cooldown": 0,
      "damage": 6,
      "desc": "连砸无冷却 · 每3锤冲击波 · 蓄满必出冲击波",
      "grade": 4,
      "hitstop": 0.05,
      "id": "tower_hammer",
      "key": "H",
      "loadCap": true,
      "name": "破城巨锤",
      "power": 5,
      "price": 0,
      "radius": 1.25,
      "range": 3.1,
      "recover": 0.25,
      "shake": 0.42,
      "shockBaseR": 2,
      "strike": 0.09,
      "tower": true,
      "windup": 0.11
    }
  ],
  "TOWER_PLACEMENTS": {
    "tower_double": {
      "dailyCap": 999,
      "id": "tower_double",
      "name": "Boss奖励翻倍",
      "perContract": 1,
      "tower": true
    },
    "tower_free_up": {
      "dailyCap": 6,
      "id": "tower_free_up",
      "name": "爬塔免费升级",
      "perContract": 1,
      "tower": true
    },
    "tower_overdrive": {
      "dailyCap": 999,
      "id": "tower_overdrive",
      "name": "爬塔战前助推",
      "perContract": 1,
      "tower": true
    },
    "tower_reroll": {
      "dailyCap": 999,
      "id": "tower_reroll",
      "name": "增益卡换一批",
      "perContract": 1,
      "tower": true
    },
    "tower_revive": {
      "addSeconds": 30,
      "dailyCap": 999,
      "id": "tower_revive",
      "name": "爬塔续时",
      "perContract": 1,
      "tower": true
    },
    "tower_starter": {
      "dailyCap": 999,
      "id": "tower_starter",
      "name": "破城巨锤",
      "tower": true
    },
    "tower_weapon": {
      "dailyCap": 999,
      "id": "tower_weapon",
      "name": "超级武器解锁",
      "tower": true
    }
  }
}
