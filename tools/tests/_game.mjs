// 主循环整局测试的公共部分：打包 main/game（+ NullWorld、界面拼装），城市包数据同步读 assets/resources/synty，
// 存档 / 成绩 / 中途存档写进内存存储，广告通道可换（成功 / 失败 / 免广告卡）。
//   const T = await loadGame(extra?)    // 每个测试文件调一次（单例在同一个打包里共享；extra = 另外要导出的模块）
//   const g = T.newGame()               // 新档开一局（清存储、各单例复位、进首页）
//   T.run(g, 秒, input?)                // 按 1/60 秒推进
import { readFileSync, existsSync } from 'node:fs'
import { load } from './_bundle.mjs'

export async function loadGame(extra = []) {
  const M = await load([
    'assets/scripts/main/game', 'assets/scripts/main/null-world', 'assets/scripts/main/ui-glue',
    'assets/scripts/game/state', 'assets/scripts/game/records', 'assets/scripts/game/resume', 'assets/scripts/game/config-fn',
    'assets/scripts/game/props', 'assets/scripts/game/ads', 'assets/scripts/main/views', 'assets/scripts/main/prefs',
    'assets/scripts/game/contract', 'assets/scripts/game/run', 'assets/scripts/game/crates', 'assets/scripts/game/training',
    'assets/scripts/game/buffs', 'assets/scripts/game/upkeep', 'assets/scripts/game/flow', 'assets/scripts/game/debris', 'assets/scripts/game/collapse',
    'assets/scripts/game/district', 'assets/scripts/game/achieve', 'assets/scripts/game/train-yard', 'assets/scripts/game/interior',
    'assets/scripts/game/tower/tower', 'assets/scripts/game/tower/tower-save', 'assets/scripts/game/tower/tower-cards', 'assets/scripts/game/tower/tower-tune',
    'assets/scripts/game/tower/tower-growth', 'assets/scripts/game/tower/tower-buffs', 'assets/scripts/main/tower-views', 'assets/scripts/game/wall',
    'assets/scripts/game/art/tower-fx', 'assets/scripts/game/art/tower-weapon-model', 'assets/scripts/game/tower/tower-weapons',
    ...extra,
  ])
  const store = new Map()
  const storage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: k => { store.delete(k) },
  }
  const syntySync = (dir, name) => {
    const f = `assets/resources/synty/${dir}/${name}.bin`
    return existsSync(f) ? new Uint8Array(readFileSync(f)) : null
  }
  const events = []
  const sfx = []
  let adMode = 'ok' // ok / fail / none
  const T = {
    M, store, storage, events, sfx,
    setAd(mode) { adMode = mode },
    /** 新档：清存储、单例复位、建 NullWorld + 主循环、进首页 */
    newGame(opts = {}) {
      if (!opts.keepStore) store.clear()
      events.length = 0
      sfx.length = 0
      const { MainGame, NullWorld, State, Records, Resume, setSaveSink, setRecordsSink, SAVE_KEY, RECORDS_KEY, AdService, wireRules } = M
      setSaveSink((key, data) => { store.set(key, JSON.stringify(data)); return true })
      setRecordsSink((key, data) => { store.set(key, JSON.stringify(data)); return true })
      Resume.setStorage(storage)
      wireRules({ storage, adFree: () => !!T.adFree })
      AdService.provider = async () => (adMode === 'ok' ? { ok: true } : adMode === 'fail' ? { ok: false, reason: 'closed' } : { ok: false, reason: 'code_1004' })
      AdService.allowMock = false
      // 模拟「杀进程重进」：各单例回到刚启动的样子
      const { Contract, Crates, Buffs, Training, Flow, Upkeep, Debris, Collapse, propsClear, district, AdOffers, Tower, TowerCards, TowerGrowth } = M
      try { district.unload() } catch { /* 还没 init */ }
      // 爬塔：模块状态回到刚启动（塔存档在 wireRules 里按存储重新读）
      Tower._resetForTest(); TowerCards._resetForTest(); TowerGrowth.reset()
      Debris.onTowerSpawn = null; Crates.onTowerCoins = null; Crates.onTowerStat = null
      Contract.abandon(); Contract.state = 'none'; Contract.def = null
      Crates._resetForTest(); Buffs.clear(); Training._resetForTest(); Flow._resetForTest(); AdService._resetForTest()
      AdOffers.resetContract(); Upkeep.reset(); Debris.clearAll(); Collapse.clear()
      try { propsClear() } catch { /* 还没 init */ }
      const raw = store.get(SAVE_KEY)
      State.reset()
      if (raw) State.load(JSON.parse(raw))
      // State.reset() 会顺手存一份默认存档：杀进程重开不该改盘上的东西，读完放回原样（否则连杀两次时第二次读到的是默认档）
      if (raw) store.set(SAVE_KEY, raw)
      const rr = store.get(RECORDS_KEY)
      Records.reset()
      if (rr) Records.load(JSON.parse(rr))
      if (rr) store.set(RECORDS_KEY, rr)
      const world = new NullWorld({ buildMeshes: !!opts.buildMeshes, weaponMesh: opts.weaponMesh })
      const g = new MainGame({
        world, syntySync, mobile: !!opts.mobile,
        sfx: { play: (n) => sfx.push(n), loop: () => ({ stop() {} }) },
        logEvent: (e, p) => events.push([e, p]),
        log: opts.verbose ? m => console.log(m) : () => {},
      })
      g.random = lcg(opts.seed ?? 7)
      return g
    },
    adFree: false,
    /** 推进 sec 秒（每帧 1/60）；input 可以是函数（每帧调） */
    run(g, sec, input) {
      const { newGameInput, toolbarIdsSafe } = M
      const n = Math.round(sec * 60)
      for (let i = 0; i < n; i++) {
        const inp = newGameInput()
        if (typeof input === 'function') input(inp, i)
        else if (input) Object.assign(inp, input, { keys: new Set(input.keys || []) })
        g.update(1 / 60, inp, toolbarIdsSafe())
      }
    },
  }
  return T
}

/** 确定性随机数 */
export function lcg(seed) {
  let s = seed % 2147483648
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff
    return s / 2147483648
  }
}

/** 等异步（广告、读数据）跑完 */
export const flush = () => new Promise(r => setTimeout(r, 0))
