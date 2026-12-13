// 由 tools/export-tower.lua 从原版 Maker 工程导出，勿手改（原版改了以后 node tools/export-tower.mjs 重新导出）
// ≈ Game/TowerArsenal.lua 的 MODULES + Game/Arsenal/<id>.lua 的数据字段（按 MODULES 顺序；viewSpec = BuildView 用的 VIEW_SPEC）
/* eslint-disable */
export const TOWER_ARSENAL: any = {
  "MODULES": ["Game.Arsenal.chain_hammer","Game.Arsenal.cluster_gun","Game.Arsenal.flail","Game.Arsenal.railgun","Game.Arsenal.quake_piler","Game.Arsenal.black_hole","Game.Arsenal.airstrike","Game.Arsenal.tornado","Game.Arsenal.nuke"],
  "weapons": [
    {
      "baseRate": 200,
      "colors": {
        "glow": [0.04,0.84,1],
        "main": [0.09,0.23,0.58]
      },
      "hasSkillCooldownFn": false,
      "hasSkillFn": false,
      "icon": "Textures/Pad/tool_chain_hammer.png",
      "id": "chain_hammer",
      "levels": {
        "10": "电弧跳跃次数增至 6 次",
        "20": "每 5 击召唤 3 米落雷",
        "30": "电弧跳跃伤害无衰减"
      },
      "module": "Game.Arsenal.chain_hammer",
      "name": "雷霆链锤",
      "note": "中程甩链引4道电弧",
      "poses": {
        "idle": [1.11,-0.34,0.91,-5,-10,4],
        "strike": [0.28,-0.32,0.88,18,-6,-6],
        "windup": [0.68,-0.2,0.66,-28,-18,10]
      },
      "shortName": "链锤",
      "tool": {
        "cooldown": 0.45,
        "damage": 10,
        "desc": "10米甩链砸墙，引爆6米内4道电弧",
        "hitstop": 0.035,
        "loadCap": true,
        "power": 6,
        "radius": 1,
        "range": 10,
        "recover": 0.16,
        "shake": 0.28,
        "strike": 0.08,
        "windup": 0.06
      },
      "unlockFloor": 30,
      "verb": "甩链",
      "viewFit": {
        "base": 0.28,
        "maxZ": 0.96
      },
      "viewSpec": {
        "glowMult": 1.35,
        "glowRgb": [0.04,0.84,1],
        "glowSlot": "glow_cyan",
        "grips": [
          {
            "pos": {
              "x": 0,
              "y": -0.02,
              "z": 0
            },
            "rot": {
              "euler": [12,0,0]
            },
            "scale": 0.96
          }
        ],
        "id": "chain_hammer",
        "mainMetal": 0.55,
        "mainRgb": [0.09,0.23,0.58],
        "mainRough": 0.28,
        "mainSlot": "navy_blue"
      }
    },
    {
      "baseRate": 270,
      "colors": {
        "glow": [1,0.22,0.01],
        "main": [0.2,0.34,0.14]
      },
      "hasSkillCooldownFn": false,
      "hasSkillFn": false,
      "icon": "Textures/Pad/tool_cluster_gun.png",
      "id": "cluster_gun",
      "levels": {
        "10": "弹匣容量增至 10 发",
        "20": "起爆延时缩至 0.5 秒",
        "30": "连环引爆传递范围 ×1.5"
      },
      "module": "Game.Arsenal.cluster_gun",
      "name": "集束爆破枪",
      "note": "粘性连环引爆集群",
      "poses": {
        "idle": [1.29,-0.32,1.17,-3,-2,2],
        "strike": [0.96,-0.26,0.78,-12,-8,3],
        "windup": [0.94,-0.31,0.92,-5,-10,2]
      },
      "shortName": "集束枪",
      "tool": {
        "cooldown": 0.35,
        "damage": 18,
        "desc": "粘性弹贴墙1秒起爆，连环引爆邻弹",
        "hitstop": 0.025,
        "loadCap": true,
        "magSize": 6,
        "power": 6,
        "radius": 1.6,
        "range": 28,
        "recover": 0.12,
        "shake": 0.22,
        "strike": 0.06,
        "windup": 0.03
      },
      "unlockFloor": 50,
      "verb": "连射",
      "viewFit": {
        "base": 0.27,
        "maxZ": 1.05
      },
      "viewSpec": {
        "glowMult": 1.28,
        "glowRgb": [1,0.2,0.01],
        "glowSlot": "glow_orange",
        "grips": [
          {
            "pos": {
              "x": 0,
              "y": -0.02,
              "z": 0
            },
            "rot": {
              "euler": [12,0,0]
            },
            "scale": 0.92
          },
          {
            "pos": {
              "x": 0,
              "y": -0.055,
              "z": 0.41
            },
            "rot": {
              "euler": [0,180,0]
            },
            "scale": 0.88
          }
        ],
        "id": "cluster_gun",
        "mainMetal": 0.25,
        "mainRgb": [0.2,0.34,0.14],
        "mainRough": 0.4,
        "mainSlot": "army_green"
      }
    },
    {
      "baseRate": 305,
      "colors": {
        "glow": [1,0.1,0.08],
        "main": [0.12,0.13,0.15]
      },
      "hasSkillCooldownFn": false,
      "hasSkillFn": false,
      "icon": "Textures/Pad/tool_flail.png",
      "id": "flail",
      "levels": {
        "10": "铁球横扫半径增至 3 米",
        "20": "双铁球同步横扫",
        "30": "收回甩击附带震荡冲击波"
      },
      "module": "Game.Arsenal.flail",
      "name": "巨型铁球链枷",
      "note": "双向甩锤横扫楼面",
      "poses": {
        "hold": [-0.12,-0.28,0.98,10,38,-20],
        "idle": [1.24,-0.32,0.89,-4,-3,4],
        "returnPose": [0.96,-0.24,0.88,-14,-52,14],
        "strike": [-0.1,-0.26,0.96,12,34,-18],
        "windup": [0.88,-0.18,0.72,-22,-62,18]
      },
      "shortName": "铁链枷",
      "tool": {
        "cooldown": 1.6,
        "damage": 40,
        "desc": "按住甩铁球横扫，松开收回再扫",
        "hitstop": 0.045,
        "hold": true,
        "loadCap": true,
        "power": 6,
        "radius": 2.5,
        "range": 6.5,
        "recover": 0.36,
        "returnDur": 0.28,
        "shake": 0.36,
        "strike": 0.28,
        "windup": 0.18
      },
      "unlockFloor": 60,
      "verb": "甩锤",
      "viewFit": {
        "base": 0.25,
        "maxZ": 1.32
      },
      "viewSpec": {
        "glowMult": 1.35,
        "glowRgb": [1,0.08,0.06],
        "glowSlot": "glow_red",
        "grips": [
          {
            "pos": {
              "x": 0,
              "y": -0.02,
              "z": 0
            },
            "scale": 0.96
          },
          {
            "pos": {
              "x": 0,
              "y": 0.01,
              "z": 0.21
            },
            "rot": {
              "euler": [0,180,0]
            },
            "scale": 0.92
          }
        ],
        "id": "flail",
        "mainMetal": 0.88,
        "mainRgb": [0.1,0.11,0.13],
        "mainRough": 0.34,
        "mainSlot": "iron_black"
      }
    },
    {
      "baseRate": 375,
      "colors": {
        "glow": [0.04,0.42,1],
        "main": [0.88,0.91,0.95]
      },
      "hasSkillCooldownFn": false,
      "hasSkillFn": false,
      "icon": "Textures/Pad/tool_railgun.png",
      "id": "railgun",
      "levels": {
        "10": "贯通隧道加宽至 2 米",
        "20": "蓄力时间缩短至 0.8 秒",
        "30": "贯通末端触发二次爆裂"
      },
      "module": "Game.Arsenal.railgun",
      "name": "电磁轨道炮",
      "note": "贯通楼体加横切冲击波",
      "poses": {
        "idle": [1.32,-0.32,1.16,-2,7,2],
        "strike": [0.98,-0.24,0.76,-12,-5,3],
        "windup": [0.94,-0.3,0.92,-3,-6,2]
      },
      "shortName": "轨道炮",
      "tool": {
        "charge": 1.2,
        "cooldown": 0.95,
        "damage": 120,
        "desc": "蓄力贯穿直线隧道，每4米横切波",
        "hitstop": 0.055,
        "loadCap": true,
        "power": 6,
        "radius": 0.75,
        "range": 60,
        "recover": 0.34,
        "shake": 0.46,
        "sliceWidth": 3.2,
        "strike": 0.14,
        "windup": 0.14
      },
      "unlockFloor": 80,
      "verb": "蓄炮",
      "viewFit": {
        "base": 0.25,
        "maxZ": 1.35
      },
      "viewSpec": {
        "glowMult": 1.35,
        "glowRgb": [0.04,0.42,1],
        "glowSlot": "glow_blue",
        "grips": [
          {
            "pos": {
              "x": 0,
              "y": -0.02,
              "z": 0
            },
            "rot": {
              "euler": [12,0,0]
            },
            "scale": 0.9
          },
          {
            "pos": {
              "x": 0,
              "y": -0.028,
              "z": 0.27
            },
            "rot": {
              "euler": [0,180,0]
            },
            "scale": 0.86
          }
        ],
        "id": "railgun",
        "mainMetal": 0.18,
        "mainRgb": [0.88,0.91,0.95],
        "mainRough": 0.2,
        "mainSlot": "ceramic_white"
      }
    },
    {
      "baseRate": 445,
      "colors": {
        "glow": [1,0.3,0.02],
        "main": [0.95,0.66,0.07]
      },
      "hasSkillCooldownFn": false,
      "hasSkillFn": false,
      "icon": "Textures/Pad/tool_quake_piler.png",
      "id": "quake_piler",
      "levels": {
        "10": "地震波影响半径增至 14 米",
        "20": "打桩冷却缩短至 2.5 秒",
        "30": "落地后触发 2 次余震"
      },
      "module": "Game.Arsenal.quake_piler",
      "name": "地震打桩机",
      "note": "震波专攻底层承重",
      "poses": {
        "idle": [1.01,-0.11,0.71,4,-10,-36],
        "strike": [0.68,-0.38,0.92,24,-14,8],
        "windup": [0.84,-0.1,0.88,-14,-14,8]
      },
      "shortName": "打桩机",
      "tool": {
        "cooldown": 4,
        "damage": 50,
        "desc": "砸地震波专攻10米底层承重格×3",
        "hitstop": 0.05,
        "loadCap": true,
        "power": 6,
        "radius": 10,
        "range": 6,
        "recover": 0.36,
        "shake": 0.48,
        "strike": 0.12,
        "windup": 0.14
      },
      "unlockFloor": 100,
      "verb": "砸地",
      "viewFit": {
        "base": 0.26,
        "maxZ": 1.12
      },
      "viewSpec": {
        "glowMult": 1.35,
        "glowRgb": [1,0.3,0.02],
        "glowSlot": "glow_earth",
        "grips": [
          {
            "pos": {
              "x": 0,
              "y": 0,
              "z": 0
            },
            "scale": 0.96
          },
          {
            "pos": {
              "x": 0,
              "y": 0.24,
              "z": 0.15
            },
            "rot": {
              "euler": [0,90,0]
            },
            "scale": 0.9
          }
        ],
        "id": "quake_piler",
        "mainMetal": 0.35,
        "mainRgb": [0.95,0.66,0.07],
        "mainRough": 0.3,
        "mainSlot": "eng_yellow"
      }
    },
    {
      "baseRate": 340,
      "colors": {
        "glow": [0.94,0.14,0.8],
        "main": [0.14,0.08,0.22]
      },
      "hasSkillCooldownFn": true,
      "hasSkillFn": true,
      "icon": "Textures/Pad/tool_black_hole.png",
      "id": "black_hole",
      "levels": {
        "10": {
          "attractRadius": 8,
          "desc": "Lv10 黑洞吸附与剥蚀范围扩至 8 米"
        },
        "20": {
          "desc": "Lv20 大招冷却缩短至 4 秒",
          "skillCd": 4
        },
        "30": {
          "desc": "Lv30 场上最多同时存在 2 个黑洞",
          "maxActive": 2
        }
      },
      "module": "Game.Arsenal.black_hole",
      "name": "黑洞坍缩器",
      "note": "剥蚀吸渣后内爆清场",
      "poses": {
        "idle": [0.94,-0.34,0.9,-4,-18,4],
        "strike": [0.98,-0.29,0.74,-13,-15,5],
        "windup": [0.96,-0.32,0.85,-7,-19,4]
      },
      "shortName": "黑洞器",
      "skill": {
        "cd": 6,
        "icon": "tool_black_hole",
        "label": "黑洞",
        "name": "黑洞"
      },
      "tool": {
        "cooldown": 0.6,
        "damage": 28,
        "desc": "中程引力脉冲 · 大招投黑洞分帧剥蚀并第3秒内爆",
        "duration": 3,
        "grade": 4,
        "hitstop": 0.035,
        "id": "black_hole",
        "implodeDamage": 180,
        "implodeRadius": 4.5,
        "key": "7",
        "loadCap": true,
        "mode": "swing",
        "name": "黑洞坍缩器",
        "power": 6,
        "price": 0,
        "radius": 1.8,
        "range": 24,
        "recover": 0.18,
        "shake": 0.26,
        "skill": {
          "cd": 6,
          "icon": "tool_black_hole",
          "label": "黑洞",
          "name": "黑洞"
        },
        "strike": 0.07,
        "tower": true,
        "ultDamage": 60,
        "ultRadius": 5.5,
        "windup": 0.05
      },
      "tuneId": "black_hole",
      "unlockFloor": 70,
      "verb": "脉冲",
      "viewFit": {
        "base": 0.22,
        "maxZ": 1.55
      }
    },
    {
      "barLabel": "空袭标",
      "baseRate": 410,
      "colors": {
        "glow": [0.98,0.14,0.1],
        "main": [0.8,0.62,0.28]
      },
      "hasSkillCooldownFn": true,
      "hasSkillFn": true,
      "icon": "Textures/Pad/tool_airstrike.png",
      "id": "airstrike",
      "levels": {
        "10": {
          "bombCount": 12,
          "desc": "Lv10 每次空袭航弹增至 12 枚"
        },
        "20": {
          "desc": "Lv20 空袭冷却缩短至 6 秒",
          "skillCd": 6
        },
        "30": {
          "desc": "Lv30 轰炸收尾追加 1 枚超重型巨弹",
          "hasMegaBomb": true
        }
      },
      "module": "Game.Arsenal.airstrike",
      "name": "空袭信标",
      "note": "呼叫8枚航弹地毯轰炸",
      "poses": {
        "idle": [0.71,-0.35,0.65,-4,-24,4],
        "strike": [0.75,-0.31,0.55,-10,-21,4],
        "windup": [0.73,-0.33,0.61,-6,-24,4]
      },
      "shortName": "空袭信标",
      "skill": {
        "cd": 9,
        "icon": "tool_airstrike",
        "label": "空袭",
        "name": "空袭"
      },
      "tool": {
        "beaconDelay": 3,
        "bombCount": 8,
        "cooldown": 0.45,
        "damage": 35,
        "desc": "高能激光点射 · 大招扔信标3秒后航弹地毯轰炸",
        "grade": 4,
        "hitstop": 0.03,
        "id": "airstrike",
        "key": "9",
        "loadCap": true,
        "mode": "swing",
        "name": "空袭信标",
        "power": 6,
        "price": 0,
        "radius": 1.5,
        "range": 48,
        "recover": 0.16,
        "shake": 0.2,
        "skill": {
          "cd": 9,
          "icon": "tool_airstrike",
          "label": "空袭",
          "name": "空袭"
        },
        "strike": 0.06,
        "tower": true,
        "ultDamage": 70,
        "ultRadius": 2.8,
        "windup": 0.04
      },
      "tuneId": "airstrike",
      "unlockFloor": 90,
      "verb": "点射",
      "viewFit": {
        "base": 0.22,
        "maxZ": 1.55
      }
    },
    {
      "baseRate": 480,
      "colors": {
        "glow": [0.14,0.94,0.68],
        "main": [0.76,0.8,0.85]
      },
      "hasSkillCooldownFn": true,
      "hasSkillFn": true,
      "icon": "Textures/Pad/tool_tornado.png",
      "id": "tornado",
      "levels": {
        "10": {
          "desc": "Lv10 龙卷风持续时间延长至 12 秒",
          "duration": 12
        },
        "20": {
          "desc": "Lv20 场上最多同时存在 2 个龙卷风",
          "maxActive": 2
        },
        "30": {
          "desc": "Lv30 龙卷风结束时在终点强力爆开",
          "endBurst": true
        }
      },
      "module": "Game.Arsenal.tornado",
      "name": "龙卷风发生器",
      "note": "直行风柱沿路撕碎楼体",
      "poses": {
        "idle": [0.94,-0.34,0.9,-4,-18,4],
        "strike": [0.98,-0.29,0.76,-11,-15,5],
        "windup": [0.96,-0.32,0.85,-6,-19,4]
      },
      "shortName": "龙卷风",
      "skill": {
        "cd": 12,
        "icon": "tool_tornado",
        "label": "龙卷风",
        "name": "龙卷风"
      },
      "tool": {
        "batchInterval": 0.25,
        "cooldown": 0.4,
        "damage": 32,
        "desc": "风刃切墙连发 · 大招龙卷风直行每0.25s批处理拆墙吸渣",
        "endBurstDamage": 140,
        "grade": 4,
        "hitstop": 0.03,
        "id": "tornado",
        "key": "B",
        "loadCap": true,
        "mode": "swing",
        "moveSpeed": 3.8,
        "name": "龙卷风发生器",
        "power": 6,
        "price": 0,
        "radius": 1.6,
        "range": 28,
        "recover": 0.15,
        "shake": 0.22,
        "skill": {
          "cd": 12,
          "icon": "tool_tornado",
          "label": "龙卷风",
          "name": "龙卷风"
        },
        "strike": 0.06,
        "tower": true,
        "ultDamage": 45,
        "ultDuration": 8,
        "ultRadius": 2.2,
        "windup": 0.04
      },
      "tuneId": "tornado",
      "unlockFloor": 110,
      "verb": "风刃",
      "viewFit": {
        "base": 0.22,
        "maxZ": 1.55
      }
    },
    {
      "baseRate": 520,
      "colors": {
        "glow": [0.98,0.84,0.08],
        "main": [0.3,0.38,0.18]
      },
      "hasSkillCooldownFn": true,
      "hasSkillFn": true,
      "icon": "Textures/Pad/tool_nuke.png",
      "id": "nuke",
      "levels": {
        "10": {
          "desc": "Lv10 微型核弹冷却缩短至 22 秒",
          "skillCd": 22
        },
        "20": {
          "desc": "Lv20 核爆毁伤半径扩大至 16 米",
          "ultRadius": 16
        },
        "30": {
          "desc": "Lv30 核爆后追加更广范围二次冲击波",
          "hasSecondWave": true
        }
      },
      "module": "Game.Arsenal.nuke",
      "name": "微型核爆弹",
      "note": "分圈冲击波平推大楼",
      "poses": {
        "idle": [0.78,-0.28,0.75,-4,-20,4],
        "strike": [0.82,-0.24,0.62,-14,-17,5],
        "windup": [0.8,-0.26,0.7,-7,-21,4]
      },
      "shortName": "核爆弹",
      "skill": {
        "cd": 30,
        "icon": "tool_nuke",
        "label": "核爆",
        "name": "核爆"
      },
      "tool": {
        "bossMaxRatio": 0.6,
        "cooldown": 1.2,
        "damage": 65,
        "desc": "微核手雷连掷 · 大招微型核弹分5圈结算平推大楼",
        "frameSoftCap": 1850,
        "grade": 4,
        "hitstop": 0.04,
        "id": "nuke",
        "key": "N",
        "loadCap": true,
        "maxCellsPerFrame": 3000,
        "mode": "swing",
        "name": "微型核爆弹",
        "power": 6,
        "price": 0,
        "radius": 2.4,
        "range": 28,
        "recover": 0.3,
        "ringCount": 5,
        "settleWindow": 0.4,
        "shake": 0.45,
        "skill": {
          "cd": 30,
          "icon": "tool_nuke",
          "label": "核爆",
          "name": "核爆"
        },
        "strike": 0.12,
        "tower": true,
        "ultDamage": 2000,
        "ultRadius": 12,
        "windup": 0.08
      },
      "tuneId": "nuke",
      "unlockFloor": 120,
      "verb": "投雷",
      "viewFit": {
        "base": 0.22,
        "maxZ": 1.55
      }
    }
  ]
}
