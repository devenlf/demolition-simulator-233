// 导出的数据表能用、和原版对得上（抽查）
import assert from 'node:assert/strict'
import { load } from './_bundle.mjs'
import { runLua } from '../parity/run-lua.mjs'

const { CONFIG, LEVELS, RUN_TUNE } = await load(['assets/scripts/game/data/config', 'assets/scripts/game/data/levels', 'assets/scripts/game/data/runtune'])
assert.equal(CONFIG.ContractOrder.length, 80)
assert.ok(CONFIG.Contracts.training, '新手训练场合同')
assert.equal(LEVELS.list.length, 60)
const lua = runLua(`local C = require('Game.Config'); print(json({ n = #C.ContractOrder, t40 = C.Contracts[C.ContractOrder[40]].time, sledge = C.Tools[4].damage, levelMax = require('Data.RunTune').levelMax }))`)
assert.equal(lua.n, 80)
assert.equal(CONFIG.Contracts[CONFIG.ContractOrder[39]].time, lua.t40)
assert.equal(CONFIG.Tools[3].damage, lua.sledge)
assert.equal(RUN_TUNE.levelMax, lua.levelMax)
console.log('data ok')
