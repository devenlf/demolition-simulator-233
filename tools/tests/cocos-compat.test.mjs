// Cocos 3.8.8 构建用的 Babel 是宽松模式：展开非数组的可迭代对象（Set、Map、迭代器）会被编译成 [].concat(x)，
// 结果是 [x] 这样一个元素——node 测试里看不出来，浏览器里静默出错（2026-12-11 主循环读楼型数据就栽在这儿）。
// 这里扫一遍 assets/scripts 下的 .ts：[...a.values()] / [...a.keys()] / [...a.entries()] / [...someSet] 一律要写成 Array.from(…)。
// （for...of 遍历 Set / Map 编译后走迭代器，没问题。）
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (n.endsWith('.ts')) out.push(p)
  }
  return out
}

const bad = []
// 展开表达式里出现 .values() / .keys() / .entries()，或者展开的变量名看着是 Set / Map
const RE = /\.\.\.\s*([A-Za-z_$][\w$.!()]*?(\.values\(\)|\.keys\(\)|\.entries\(\))|[A-Za-z_$][\w$.]*?(Set|Map|missing|pending\w*|seen)\b(?!\s*\())/g
for (const f of walk('assets/scripts')) {
  const lines = readFileSync(f, 'utf8').split('\n')
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '')
    for (const m of code.matchAll(RE)) bad.push(`${f}:${i + 1}: ${m[0]}`)
  })
}
assert.deepEqual(bad, [], 'Cocos 宽松编译会把这些展开写坏，改成 Array.from(...)：\n' + bad.join('\n'))
console.log('cocos-compat：没有展开 Set / Map / 迭代器')
