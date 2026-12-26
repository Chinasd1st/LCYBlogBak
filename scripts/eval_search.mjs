/**
 * 站内搜索 A/B 评测：旧版子串匹配 vs BM25。
 * 运行：node scripts/eval_search.mjs
 *
 * 查询集与相关性标注位于 scripts/eval_queries.json：
 * - grades: 目标链接片段 -> 相关度等级（2 高相关，1 相关）
 * - noAnswer: true 表示语料中没有同时满足查询意图的文档，
 *   单独统计空结果率与误召回，不计入 nDCG 汇总
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildBm25Index,
  searchBm25,
  searchLegacy,
} from '../.vitepress/theme/lib/search.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const INDEX_FILE = path.join(ROOT, 'public', 'search-index.json')
const QUERIES_FILE = path.join(ROOT, 'scripts', 'eval_queries.json')

const docs = (JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')).docs || []).filter(
  (doc) => (doc.l || 'zh') === 'zh'
)
const bm25Index = buildBm25Index(docs)
const dataset = JSON.parse(fs.readFileSync(QUERIES_FILE, 'utf8'))

const batches = []
for (const batch of dataset.batches || []) {
  batches.push({
    id: batch.id,
    description: batch.description || '',
    cases: (batch.cases || []).map((testCase) => ({ ...testCase, batch: batch.id })),
  })
}
const cases = batches.flatMap((batch) => batch.cases)

// 校验标注片段：必须恰好命中一篇文档，避免标签失效却静默变成 0
const validationErrors = []
for (const testCase of cases) {
  if (testCase.noAnswer) {
    if (testCase.grades && Object.keys(testCase.grades).length) {
      validationErrors.push(`[${testCase.batch}] ${testCase.q}: noAnswer 不应包含 grades`)
    }
    continue
  }
  if (!testCase.grades || !Object.keys(testCase.grades).length) {
    validationErrors.push(`[${testCase.batch}] ${testCase.q}: 缺少 grades 或 noAnswer`)
    continue
  }
  for (const [fragment, grade] of Object.entries(testCase.grades)) {
    const hits = docs.filter((doc) => doc.u.includes(fragment))
    if (hits.length !== 1) {
      validationErrors.push(
        `[${testCase.batch}] ${testCase.q}: 标注片段 "${fragment}" 命中 ${hits.length} 篇（应为 1）`
      )
    }
    if (![1, 2].includes(grade)) {
      validationErrors.push(`[${testCase.batch}] ${testCase.q}: "${fragment}" 等级无效 ${grade}`)
    }
  }
}
if (validationErrors.length) {
  console.error('评测集标注校验失败：')
  for (const error of validationErrors) console.error('  - ' + error)
  process.exit(1)
}

function gradeOf(doc, grades) {
  for (const [fragment, grade] of Object.entries(grades || {})) {
    if (doc.u.includes(fragment)) return grade
  }
  return 0
}

function dcg(grades) {
  return grades.reduce(
    (sum, g, i) => sum + (Math.pow(2, g) - 1) / Math.log2(i + 2),
    0
  )
}

function ndcgAt(results, testCase, k) {
  const top = results.slice(0, k)
  const gains = top.map((r) => gradeOf(r.doc, testCase.grades))
  const ideal = Object.values(testCase.grades || {})
    .sort((a, b) => b - a)
    .slice(0, k)
  const idcg = dcg(ideal)
  return idcg ? dcg(gains) / idcg : 0
}

function evaluate(results, testCase) {
  const k = 10
  const top = results.slice(0, k)
  const gains = top.map((r) => gradeOf(r.doc, testCase.grades))
  const ndcg10 = ndcgAt(results, testCase, 10)
  const ndcg3 = ndcgAt(results, testCase, 3)
  const firstRelevant = gains.findIndex((g) => g > 0)
  const mrr = firstRelevant >= 0 ? 1 / (firstRelevant + 1) : 0
  const relevant = Object.values(testCase.grades || {}).filter((g) => g > 0).length
  const found = gains.filter((g) => g > 0).length
  return {
    ndcg10,
    ndcg3,
    mrr,
    recall: relevant ? found / relevant : 0,
    count: results.length,
    top1: gains[0] || 0,
    top: top.slice(0, 3).map((r) => ({
      u: r.doc.u,
      d: r.doc.d,
      rel: gradeOf(r.doc, testCase.grades),
    })),
  }
}

const engines = {
  legacy: (q) => searchLegacy(docs, q),
  bm25: (q) => searchBm25(bm25Index, q),
}

const rows = []
for (const testCase of cases) {
  const row = { ...testCase }
  for (const [name, fn] of Object.entries(engines)) {
    const results = fn(testCase.q)
    row[name] = evaluate(results, testCase)
  }
  row.delta10 = row.bm25.ndcg10 - row.legacy.ndcg10
  row.delta3 = row.bm25.ndcg3 - row.legacy.ndcg3
  row.deltaCount = row.bm25.count - row.legacy.count
  rows.push(row)
}

const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0)
const fmt = (n, d = 3) => (Object.is(n, -0) ? 0 : n).toFixed(d)
const signed = (n, d = 3) => `${n >= 0 ? '+' : ''}${fmt(n, d)}`

function summarize(list) {
  const legacy = {
    ndcg10: mean(list.map((r) => r.legacy.ndcg10)),
    ndcg3: mean(list.map((r) => r.legacy.ndcg3)),
    mrr: mean(list.map((r) => r.legacy.mrr)),
    recall: mean(list.map((r) => r.legacy.recall)),
    count: mean(list.map((r) => r.legacy.count)),
  }
  const bm25 = {
    ndcg10: mean(list.map((r) => r.bm25.ndcg10)),
    ndcg3: mean(list.map((r) => r.bm25.ndcg3)),
    mrr: mean(list.map((r) => r.bm25.mrr)),
    recall: mean(list.map((r) => r.bm25.recall)),
    count: mean(list.map((r) => r.bm25.count)),
  }
  const deltas = list.map((r) => r.delta10)
  return {
    n: list.length,
    legacy,
    bm25,
    delta10: bm25.ndcg10 - legacy.ndcg10,
    delta3: bm25.ndcg3 - legacy.ndcg3,
    improved: deltas.filter((d) => d > 1e-9).length,
    declined: deltas.filter((d) => d < -1e-9).length,
    tied: deltas.filter((d) => Math.abs(d) <= 1e-9).length,
  }
}

function printSummary(label, s) {
  console.log(
    `${label} (n=${s.n})  legacy: nDCG@10=${fmt(s.legacy.ndcg10)} nDCG@3=${fmt(s.legacy.ndcg3)} MRR@10=${fmt(s.legacy.mrr)} Recall@10=${fmt(s.legacy.recall)}`
  )
  console.log(
    `${' '.repeat(label.length)}       bm25  : nDCG@10=${fmt(s.bm25.ndcg10)} nDCG@3=${fmt(s.bm25.ndcg3)} MRR@10=${fmt(s.bm25.mrr)} Recall@10=${fmt(s.bm25.recall)}`
  )
  console.log(
    `${' '.repeat(label.length)}       ΔnDCG@10=${signed(s.delta10)} ΔnDCG@3=${signed(s.delta3)} 改善 ${s.improved} / 下降 ${s.declined} / 持平 ${s.tied}`
  )
}

function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base]
}

function binomialTwoSidedP(pos, neg) {
  const n = pos + neg
  if (!n) return 1
  const tail = Math.min(pos, neg)
  let p = 0
  for (let k = 0; k <= n; k++) {
    if (Math.min(k, n - k) > tail) continue
    let c = 1
    for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1)
    p += c / Math.pow(2, n)
  }
  return Math.min(1, p)
}

function statsFor(list) {
  const deltas = list.map((r) => r.delta10)
  const n = deltas.length
  const sum = deltas.reduce((a, b) => a + b, 0)
  const observed = Math.abs(sum)

  const rand = mulberry32(20261227)
  const boot = []
  for (let r = 0; r < 10000; r++) {
    let s = 0
    for (let i = 0; i < n; i++) s += deltas[Math.floor(rand() * n)]
    boot.push(s / n)
  }
  boot.sort((a, b) => a - b)
  const ci = [quantile(boot, 0.025), quantile(boot, 0.975)]

  const looMeans = deltas.map((_, i) => {
    const rest = deltas.filter((__, j) => j !== i)
    return rest.length ? (sum - deltas[i]) / rest.length : 0
  })

  const nz = deltas.filter((d) => Math.abs(d) > 1e-9)
  const pos = nz.filter((d) => d > 0).length
  const neg = nz.filter((d) => d < 0).length
  const signP = binomialTwoSidedP(pos, neg)

  let permP
  let permMethod
  if (n <= 20) {
    permMethod = 'exact'
    let extreme = 0
    const total = 1 << n
    for (let mask = 0; mask < total; mask++) {
      let s = 0
      for (let i = 0; i < n; i++) {
        s += mask & (1 << i) ? -deltas[i] : deltas[i]
      }
      if (Math.abs(s) >= observed - 1e-12) extreme++
    }
    permP = extreme / total
  } else {
    permMethod = 'Monte Carlo 20000'
    let extreme = 0
    const rounds = 20000
    for (let r = 0; r < rounds; r++) {
      let s = 0
      for (let i = 0; i < n; i++) {
        s += rand() < 0.5 ? -deltas[i] : deltas[i]
      }
      if (Math.abs(s) >= observed - 1e-12) extreme++
    }
    permP = (extreme + 1) / (rounds + 1)
  }

  return {
    n,
    meanDelta: sum / n,
    ci,
    loo: [Math.min(...looMeans), Math.max(...looMeans)],
    nz: nz.length,
    pos,
    neg,
    signP,
    permP,
    permMethod,
  }
}

const answerable = rows.filter((r) => !r.noAnswer)
const noAnswerRows = rows.filter((r) => r.noAnswer)

console.log(
  `A/B 搜索评测（中文索引 docs=${docs.length}，查询 ${cases.length} 条：可回答 ${answerable.length} / 无答案 ${noAnswerRows.length}，K=10）`
)
console.log(
  `数据源：${path.relative(ROOT, QUERIES_FILE)}（version ${dataset.version ?? '?'}）`
)
console.log('')

console.log('== 汇总（仅可回答查询，不计入无答案/回退场景） ==')
printSummary('整体', summarize(answerable))
console.log('')

console.log('== 按批次 ==')
for (const batch of batches) {
  const list = answerable.filter((r) => r.batch === batch.id)
  if (!list.length) continue
  printSummary(`[${batch.id}]`, summarize(list))
}
console.log('')

// 类别汇总（保留出现顺序）
const categories = [...new Set(answerable.map((r) => r.category || '未分类'))]
console.log('== 按类别（仅可回答查询） ==')
for (const category of categories) {
  const list = answerable.filter((r) => (r.category || '未分类') === category)
  const s = summarize(list)
  console.log(
    `${category.padEnd(10, ' ')} n=${String(s.n).padStart(2)}  nDCG@10 ${fmt(s.legacy.ndcg10)} -> ${fmt(s.bm25.ndcg10)} (${signed(s.delta10)})  nDCG@3 ${fmt(s.legacy.ndcg3)} -> ${fmt(s.bm25.ndcg3)} (${signed(s.delta3)})  改善/下降/持平=${s.improved}/${s.declined}/${s.tied}`
  )
}
console.log('')

// 统计诊断：整体与 baseline-v1 都输出，便于对比样本量影响
console.log('== 统计诊断（nDCG@10 配对差值） ==')
for (const [label, list] of [
  ['整体', answerable],
  ['baseline-v1', answerable.filter((r) => r.batch === 'baseline-v1')],
]) {
  const s = statsFor(list)
  console.log(
    `${label} (n=${s.n}): 均值差=${signed(s.meanDelta, 4)}  bootstrap 95% CI=[${fmt(s.ci[0], 4)}, ${fmt(s.ci[1], 4)}]  留一法均值范围=[${fmt(s.loo[0], 4)}, ${fmt(s.loo[1], 4)}]`
  )
  console.log(
    `  符号检验：非平局 ${s.nz}（正 ${s.pos} / 负 ${s.neg}），双侧 p=${fmt(s.signP, 4)}；符号翻转置换检验（${s.permMethod}）双侧 p=${fmt(s.permP, 4)}`
  )
}
console.log('')

console.log('== 无答案 / 回退查询（不计入 nDCG 汇总） ==')
function summarizeNoAnswer(list) {
  const legacyZero = list.filter((r) => r.legacy.count === 0).length
  const bm25Zero = list.filter((r) => r.bm25.count === 0).length
  const legacyAvg = mean(list.map((r) => r.legacy.count))
  const bm25Avg = mean(list.map((r) => r.bm25.count))
  const bm25Leak = list.filter((r) => r.bm25.count > 0).length
  const legacyLeak = list.filter((r) => r.legacy.count > 0).length
  return { n: list.length, legacyZero, bm25Zero, legacyAvg, bm25Avg, legacyLeak, bm25Leak }
}
for (const [label, list] of [
  ['整体', noAnswerRows],
  ...[...new Set(noAnswerRows.map((r) => r.category))].map((cat) => [
    cat,
    noAnswerRows.filter((r) => r.category === cat),
  ]),
]) {
  const s = summarizeNoAnswer(list)
  console.log(
    `${label} (n=${s.n}): legacy 返回 0 条 ${s.legacyZero}/${s.n}（${fmt((s.legacyZero / s.n) * 100, 1)}%，平均 ${fmt(s.legacyAvg, 1)} 条，误召回 ${s.legacyLeak}）；BM25 返回 0 条 ${s.bm25Zero}/${s.n}（${fmt((s.bm25Zero / s.n) * 100, 1)}%，平均 ${fmt(s.bm25Avg, 1)} 条，误召回 ${s.bm25Leak}）`
  )
}
console.log('')

console.log('== 逐条查询（可回答） ==')
for (const batch of batches) {
  const list = answerable.filter((r) => r.batch === batch.id)
  if (!list.length) continue
  console.log(`[${batch.id}]`)
  let currentCategory = null
  for (const r of list) {
    const category = r.category || '未分类'
    if (category !== currentCategory) {
      currentCategory = category
      console.log(`  ${category}:`)
    }
    const sign = r.delta10 > 1e-9 ? '↑' : r.delta10 < -1e-9 ? '↓' : '='
    console.log(
      `    ${r.q.padEnd(14, ' ')} ${fmt(r.legacy.ndcg10)} -> ${fmt(r.bm25.ndcg10)} (${signed(r.delta10)}) ${sign}  nDCG@3 ${fmt(r.legacy.ndcg3)} -> ${fmt(r.bm25.ndcg3)}  结果 ${r.legacy.count} -> ${r.bm25.count}  top1 ${r.legacy.top1} -> ${r.bm25.top1}`
    )
  }
}
console.log('')

if (noAnswerRows.length) {
  console.log('== 逐条无答案 / 回退查询 ==')
  for (const r of noAnswerRows) {
    console.log(
      `  ${r.q.padEnd(14, ' ')} [${r.category}] 结果 legacy=${r.legacy.count} -> bm25=${r.bm25.count}`
    )
  }
  console.log('')
}

// 性能测量（仅可回答查询，排除空查询噪声）
function bench(fn, rounds = 100) {
  const start = performance.now()
  for (let i = 0; i < rounds; i++) {
    for (const c of answerable) fn(c.q)
  }
  return (performance.now() - start) / (rounds * answerable.length)
}

const buildStart = performance.now()
buildBm25Index(docs)
const buildMs = performance.now() - buildStart

console.log(
  `初始化 BM25 索引耗时（一次性）: ${fmt(buildMs, 2)} ms；查询平均耗时: legacy=${fmt(bench(engines.legacy), 3)} ms，bm25=${fmt(bench(engines.bm25), 3)} ms`
)
