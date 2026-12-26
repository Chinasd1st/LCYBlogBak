/**
 * 高级搜索语法测试。
 * 运行：node scripts/test_search_syntax.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildBm25Index,
  extractQueryForm,
  parseSearchQuery,
  replaceFieldInQuery,
  searchBm25,
  searchLegacy,
} from '../.vitepress/theme/lib/search.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const docs = (JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'search-index.json'), 'utf8')).docs || []).filter(
  (doc) => (doc.l || 'zh') === 'zh'
)
const index = buildBm25Index(docs)

const count = (q) => ({
  legacy: searchLegacy(docs, q).length,
  bm25: searchBm25(index, q).length,
})
const urls = (q, engine = 'bm25') =>
  (engine === 'legacy' ? searchLegacy(docs, q) : searchBm25(index, q)).map(
    (r) => r.doc.u
  )

// 普通查询保持原有行为
assert.deepEqual(count('明日方舟'), { legacy: 6, bm25: 6 })
assert.deepEqual(count('音游'), { legacy: 5, bm25: 5 })

// 连续短语回退：命中主题词并优先返回高覆盖率结果；单个内部二元组不造成误召回
assert.equal(count('第一次去漫展').legacy, 0)
assert.ok(urls('第一次去漫展').length >= 1)
assert.ok(urls('第一次去漫展')[0].includes('2026-07-11_14-37-11'))
assert.equal(urls('量子力学').length, 0)
assert.ok(urls('漫展初体验')[0].includes('2026-07-11_14-37-11'))
assert.ok(urls('忘带外套')[0].includes('2025-08-14_19-11-12'))
assert.ok(urls('熬夜导致流鼻血')[0].includes('2025-12-20_17-41-52'))
// 保留大小写的缩写查询优先命中同大小写写法
assert.ok(urls('CSP')[0].includes('2026-09-19_13-34-18'))
// 页面 description 作为摘要字段参与 BM25 排序
const qqTop = urls('QQ').slice(0, 2)
assert.ok(qqTop.includes('/intro.html') && qqTop.includes('/tech.html'))

// 精确短语：不触发覆盖率回退
assert.deepEqual(count('"第一次去漫展"'), { legacy: 0, bm25: 0 })
assert.deepEqual(count('"第一次漫展"'), { legacy: 1, bm25: 1 })
assert.deepEqual(count('"明日方舟"'), { legacy: 6, bm25: 6 })

// 排除语法
assert.deepEqual(count('转发 -白羽君'), { legacy: 83, bm25: 83 })
for (const engine of ['legacy', 'bm25']) {
  assert.ok(
    !urls('转发 -白羽君', engine).some((u) =>
      u.includes('2026-12-20_22-55-52_cd356dc978ec')
    )
  )
}

// OR / | / 分组 / AND / NOT
const orResult = urls('猫 OR 奶茶')
assert.equal(orResult.length, 4)
assert.equal(new Set(orResult).size, 4)
assert.deepEqual(count('猫 | 奶茶'), { legacy: 4, bm25: 4 })
assert.deepEqual(count('(明日方舟 OR 音游) -女装'), { legacy: 11, bm25: 11 })
assert.deepEqual(count('明日方舟 AND 表情包'), { legacy: 1, bm25: 1 })
assert.deepEqual(count('明日方舟 NOT 女装'), { legacy: 6, bm25: 6 })
assert.deepEqual(count('-转发'), { legacy: 0, bm25: 0 })

// 日期与类型字段
assert.deepEqual(count('date:2026-08 明日方舟'), { legacy: 3, bm25: 3 })
assert.deepEqual(count('date:2026年8月 明日方舟'), { legacy: 3, bm25: 3 })
assert.deepEqual(count('type:page VitePress'), { legacy: 2, bm25: 2 })
assert.deepEqual(count('type:post VitePress'), { legacy: 0, bm25: 0 })

const rangeRows = searchBm25(index, 'after:2026-12-01 before:2026-12-31 转发')
assert.ok(rangeRows.length > 0)
assert.ok(rangeRows.every((r) => r.doc.d >= '2026-12-01' && r.doc.d <= '2026-12-31'))
assert.equal(searchLegacy(docs, 'after:2026-12-01 before:2026-12-31 转发').length, rangeRows.length)

// 连字符单词不应被识别为排除语法
assert.equal(parseSearchQuery('CSP-S1').hasSyntax, false)
assert.deepEqual(count('CSP-S1'), { legacy: 1, bm25: 1 })

// 语法解析辅助信息
const excludedPlan = parseSearchQuery('转发 -白羽君')
assert.equal(excludedPlan.hasSyntax, true)
assert.deepEqual(excludedPlan.highlightTerms, ['转发'])

const datePlan = parseSearchQuery('date:2026-08 明日方舟')
assert.deepEqual(datePlan.highlightTerms, ['明日方舟'])
assert.equal(datePlan.filters.type, '')

const typePlan = parseSearchQuery('type:post 明日方舟')
assert.equal(typePlan.filters.type, 'post')

// 图形化筛选写回搜索框
assert.equal(replaceFieldInQuery('明日方舟', 'type', 'post'), '明日方舟 type:post')
assert.equal(
  replaceFieldInQuery('明日方舟 type:post', 'type', 'post'),
  '明日方舟 type:post'
)
assert.equal(replaceFieldInQuery('-type:page 明日方舟', 'type', ''), '明日方舟')
assert.equal(
  replaceFieldInQuery('date:2026-08 明日方舟', 'type', 'page'),
  'date:2026-08 明日方舟 type:page'
)

// 当前查询还原为高级搜索表单
assert.deepEqual(
  pickForm(extractQueryForm('明日方舟 -女装')),
  { allWords: '明日方舟', excludeWords: '女装', complex: false }
)
assert.deepEqual(
  pickForm(extractQueryForm('date:2026-08 明日方舟 type:post')),
  {
    allWords: '明日方舟',
    dateFrom: '2026-08-01',
    dateTo: '2026-08-31',
    type: 'post',
    complex: false,
  }
)
assert.deepEqual(
  pickForm(extractQueryForm('(猫 OR 奶茶) -摄影')),
  { anyWords: '猫 奶茶', excludeWords: '摄影', complex: false }
)
assert.equal(extractQueryForm('明日方舟 OR 音游 摄影').complex, true)

function pickForm(form) {
  const out = {}
  for (const key of [
    'allWords',
    'exactPhrase',
    'anyWords',
    'excludeWords',
    'dateFrom',
    'dateTo',
    'type',
    'complex',
  ]) {
    if (form[key] !== '') out[key] = form[key]
  }
  return out
}

console.log('search syntax tests passed')
