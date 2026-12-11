// 由 tools/export-lua.lua 从原版 Maker 工程导出，勿手改（改原版后重新导出）
/* eslint-disable */
export const LEVELS: any = {
  "list": [
    {
      "bonus2": 13200,
      "bonus3": 19600,
      "bounds": [-30,-11,102,52],
      "cells": 79183,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "城东旧改指挥部",
      "crushers": [
        [3,-1.5]
      ],
      "desc": "两栋四层板楼中间架着两层高的连廊。连廊靠两边楼撑着：先剪断连廊，再分别拆楼。",
      "id": "link2",
      "lanes": {},
      "map": "lot",
      "name": "连廊双拼楼",
      "needs": {},
      "no": 21,
      "notes": "城市包板楼 ×2 + 通用连廊。",
      "pay": 53000,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 8,
          "y": 14
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 44,
          "y": 14
        },
        {
          "cells": 7535,
          "d": 3,
          "f": 2,
          "gen": "link",
          "grid": 0.25,
          "label": "连廊 2–3F",
          "main": true,
          "w": 17.5,
          "x": 26.5,
          "y": 17.5,
          "z0": 1
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 10.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 47.5,
          "y": 1.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 29.5,
          "y": 32.5
        }
      ],
      "region": [0,0,72,46],
      "special": "bridge",
      "start": [36,-6.5],
      "target": 0.85,
      "time": 900,
      "timeStar": 0.2,
      "tools": "大锤、液压剪",
      "unlock": 42,
      "zones": {}
    },
    {
      "bonus2": 14000,
      "bonus3": 20700,
      "bounds": [-30,-11,94,52],
      "cells": 54588,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "老街改造办",
      "crushers": [
        [3,-1.5]
      ],
      "desc": "L 形四层住宅楼带一排底商。转角那一跨两边都压着，最硬。",
      "id": "lshape",
      "lanes": {},
      "map": "lot",
      "name": "L 形商住楼",
      "needs": {},
      "no": 22,
      "pay": 56000,
      "pieces": [
        {
          "cells": 5486,
          "label": "底商",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 36,
          "y": 10
        },
        {
          "cells": 41345,
          "label": "L 形楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_02",
          "x": 10,
          "y": 12
        },
        {
          "cells": 1847,
          "label": "报刊亭",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 17.5,
          "y": 1.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 1.5,
          "y": 6.5
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 1.5,
          "y": 21.5
        },
        {
          "cells": 2368,
          "d": 4,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 14,
          "x": 41.5,
          "y": 40.5
        }
      ],
      "region": [0,0,64,46],
      "start": [32,-6.5],
      "target": 0.85,
      "time": 810,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 45,
      "zones": {}
    },
    {
      "bonus2": 14900,
      "bonus3": 22000,
      "bounds": [-30,-11,102,66],
      "cells": 100046,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "教育局",
      "crushers": [
        [3,-1.5]
      ],
      "desc": "一栋长教学楼加两翼板楼，三面围着操场。",
      "id": "ushape",
      "lanes": {},
      "map": "lot",
      "name": "U 形教学楼",
      "needs": {},
      "no": 23,
      "pay": 59500,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 14,
          "y": 10
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 33,
          "y": 10
        },
        {
          "cells": 25879,
          "label": "教学楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 14,
          "y": 34
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 26.5,
          "y": 1.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 49.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 1.5,
          "y": 29.5
        },
        {
          "cells": 672,
          "d": 1,
          "gen": "canopy",
          "grid": 0.25,
          "h": 2.5,
          "label": "宣传栏",
          "main": false,
          "w": 10,
          "x": 1.5,
          "y": 46.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 66.5,
          "y": 46.5
        }
      ],
      "region": [0,0,72,60],
      "start": [36,-6.5],
      "target": 0.85,
      "time": 990,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 48,
      "zones": {}
    },
    {
      "bonus2": 15800,
      "bonus3": 23300,
      "bounds": [-30,-11,100,68],
      "cells": 141899,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "机关事务局",
      "crushers": [
        [3,-1.5]
      ],
      "desc": "四栋板楼风车形围成一个天井，天井里一棵古树要保留。往外推倒，别往天井里倒。",
      "id": "ring",
      "lanes": {},
      "map": "lot",
      "name": "四合院办公楼",
      "needs": {},
      "no": 24,
      "notes": "精准：天井古树零损伤。",
      "pay": 63000,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 14,
          "y": 10
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 32.5,
          "y": 10
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 14,
          "y": 21
        },
        {
          "cells": 0,
          "cx": 29,
          "cy": 25,
          "gen": "tree",
          "grid": 0.25,
          "keep": true,
          "label": "古树",
          "main": true,
          "r": 2.8
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 25,
          "y": 28.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 2.5,
          "y": 1.5
        },
        {
          "cells": 2368,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 4,
          "x": 17.5,
          "y": 46.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 2.5,
          "y": 54.5
        },
        {
          "cells": 3457,
          "label": "车库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 54.5,
          "y": 54.5
        }
      ],
      "region": [0,0,70,62],
      "special": "precision",
      "start": [35,-6.5],
      "target": 0.85,
      "time": 1140,
      "timeStar": 0.2,
      "tools": "风镐、长臂拆楼机",
      "unlock": 50,
      "zones": {}
    },
    {
      "bonus2": 16800,
      "bonus3": 24800,
      "bounds": [-30,-11,106,64],
      "cells": 83094,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "城西旧改指挥部",
      "crushers": [
        [3,-1.5]
      ],
      "desc": "两栋 12 层公寓（定制），8–10 层之间架着空中连廊。先拆连廊，再从顶上往下啃。",
      "id": "twin",
      "lanes": {},
      "map": "lot",
      "name": "双塔公寓",
      "needs": {},
      "no": 25,
      "notes": "新工具：长臂拆楼机（够到 30 米高）。",
      "pay": 67000,
      "pieces": [
        {
          "cells": 31078,
          "d": 18,
          "f": 12,
          "gen": "tower",
          "grid": 0.5,
          "label": "",
          "main": true,
          "w": 18,
          "x": 10,
          "y": 14
        },
        {
          "cells": 31078,
          "d": 18,
          "f": 12,
          "gen": "tower",
          "grid": 0.5,
          "label": "",
          "main": true,
          "w": 18,
          "x": 40,
          "y": 14
        },
        {
          "cells": 11341,
          "d": 6,
          "f": 3,
          "gen": "link",
          "grid": 0.25,
          "label": "空中连廊",
          "main": true,
          "w": 12,
          "x": 28,
          "y": 20,
          "z0": 7
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 3.5,
          "y": 1.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 28.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 53.5,
          "y": 1.5
        },
        {
          "cells": 2368,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 4,
          "x": 70.5,
          "y": 9.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 25.5,
          "y": 44.5
        }
      ],
      "region": [0,0,76,58],
      "special": "bridge",
      "start": [38,-6.5],
      "target": 0.85,
      "time": 930,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、液压剪",
      "unlock": 52,
      "zones": {}
    },
    {
      "bonus2": 17800,
      "bonus3": 26300,
      "bounds": [-30,-11,106,66],
      "cells": 82270,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "新区城投",
      "crushers": [
        [3,-1.5]
      ],
      "desc": "三层商场裙楼上站着一栋 16 层塔楼（定制）。先拆塔楼，裙楼中间才砸得动。",
      "id": "podium",
      "lanes": {},
      "map": "lot",
      "name": "裙楼塔楼",
      "needs": {},
      "no": 26,
      "pay": 71000,
      "pieces": [
        {
          "cells": 32139,
          "d": 30,
          "f": 3,
          "gen": "podium",
          "grid": 0.5,
          "label": "裙楼 3F",
          "main": true,
          "ref": "podium0",
          "w": 48,
          "x": 10,
          "y": 8
        },
        {
          "cells": 39741,
          "d": 20,
          "f": 13,
          "gen": "tower",
          "grid": 0.5,
          "label": "16F 塔楼",
          "main": true,
          "on": "podium0",
          "w": 20,
          "x": 26,
          "y": 14,
          "z0": 3
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 1.5,
          "y": 4.5
        },
        {
          "cells": 1408,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车库出入口",
          "main": false,
          "w": 4,
          "x": 1.5,
          "y": 35.5
        },
        {
          "cells": 5440,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 18,
          "x": 56.5,
          "y": 43.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 1.5,
          "y": 52.5
        }
      ],
      "region": [0,0,76,60],
      "start": [38,-6.5],
      "target": 0.85,
      "time": 930,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、挖掘机",
      "unlock": 55,
      "zones": {}
    },
    {
      "bonus2": 18800,
      "bonus3": 27800,
      "bounds": [-30,-11,126,52],
      "cells": 141601,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "纺织厂家属院",
      "crushers": [
        [3,-1.5],
        [93,-1.5]
      ],
      "desc": "四个单元连成一排、74 米长的板楼（城市包板楼 ×4 拼合）。一个单元一个单元来，粉碎机跟着走。",
      "id": "slab",
      "lanes": {},
      "map": "lot",
      "name": "长板楼",
      "needs": {},
      "no": 27,
      "pay": 75000,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 6,
          "y": 16
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 24.5,
          "y": 16
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 43,
          "y": 16
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 61.5,
          "y": 16
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 28.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 57.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 82.5,
          "y": 1.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 1.5,
          "y": 3.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 6.5,
          "y": 32.5
        }
      ],
      "region": [0,0,96,46],
      "start": [48,-6.5],
      "target": 0.85,
      "time": 1140,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 58,
      "zones": {}
    },
    {
      "bonus2": 19900,
      "bonus3": 29400,
      "bounds": [-30,-11,116,92],
      "cells": 60424,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "市重点项目办",
      "crushers": [
        [3,-1.5],
        [83,-1.5]
      ],
      "desc": "五边形围合的五层大楼（定制），中间是内院。五条边分五段，按顺序一段一段起爆。",
      "id": "penta",
      "lanes": {},
      "map": "lot",
      "name": "五边形大楼",
      "needs": {},
      "no": 28,
      "notes": "新机制：分段起爆。",
      "pay": 79500,
      "pieces": [
        {
          "cells": 51919,
          "f": 5,
          "form": "ring",
          "gen": "shaped",
          "grid": 0.5,
          "holes": [
            [
              [43,61],
              [27.78,49.94],
              [33.6,32.06],
              [52.4,32.06],
              [58.22,49.94]
            ]
          ],
          "label": "",
          "main": true,
          "polys": [
            [
              [43,73],
              [16.37,53.65],
              [26.54,22.35],
              [59.46,22.35],
              [69.63,53.65]
            ]
          ]
        },
        {
          "cells": 2368,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 4,
          "x": 39.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 1.5,
          "y": 3.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 1.5,
          "y": 22.5
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 1.5,
          "y": 38.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 78.5,
          "y": 64.5
        }
      ],
      "region": [0,0,86,86],
      "special": "sequence",
      "start": [43,-6.5],
      "target": 0.85,
      "time": 840,
      "timeStar": 0.2,
      "tools": "炸药、风镐",
      "unlock": 60,
      "zones": {}
    },
    {
      "bonus2": 21100,
      "bonus3": 31300,
      "bounds": [-30,-11,104,80],
      "cells": 86545,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "城北街道办",
      "crushers": [
        [3,-1.5]
      ],
      "desc": "三条翼的 15 层住宅塔（定制），中间一个楼梯核。三翼轮流拆，核心筒最后。",
      "id": "yshape",
      "lanes": {},
      "map": "lot",
      "name": "Y 形住宅塔",
      "needs": {},
      "no": 29,
      "pay": 84500,
      "pieces": [
        {
          "cells": 78267,
          "f": 15,
          "form": "union",
          "gen": "shaped",
          "grid": 0.5,
          "holes": {},
          "label": "",
          "main": true,
          "polys": [
            [
              [32.75,41],
              [32.75,58],
              [41.25,58],
              [41.25,41]
            ],
            [
              [43,37],
              [40,42.2],
              [34,42.2],
              [31,37],
              [34,31.8],
              [40,31.8]
            ],
            [
              [35.66,31.32],
              [20.94,22.82],
              [16.69,30.18],
              [31.41,38.68]
            ],
            [
              [42.59,38.68],
              [57.31,30.18],
              [53.06,22.82],
              [38.34,31.32]
            ]
          ]
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 46.5,
          "y": 1.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 66.5,
          "y": 11.5
        },
        {
          "cells": 2368,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 4,
          "x": 65.5,
          "y": 58.5
        },
        {
          "cells": 2368,
          "d": 4,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 14,
          "x": 1.5,
          "y": 61.5
        }
      ],
      "region": [0,0,74,74],
      "start": [37,-6.5],
      "target": 0.85,
      "time": 930,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、挖掘机",
      "unlock": 62,
      "zones": {}
    },
    {
      "bonus2": 22400,
      "bonus3": 33100,
      "bounds": [-30,-11,130,86],
      "cells": 135621,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "卫健委",
      "crushers": [
        [3,-1.5],
        [97,-1.5]
      ],
      "desc": "门诊楼、两栋住院楼（2 楼连廊），后面锅炉房、洗衣房、食堂。东北角新门诊楼要保留。",
      "id": "hospital",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "医院大院",
      "needs": {},
      "no": 30,
      "pay": 89500,
      "pieces": [
        {
          "cells": 25879,
          "label": "门诊楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 8,
          "y": 8
        },
        {
          "cells": 33133,
          "label": "住院楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 8,
          "y": 30
        },
        {
          "cells": 33133,
          "label": "住院楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 38,
          "y": 30
        },
        {
          "cells": 2899,
          "d": 3,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "连廊",
          "main": true,
          "w": 11.5,
          "x": 26.5,
          "y": 34,
          "z0": 1
        },
        {
          "cells": 17322,
          "keep": true,
          "label": "新门诊 保留",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_CityHall_01",
          "x": 70,
          "y": 50
        },
        {
          "cells": 5486,
          "label": "锅炉房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 44.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 79.5,
          "y": 1.5
        },
        {
          "cells": 3457,
          "label": "洗衣房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 92.5,
          "y": 4.5
        },
        {
          "cells": 1678,
          "cx": 2.3,
          "cy": 21.3,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 20,
          "label": "烟囱",
          "main": false,
          "r": 0.8,
          "style": "chimney"
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 1.5,
          "y": 44.5
        },
        {
          "cells": 7252,
          "label": "食堂",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 1.5,
          "y": 52.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 76.5,
          "y": 72.5
        }
      ],
      "region": [0,0,100,80],
      "special": "precision",
      "start": [50,-6.5],
      "target": 0.8,
      "time": 1110,
      "timeStar": 0.2,
      "tools": "风镐、长臂拆楼机",
      "unlock": 65,
      "zones": {}
    },
    {
      "bonus2": 23800,
      "bonus3": 35200,
      "bounds": [-30,-11,130,66],
      "cells": 114133,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "老街改造办",
      "crushers": [
        [3,-1.5],
        [97,-1.5]
      ],
      "desc": "两栋老写字楼在 2、3 楼各架一道连廊，旁边一排大铺面和一栋停车楼。连廊别砸到街上。",
      "id": "street",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "商业街区",
      "needs": {},
      "no": 31,
      "pay": 95000,
      "pieces": [
        {
          "cells": 25879,
          "label": "停车楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 54,
          "y": 8
        },
        {
          "cells": 28809,
          "label": "老写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 10,
          "y": 22
        },
        {
          "cells": 28809,
          "label": "老写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 34,
          "y": 22
        },
        {
          "cells": 3120,
          "d": 3,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "2F",
          "main": true,
          "w": 12.5,
          "x": 21.5,
          "y": 24,
          "z0": 1
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 54,
          "y": 26
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 72,
          "y": 26
        },
        {
          "cells": 3120,
          "d": 3,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "3F",
          "main": true,
          "w": 12.5,
          "x": 21.5,
          "y": 29,
          "z0": 2
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 15.5,
          "y": 1.5
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 50.5,
          "y": 1.5
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 91.5,
          "y": 1.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 92.5,
          "y": 25.5
        },
        {
          "cells": 5440,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 18,
          "x": 1.5,
          "y": 36.5
        },
        {
          "cells": 1180,
          "cx": 2.25,
          "cy": 51.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 15,
          "label": "广告塔",
          "main": false,
          "r": 0.75,
          "style": "pole"
        }
      ],
      "region": [0,0,100,60],
      "special": "bridge",
      "start": [50,-6.5],
      "target": 0.8,
      "time": 1050,
      "timeStar": 0.2,
      "tools": "挖掘机、液压剪",
      "unlock": 68,
      "zones": {}
    },
    {
      "bonus2": 25100,
      "bonus3": 37200,
      "bounds": [-30,-11,154,118],
      "cells": 67794,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "体育局",
      "crushers": [
        [3,-1.5],
        [121,-1.5],
        [82,-1.5]
      ],
      "desc": "环形看台（定制）加训练馆、游泳馆和四座灯塔。看台往场心倒，灯塔倒进空地。",
      "id": "stadium",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "体育中心",
      "needs": {},
      "no": 32,
      "notes": "定向倒塌：看台倒进场心。",
      "pay": 100500,
      "pieces": [
        {
          "cells": 25879,
          "label": "训练馆",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 88,
          "y": 10
        },
        {
          "cells": 23333,
          "cx": 46,
          "cy": 58,
          "f": 4,
          "gen": "stand",
          "grid": 1,
          "label": "看台 4F",
          "main": true,
          "r0": 20,
          "r1": 34
        },
        {
          "cells": 7252,
          "label": "游泳馆",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 96,
          "y": 70
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 47.5,
          "y": 1.5
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 96.5,
          "y": 1.5
        },
        {
          "cells": 1573,
          "cx": 42.1,
          "cy": 2.1,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 25,
          "label": "灯塔",
          "main": false,
          "r": 0.6,
          "style": "pole"
        },
        {
          "cells": 1573,
          "cx": 64.1,
          "cy": 2.1,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 25,
          "label": "灯塔",
          "main": false,
          "r": 0.6,
          "style": "pole"
        },
        {
          "cells": 1573,
          "cx": 77.1,
          "cy": 2.1,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 25,
          "label": "灯塔",
          "main": false,
          "r": 0.6,
          "style": "pole"
        },
        {
          "cells": 1573,
          "cx": 89.1,
          "cy": 2.1,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 25,
          "label": "灯塔",
          "main": false,
          "r": 0.6,
          "style": "pole"
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 1.5,
          "y": 5.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 94.5,
          "y": 104.5
        }
      ],
      "region": [0,0,124,112],
      "special": "topple",
      "start": [62,-6.5],
      "target": 0.8,
      "time": 870,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、炸药",
      "unlock": 70,
      "zones": [
        ["circle",46,58,18]
      ]
    },
    {
      "bonus2": 26600,
      "bonus3": 39400,
      "bounds": [-30,-11,126,82],
      "cells": 157448,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "新区城投",
      "crushers": [
        [3,-1.5],
        [93,-1.5]
      ],
      "desc": "一层层退台的八层主楼（定制），后面一栋板楼副楼和会所。从最高那一阶往下拆。",
      "id": "stepped",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "退台楼小区",
      "needs": {},
      "no": 33,
      "notes": "新工具：铁球吊车。",
      "pay": 106500,
      "pieces": [
        {
          "cells": 97680,
          "d": 26,
          "f": 2,
          "form": "terrace",
          "gen": "shaped",
          "grid": 0.5,
          "label": "",
          "main": true,
          "steps": [
            {
              "d": 26,
              "f": 4,
              "w": 36,
              "x": 8,
              "y": 10
            },
            {
              "d": 26,
              "f": 6,
              "w": 24,
              "x": 8,
              "y": 10
            },
            {
              "d": 26,
              "f": 8,
              "w": 12,
              "x": 8,
              "y": 10
            }
          ],
          "w": 48,
          "x": 8,
          "y": 10
        },
        {
          "cells": 33133,
          "label": "副楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 8,
          "y": 46
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 13.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 44.5,
          "y": 1.5
        },
        {
          "cells": 18718,
          "label": "会所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_11",
          "x": 63.5,
          "y": 1.5
        },
        {
          "cells": 1408,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车库出入口",
          "main": false,
          "w": 4,
          "x": 1.5,
          "y": 43.5
        },
        {
          "cells": 1120,
          "d": 5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "景观亭",
          "main": false,
          "w": 5,
          "x": 89.5,
          "y": 55.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 55.5,
          "y": 68.5
        }
      ],
      "region": [0,0,96,76],
      "start": [48,-6.5],
      "target": 0.8,
      "time": 1200,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、铁球吊车",
      "unlock": 72,
      "zones": {}
    },
    {
      "bonus2": 28200,
      "bonus3": 41800,
      "bounds": [-30,-11,146,76],
      "cells": 173362,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "文旅局",
      "crushers": [
        [3,-1.5],
        [113,-1.5]
      ],
      "desc": "三栋 12 层塔楼（定制）坐在同一个裙楼上，楼顶两道连廊；旁边宴会厅、员工宿舍和后勤。",
      "id": "hotel3",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "三塔酒店",
      "needs": {},
      "no": 34,
      "pay": 113000,
      "pieces": [
        {
          "cells": 42574,
          "d": 26,
          "f": 3,
          "gen": "podium",
          "grid": 0.5,
          "label": "裙楼 3F",
          "main": true,
          "ref": "podium0",
          "w": 74,
          "x": 8,
          "y": 10
        },
        {
          "cells": 17322,
          "label": "宴会厅",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_CityHall_01",
          "x": 90,
          "y": 10
        },
        {
          "cells": 19628,
          "d": 16,
          "f": 9,
          "gen": "tower",
          "grid": 0.5,
          "label": "12F 塔楼",
          "main": true,
          "on": "podium0",
          "w": 16,
          "x": 12,
          "y": 16,
          "z0": 3
        },
        {
          "cells": 19628,
          "d": 16,
          "f": 9,
          "gen": "tower",
          "grid": 0.5,
          "label": "12F 塔楼",
          "main": true,
          "on": "podium0",
          "w": 16,
          "x": 37,
          "y": 16,
          "z0": 3
        },
        {
          "cells": 19628,
          "d": 16,
          "f": 9,
          "gen": "tower",
          "grid": 0.5,
          "label": "12F 塔楼",
          "main": true,
          "on": "podium0",
          "w": 16,
          "x": 62,
          "y": 16,
          "z0": 3
        },
        {
          "cells": 3643,
          "d": 6,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "顶层",
          "main": true,
          "w": 9,
          "x": 28,
          "y": 21,
          "z0": 11
        },
        {
          "cells": 3643,
          "d": 6,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "顶层",
          "main": true,
          "w": 9,
          "x": 53,
          "y": 21,
          "z0": 11
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 66.5,
          "y": 1.5
        },
        {
          "cells": 1678,
          "cx": 103.3,
          "cy": 2.3,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 20,
          "label": "烟囱",
          "main": false,
          "r": 0.8,
          "style": "chimney"
        },
        {
          "cells": 3457,
          "label": "洗衣房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 102.5,
          "y": 27.5
        },
        {
          "cells": 33133,
          "label": "宿舍",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 1.5,
          "y": 49.5
        },
        {
          "cells": 5486,
          "label": "锅炉房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 32.5,
          "y": 54.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 56.5,
          "y": 62.5
        }
      ],
      "region": [0,0,116,70],
      "special": "bridge",
      "start": [58,-6.5],
      "target": 0.8,
      "time": 1260,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、液压剪",
      "unlock": 75,
      "zones": {}
    },
    {
      "bonus2": 30000,
      "bonus3": 44400,
      "bounds": [-30,-11,166,90],
      "cells": 143301,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "物流公司",
      "crushers": [
        [3,-1.5],
        [133,-1.5],
        [88,-1.5]
      ],
      "desc": "两座钢结构大库（定制）、一栋办公楼，装卸雨棚、地磅房、油罐一应俱全。",
      "id": "logistics",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "物流园",
      "needs": {},
      "no": 35,
      "pay": 120000,
      "pieces": [
        {
          "cells": 53587,
          "d": 36,
          "gen": "hall",
          "grid": 0.5,
          "h": 12,
          "label": "一号库 12m",
          "main": true,
          "w": 70,
          "x": 8,
          "y": 10
        },
        {
          "cells": 30624,
          "d": 24,
          "gen": "hall",
          "grid": 0.5,
          "h": 12,
          "label": "二号库 12m",
          "main": true,
          "w": 56,
          "x": 8,
          "y": 54
        },
        {
          "cells": 28809,
          "label": "办公楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 104,
          "y": 60
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 31.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "油库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 55.5,
          "y": 1.5
        },
        {
          "cells": 7252,
          "label": "维修车间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 101.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "地磅房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 122.5,
          "y": 1.5
        },
        {
          "cells": 3304,
          "cx": 90.25,
          "cy": 3.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 5440,
          "d": 18,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 8,
          "x": 126.5,
          "y": 28.5
        },
        {
          "cells": 5440,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 18,
          "x": 114.5,
          "y": 74.5
        },
        {
          "cells": 3304,
          "cx": 3.25,
          "cy": 76.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        }
      ],
      "region": [0,0,136,84],
      "start": [68,-6.5],
      "target": 0.8,
      "time": 1140,
      "timeStar": 0.2,
      "tools": "切割机、液压剪",
      "unlock": 78,
      "zones": {}
    },
    {
      "bonus2": 31800,
      "bonus3": 47000,
      "bounds": [-30,-11,126,86],
      "cells": 176969,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "市重点项目办",
      "crushers": [
        [3,-1.5],
        [93,-1.5]
      ],
      "desc": "两栋 18 层塔楼（定制）在 14–16 层连成一体，后面一栋配楼。先起爆连体落进黄区，再分别放倒两座塔。",
      "id": "twinlink",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "双塔连体大厦",
      "needs": {},
      "no": 36,
      "notes": "分段起爆：连体 → 西塔 → 东塔。",
      "pay": 127000,
      "pieces": [
        {
          "cells": 54349,
          "d": 20,
          "f": 18,
          "gen": "tower",
          "grid": 0.5,
          "label": "",
          "main": true,
          "w": 20,
          "x": 10,
          "y": 16
        },
        {
          "cells": 54349,
          "d": 20,
          "f": 18,
          "gen": "tower",
          "grid": 0.5,
          "label": "",
          "main": true,
          "w": 20,
          "x": 48,
          "y": 16
        },
        {
          "cells": 6415,
          "d": 12,
          "f": 3,
          "gen": "link",
          "grid": 0.5,
          "label": "连体 14–16F",
          "main": true,
          "w": 18,
          "x": 30,
          "y": 20,
          "z0": 13
        },
        {
          "cells": 41345,
          "label": "配楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_02",
          "x": 26,
          "y": 48
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 5.5,
          "y": 1.5
        },
        {
          "cells": 1408,
          "d": 4,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车库出入口",
          "main": false,
          "w": 8,
          "x": 18.5,
          "y": 1.5
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 55.5,
          "y": 1.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 77.5,
          "y": 1.5
        },
        {
          "cells": 14813,
          "label": "能源中心",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 1.5,
          "y": 65.5
        }
      ],
      "region": [0,0,96,80],
      "special": "sequence",
      "start": [48,-6.5],
      "target": 0.8,
      "time": 1290,
      "timeStar": 0.2,
      "tools": "炸药、液压剪",
      "unlock": 80,
      "zones": [
        ["rect",30,2,18,13]
      ]
    },
    {
      "bonus2": 33600,
      "bonus3": 49800,
      "bounds": [-30,-11,134,86],
      "cells": 208180,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "大学后勤处",
      "crushers": [
        [3,-1.5],
        [101,-1.5]
      ],
      "desc": "三栋板楼拼成 H 形宿舍，旁边两栋 L 形宿舍，配食堂、浴室、开水房。H 形中间连接楼先拆。",
      "id": "dorms",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "大学宿舍区",
      "needs": {},
      "no": 37,
      "pay": 134500,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 8,
          "y": 8
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 38,
          "y": 8
        },
        {
          "cells": 41345,
          "label": "L 形楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_02",
          "x": 64,
          "y": 8
        },
        {
          "cells": 33133,
          "label": "连接楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 19,
          "y": 12
        },
        {
          "cells": 41345,
          "label": "L 形楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_02",
          "x": 64,
          "y": 34
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 89.5,
          "y": 1.5
        },
        {
          "cells": 2368,
          "d": 4,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 14,
          "x": 88.5,
          "y": 28.5
        },
        {
          "cells": 5486,
          "label": "浴室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 1.5,
          "y": 36.5
        },
        {
          "cells": 7252,
          "label": "食堂",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 1.5,
          "y": 56.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 66.5,
          "y": 69.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 84.5,
          "y": 72.5
        },
        {
          "cells": 2368,
          "d": 4,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 14,
          "x": 11.5,
          "y": 74.5
        }
      ],
      "region": [0,0,104,80],
      "start": [52,-6.5],
      "target": 0.8,
      "time": 1410,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 82,
      "zones": {}
    },
    {
      "bonus2": 35600,
      "bonus3": 52700,
      "bounds": [-30,-11,156,90],
      "cells": 118102,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "会展中心",
      "crushers": [
        [3,-1.5],
        [123,-1.5],
        [83,-1.5]
      ],
      "desc": "100 多米长的弧形五层主楼（定制），两侧两座车站式展厅。",
      "id": "expo",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "会展中心",
      "needs": {},
      "no": 38,
      "pay": 142500,
      "pieces": [
        {
          "cells": 34472,
          "f": 5,
          "form": "arc",
          "gen": "shaped",
          "grid": 0.5,
          "holes": {},
          "label": "",
          "main": true,
          "polys": [
            [
              [99.71,38.43],
              [97.39,39.98],
              [95,41.43],
              [92.55,42.77],
              [90.05,44],
              [87.49,45.13],
              [84.89,46.14],
              [82.25,47.04],
              [79.56,47.82],
              [76.85,48.48],
              [74.11,49.03],
              [71.35,49.45],
              [68.58,49.76],
              [65.79,49.94],
              [63,50],
              [60.21,49.94],
              [57.42,49.76],
              [54.65,49.45],
              [51.89,49.03],
              [49.15,48.48],
              [46.44,47.82],
              [43.75,47.04],
              [41.11,46.14],
              [38.51,45.13],
              [35.95,44],
              [33.45,42.77],
              [31,41.43],
              [28.61,39.98],
              [26.29,38.43],
              [33.17,28.6],
              [35.06,29.86],
              [37,31.03],
              [38.99,32.12],
              [41.02,33.13],
              [43.1,34.04],
              [45.21,34.86],
              [47.36,35.59],
              [49.54,36.23],
              [51.75,36.77],
              [53.97,37.21],
              [56.21,37.56],
              [58.47,37.8],
              [60.73,37.95],
              [63,38],
              [65.27,37.95],
              [67.53,37.8],
              [69.79,37.56],
              [72.03,37.21],
              [74.25,36.77],
              [76.46,36.23],
              [78.64,35.59],
              [80.79,34.86],
              [82.9,34.04],
              [84.98,33.13],
              [87.01,32.12],
              [89,31.03],
              [90.94,29.86],
              [92.83,28.6]
            ]
          ]
        },
        {
          "cells": 25879,
          "label": "展厅",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 6,
          "y": 58
        },
        {
          "cells": 25879,
          "label": "展厅",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 90,
          "y": 58
        },
        {
          "cells": 5568,
          "d": 24,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "停车棚",
          "main": false,
          "w": 6,
          "x": 23.5,
          "y": 1.5
        },
        {
          "cells": 17322,
          "label": "登录厅",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_CityHall_01",
          "x": 110.5,
          "y": 7.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 1.5,
          "y": 72.5
        },
        {
          "cells": 5440,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 18,
          "x": 20.5,
          "y": 74.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 115.5,
          "y": 76.5
        }
      ],
      "region": [0,0,126,84],
      "start": [63,-6.5],
      "target": 0.8,
      "time": 1050,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、挖掘机",
      "unlock": 85,
      "zones": {}
    },
    {
      "bonus2": 37900,
      "bonus3": 56100,
      "bounds": [-30,-11,180,62],
      "cells": 54891,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "交通局",
      "crushers": [
        [3,-1.5],
        [147,-1.5],
        [95,-1.5]
      ],
      "desc": "一段 140 米长的废弃高架桥（通用桥段），下面收费站、管理房。切桥墩让桥面一跨一跨落进黄区。",
      "id": "viaduct",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "废弃高架桥段",
      "needs": {},
      "no": 39,
      "notes": "定向倒塌：桥面落进黄区。",
      "pay": 151500,
      "pieces": [
        {
          "cells": 14656,
          "d": 12,
          "gen": "deck",
          "grid": 0.5,
          "h": 1.5,
          "label": "桥面 7m 高",
          "main": true,
          "w": 140,
          "x": 5,
          "y": 20,
          "z0": 2
        },
        {
          "cells": 1901,
          "d": 6,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 3,
          "x": 6,
          "y": 23
        },
        {
          "cells": 1901,
          "d": 6,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 3,
          "x": 28.8,
          "y": 23
        },
        {
          "cells": 1901,
          "d": 6,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 3,
          "x": 51.6,
          "y": 23
        },
        {
          "cells": 1901,
          "d": 6,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 3,
          "x": 74.4,
          "y": 23
        },
        {
          "cells": 1901,
          "d": 6,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 3,
          "x": 97.2,
          "y": 23
        },
        {
          "cells": 1901,
          "d": 6,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 3,
          "x": 120,
          "y": 23
        },
        {
          "cells": 1901,
          "d": 6,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 3,
          "x": 142.8,
          "y": 23
        },
        {
          "cells": 5914,
          "d": 4,
          "f": 2,
          "gen": "box",
          "grid": 0.25,
          "h": 6,
          "label": "板房",
          "main": false,
          "w": 12,
          "x": 29.5,
          "y": 1.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 96.5,
          "y": 1.5
        },
        {
          "cells": 8768,
          "d": 10,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "收费站雨棚",
          "main": false,
          "w": 24,
          "x": 107.5,
          "y": 1.5
        },
        {
          "cells": 1180,
          "cx": 68.25,
          "cy": 2.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 15,
          "label": "广告塔",
          "main": false,
          "r": 0.75,
          "style": "pole"
        },
        {
          "cells": 5914,
          "d": 12,
          "f": 2,
          "gen": "box",
          "grid": 0.25,
          "h": 6,
          "label": "板房",
          "main": false,
          "w": 4,
          "x": 35.5,
          "y": 42.5
        },
        {
          "cells": 3457,
          "label": "管理房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 89.5,
          "y": 48.5
        }
      ],
      "region": [0,0,150,56],
      "special": "topple",
      "start": [75,-6.5],
      "target": 0.8,
      "time": 810,
      "timeStar": 0.2,
      "tools": "切割机、长臂拆楼机",
      "unlock": 88,
      "zones": [
        ["rect",5,18,140,16]
      ]
    },
    {
      "bonus2": 40100,
      "bonus3": 59400,
      "bounds": [-30,-11,140,102],
      "cells": 146929,
      "chapter": 3,
      "clearTarget": 0.7,
      "client": "市重点项目办",
      "crushers": [
        [3,-1.5],
        [107,-1.5]
      ],
      "desc": "第三章收官：45 层、150 米的烂尾超高层（定制），旁边售楼处、工地板房和一台塔吊。先放倒塔吊，最后整楼爆破。",
      "id": "supertall",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "lot",
      "name": "超高层烂尾工地",
      "needs": {},
      "no": 40,
      "notes": "1 米大格：整体爆破 + 收尾。",
      "pay": 160500,
      "pieces": [
        {
          "cells": 56580,
          "d": 50,
          "f": 3,
          "gen": "podium",
          "grid": 0.5,
          "label": "裙楼 3F",
          "main": true,
          "ref": "podium0",
          "w": 54,
          "x": 12,
          "y": 10
        },
        {
          "cells": 5075,
          "label": "售楼处",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 78,
          "y": 10
        },
        {
          "cells": 47831,
          "d": 26,
          "f": 42,
          "gen": "tower",
          "grid": 1,
          "label": "45F 塔楼",
          "main": true,
          "on": "podium0",
          "w": 26,
          "x": 26,
          "y": 22,
          "z0": 3
        },
        {
          "cells": 5914,
          "d": 4,
          "f": 2,
          "gen": "box",
          "grid": 0.25,
          "h": 6,
          "label": "板房",
          "main": false,
          "w": 12,
          "x": 15.5,
          "y": 1.5
        },
        {
          "cells": 4195,
          "cx": 75.3,
          "cy": 2.3,
          "gen": "crane",
          "grid": 0.25,
          "h": 50,
          "label": "塔吊",
          "main": false
        },
        {
          "cells": 5914,
          "d": 12,
          "f": 2,
          "gen": "box",
          "grid": 0.25,
          "h": 6,
          "label": "板房",
          "main": false,
          "w": 4,
          "x": 104.5,
          "y": 36.5
        },
        {
          "cells": 3457,
          "label": "材料库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 96.5,
          "y": 65.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 1.5,
          "y": 70.5
        },
        {
          "cells": 4288,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 8,
          "x": 100.5,
          "y": 75.5
        },
        {
          "cells": 5914,
          "d": 12,
          "f": 2,
          "gen": "box",
          "grid": 0.25,
          "h": 6,
          "label": "板房",
          "main": false,
          "w": 4,
          "x": 41.5,
          "y": 82.5
        },
        {
          "cells": 5914,
          "d": 12,
          "f": 2,
          "gen": "box",
          "grid": 0.25,
          "h": 6,
          "label": "板房",
          "main": false,
          "w": 4,
          "x": 91.5,
          "y": 82.5
        }
      ],
      "region": [0,0,110,96],
      "special": "blast",
      "start": [55,-6.5],
      "target": 0.8,
      "time": 1170,
      "timeStar": 0.2,
      "tools": "炸药、长臂拆楼机",
      "unlock": 90,
      "zones": {}
    },
    {
      "bonus2": 42500,
      "bonus3": 62900,
      "bounds": [-20,-14,392,270],
      "cells": 61715,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [153,8.5]
      ],
      "desc": "老厂区第一单：厂门、传达室、招待所，门口一排车棚、宣传栏、小卖部。",
      "group": "地标",
      "id": "gate",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "厂门区",
      "needs": {},
      "no": 41,
      "notes": "厂区地图开放。",
      "pay": 170000,
      "pieces": [
        {
          "cells": 1446,
          "d": 1.2,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3.3,
          "label": "",
          "main": true,
          "w": 20,
          "x": 172,
          "y": 12
        },
        {
          "cells": 1847,
          "label": "传达室",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 154,
          "y": 16
        },
        {
          "cells": 33133,
          "label": "招待所",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 192,
          "y": 44
        },
        {
          "cells": 1847,
          "label": "报刊亭",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 162.5,
          "y": 11.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 194.5,
          "y": 11.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 172.5,
          "y": 15.5
        },
        {
          "cells": 672,
          "d": 1,
          "gen": "canopy",
          "grid": 0.25,
          "h": 2.5,
          "label": "宣传栏",
          "main": false,
          "w": 10,
          "x": 202.5,
          "y": 18.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 203.5,
          "y": 25.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 151.5,
          "y": 33.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 151.5,
          "y": 41.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 175.5,
          "y": 55.5
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 165.5,
          "y": 58.5
        },
        {
          "cells": 2363,
          "label": "医务室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 188.5,
          "y": 58.5
        },
        {
          "cells": 672,
          "d": 1,
          "gen": "canopy",
          "grid": 0.25,
          "h": 2.5,
          "label": "宣传栏",
          "main": false,
          "w": 10,
          "x": 151.5,
          "y": 63.5
        }
      ],
      "region": [150,10,64,56],
      "start": [182,7],
      "target": 0.8,
      "time": 840,
      "timeStar": 0.2,
      "tools": "大锤、挖掘机",
      "unlock": 92,
      "zones": {}
    },
    {
      "bonus2": 45000,
      "bonus3": 66600,
      "bounds": [-20,-14,392,270],
      "cells": 136465,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [9,136.5]
      ],
      "desc": "三栋四层板楼单身宿舍，加浴室、开水房、车棚。",
      "group": "生活",
      "id": "dorm",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "单身宿舍",
      "needs": {},
      "no": 42,
      "pay": 180000,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 10,
          "y": 144
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 32,
          "y": 144
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 10,
          "y": 164
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 54.5,
          "y": 139.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 56.5,
          "y": 150.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 51.5,
          "y": 158.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 62.5,
          "y": 160.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 34.5,
          "y": 172.5
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 60.5,
          "y": 172.5
        },
        {
          "cells": 5486,
          "label": "浴室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 7.5,
          "y": 180.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 58.5,
          "y": 180.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 47.5,
          "y": 182.5
        },
        {
          "cells": 5075,
          "label": "活动室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 23.5,
          "y": 183.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 35.5,
          "y": 183.5
        }
      ],
      "region": [6,138,64,56],
      "start": [38,135],
      "target": 0.8,
      "time": 1110,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 95,
      "zones": {}
    },
    {
      "bonus2": 47800,
      "bonus3": 70700,
      "bounds": [-20,-14,392,270],
      "cells": 84618,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [81,8.5]
      ],
      "desc": "职工食堂、澡堂、小锅炉房和一根小烟囱（第四章的定向倒塌练习）。",
      "group": "生活",
      "id": "canteen",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "食堂与澡堂",
      "needs": {},
      "no": 43,
      "pay": 191000,
      "pieces": [
        {
          "cells": 7252,
          "label": "食堂",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 82,
          "y": 16
        },
        {
          "cells": 5486,
          "label": "澡堂",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 114,
          "y": 16
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 101.5,
          "y": 11.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 136.5,
          "y": 11.5
        },
        {
          "cells": 1678,
          "cx": 117.3,
          "cy": 12.3,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 20,
          "label": "烟囱",
          "main": false,
          "r": 0.8,
          "style": "chimney"
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 123.5,
          "y": 27.5
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 134.5,
          "y": 30.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 79.5,
          "y": 33.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 131.5,
          "y": 41.5
        },
        {
          "cells": 33133,
          "label": "单身楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 94.5,
          "y": 45.5
        },
        {
          "cells": 5486,
          "label": "锅炉房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 79.5,
          "y": 48.5
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 134.5,
          "y": 53.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 108.5,
          "y": 55.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 121.5,
          "y": 55.5
        }
      ],
      "region": [78,10,64,56],
      "special": "topple",
      "start": [110,7],
      "target": 0.8,
      "time": 930,
      "timeStar": 0.2,
      "tools": "大锤、电锤",
      "unlock": 98,
      "zones": {}
    },
    {
      "bonus2": 50600,
      "bonus3": 74900,
      "bounds": [-20,-14,392,270],
      "cells": 137518,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [297,200.5]
      ],
      "desc": "厂办子弟小学：车站式长教学楼、板楼和小礼堂。",
      "group": "生活",
      "id": "school",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "子弟小学",
      "needs": {},
      "no": 44,
      "pay": 202500,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 298,
          "y": 214
        },
        {
          "cells": 14813,
          "label": "礼堂",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 334,
          "y": 218
        },
        {
          "cells": 25879,
          "label": "教学楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 298,
          "y": 238
        },
        {
          "cells": 3457,
          "label": "库房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 295.5,
          "y": 203.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 311.5,
          "y": 203.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 329.5,
          "y": 203.5
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 340.5,
          "y": 203.5
        },
        {
          "cells": 3232,
          "d": 16,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "看台",
          "main": false,
          "w": 5,
          "x": 349.5,
          "y": 203.5
        },
        {
          "cells": 33133,
          "label": "单身楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 313.5,
          "y": 213.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 330.5,
          "y": 231.5
        },
        {
          "cells": 7252,
          "label": "食堂",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 341.5,
          "y": 232.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 330.5,
          "y": 243.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 344.5,
          "y": 251.5
        },
        {
          "cells": 672,
          "d": 1,
          "gen": "canopy",
          "grid": 0.25,
          "h": 2.5,
          "label": "宣传栏",
          "main": false,
          "w": 10,
          "x": 322.5,
          "y": 255.5
        }
      ],
      "region": [294,202,64,56],
      "start": [326,199],
      "target": 0.8,
      "time": 1140,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 100,
      "zones": {}
    },
    {
      "bonus2": 53600,
      "bonus3": 79400,
      "bounds": [-20,-14,392,270],
      "cells": 120372,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [9,200.5]
      ],
      "desc": "门诊楼、住院楼（2 楼连廊）和锅炉房、洗衣房、食堂。",
      "group": "生活",
      "id": "hospital",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "职工医院",
      "needs": {},
      "no": 45,
      "pay": 214500,
      "pieces": [
        {
          "cells": 14813,
          "label": "门诊",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 10,
          "y": 208
        },
        {
          "cells": 3677,
          "d": 12.5,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "连廊",
          "main": true,
          "w": 4,
          "x": 14,
          "y": 219.5,
          "z0": 1
        },
        {
          "cells": 33133,
          "label": "住院",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 10,
          "y": 232
        },
        {
          "cells": 5486,
          "label": "锅炉房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 32.5,
          "y": 203.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 52.5,
          "y": 203.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 25.5,
          "y": 215.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 44.5,
          "y": 215.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 56.5,
          "y": 221.5
        },
        {
          "cells": 7252,
          "label": "食堂",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 53.5,
          "y": 227.5
        },
        {
          "cells": 33133,
          "label": "单身楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 30.5,
          "y": 237.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 43.5,
          "y": 247.5
        },
        {
          "cells": 3457,
          "label": "洗衣房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 56.5,
          "y": 247.5
        },
        {
          "cells": 1678,
          "cx": 8.3,
          "cy": 250.3,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 20,
          "label": "烟囱",
          "main": false,
          "r": 0.8,
          "style": "chimney"
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 18.5,
          "y": 250.5
        }
      ],
      "region": [6,202,64,56],
      "special": "bridge",
      "start": [38,199],
      "target": 0.8,
      "time": 1050,
      "timeStar": 0.2,
      "tools": "风镐、液压剪",
      "unlock": 102,
      "zones": {}
    },
    {
      "bonus2": 56900,
      "bonus3": 84200,
      "bounds": [-20,-14,392,270],
      "cells": 58982,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [81,136.5]
      ],
      "desc": "尖顶礼堂和俱乐部，周围放映室、活动室。",
      "group": "生活",
      "id": "hall",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "俱乐部与礼堂",
      "needs": {},
      "no": 46,
      "pay": 227500,
      "pieces": [
        {
          "cells": 10908,
          "label": "礼堂",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Church_01",
          "x": 86,
          "y": 148
        },
        {
          "cells": 17322,
          "label": "俱乐部",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_CityHall_01",
          "x": 108,
          "y": 168
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 79.5,
          "y": 139.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 97.5,
          "y": 139.5
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 106.5,
          "y": 139.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 122.5,
          "y": 139.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 134.5,
          "y": 140.5
        },
        {
          "cells": 672,
          "d": 10,
          "gen": "canopy",
          "grid": 0.25,
          "h": 2.5,
          "label": "宣传栏",
          "main": false,
          "w": 1,
          "x": 139.5,
          "y": 151.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 131.5,
          "y": 168.5
        },
        {
          "cells": 2363,
          "label": "放映室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 79.5,
          "y": 170.5
        },
        {
          "cells": 3457,
          "label": "库房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 94.5,
          "y": 180.5
        },
        {
          "cells": 5075,
          "label": "活动室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 79.5,
          "y": 181.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 128.5,
          "y": 184.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 106.5,
          "y": 186.5
        }
      ],
      "region": [78,138,64,56],
      "start": [110,135],
      "target": 0.8,
      "time": 840,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、挖掘机",
      "unlock": 105,
      "zones": {}
    },
    {
      "bonus2": 60200,
      "bonus3": 89200,
      "bounds": [-20,-14,392,270],
      "cells": 75937,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [225,8.5]
      ],
      "desc": "钢结构车间（定制），顶上挂着行车；周围模具库、料棚、空压站。先放下行车，再切柱子。",
      "group": "生产",
      "id": "shop1",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "一号车间",
      "needs": {},
      "no": 47,
      "pay": 241000,
      "pieces": [
        {
          "cells": 24510,
          "d": 24,
          "gen": "hall",
          "grid": 0.5,
          "h": 12,
          "label": "车间 12m",
          "main": true,
          "w": 44,
          "x": 226,
          "y": 18
        },
        {
          "cells": 16703,
          "label": "附属楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 226,
          "y": 48
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 236.5,
          "y": 11.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 272.5,
          "y": 11.5
        },
        {
          "cells": 3304,
          "cx": 225.25,
          "cy": 14.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 4288,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 8,
          "x": 276.5,
          "y": 24.5
        },
        {
          "cells": 2363,
          "label": "空压站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 276.5,
          "y": 43.5
        },
        {
          "cells": 5486,
          "label": "模具库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 260.5,
          "y": 46.5
        },
        {
          "cells": 4288,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 8,
          "x": 237.5,
          "y": 50.5
        },
        {
          "cells": 5486,
          "label": "模具库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 247.5,
          "y": 50.5
        },
        {
          "cells": 2432,
          "d": 10,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "工棚",
          "main": false,
          "w": 6,
          "x": 276.5,
          "y": 54.5
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 224.5,
          "y": 58.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 264.5,
          "y": 58.5
        }
      ],
      "region": [222,10,64,56],
      "start": [254,7],
      "target": 0.8,
      "time": 900,
      "timeStar": 0.2,
      "tools": "切割机、挖掘机",
      "unlock": 108,
      "zones": {}
    },
    {
      "bonus2": 63900,
      "bonus3": 94500,
      "bounds": [-20,-14,392,270],
      "cells": 87421,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [225,72.5]
      ],
      "desc": "更大的钢结构车间（定制）、附属楼和料棚。",
      "group": "生产",
      "id": "shop2",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "二号车间",
      "needs": {},
      "no": 48,
      "pay": 255500,
      "pieces": [
        {
          "cells": 23735,
          "d": 22,
          "gen": "hall",
          "grid": 0.5,
          "h": 12,
          "label": "车间 12m",
          "main": true,
          "w": 46,
          "x": 226,
          "y": 80
        },
        {
          "cells": 28809,
          "label": "附属楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 226,
          "y": 108
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 276.5,
          "y": 79.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 274.5,
          "y": 88.5
        },
        {
          "cells": 2432,
          "d": 10,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "工棚",
          "main": false,
          "w": 6,
          "x": 241.5,
          "y": 104.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 252.5,
          "y": 104.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 272.5,
          "y": 104.5
        },
        {
          "cells": 4288,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 14,
          "x": 270.5,
          "y": 111.5
        },
        {
          "cells": 3457,
          "label": "变电所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 244.5,
          "y": 116.5
        },
        {
          "cells": 4288,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 14,
          "x": 252.5,
          "y": 120.5
        },
        {
          "cells": 2363,
          "label": "空压站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 223.5,
          "y": 121.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 234.5,
          "y": 122.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 276.5,
          "y": 122.5
        }
      ],
      "region": [222,74,64,56],
      "start": [254,71],
      "target": 0.8,
      "time": 930,
      "timeStar": 0.2,
      "tools": "切割机、挖掘机",
      "unlock": 110,
      "zones": {}
    },
    {
      "bonus2": 67800,
      "bonus3": 100300,
      "bounds": [-20,-14,392,270],
      "cells": 76913,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [225,136.5]
      ],
      "desc": "铸造车间、30 米冲天炉（定制）和砂库料棚。炉子朝北倒进地块北边空地。",
      "group": "生产",
      "id": "foundry",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "铸造车间与冲天炉",
      "needs": {},
      "no": 49,
      "notes": "拆平后成为 54 号大烟囱的倒塌区。",
      "pay": 271000,
      "pieces": [
        {
          "cells": 19696,
          "d": 26,
          "gen": "hall",
          "grid": 0.5,
          "h": 12,
          "label": "铸造 12m",
          "main": true,
          "w": 32,
          "x": 226,
          "y": 144
        },
        {
          "cells": 9439,
          "cx": 266,
          "cy": 158,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 30,
          "label": "冲天炉",
          "main": true,
          "r": 3,
          "style": "chimney"
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 267.5,
          "y": 139.5
        },
        {
          "cells": 3304,
          "cx": 280.25,
          "cy": 141.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 4288,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 8,
          "x": 276.5,
          "y": 147.5
        },
        {
          "cells": 3457,
          "label": "材料库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 272.5,
          "y": 163.5
        },
        {
          "cells": 16703,
          "label": "化验室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 275.5,
          "y": 171.5
        },
        {
          "cells": 2432,
          "d": 6,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "工棚",
          "main": false,
          "w": 10,
          "x": 233.5,
          "y": 172.5
        },
        {
          "cells": 2432,
          "d": 6,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "工棚",
          "main": false,
          "w": 10,
          "x": 248.5,
          "y": 172.5
        },
        {
          "cells": 2363,
          "label": "泵房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 223.5,
          "y": 173.5
        },
        {
          "cells": 3457,
          "label": "库房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 250.5,
          "y": 180.5
        },
        {
          "cells": 5952,
          "d": 10,
          "gen": "canopy",
          "grid": 0.25,
          "h": 7,
          "label": "煤棚",
          "main": false,
          "w": 16,
          "x": 229.5,
          "y": 182.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 278.5,
          "y": 183.5
        }
      ],
      "region": [222,138,64,56],
      "special": "topple",
      "start": [254,135],
      "target": 0.8,
      "time": 900,
      "timeStar": 0.2,
      "tools": "切割机、电锤",
      "unlock": 112,
      "zones": [
        ["rect",263,161,6,32]
      ]
    },
    {
      "bonus2": 71800,
      "bonus3": 106200,
      "bounds": [-20,-14,392,270],
      "cells": 58060,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [297,8.5]
      ],
      "desc": "四座老仓库，装卸雨棚、地磅房、油库。",
      "group": "仓储",
      "id": "storage",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "仓库区",
      "needs": {},
      "no": 50,
      "pay": 287000,
      "pieces": [
        {
          "cells": 7252,
          "label": "大铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 298,
          "y": 16
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 320,
          "y": 16
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 298,
          "y": 40
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 320,
          "y": 40
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 338.5,
          "y": 11.5
        },
        {
          "cells": 1847,
          "label": "地磅房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 346.5,
          "y": 11.5
        },
        {
          "cells": 5440,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 18,
          "x": 338.5,
          "y": 24.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 350.5,
          "y": 34.5
        },
        {
          "cells": 5440,
          "d": 18,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 8,
          "x": 335.5,
          "y": 38.5
        },
        {
          "cells": 5440,
          "d": 18,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 8,
          "x": 345.5,
          "y": 46.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 295.5,
          "y": 51.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 303.5,
          "y": 54.5
        },
        {
          "cells": 1847,
          "label": "油库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 319.5,
          "y": 58.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 334.5,
          "y": 58.5
        }
      ],
      "region": [294,10,64,56],
      "start": [326,7],
      "target": 0.8,
      "time": 810,
      "timeStar": 0.2,
      "tools": "挖掘机、切割机",
      "unlock": 115,
      "zones": {}
    },
    {
      "bonus2": 76100,
      "bonus3": 112700,
      "bounds": [-20,-14,392,270],
      "cells": 92011,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [81,72.5]
      ],
      "desc": "厂部写字楼、办公楼、车库和活动室。厂史馆要改成博物馆，必须保留。",
      "group": "办公",
      "id": "office",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "厂部办公楼",
      "needs": {},
      "no": 51,
      "pay": 304500,
      "pieces": [
        {
          "cells": 28809,
          "label": "厂部",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 84,
          "y": 84
        },
        {
          "cells": 17322,
          "label": "办公楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_CityHall_01",
          "x": 100,
          "y": 84
        },
        {
          "cells": 6530,
          "keep": true,
          "label": "厂史馆",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 122,
          "y": 110
        },
        {
          "cells": 3457,
          "label": "库房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 81.5,
          "y": 75.5
        },
        {
          "cells": 3457,
          "label": "车库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 95.5,
          "y": 75.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 118.5,
          "y": 75.5
        },
        {
          "cells": 3457,
          "label": "车库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 132.5,
          "y": 75.5
        },
        {
          "cells": 5075,
          "label": "活动室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 131.5,
          "y": 95.5
        },
        {
          "cells": 5075,
          "label": "活动室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 79.5,
          "y": 99.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 79.5,
          "y": 112.5
        },
        {
          "cells": 7252,
          "label": "附属车间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 93.5,
          "y": 113.5
        },
        {
          "cells": 5075,
          "label": "活动室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 110.5,
          "y": 118.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 79.5,
          "y": 120.5
        },
        {
          "cells": 1120,
          "d": 5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "景观亭",
          "main": false,
          "w": 5,
          "x": 135.5,
          "y": 120.5
        }
      ],
      "region": [78,74,64,56],
      "special": "precision",
      "start": [110,71],
      "target": 0.8,
      "time": 960,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 118,
      "zones": {}
    },
    {
      "bonus2": 80600,
      "bonus3": 119300,
      "bounds": [-20,-14,392,270],
      "cells": 99211,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [9,8.5]
      ],
      "desc": "六栋四层家属公寓，楼间是车棚、托儿所、开水房。",
      "group": "生活",
      "id": "familyA",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "家属区 A",
      "needs": {},
      "no": 52,
      "pay": 322500,
      "pieces": [
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 10,
          "y": 16
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 22,
          "y": 16
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_03",
          "x": 34,
          "y": 16
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 46,
          "y": 16
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 10,
          "y": 32
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_03",
          "x": 22,
          "y": 32
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 56.5,
          "y": 11.5
        },
        {
          "cells": 1695,
          "label": "开水房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 62.5,
          "y": 23.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 56.5,
          "y": 41.5
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 7.5,
          "y": 44.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 7.5,
          "y": 52.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 37.5,
          "y": 52.5
        },
        {
          "cells": 8521,
          "label": "托儿所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 55.5,
          "y": 53.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 25.5,
          "y": 55.5
        }
      ],
      "region": [6,10,64,56],
      "start": [38,7],
      "target": 0.8,
      "time": 990,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 120,
      "zones": {}
    },
    {
      "bonus2": 85500,
      "bonus3": 126500,
      "bounds": [-20,-14,392,270],
      "cells": 143659,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [9,72.5]
      ],
      "desc": "两栋板楼、一栋 L 形楼和一圈小平房。",
      "group": "生活",
      "id": "familyB",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "家属区 B",
      "needs": {},
      "no": 53,
      "pay": 342000,
      "pieces": [
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 10,
          "y": 80
        },
        {
          "cells": 33133,
          "label": "板楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 32,
          "y": 80
        },
        {
          "cells": 41345,
          "label": "L 形楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_02",
          "x": 10,
          "y": 100
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 52.5,
          "y": 75.5
        },
        {
          "cells": 2363,
          "label": "医务室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 60.5,
          "y": 78.5
        },
        {
          "cells": 1847,
          "label": "垃圾房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 62.5,
          "y": 90.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 39.5,
          "y": 93.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 51.5,
          "y": 95.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 56.5,
          "y": 107.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 33.5,
          "y": 111.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 44.5,
          "y": 116.5
        },
        {
          "cells": 5075,
          "label": "活动室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 59.5,
          "y": 116.5
        },
        {
          "cells": 5075,
          "label": "小卖部",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 14.5,
          "y": 119.5
        },
        {
          "cells": 2368,
          "d": 4,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "车棚",
          "main": false,
          "w": 14,
          "x": 28.5,
          "y": 124.5
        }
      ],
      "region": [6,74,64,56],
      "start": [38,71],
      "target": 0.8,
      "time": 1140,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 122,
      "zones": {}
    },
    {
      "bonus2": 90600,
      "bonus3": 134100,
      "bounds": [-20,-14,392,270],
      "cells": 72840,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [153,136.5]
      ],
      "desc": "60 米大烟囱（定制）、锅炉房、煤棚和一圈泵房储罐。东边 49 号铸造车间地块已经拆平——烟囱朝东倒进那片空地。",
      "group": "生产",
      "id": "boiler",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "锅炉房与大烟囱",
      "needs": [49],
      "no": 54,
      "notes": "借邻居空地当倒塌区。",
      "pay": 362500,
      "pieces": [
        {
          "cells": 7252,
          "label": "锅炉房",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 154,
          "y": 144
        },
        {
          "cells": 5519,
          "cx": 206,
          "cy": 168,
          "gen": "cylinder",
          "grid": 0.5,
          "h": 60,
          "label": "60m",
          "main": true,
          "r": 3.5,
          "style": "chimney"
        },
        {
          "cells": 8704,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3.3,
          "label": "煤棚",
          "main": true,
          "w": 20,
          "x": 154,
          "y": 170
        },
        {
          "cells": 2363,
          "label": "空压站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 177.5,
          "y": 139.5
        },
        {
          "cells": 3304,
          "cx": 194.25,
          "cy": 141.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 3304,
          "cx": 207.25,
          "cy": 141.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 7252,
          "label": "维修车间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 180.5,
          "y": 147.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 206.5,
          "y": 149.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 186.5,
          "y": 166.5
        },
        {
          "cells": 2363,
          "label": "泵房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 204.5,
          "y": 177.5
        },
        {
          "cells": 16703,
          "label": "化验室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 187.5,
          "y": 178.5
        },
        {
          "cells": 4288,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 14,
          "x": 154.5,
          "y": 184.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 177.5,
          "y": 186.5
        },
        {
          "cells": 2912,
          "d": 3,
          "gen": "canopy",
          "grid": 0.25,
          "h": 8,
          "label": "传送廊",
          "main": false,
          "w": 22,
          "x": 189.5,
          "y": 189.5
        }
      ],
      "region": [150,138,64,56],
      "special": "topple",
      "start": [182,135],
      "target": 0.8,
      "time": 870,
      "timeStar": 0.2,
      "tools": "电锤、炸药",
      "unlock": 125,
      "zones": [
        ["rect",209,165,68,7]
      ]
    },
    {
      "bonus2": 96100,
      "bonus3": 142300,
      "bounds": [-20,-14,392,270],
      "cells": 63222,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [225,200.5]
      ],
      "desc": "两座城市包水塔和泵站。西塔朝南倒进 49 号空地，东塔朝东倒进 44 号空地。",
      "group": "生产",
      "id": "watertower",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "水塔与泵房",
      "needs": [44,49],
      "no": 55,
      "pay": 384500,
      "pieces": [
        {
          "cells": 6676,
          "label": "水塔",
          "main": true,
          "rot": 0,
          "syn": "SM_Prop_WaterTower_01",
          "x": 228,
          "y": 212
        },
        {
          "cells": 6676,
          "label": "水塔",
          "main": true,
          "rot": 0,
          "syn": "SM_Prop_WaterTower_01",
          "x": 266,
          "y": 212
        },
        {
          "cells": 5486,
          "label": "泵房",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 240,
          "y": 236
        },
        {
          "cells": 3457,
          "label": "变电所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 239.5,
          "y": 203.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 255.5,
          "y": 203.5
        },
        {
          "cells": 3304,
          "cx": 278.25,
          "cy": 205.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 7252,
          "label": "附属车间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 238.5,
          "y": 211.5
        },
        {
          "cells": 3304,
          "cx": 225.25,
          "cy": 225.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 7252,
          "label": "维修车间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 269.5,
          "y": 225.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 223.5,
          "y": 233.5
        },
        {
          "cells": 4288,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 8,
          "x": 275.5,
          "y": 242.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 223.5,
          "y": 247.5
        },
        {
          "cells": 4288,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 14,
          "x": 240.5,
          "y": 248.5
        },
        {
          "cells": 2363,
          "label": "泵房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 264.5,
          "y": 250.5
        }
      ],
      "region": [222,202,64,56],
      "special": "topple",
      "start": [254,199],
      "target": 0.8,
      "time": 840,
      "timeStar": 0.2,
      "tools": "电锤、炸药",
      "unlock": 128,
      "zones": [
        ["rect",229,186,6,24],
        ["rect",274,213,24,6]
      ]
    },
    {
      "bonus2": 101900,
      "bonus3": 150800,
      "bounds": [-20,-14,392,270],
      "cells": 58602,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [297,72.5]
      ],
      "desc": "厂里的铁路货运站台：长雨棚、方楼信号楼、货运仓库。",
      "group": "仓储",
      "id": "rail",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "铁路专用线站台",
      "needs": {},
      "no": 56,
      "pay": 407500,
      "pieces": [
        {
          "cells": 7200,
          "d": 52,
          "gen": "canopy",
          "grid": 0.5,
          "h": 3.3,
          "label": "货台雨棚",
          "main": true,
          "w": 16,
          "x": 338,
          "y": 76
        },
        {
          "cells": 7252,
          "label": "货运仓库",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 298,
          "y": 80
        },
        {
          "cells": 15214,
          "label": "信号楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeSquare_01",
          "x": 316,
          "y": 104
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 314.5,
          "y": 75.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 325.5,
          "y": 75.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 321.5,
          "y": 83.5
        },
        {
          "cells": 5486,
          "label": "仓库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 303.5,
          "y": 100.5
        },
        {
          "cells": 5440,
          "d": 18,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 8,
          "x": 326.5,
          "y": 101.5
        },
        {
          "cells": 1847,
          "label": "地磅房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 295.5,
          "y": 103.5
        },
        {
          "cells": 5440,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 18,
          "x": 302.5,
          "y": 120.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 322.5,
          "y": 122.5
        }
      ],
      "region": [294,74,64,56],
      "start": [326,71],
      "target": 0.8,
      "time": 840,
      "timeStar": 0.2,
      "tools": "切割机、挖掘机",
      "unlock": 130,
      "zones": {}
    },
    {
      "bonus2": 108000,
      "bonus3": 159800,
      "bounds": [-20,-14,392,270],
      "cells": 136078,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [81,200.5]
      ],
      "desc": "八角研究楼、测试楼（3 楼连廊）、实验楼和一圈配套。",
      "group": "办公",
      "id": "lab",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "研究所",
      "needs": {},
      "no": 57,
      "pay": 432000,
      "pieces": [
        {
          "cells": 23809,
          "label": "研究楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOctagon_01",
          "x": 82,
          "y": 208
        },
        {
          "cells": 3677,
          "d": 12.5,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "连廊",
          "main": true,
          "w": 4,
          "x": 86,
          "y": 219.5,
          "z0": 2
        },
        {
          "cells": 28809,
          "label": "测试楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 82,
          "y": 232
        },
        {
          "cells": 28809,
          "label": "实验楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 98.5,
          "y": 203.5
        },
        {
          "cells": 1847,
          "label": "门卫",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 112.5,
          "y": 203.5
        },
        {
          "cells": 16703,
          "label": "化验室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 126.5,
          "y": 203.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 128.5,
          "y": 218.5
        },
        {
          "cells": 7252,
          "label": "附属车间",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 125.5,
          "y": 224.5
        },
        {
          "cells": 7252,
          "label": "附属车间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 103.5,
          "y": 231.5
        },
        {
          "cells": 5075,
          "label": "活动室",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 131.5,
          "y": 244.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 91.5,
          "y": 247.5
        },
        {
          "cells": 2363,
          "label": "空压站",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 107.5,
          "y": 248.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 119.5,
          "y": 250.5
        },
        {
          "cells": 3304,
          "cx": 81.25,
          "cy": 252.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        }
      ],
      "region": [78,202,64,56],
      "special": "bridge",
      "start": [110,199],
      "target": 0.8,
      "time": 1110,
      "timeStar": 0.2,
      "tools": "长臂拆楼机、液压剪",
      "unlock": 132,
      "zones": {}
    },
    {
      "bonus2": 114400,
      "bonus3": 169300,
      "bounds": [-20,-14,392,270],
      "cells": 78352,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [153,200.5]
      ],
      "desc": "45 米双曲线冷却塔（定制）和循环泵房、变电所。塔脚一圈贴炸药，原地坐塌。",
      "group": "生产",
      "id": "cooling",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "冷却塔",
      "needs": {},
      "no": 58,
      "pay": 457500,
      "pieces": [
        {
          "cells": 38923,
          "cx": 174,
          "cy": 228,
          "gen": "cooling",
          "grid": 0.5,
          "h": 45,
          "label": "冷却塔 45m",
          "main": true,
          "r": 17
        },
        {
          "cells": 2363,
          "label": "泵房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 200.5,
          "y": 203.5
        },
        {
          "cells": 3457,
          "label": "变电所",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 200.5,
          "y": 220.5
        },
        {
          "cells": 5486,
          "label": "模具库",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 194.5,
          "y": 230.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 206.5,
          "y": 234.5
        },
        {
          "cells": 3304,
          "cx": 153.25,
          "cy": 237.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 16703,
          "label": "化验室",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 197.5,
          "y": 247.5
        },
        {
          "cells": 2363,
          "label": "空压站",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 171.5,
          "y": 248.5
        },
        {
          "cells": 2363,
          "label": "泵房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 182.5,
          "y": 248.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 161.5,
          "y": 250.5
        }
      ],
      "region": [150,202,64,56],
      "special": "blast",
      "start": [182,199],
      "target": 0.8,
      "time": 900,
      "timeStar": 0.2,
      "tools": "炸药",
      "unlock": 135,
      "zones": {}
    },
    {
      "bonus2": 121200,
      "bonus3": 179400,
      "bounds": [-20,-14,392,270],
      "cells": 73086,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [297,136.5]
      ],
      "desc": "全厂最大的总装车间（定制），三跨钢结构 16 米高；周围变电所、空压站、料棚。",
      "group": "生产",
      "id": "assembly",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "总装车间",
      "needs": {},
      "no": 59,
      "pay": 485000,
      "pieces": [
        {
          "cells": 43701,
          "d": 34,
          "gen": "hall",
          "grid": 0.5,
          "h": 16,
          "label": "总装 16m",
          "main": true,
          "w": 46,
          "x": 298,
          "y": 144
        },
        {
          "cells": 3304,
          "cx": 354.25,
          "cy": 141.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 5440,
          "d": 18,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "装卸雨棚",
          "main": false,
          "w": 8,
          "x": 348.5,
          "y": 146.5
        },
        {
          "cells": 1695,
          "label": "工具间",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 350.5,
          "y": 167.5
        },
        {
          "cells": 3304,
          "cx": 354.25,
          "cy": 180.25,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 9,
          "label": "储罐",
          "main": false,
          "r": 3.5,
          "style": "tank"
        },
        {
          "cells": 3457,
          "label": "变电所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 299.5,
          "y": 180.5
        },
        {
          "cells": 1840,
          "d": 12,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 3.5,
          "x": 334.5,
          "y": 180.5
        },
        {
          "cells": 1847,
          "label": "油库",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 340.5,
          "y": 183.5
        },
        {
          "cells": 4288,
          "d": 8,
          "gen": "canopy",
          "grid": 0.25,
          "h": 6,
          "label": "料棚",
          "main": false,
          "w": 14,
          "x": 318.5,
          "y": 184.5
        },
        {
          "cells": 2363,
          "label": "空压站",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 348.5,
          "y": 184.5
        },
        {
          "cells": 1847,
          "label": "厕所",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 308.5,
          "y": 186.5
        }
      ],
      "region": [294,138,64,56],
      "start": [326,135],
      "target": 0.8,
      "time": 870,
      "timeStar": 0.2,
      "tools": "切割机、铁球吊车",
      "unlock": 138,
      "zones": {}
    },
    {
      "bonus2": 128600,
      "bonus3": 190400,
      "bounds": [-20,-14,392,270],
      "cells": 78202,
      "chapter": 4,
      "clearTarget": 0.7,
      "client": "向阳机械厂改造指挥部",
      "crushers": [
        [153,72.5]
      ],
      "desc": "第四章收官：厂区正中的主楼、定制钟楼和两边配楼。钟楼倒在主楼废墟上。",
      "group": "地标",
      "id": "clock",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "park",
      "name": "钟楼主楼（收官）",
      "needs": {},
      "no": 60,
      "pay": 514500,
      "pieces": [
        {
          "cells": 17322,
          "label": "主楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_CityHall_01",
          "x": 174,
          "y": 80
        },
        {
          "cells": 9236,
          "d": 8,
          "f": 12,
          "gen": "clock",
          "grid": 0.5,
          "label": "钟楼 12F",
          "main": true,
          "w": 8,
          "x": 178,
          "y": 94
        },
        {
          "cells": 16703,
          "label": "小写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 154,
          "y": 104
        },
        {
          "cells": 16703,
          "label": "小写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 200,
          "y": 104
        },
        {
          "cells": 672,
          "d": 10,
          "gen": "canopy",
          "grid": 0.25,
          "h": 2.5,
          "label": "宣传栏",
          "main": false,
          "w": 1,
          "x": 155.5,
          "y": 75.5
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 197.5,
          "y": 75.5
        },
        {
          "cells": 1120,
          "d": 5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 4,
          "label": "景观亭",
          "main": false,
          "w": 5,
          "x": 207.5,
          "y": 78.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 203.5,
          "y": 87.5
        },
        {
          "cells": 748,
          "d": 2.5,
          "f": 1,
          "gen": "box",
          "grid": 0.25,
          "h": 3,
          "label": "岗亭",
          "main": false,
          "w": 2.5,
          "x": 151.5,
          "y": 88.5
        },
        {
          "cells": 3457,
          "label": "库房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 151.5,
          "y": 116.5
        },
        {
          "cells": 672,
          "d": 10,
          "gen": "canopy",
          "grid": 0.25,
          "h": 2.5,
          "label": "宣传栏",
          "main": false,
          "w": 1,
          "x": 210.5,
          "y": 118.5
        },
        {
          "cells": 3643,
          "label": "平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 165.5,
          "y": 119.5
        },
        {
          "cells": 1695,
          "label": "配电房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 198.5,
          "y": 122.5
        },
        {
          "cells": 1840,
          "d": 3.5,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3,
          "label": "自行车棚",
          "main": false,
          "w": 12,
          "x": 151.5,
          "y": 124.5
        }
      ],
      "region": [150,74,64,56],
      "special": "blast",
      "start": [182,71],
      "target": 0.8,
      "time": 900,
      "timeStar": 0.2,
      "tools": "炸药、长臂拆楼机",
      "unlock": 140,
      "zones": {}
    },
    {
      "bonus2": 136200,
      "bonus3": 201600,
      "bounds": [-20,-14,556,400],
      "cells": 207560,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "清河镇人民政府",
      "crushers": [
        [11,10.5]
      ],
      "desc": "进镇第一单：镇口加油站、汽修厂和沿国道的一片铺面民房。",
      "id": "gas",
      "lanes": [
        [8,48,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "镇口",
      "needs": {},
      "no": 61,
      "notes": "小镇地图开放。",
      "pay": 545000,
      "pieces": [
        {
          "cells": 11968,
          "d": 14,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3.3,
          "label": "加油罩棚",
          "main": true,
          "w": 24,
          "x": 14,
          "y": 18
        },
        {
          "cells": 5075,
          "label": "便利店",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 42,
          "y": 18
        },
        {
          "cells": 7252,
          "label": "汽修厂",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 68,
          "y": 18
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_06",
          "x": 53.2,
          "y": 13.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 84.2,
          "y": 13.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 96.2,
          "y": 13.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 54.2,
          "y": 24.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 93.2,
          "y": 32.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 9.2,
          "y": 34.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 64.2,
          "y": 36.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 21.2,
          "y": 37.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 31.2,
          "y": 37.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 47.2,
          "y": 37.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 77.2,
          "y": 37.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 31.2,
          "y": 54.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 41.2,
          "y": 54.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 54.2,
          "y": 54.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 66.2,
          "y": 54.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 77.2,
          "y": 54.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 93.2,
          "y": 61.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 9.2,
          "y": 62.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 31.2,
          "y": 73.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 69.2,
          "y": 73.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 92.2,
          "y": 73.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 9.2,
          "y": 77.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 21.2,
          "y": 77.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 48.2,
          "y": 77.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 81.2,
          "y": 77.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 61.2,
          "y": 79.2
        }
      ],
      "region": [8,12,96,76],
      "start": [56,8],
      "target": 0.8,
      "time": 1410,
      "timeStar": 0.2,
      "tools": "大锤、挖掘机",
      "unlock": 142,
      "zones": {}
    },
    {
      "bonus2": 144500,
      "bonus3": 213900,
      "bounds": [-20,-14,556,400],
      "cells": 232754,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "老街改造办",
      "crushers": [
        [223,96.5]
      ],
      "desc": "老街东段铺面和后面的小院。",
      "id": "oldE",
      "lanes": [
        [220,134,96,5]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "老街东段",
      "needs": {},
      "no": 62,
      "pay": 578000,
      "pieces": [
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 236.2,
          "y": 99.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 248.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 260.2,
          "y": 99.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_06",
          "x": 273.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 284.2,
          "y": 99.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 298.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 221.2,
          "y": 100.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 221.2,
          "y": 113.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 305.2,
          "y": 116.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 221.2,
          "y": 121.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 237.2,
          "y": 123.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 247.2,
          "y": 124.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 267.2,
          "y": 124.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 284.2,
          "y": 124.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 306.2,
          "y": 126.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_03",
          "x": 245.2,
          "y": 141.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_02",
          "x": 261.2,
          "y": 141.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_02",
          "x": 276.2,
          "y": 141.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 294.2,
          "y": 141.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 305.2,
          "y": 147.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 221.2,
          "y": 150.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 244.2,
          "y": 159.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 305.2,
          "y": 159.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 221.2,
          "y": 163.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_03",
          "x": 233.2,
          "y": 163.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 258.2,
          "y": 163.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 272.2,
          "y": 163.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 288.2,
          "y": 163.2
        }
      ],
      "region": [220,98,96,76],
      "start": [268,94],
      "target": 0.8,
      "time": 1500,
      "timeStar": 0.2,
      "tools": "撬棍、挖掘机",
      "unlock": 145,
      "zones": {}
    },
    {
      "bonus2": 153100,
      "bonus3": 226600,
      "bounds": [-20,-14,556,400],
      "cells": 221790,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "老街改造办",
      "crushers": [
        [117,96.5]
      ],
      "desc": "老街西段，一排排铺面和楼上住家。",
      "id": "oldW",
      "lanes": [
        [114,134,96,5]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "老街西段",
      "needs": {},
      "no": 63,
      "pay": 612500,
      "pieces": [
        {
          "cells": 5075,
          "label": "小店",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 116.2,
          "y": 99.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 128.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 139.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 153.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 171.2,
          "y": 99.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 186.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 194.2,
          "y": 99.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 115.2,
          "y": 110.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 195.2,
          "y": 112.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 169.2,
          "y": 120.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 126.2,
          "y": 123.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 142.2,
          "y": 123.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 155.2,
          "y": 123.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 180.2,
          "y": 123.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 199.2,
          "y": 124.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 132.2,
          "y": 141.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 147.2,
          "y": 141.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 162.2,
          "y": 141.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 177.2,
          "y": 141.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 189.2,
          "y": 141.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 115.2,
          "y": 147.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 199.2,
          "y": 149.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 164.2,
          "y": 159.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 185.2,
          "y": 160.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 115.2,
          "y": 161.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 149.2,
          "y": 161.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 137.2,
          "y": 163.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 199.2,
          "y": 165.2
        }
      ],
      "region": [114,98,96,76],
      "start": [162,94],
      "target": 0.8,
      "time": 1440,
      "timeStar": 0.2,
      "tools": "撬棍、挖掘机",
      "unlock": 148,
      "zones": {}
    },
    {
      "bonus2": 162400,
      "bonus3": 240300,
      "bounds": [-20,-14,556,400],
      "cells": 192478,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "清河镇人民政府",
      "crushers": [
        [329,96.5]
      ],
      "desc": "老供销社、邮电所和周围的铺面民房。",
      "id": "coop",
      "lanes": [
        [326,134,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "供销社片",
      "needs": {},
      "no": 64,
      "pay": 649500,
      "pieces": [
        {
          "cells": 25879,
          "label": "供销社",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 330,
          "y": 104
        },
        {
          "cells": 16703,
          "label": "邮电所",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 368,
          "y": 104
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 379.2,
          "y": 99.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 392.2,
          "y": 99.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 404.2,
          "y": 99.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 411.2,
          "y": 113.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 327.2,
          "y": 120.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 359.2,
          "y": 120.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 346.2,
          "y": 123.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 372.2,
          "y": 123.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 386.2,
          "y": 124.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 406.2,
          "y": 124.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 345.2,
          "y": 140.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 358.2,
          "y": 140.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 372.2,
          "y": 140.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 381.2,
          "y": 140.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 396.2,
          "y": 140.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 327.2,
          "y": 143.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 411.2,
          "y": 143.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 383.2,
          "y": 159.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 327.2,
          "y": 160.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 407.2,
          "y": 160.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 349.2,
          "y": 163.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 360.2,
          "y": 163.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 371.2,
          "y": 163.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_04",
          "x": 395.2,
          "y": 163.2
        }
      ],
      "region": [326,98,96,76],
      "start": [374,94],
      "target": 0.8,
      "time": 1350,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 150,
      "zones": {}
    },
    {
      "bonus2": 172000,
      "bonus3": 254600,
      "bounds": [-20,-14,556,400],
      "cells": 153592,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "卫健委",
      "crushers": [
        [435,182.5]
      ],
      "desc": "门诊楼、住院楼（2 楼连廊）、锅炉房和周围民房。",
      "id": "clinic",
      "lanes": [
        [494,184,4,76]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "卫生院片",
      "needs": {},
      "no": 65,
      "pay": 688000,
      "pieces": [
        {
          "cells": 14813,
          "label": "门诊",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 436,
          "y": 190
        },
        {
          "cells": 5486,
          "label": "锅炉房",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 476,
          "y": 190
        },
        {
          "cells": 3677,
          "d": 12.5,
          "f": 1,
          "gen": "link",
          "grid": 0.25,
          "label": "连廊",
          "main": true,
          "w": 4,
          "x": 440,
          "y": 201.5,
          "z0": 1
        },
        {
          "cells": 33133,
          "label": "住院",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 436,
          "y": 214
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 451.2,
          "y": 185.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 464.2,
          "y": 185.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 500.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 514.2,
          "y": 185.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 500.2,
          "y": 202.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 486.2,
          "y": 205.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 519.2,
          "y": 205.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 500.2,
          "y": 213.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 519.2,
          "y": 218.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 484.2,
          "y": 227.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 433.2,
          "y": 229.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 518.2,
          "y": 230.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 500.2,
          "y": 231.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 517.2,
          "y": 241.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 448.2,
          "y": 247.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 433.2,
          "y": 248.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_06",
          "x": 477.2,
          "y": 249.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_04",
          "x": 505.2,
          "y": 249.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 468.2,
          "y": 251.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 519.2,
          "y": 252.2
        }
      ],
      "region": [432,184,96,76],
      "special": "bridge",
      "start": [480,180],
      "target": 0.8,
      "time": 1200,
      "timeStar": 0.2,
      "tools": "风镐、液压剪",
      "unlock": 152,
      "zones": {}
    },
    {
      "bonus2": 182400,
      "bonus3": 269900,
      "bounds": [-20,-14,556,400],
      "cells": 211901,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "教育局",
      "crushers": [
        [117,182.5]
      ],
      "desc": "两栋教学楼、宿舍、食堂和看台，外面一圈民房。",
      "id": "school",
      "lanes": [
        [160,184,4,46]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "镇中学片",
      "needs": {},
      "no": 66,
      "pay": 729500,
      "pieces": [
        {
          "cells": 7252,
          "label": "食堂",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 118,
          "y": 190
        },
        {
          "cells": 2688,
          "d": 4,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3.3,
          "label": "看台",
          "main": true,
          "w": 16,
          "x": 142,
          "y": 192
        },
        {
          "cells": 33133,
          "label": "宿舍",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 194,
          "y": 218
        },
        {
          "cells": 33133,
          "label": "教学楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 118,
          "y": 234
        },
        {
          "cells": 33133,
          "label": "教学楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_Block_01",
          "x": 138,
          "y": 234
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 134.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 167.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 179.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 193.2,
          "y": 185.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 147.2,
          "y": 202.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 199.2,
          "y": 204.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 166.2,
          "y": 209.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 115.2,
          "y": 214.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_04",
          "x": 149.2,
          "y": 220.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 166.2,
          "y": 224.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 115.2,
          "y": 226.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 163.2,
          "y": 232.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 199.2,
          "y": 238.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 186.2,
          "y": 246.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 115.2,
          "y": 247.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 158.2,
          "y": 247.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 134.2,
          "y": 249.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 145.2,
          "y": 249.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 199.2,
          "y": 249.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 173.2,
          "y": 252.2
        }
      ],
      "region": [114,184,96,76],
      "start": [162,180],
      "target": 0.8,
      "time": 1410,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 155,
      "zones": {}
    },
    {
      "bonus2": 193400,
      "bonus3": 286200,
      "bounds": [-20,-14,556,400],
      "cells": 204065,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "市场监管所",
      "crushers": [
        [11,310.5]
      ],
      "desc": "钢架大棚农贸市场（定制）、摊位楼和周围铺面。",
      "id": "market",
      "lanes": [
        [8,332,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "农贸市场片",
      "needs": {},
      "no": 67,
      "pay": 773500,
      "pieces": [
        {
          "cells": 19906,
          "d": 30,
          "gen": "hall",
          "grid": 0.5,
          "h": 8,
          "label": "大棚 8m",
          "main": true,
          "w": 40,
          "x": 14,
          "y": 342
        },
        {
          "cells": 5486,
          "label": "摊位楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 58,
          "y": 342
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 11.2,
          "y": 313.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 27.2,
          "y": 313.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 38.2,
          "y": 313.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 58.2,
          "y": 313.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 79.2,
          "y": 313.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 94.2,
          "y": 313.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 93.2,
          "y": 321.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 79.2,
          "y": 338.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 93.2,
          "y": 340.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 73.2,
          "y": 350.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 61.2,
          "y": 353.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 93.2,
          "y": 353.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 83.2,
          "y": 357.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 93.2,
          "y": 366.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 62.2,
          "y": 369.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 78.2,
          "y": 369.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 9.2,
          "y": 377.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 26.2,
          "y": 377.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 39.2,
          "y": 377.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 55.2,
          "y": 377.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 70.2,
          "y": 377.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 85.2,
          "y": 377.2
        }
      ],
      "region": [8,312,96,76],
      "start": [56,308],
      "target": 0.8,
      "time": 1380,
      "timeStar": 0.2,
      "tools": "切割机、挖掘机",
      "unlock": 158,
      "zones": {}
    },
    {
      "bonus2": 204900,
      "bonus3": 303200,
      "bounds": [-20,-14,556,400],
      "cells": 153457,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "粮食局",
      "crushers": [
        [435,10.5]
      ],
      "desc": "四座圆粮仓（定制）、粮站和一座水塔，旁边一片民房。水塔朝西倒进晒场。",
      "id": "grain",
      "lanes": [
        [432,48,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "粮站片",
      "needs": {},
      "no": 68,
      "pay": 819500,
      "pieces": [
        {
          "cells": 3457,
          "label": "粮站",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 436,
          "y": 18
        },
        {
          "cells": 6676,
          "label": "水塔",
          "main": true,
          "rot": 0,
          "syn": "SM_Prop_WaterTower_01",
          "x": 516,
          "y": 70
        },
        {
          "cells": 8421,
          "cx": 442,
          "cy": 74,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 16,
          "label": "粮仓",
          "main": true,
          "r": 5,
          "style": "silo"
        },
        {
          "cells": 8421,
          "cx": 455,
          "cy": 74,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 16,
          "label": "粮仓",
          "main": true,
          "r": 5,
          "style": "silo"
        },
        {
          "cells": 8421,
          "cx": 468,
          "cy": 74,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 16,
          "label": "粮仓",
          "main": true,
          "r": 5,
          "style": "silo"
        },
        {
          "cells": 8421,
          "cx": 481,
          "cy": 74,
          "gen": "cylinder",
          "grid": 0.25,
          "h": 16,
          "label": "粮仓",
          "main": true,
          "r": 5,
          "style": "silo"
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 452.2,
          "y": 13.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 463.2,
          "y": 13.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 473.2,
          "y": 13.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 484.2,
          "y": 13.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 494.2,
          "y": 13.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 508.2,
          "y": 13.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 521.2,
          "y": 14.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 433.2,
          "y": 32.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 479.2,
          "y": 35.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 513.2,
          "y": 35.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 450.2,
          "y": 36.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 462.2,
          "y": 36.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 500.2,
          "y": 36.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_04",
          "x": 449.2,
          "y": 54.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 464.2,
          "y": 54.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_06",
          "x": 433.2,
          "y": 56.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 517.2,
          "y": 57.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 488.2,
          "y": 79.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 505.2,
          "y": 79.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 517.2,
          "y": 79.2
        }
      ],
      "region": [432,12,96,76],
      "special": "topple",
      "start": [480,8],
      "target": 0.8,
      "time": 1200,
      "timeStar": 0.2,
      "tools": "电锤、挖掘机",
      "unlock": 160,
      "zones": [
        ["rect",490,71,25,6]
      ]
    },
    {
      "bonus2": 217200,
      "bonus3": 321500,
      "bounds": [-20,-14,556,400],
      "cells": 180393,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "交通局",
      "crushers": [
        [117,310.5]
      ],
      "desc": "河边五座码头仓库、伸进河里的栈桥和后面的工人宿舍。",
      "id": "dock",
      "lanes": [
        [114,342,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "老码头片",
      "needs": {},
      "no": 69,
      "pay": 869000,
      "pieces": [
        {
          "cells": 6464,
          "d": 28,
          "gen": "deck",
          "grid": 0.25,
          "h": 1,
          "label": "栈桥",
          "main": true,
          "w": 6,
          "x": 144,
          "y": 286,
          "z0": 0
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 116,
          "y": 318
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 131.5,
          "y": 318
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 147,
          "y": 318
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 162.5,
          "y": 318
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 178,
          "y": 318
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 194.2,
          "y": 313.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 197.2,
          "y": 325.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 115.2,
          "y": 329.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 179.2,
          "y": 330.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 140.2,
          "y": 334.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 157.2,
          "y": 334.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 132.2,
          "y": 348.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 142.2,
          "y": 348.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 158.2,
          "y": 348.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 169.2,
          "y": 348.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 185.2,
          "y": 348.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 196.2,
          "y": 350.2
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 115.2,
          "y": 354.2
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 194.2,
          "y": 358.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 146.2,
          "y": 373.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 115.2,
          "y": 374.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 130.2,
          "y": 374.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 159.2,
          "y": 375.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 177.2,
          "y": 375.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 195.2,
          "y": 376.2
        }
      ],
      "region": [114,312,96,76],
      "start": [162,308],
      "target": 0.8,
      "time": 1290,
      "timeStar": 0.2,
      "tools": "挖掘机、切割机",
      "unlock": 162,
      "zones": {}
    },
    {
      "bonus2": 230200,
      "bonus3": 340800,
      "bounds": [-20,-14,556,400],
      "cells": 218541,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "文旅局",
      "crushers": [
        [329,310.5]
      ],
      "desc": "老电影院、文化站和院里的古戏台（定制文物，必须保留），外面是铺面。",
      "id": "cinema",
      "lanes": [
        [326,358,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "老电影院片",
      "needs": {},
      "no": 70,
      "notes": "精准：古戏台零损伤。",
      "pay": 921000,
      "pieces": [
        {
          "cells": 14813,
          "label": "文化站",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 360,
          "y": 320
        },
        {
          "cells": 17322,
          "label": "影院",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_CityHall_01",
          "x": 332,
          "y": 322
        },
        {
          "cells": 10011,
          "d": 12,
          "gen": "stage",
          "grid": 0.25,
          "keep": true,
          "label": "古戏台",
          "main": true,
          "w": 16,
          "x": 362,
          "y": 340
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 330.2,
          "y": 313.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_03",
          "x": 350.2,
          "y": 313.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 377.2,
          "y": 313.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 395.2,
          "y": 313.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 407.2,
          "y": 313.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 411.2,
          "y": 326.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 411.2,
          "y": 337.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 327.2,
          "y": 342.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 349.2,
          "y": 347.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 383.2,
          "y": 347.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 393.2,
          "y": 347.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_02",
          "x": 340.2,
          "y": 364.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 351.2,
          "y": 364.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 368.2,
          "y": 364.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 380.2,
          "y": 364.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 392.2,
          "y": 364.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 327.2,
          "y": 367.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 402.2,
          "y": 373.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_06",
          "x": 345.2,
          "y": 375.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 357.2,
          "y": 377.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 371.2,
          "y": 377.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 387.2,
          "y": 377.2
        }
      ],
      "region": [326,312,96,76],
      "special": "precision",
      "start": [374,308],
      "target": 0.8,
      "time": 1440,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 165,
      "zones": {}
    },
    {
      "bonus2": 244100,
      "bonus3": 361300,
      "bounds": [-20,-14,556,400],
      "cells": 131909,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "城东街道",
      "crushers": [
        [435,96.5]
      ],
      "desc": "三十栋自建房。",
      "id": "resE",
      "lanes": [
        [432,122,96,3.5],
        [432,148,96,3.5]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "居民区（东）",
      "needs": {},
      "no": 71,
      "pay": 976500,
      "pieces": [
        {
          "cells": 2363,
          "label": "平房1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 433.2,
          "y": 99.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 442.2,
          "y": 99.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 461.2,
          "y": 99.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 474.2,
          "y": 99.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 485.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 493.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 510.2,
          "y": 99.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 433.2,
          "y": 111.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 519.2,
          "y": 114.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 454.2,
          "y": 127.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 473.2,
          "y": 127.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 486.2,
          "y": 127.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 496.2,
          "y": 127.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 505.2,
          "y": 127.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 519.2,
          "y": 133.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 433.2,
          "y": 134.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 446.2,
          "y": 153.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 459.2,
          "y": 153.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 473.2,
          "y": 153.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 483.2,
          "y": 153.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 492.2,
          "y": 153.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 500.2,
          "y": 153.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 433.2,
          "y": 155.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 517.2,
          "y": 160.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 450.2,
          "y": 163.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 463.2,
          "y": 163.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 480.2,
          "y": 164.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 494.2,
          "y": 164.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 504.2,
          "y": 165.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 436.2,
          "y": 167.2
        }
      ],
      "region": [432,98,96,76],
      "start": [480,94],
      "target": 0.8,
      "time": 1110,
      "timeStar": 0.2,
      "tools": "大锤、挖掘机",
      "unlock": 168,
      "zones": {}
    },
    {
      "bonus2": 258800,
      "bonus3": 383000,
      "bounds": [-20,-14,556,400],
      "cells": 177218,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "城西街道",
      "crushers": [
        [11,96.5]
      ],
      "desc": "三十栋一二层自建房，巷子窄。",
      "id": "resW",
      "lanes": [
        [8,122,96,3.5],
        [8,148,96,3.5]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "居民区（西）",
      "needs": {},
      "no": 72,
      "pay": 1035000,
      "pieces": [
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 18.2,
          "y": 99.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 29.2,
          "y": 99.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 40.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 64.2,
          "y": 99.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 78.2,
          "y": 99.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 90.2,
          "y": 99.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 9.2,
          "y": 106.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 39.2,
          "y": 114.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 52.2,
          "y": 114.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 95.2,
          "y": 114.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_06",
          "x": 26.2,
          "y": 127.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_06",
          "x": 42.2,
          "y": 127.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 55.2,
          "y": 127.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 70.2,
          "y": 127.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 83.2,
          "y": 127.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 95.2,
          "y": 127.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 9.2,
          "y": 132.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 95.2,
          "y": 140.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 23.2,
          "y": 153.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 40.2,
          "y": 153.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 53.2,
          "y": 153.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 68.2,
          "y": 153.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 77.2,
          "y": 153.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 90.2,
          "y": 153.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 9.2,
          "y": 160.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 26.2,
          "y": 163.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 37.2,
          "y": 163.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 88.2,
          "y": 163.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 75.2,
          "y": 165.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 51.2,
          "y": 167.2
        }
      ],
      "region": [8,98,96,76],
      "start": [56,94],
      "target": 0.8,
      "time": 1290,
      "timeStar": 0.2,
      "tools": "大锤、挖掘机",
      "unlock": 170,
      "zones": {}
    },
    {
      "bonus2": 274200,
      "bonus3": 405900,
      "bounds": [-20,-14,556,400],
      "cells": 190148,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "清河镇人民政府",
      "crushers": [
        [329,182.5]
      ],
      "desc": "镇政府大院四栋楼，外面一圈民房铺面。",
      "id": "gov",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "town",
      "name": "镇政府片",
      "needs": {},
      "no": 73,
      "pay": 1097000,
      "pieces": [
        {
          "cells": 1847,
          "label": "门卫",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 370,
          "y": 206
        },
        {
          "cells": 16703,
          "label": "小写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 344,
          "y": 208
        },
        {
          "cells": 16703,
          "label": "小写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 392,
          "y": 208
        },
        {
          "cells": 17322,
          "label": "政府楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_CityHall_01",
          "x": 366,
          "y": 230
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 339.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 358.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 370.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_08",
          "x": 385.2,
          "y": 185.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 396.2,
          "y": 185.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 406.2,
          "y": 185.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 327.2,
          "y": 186.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 327.2,
          "y": 196.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 411.2,
          "y": 200.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 327.2,
          "y": 215.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 412.2,
          "y": 215.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 411.2,
          "y": 225.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 327.2,
          "y": 234.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 411.2,
          "y": 238.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 342.2,
          "y": 241.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_06",
          "x": 327.2,
          "y": 249.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 356.2,
          "y": 249.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 377.2,
          "y": 249.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 395.2,
          "y": 249.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 344.2,
          "y": 251.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 411.2,
          "y": 252.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 367.2,
          "y": 253.2
        }
      ],
      "region": [326,184,96,76],
      "start": [374,180],
      "target": 0.8,
      "time": 1320,
      "timeStar": 0.2,
      "tools": "风镐、挖掘机",
      "unlock": 172,
      "zones": {}
    },
    {
      "bonus2": 290800,
      "bonus3": 430300,
      "bounds": [-20,-14,556,400],
      "cells": 241956,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "交通局",
      "crushers": [
        [117,10.5]
      ],
      "desc": "镇汽车站：车站站房、长候车廊、维修库，周围一圈旅馆铺面。",
      "id": "bus",
      "lanes": [
        [114,42,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "汽车站片",
      "needs": {},
      "no": 74,
      "pay": 1163000,
      "pieces": [
        {
          "cells": 12736,
          "d": 6,
          "gen": "canopy",
          "grid": 0.25,
          "h": 3.3,
          "label": "候车廊",
          "main": true,
          "w": 56,
          "x": 120,
          "y": 18
        },
        {
          "cells": 5486,
          "label": "维修库",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 180,
          "y": 18
        },
        {
          "cells": 25879,
          "label": "站房",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Station_01",
          "x": 120,
          "y": 56
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 196.2,
          "y": 13.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 199.2,
          "y": 28.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 140.2,
          "y": 29.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 115.2,
          "y": 30.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 158.2,
          "y": 32.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 172.2,
          "y": 32.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 184.2,
          "y": 32.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 115.2,
          "y": 48.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 133.2,
          "y": 48.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 153.2,
          "y": 48.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 166.2,
          "y": 48.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 181.2,
          "y": 48.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 199.2,
          "y": 48.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_02",
          "x": 152.2,
          "y": 58.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 174.2,
          "y": 58.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 184.2,
          "y": 58.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 199.2,
          "y": 60.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 115.2,
          "y": 70.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 188.2,
          "y": 73.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 130.2,
          "y": 77.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 148.2,
          "y": 77.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 161.2,
          "y": 77.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 176.2,
          "y": 77.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 200.2,
          "y": 77.2
        }
      ],
      "region": [114,12,96,76],
      "start": [162,8],
      "target": 0.8,
      "time": 1530,
      "timeStar": 0.2,
      "tools": "切割机、挖掘机",
      "unlock": 175,
      "zones": {}
    },
    {
      "bonus2": 308100,
      "bonus3": 456000,
      "bounds": [-20,-14,556,400],
      "cells": 200721,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "清河镇人民政府",
      "crushers": [
        [223,10.5]
      ],
      "desc": "镇上最高的八角百货大楼、两侧大铺面和周围的商业街。",
      "id": "dept",
      "lanes": [
        [220,56,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "百货大楼片",
      "needs": {},
      "no": 75,
      "pay": 1232500,
      "pieces": [
        {
          "cells": 7252,
          "label": "大铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 236,
          "y": 15
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 270,
          "y": 15
        },
        {
          "cells": 23809,
          "label": "百货",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOctagon_01",
          "x": 250,
          "y": 30
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 224.2,
          "y": 13.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 257.2,
          "y": 13.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_03",
          "x": 286.2,
          "y": 13.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 296.2,
          "y": 13.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 221.2,
          "y": 23.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 305.2,
          "y": 27.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 221.2,
          "y": 39.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 301.2,
          "y": 39.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 271.2,
          "y": 42.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 291.2,
          "y": 42.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 240.2,
          "y": 44.2
        },
        {
          "cells": 3362,
          "label": "平房4",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_04",
          "x": 260.2,
          "y": 45.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 279.2,
          "y": 45.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_01",
          "x": 245.2,
          "y": 62.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 259.2,
          "y": 62.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 277.2,
          "y": 62.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_02",
          "x": 291.2,
          "y": 62.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 305.2,
          "y": 62.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 221.2,
          "y": 69.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 233.2,
          "y": 73.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 246.2,
          "y": 73.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 265.2,
          "y": 77.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 286.2,
          "y": 77.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_01",
          "x": 303.2,
          "y": 78.2
        }
      ],
      "region": [220,12,96,76],
      "start": [268,8],
      "target": 0.8,
      "time": 1380,
      "timeStar": 0.2,
      "tools": "风镐、长臂拆楼机",
      "unlock": 178,
      "zones": {}
    },
    {
      "bonus2": 326600,
      "bonus3": 483400,
      "bounds": [-20,-14,556,400],
      "cells": 167243,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "清河镇人民政府",
      "crushers": [
        [329,10.5]
      ],
      "desc": "一片小厂房、仓库和工人宿舍。",
      "id": "works",
      "lanes": [
        [326,48,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "小工业区",
      "needs": {},
      "no": 76,
      "pay": 1306500,
      "pieces": [
        {
          "cells": 7252,
          "label": "大铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 330,
          "y": 16
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 350,
          "y": 16
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 369.2,
          "y": 13.2
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 391.2,
          "y": 13.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 410.2,
          "y": 13.2
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_03",
          "x": 406.2,
          "y": 31.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 327.2,
          "y": 34.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 398.2,
          "y": 34.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 370.2,
          "y": 36.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 352.2,
          "y": 37.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 386.2,
          "y": 37.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 344.2,
          "y": 38.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 327.2,
          "y": 54.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 344.2,
          "y": 54.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 355.2,
          "y": 54.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 371.2,
          "y": 54.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 393.2,
          "y": 54.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_09",
          "x": 401.2,
          "y": 54.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 409.2,
          "y": 55.2
        },
        {
          "cells": 7252,
          "label": "大铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_03",
          "x": 327.2,
          "y": 66.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 414.2,
          "y": 70.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 344.2,
          "y": 73.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_05",
          "x": 370.2,
          "y": 74.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 356.2,
          "y": 75.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 381.2,
          "y": 75.2
        },
        {
          "cells": 14813,
          "label": "小车站",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Station_02",
          "x": 400.2,
          "y": 75.2
        }
      ],
      "region": [326,12,96,76],
      "start": [374,8],
      "target": 0.8,
      "time": 1230,
      "timeStar": 0.2,
      "tools": "切割机、挖掘机",
      "unlock": 180,
      "zones": {}
    },
    {
      "bonus2": 346200,
      "bonus3": 512400,
      "bounds": [-20,-14,556,400],
      "cells": 184525,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "城南街道",
      "crushers": [
        [11,182.5]
      ],
      "desc": "新村别墅和小楼，工期只有一个晚上：限时夜班。",
      "id": "newvillage",
      "lanes": [
        [8,208,96,3.5],
        [8,234,96,3.5]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "新村",
      "needs": {},
      "no": 77,
      "notes": "新条件：限时夜班。",
      "pay": 1385000,
      "pieces": [
        {
          "cells": 2363,
          "label": "平房1",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 24.2,
          "y": 185.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 32.2,
          "y": 185.2
        },
        {
          "cells": 18718,
          "label": "别墅",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_11",
          "x": 49.2,
          "y": 185.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 70.2,
          "y": 185.2
        },
        {
          "cells": 18718,
          "label": "别墅",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_11",
          "x": 86.2,
          "y": 185.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 9.2,
          "y": 186.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 68.2,
          "y": 198.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 9.2,
          "y": 213.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 26.2,
          "y": 213.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 38.2,
          "y": 213.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 48.2,
          "y": 213.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 61.2,
          "y": 213.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 77.2,
          "y": 213.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 93.2,
          "y": 217.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_02",
          "x": 83.2,
          "y": 226.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 32.2,
          "y": 239.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 52.2,
          "y": 239.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 74.2,
          "y": 239.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_Apartments_04",
          "x": 90.2,
          "y": 239.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 9.2,
          "y": 245.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": true,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 88.2,
          "y": 249.2
        },
        {
          "cells": 1695,
          "label": "小屋",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_House_02",
          "x": 66.2,
          "y": 251.2
        }
      ],
      "region": [8,184,96,76],
      "special": "night",
      "start": [56,180],
      "target": 0.8,
      "time": 1320,
      "timeStar": 0.2,
      "tools": "大锤、挖掘机",
      "unlock": 182,
      "zones": {}
    },
    {
      "bonus2": 367000,
      "bonus3": 543200,
      "bounds": [-20,-14,556,400],
      "cells": 199574,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "城北街道",
      "crushers": [
        [435,310.5]
      ],
      "desc": "河边三栋 12 层住宅（定制）和后面一片老房子，按西→中→东顺序起爆。",
      "id": "highrise",
      "lanes": [
        [432,342,96,4]
      ],
      "mainTarget": 0.9,
      "map": "town",
      "name": "高层住宅片",
      "needs": {},
      "no": 78,
      "pay": 1468000,
      "pieces": [
        {
          "cells": 25795,
          "d": 16,
          "f": 12,
          "gen": "tower",
          "grid": 0.5,
          "label": "",
          "main": true,
          "w": 16,
          "x": 438,
          "y": 320
        },
        {
          "cells": 25795,
          "d": 16,
          "f": 12,
          "gen": "tower",
          "grid": 0.5,
          "label": "",
          "main": true,
          "w": 16,
          "x": 460,
          "y": 320
        },
        {
          "cells": 25795,
          "d": 16,
          "f": 12,
          "gen": "tower",
          "grid": 0.5,
          "label": "",
          "main": true,
          "w": 16,
          "x": 482,
          "y": 320
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 505.2,
          "y": 313.2
        },
        {
          "cells": 10614,
          "label": "公寓4",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_04",
          "x": 519.2,
          "y": 319.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_06",
          "x": 514.2,
          "y": 331.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 502.2,
          "y": 332.2
        },
        {
          "cells": 1847,
          "label": "小屋9",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_09",
          "x": 452.2,
          "y": 348.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_03",
          "x": 462.2,
          "y": 348.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_02",
          "x": 480.2,
          "y": 348.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 491.2,
          "y": 348.2
        },
        {
          "cells": 2363,
          "label": "平房1",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_01",
          "x": 503.2,
          "y": 348.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 514.2,
          "y": 348.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 433.2,
          "y": 349.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_02",
          "x": 517.2,
          "y": 358.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 433.2,
          "y": 360.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 433.2,
          "y": 369.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 517.2,
          "y": 374.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 446.2,
          "y": 377.2
        },
        {
          "cells": 4900,
          "label": "平房6",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_06",
          "x": 457.2,
          "y": 377.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 477.2,
          "y": 377.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_03",
          "x": 488.2,
          "y": 377.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_10",
          "x": 498.2,
          "y": 377.2
        }
      ],
      "region": [432,312,96,76],
      "special": "sequence",
      "start": [480,308],
      "target": 0.8,
      "time": 1380,
      "timeStar": 0.2,
      "tools": "炸药、长臂拆楼机",
      "unlock": 185,
      "zones": {}
    },
    {
      "bonus2": 389000,
      "bonus3": 575700,
      "bounds": [-20,-14,556,400],
      "cells": 13110,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "交通局",
      "crushers": [
        [256,260]
      ],
      "desc": "跨河老石桥（通用桥段）。拆桥墩让桥面整段落进河道黄区，不许砸到两岸。",
      "id": "bridge",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "town",
      "name": "老石桥",
      "needs": {},
      "no": 79,
      "pay": 1556000,
      "pieces": [
        {
          "cells": 5296,
          "d": 50,
          "gen": "deck",
          "grid": 0.5,
          "h": 1.5,
          "label": "桥面",
          "main": true,
          "w": 12,
          "x": 262,
          "y": 262,
          "z0": 1
        },
        {
          "cells": 3907,
          "d": 2.5,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 16,
          "x": 260,
          "y": 276
        },
        {
          "cells": 3907,
          "d": 2.5,
          "f": 2,
          "gen": "pier",
          "grid": 0.25,
          "label": "",
          "main": true,
          "w": 16,
          "x": 260,
          "y": 294
        }
      ],
      "region": [254,262,28,50],
      "special": "topple",
      "start": [264,258],
      "target": 0.8,
      "time": 660,
      "timeStar": 0.2,
      "tools": "电锤、切割机",
      "unlock": 188,
      "zones": [
        ["rect",258,268,20,38]
      ]
    },
    {
      "bonus2": 412400,
      "bonus3": 610300,
      "bounds": [-20,-14,556,400],
      "cells": 271175,
      "chapter": 5,
      "clearTarget": 0.7,
      "client": "清河镇人民政府",
      "crushers": [
        [223,182.5]
      ],
      "desc": "全书收官：镇中心钟楼（定制）、广场四角老楼和外圈一整圈铺面。钟楼原地坐塌。",
      "id": "clocksq",
      "lanes": {},
      "mainTarget": 0.9,
      "map": "town",
      "name": "钟楼广场（收官）",
      "needs": {},
      "no": 80,
      "notes": "收官：拆完整个小镇。",
      "pay": 1649500,
      "pieces": [
        {
          "cells": 28809,
          "label": "老写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Large_01",
          "x": 242,
          "y": 200
        },
        {
          "cells": 17086,
          "label": "圆楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeRound_01",
          "x": 282,
          "y": 200
        },
        {
          "cells": 10648,
          "d": 10,
          "f": 10,
          "gen": "clock",
          "grid": 0.5,
          "label": "钟楼 33m",
          "main": true,
          "w": 10,
          "x": 263,
          "y": 217
        },
        {
          "cells": 15214,
          "label": "方楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeSquare_01",
          "x": 244,
          "y": 234
        },
        {
          "cells": 16703,
          "label": "小写字楼",
          "main": true,
          "rot": 0,
          "syn": "SM_Bld_OfficeOld_Small_01",
          "x": 282,
          "y": 234
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 227.2,
          "y": 185.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 243.2,
          "y": 185.2
        },
        {
          "cells": 8676,
          "label": "二层长楼",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_08",
          "x": 254.2,
          "y": 185.2
        },
        {
          "cells": 3643,
          "label": "平房3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_03",
          "x": 273.2,
          "y": 185.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_07",
          "x": 284.2,
          "y": 185.2
        },
        {
          "cells": 8521,
          "label": "二层楼7",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_House_07",
          "x": 299.2,
          "y": 185.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 255.2,
          "y": 196.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 221.2,
          "y": 198.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 306.2,
          "y": 199.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 296.2,
          "y": 200.2
        },
        {
          "cells": 5486,
          "label": "铺面",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_02",
          "x": 221.2,
          "y": 207.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 305.2,
          "y": 215.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 221.2,
          "y": 219.2
        },
        {
          "cells": 3457,
          "label": "长平房",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_05",
          "x": 221.2,
          "y": 231.2
        },
        {
          "cells": 12484,
          "label": "公寓3",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Apartments_03",
          "x": 305.2,
          "y": 234.2
        },
        {
          "cells": 6530,
          "label": "二层楼10",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_House_10",
          "x": 221.2,
          "y": 239.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Shop_01",
          "x": 305.2,
          "y": 248.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 233.2,
          "y": 249.2
        },
        {
          "cells": 13226,
          "label": "公寓1",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_01",
          "x": 245.2,
          "y": 249.2
        },
        {
          "cells": 12672,
          "label": "公寓2",
          "main": false,
          "rot": 0,
          "syn": "SM_Bld_Apartments_02",
          "x": 258.2,
          "y": 249.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 273.2,
          "y": 249.2
        },
        {
          "cells": 5075,
          "label": "小店",
          "main": false,
          "rot": 90,
          "syn": "SM_Bld_Shop_01",
          "x": 291.2,
          "y": 249.2
        }
      ],
      "region": [220,184,96,76],
      "special": "blast",
      "start": [268,180],
      "target": 0.8,
      "time": 1650,
      "timeStar": 0.2,
      "tools": "炸药、长臂拆楼机",
      "unlock": 190,
      "zones": {}
    }
  ],
  "maps": {
    "lot": {
      "road": [-11,-3],
      "walk": [-3,0]
    },
    "park": {
      "h": 266,
      "start": [174,-2],
      "w": 372
    },
    "town": {
      "h": 396,
      "river": [
        [0,278],
        [90,282],
        [180,288],
        [270,286],
        [360,280],
        [450,283],
        [536,289]
      ],
      "riverW": 26,
      "start": [30,-2],
      "w": 536
    }
  }
}
