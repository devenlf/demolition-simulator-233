// 由 tools/export-tower.lua 从原版 Maker 工程导出，勿手改（原版改了以后 node tools/export-tower.mjs 重新导出）
// ≈ Game/TowerBuffs.lua 的 MAX_SLOTS / POOL
/* eslint-disable */
export const TOWER_BUFFS: any = {
  "MAX_SLOTS": 4,
  "POOL": [
    {
      "desc": "攻击与爆破范围 +20%",
      "id": "blast_radius",
      "name": "爆破专精",
      "short": "范围+20%"
    },
    {
      "desc": "对墙伤害 +25%",
      "id": "wall_dmg",
      "name": "破甲重击",
      "short": "伤害+25%"
    },
    {
      "desc": "承重减伤额外 -20%",
      "id": "load_buster",
      "name": "承重克星",
      "short": "减承重20%"
    },
    {
      "desc": "本段金币 +30%",
      "id": "coin_bonus",
      "name": "赏金工头",
      "short": "金币+30%"
    },
    {
      "desc": "出手与大招冷却 -20%",
      "id": "fast_cd",
      "name": "极速装填",
      "short": "冷却-20%"
    },
    {
      "desc": "每层限时 +15 秒",
      "id": "extra_time",
      "name": "时间充裕",
      "short": "限时+15s"
    },
    {
      "desc": "暴击 +15% · 倍率 +0.5",
      "id": "crit_surge",
      "name": "暴击狂潮",
      "short": "暴击强化"
    },
    {
      "desc": "命中追加 1.5m 震击",
      "id": "aftershock",
      "name": "震荡余波",
      "short": "1.5m余波"
    }
  ]
}
