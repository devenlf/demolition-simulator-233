// 由 tools/export-lua.lua 从原版 Maker 工程导出，勿手改（改原版后重新导出）
/* eslint-disable */
export const RUN_TUNE: any = {
  "dynamitePackRatio": 0.004,
  "levelBaseRatio": 0.04,
  "levelDmgPer": 0.1,
  "levelGrowth": 1.5,
  "levelMax": 10,
  "startBudgetRatio": 0.04,
  "supplyRatio": 0.13,
  "timeMul": {
    "14": 1.125,
    "15": 1.3,
    "16": 1.1,
    "17": 1.375,
    "18": 1.385,
    "19": 1.143,
    "20": 1.05,
    "21": 1.2,
    "22": 1.185,
    "23": 1.303,
    "24": 1.211,
    "27": 1.237,
    "3": 1.467,
    "30": 1.622,
    "31": 1.2,
    "34": 1.024,
    "35": 1.158,
    "37": 1.574,
    "4": 1.104,
    "41": 1.25,
    "42": 1.595,
    "43": 1.355,
    "44": 1.237,
    "5": 1.167,
    "50": 1.037,
    "52": 1.152,
    "53": 1.237,
    "54": 1.276,
    "56": 1.321,
    "57": 1.162,
    "58": 1.067,
    "59": 1.414,
    "6": 1.15
  },
  "upgradeBaseRatio": {
    "bag": 0.01,
    "boots": 0.015,
    "grinder": 0.04,
    "helmet": 0.015,
    "magnet": 0.01,
    "strength": 0.02
  },
  "upgradeGrowth": 1.5,
  "windows": [
    {
      "entry": "hammer",
      "from": 1,
      "to": 3,
      "tools": [
        ["hammer",0],
        ["crowbar",0.04],
        ["sledge",0.18],
        ["drill",0.3]
      ],
      "upkeep": 1,
      "vac": ["vac_basic",0.06]
    },
    {
      "entry": "sledge",
      "from": 4,
      "to": 7,
      "tools": [
        ["sledge",0],
        ["crowbar",0.04],
        ["drill",0.0938],
        ["jackhammer",0.22],
        ["cutter",0.35]
      ],
      "upkeep": 1.413,
      "vac": ["vac_basic",0.04]
    },
    {
      "entry": "sledge",
      "from": 8,
      "to": 13,
      "tools": [
        ["sledge",0],
        ["drill",0.04],
        ["jackhammer",0.25],
        ["cutter",0.2973],
        ["excavator",0.5]
      ],
      "upkeep": 2.431,
      "vac": ["vac_mid",0.08]
    },
    {
      "entry": "sledge",
      "from": 14,
      "to": 24,
      "tools": [
        ["sledge",0],
        ["jackhammer",0.04],
        ["cutter",0.0938],
        ["excavator",0.22],
        ["shears",0.2775],
        ["longarm",0.35]
      ],
      "upkeep": 0.723,
      "vac": ["vac_mid",0.06]
    },
    {
      "entry": "sledge",
      "from": 25,
      "to": 44,
      "tools": [
        ["sledge",0],
        ["jackhammer",0.04],
        ["shears",0.0953],
        ["excavator",0.1366],
        ["longarm",0.18],
        ["ball",0.35]
      ],
      "upkeep": 0.711,
      "vac": ["vac_pro",0.08]
    },
    {
      "entry": "sledge",
      "from": 45,
      "to": 59,
      "tools": [
        ["sledge",0],
        ["shears",0.04],
        ["excavator",0.0577],
        ["longarm",0.0832],
        ["ball",0.12],
        ["ad_pulse",0.26]
      ],
      "upkeep": 0.832,
      "vac": ["vac_pro",0.08]
    },
    {
      "entry": "sledge",
      "from": 60,
      "to": 80,
      "tools": [
        ["sledge",0],
        ["longarm",0.04],
        ["ball",0.1],
        ["ad_pulse",0.1067],
        ["ad_rocket",0.1299],
        ["ad_plasma",0.18]
      ],
      "upkeep": 2.064,
      "vac": ["vac_pro",0.04]
    }
  ]
}
