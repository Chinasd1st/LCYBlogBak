/**
 * 站内搜索：旧版子串匹配与 BM25 检索。
 * 同时供 SiteSearch.vue、scripts/eval_search.mjs 与语法测试使用。
 *
 * 排序补充：页面 description 作为摘要字段单独加权计分；保留大小写的
 * ASCII 缩写匹配小幅加成；连续短语支持覆盖率回退与命中词元数排序。
 *
 * 支持的高级语法：
 * - "精确短语" / “精确短语”
 * - -关键词 / -"短语" / NOT 关键词（排除）
 * - OR / |（或），空格或 AND（且），括号分组
 * - date:YYYY[-MM[-DD]]（日期前缀）
 * - after:YYYY[-MM[-DD]] / before:YYYY[-MM[-DD]]（日期范围，含边界）
 * - type:post / type:page
 */

const CJK_RANGE = '\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\u3040-\\u30FF'
const CJK_RE = new RegExp(`[${CJK_RANGE}]`)
const TOKEN_RE = new RegExp(`[a-z0-9]+(?:[._'-][a-z0-9]+)*|[${CJK_RANGE}]+`, 'g')
const BOUNDARY_FORWARD_RE = new RegExp(`[a-z0-9]+[${CJK_RANGE}]`, 'g')
const BOUNDARY_BACKWARD_RE = new RegExp(`[${CJK_RANGE}][a-z0-9]+`, 'g')
const ASCII_PREFIX_RE = /^[a-z][a-z0-9]*$/

const BM25_K1 = 1.2
const BM25_B = 0.75
// 页面描述（frontmatter description）作为短摘要字段单独加权计分
const BM25_DESC_WEIGHT = 1
// 查询词保留大小写时（如 CSP、QQ），命中同大小写写法的文档给予小幅加权
const CASE_MATCH_BOOST = 0.15

const QUOTE_PAIRS = { '"': '"', '“': '”', '「': '」', '『': '』' }
const QUOTE_STOPS = new Set(['"', '“', '”', '「', '」', '『', '』'])
const FIELD_RE = /^(date|after|before|type):(.+)$/i

function normalize(text) {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\[em\]e\d+\[\/em\]/g, ' ')
}

function normalizeForMatch(text) {
  return normalize(text).replace(/\s+/g, ' ').trim()
}

/** 数字字母混合 token（如 4dan、x50i）额外拆出字母/数字段，兼顾 "dan" 这类查询 */
function asciiTokenParts(token) {
  if (!/[a-z]/.test(token) || !/\d/.test(token)) return [token]
  const parts = token.match(/[a-z]+|\d+/g) || []
  return parts.length > 1 ? [token, ...parts] : [token]
}

/**
 * 分词：
 * - 文档：CJK 输出单字 + 二元组，英文/数字按下划线等切词并处理混合 token；
 * - 查询：CJK 连续 >=2 字输出二元组，单字输出单字；英文/数字同文档；
 * - 额外添加数字与中文相邻的边界 token（如 "12月"、"2026年"），避免日期查询误命中。
 */
export function tokenize(text, { query = false } = {}) {
  const normalized = normalize(text)
  const rawTokens = normalized.match(TOKEN_RE) || []
  const tokens = []

  for (const raw of rawTokens) {
    if (CJK_RE.test(raw)) {
      const chars = Array.from(raw)
      if (query) {
        if (chars.length === 1) {
          tokens.push(chars[0])
        } else {
          for (let i = 0; i < chars.length - 1; i++) {
            tokens.push(chars[i] + chars[i + 1])
          }
        }
      } else {
        for (const ch of chars) tokens.push(ch)
        for (let i = 0; i < chars.length - 1; i++) {
          tokens.push(chars[i] + chars[i + 1])
        }
      }
    } else {
      for (const part of asciiTokenParts(raw)) tokens.push(part)
    }
  }

  for (const m of normalized.match(BOUNDARY_FORWARD_RE) || []) tokens.push(m)
  for (const m of normalized.match(BOUNDARY_BACKWARD_RE) || []) tokens.push(m)

  return tokens
}

/* ------------------------------------------------------------------ */
/* 查询语法解析                                                        */
/* ------------------------------------------------------------------ */

function lexSearchQuery(input) {
  const text = String(input || '')
  const tokens = []
  let hasSyntax = false
  let i = 0

  while (i < text.length) {
    const ch = text[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN', start: i, end: i + 1 })
      hasSyntax = true
      i++
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', start: i, end: i + 1 })
      hasSyntax = true
      i++
      continue
    }
    if (ch === '|') {
      tokens.push({ type: 'OR', start: i, end: i + 1 })
      hasSyntax = true
      i++
      continue
    }
    if (
      ch === '-' &&
      (i === 0 || /\s/.test(text[i - 1]) || text[i - 1] === '(' || text[i - 1] === '|')
    ) {
      let j = i + 1
      while (j < text.length && /\s/.test(text[j])) j++
      if (j < text.length && text[j] !== ')' && text[j] !== '|') {
        tokens.push({ type: 'NOT', start: i, end: i + 1 })
        hasSyntax = true
        i++
        continue
      }
    }
    if (QUOTE_PAIRS[ch]) {
      const close = QUOTE_PAIRS[ch]
      let j = i + 1
      while (j < text.length && text[j] !== close) j++
      const value = text.slice(i + 1, j).trim()
      if (value) {
        tokens.push({ type: 'PHRASE', value, start: i, end: Math.min(j + 1, text.length) })
      }
      hasSyntax = true
      i = j < text.length ? j + 1 : j
      continue
    }

    let j = i
    while (
      j < text.length &&
      !/\s/.test(text[j]) &&
      !'()|'.includes(text[j]) &&
      !QUOTE_STOPS.has(text[j])
    ) {
      j++
    }
    if (j === i) {
      i++
      continue
    }
    const word = text.slice(i, j)
    const start = i
    const end = j
    i = j

    const upper = word.toUpperCase()
    if (upper === 'OR') {
      tokens.push({ type: 'OR', start, end })
      hasSyntax = true
      continue
    }
    if (upper === 'AND') {
      tokens.push({ type: 'AND', start, end })
      hasSyntax = true
      continue
    }
    if (upper === 'NOT') {
      tokens.push({ type: 'NOT', start, end })
      hasSyntax = true
      continue
    }
    const fieldMatch = word.match(FIELD_RE)
    if (fieldMatch) {
      tokens.push({
        type: 'FIELD',
        field: fieldMatch[1].toLowerCase(),
        value: fieldMatch[2],
        start,
        end,
      })
      hasSyntax = true
      continue
    }
    tokens.push({ type: 'WORD', value: word, start, end })
  }

  return { tokens, hasSyntax }
}

function normalizeTypeFilter(value) {
  const v = normalize(value).trim()
  if (v === 'post' || v === '说说') return 'post'
  if (v === 'page' || v === '页面') return 'page'
  return ''
}

function parseDateParts(raw) {
  const normalized = String(raw || '')
    .normalize('NFKC')
    .trim()
    .replace(/[年/.]/g, '-')
    .replace(/月/g, '-')
    .replace(/日/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  const m = normalized.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/)
  if (!m) return null
  const month = m[2] ? Math.min(12, Math.max(1, Number(m[2]))) : null
  const day = m[3] ? Math.min(31, Math.max(1, Number(m[3]))) : null
  return {
    y: m[1],
    m: month ? String(month).padStart(2, '0') : null,
    d: day ? String(day).padStart(2, '0') : null,
  }
}

function datePrefixValue(raw) {
  const p = parseDateParts(raw)
  if (!p) return normalize(raw).trim().replace(/\//g, '-')
  return [p.y, p.m, p.d].filter(Boolean).join('-')
}

function normalizeDateBound(raw, isEnd = false) {
  const p = parseDateParts(raw)
  if (!p) return normalize(raw).trim()
  if (!p.m) return isEnd ? `${p.y}-12-31` : `${p.y}-01-01`
  if (!p.d) {
    if (!isEnd) return `${p.y}-${p.m}-01`
    const last = new Date(Date.UTC(Number(p.y), Number(p.m), 0)).getUTCDate()
    return `${p.y}-${p.m}-${String(last).padStart(2, '0')}`
  }
  return `${p.y}-${p.m}-${p.d}`
}

function fieldMatches(doc, field, value) {
  const v = String(value || '').trim()
  if (field === 'type') {
    const type = normalizeTypeFilter(v)
    return !!type && (doc.k || 'post') === type
  }
  const date = String(doc.d || '').trim()
  if (!date) return false
  if (field === 'date') return date.startsWith(datePrefixValue(v))
  if (field === 'after') return date >= normalizeDateBound(v, false)
  if (field === 'before') return date <= normalizeDateBound(v, true)
  return false
}

/**
 * 解析查询为 AST 与辅助信息。
 * 普通查询（只有空格分隔词）hasSyntax=false，走原有快速路径以保持评测基线一致。
 */
export function parseSearchQuery(query) {
  const raw = String(query || '').trim()
  const { tokens, hasSyntax } = lexSearchQuery(raw)
  let pos = 0

  const peek = () => tokens[pos]
  const consume = () => tokens[pos++]

  function parseUnary() {
    const t = peek()
    if (!t) return null
    if (t.type === 'NOT') {
      consume()
      const child = parseUnary()
      return child ? { type: 'not', child } : null
    }
    if (t.type === 'LPAREN') {
      consume()
      const inner = parseOr()
      if (peek()?.type === 'RPAREN') consume()
      return inner
    }
    if (t.type === 'WORD' || t.type === 'PHRASE' || t.type === 'FIELD') {
      consume()
      if (t.type === 'FIELD') {
        return { type: 'field', field: t.field, value: t.value }
      }
      return { type: t.type === 'PHRASE' ? 'phrase' : 'term', value: t.value }
    }
    consume()
    return null
  }

  function parseAnd() {
    const children = []
    while (pos < tokens.length) {
      const t = peek()
      if (t.type === 'OR' || t.type === 'RPAREN') break
      if (t.type === 'AND') {
        consume()
        continue
      }
      const node = parseUnary()
      if (node) children.push(node)
    }
    if (!children.length) return null
    return children.length === 1 ? children[0] : { type: 'and', children }
  }

  function parseOr() {
    const children = []
    const first = parseAnd()
    if (first) children.push(first)
    while (peek()?.type === 'OR') {
      consume()
      const next = parseAnd()
      if (next) children.push(next)
    }
    if (!children.length) return null
    return children.length === 1 ? children[0] : { type: 'or', children }
  }

  const ast = parseOr()

  const highlightTerms = []
  const seenHighlight = new Set()
  let hasPositive = false

  function analyze(node, negated) {
    if (!node) return
    if (node.type === 'not') {
      analyze(node.child, !negated)
      return
    }
    if (node.type === 'and' || node.type === 'or') {
      for (const child of node.children) analyze(child, negated)
      return
    }
    if (!negated) {
      hasPositive = true
      if (node.type === 'term' || node.type === 'phrase') {
        const term = normalizeForMatch(node.value)
        if (term && !seenHighlight.has(term)) {
          seenHighlight.add(term)
          highlightTerms.push(term)
        }
      }
    }
  }
  analyze(ast, false)

  let activeType = ''
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type === 'FIELD' && t.field === 'type') {
      let negated = false
      let j = i - 1
      while (j >= 0 && tokens[j].type === 'NOT') {
        negated = !negated
        j--
      }
      if (!negated) {
        const normalized = normalizeTypeFilter(t.value)
        if (normalized) activeType = normalized
      }
    }
  }

  return {
    raw,
    tokens,
    ast,
    hasSyntax,
    active: !!ast,
    hasPositive,
    highlightTerms,
    filters: { type: activeType },
  }
}

/** 在查询字符串中替换某个字段条件（保留其余语法）；value 为空表示移除 */
export function replaceFieldInQuery(query, fieldName, value) {
  const raw = String(query || '')
  const field = String(fieldName || '').toLowerCase()
  const { tokens } = lexSearchQuery(raw)
  const ranges = []

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type !== 'FIELD' || t.field !== field) continue
    let start = t.start
    const prev = tokens[i - 1]
    if (
      prev &&
      prev.type === 'NOT' &&
      raw.slice(prev.end, t.start).trim() === ''
    ) {
      start = prev.start
    }
    ranges.push([start, t.end])
  }

  let result = raw
  for (let i = ranges.length - 1; i >= 0; i--) {
    const [start, end] = ranges[i]
    result = result.slice(0, start) + result.slice(end)
  }
  result = result.replace(/[ \t]{2,}/g, ' ').trim()

  if (value !== undefined && value !== null && String(value).trim() !== '') {
    const token = `${field}:${String(value).trim()}`
    result = result ? `${result} ${token}` : token
  }
  return result
}

/**
 * 把当前查询提取为高级搜索表单字段。
 * 复杂查询（嵌套分组/混合 OR 与 AND）会放入 allWords 并标记 complex=true，
 * 应用时以括号整体保留，避免丢失语义。
 */
export function extractQueryForm(query) {
  const plan = parseSearchQuery(query)
  const form = {
    allWords: '',
    exactPhrase: '',
    anyWords: '',
    excludeWords: '',
    dateFrom: '',
    dateTo: '',
    type: '',
    complex: false,
    raw: plan.raw,
  }
  if (!plan.active) return form

  let ok = true
  const all = []
  const any = []
  const excludes = []
  let phrase = ''

  const formatNode = (node) =>
    node.type === 'phrase' ? `"${node.value.replace(/"/g, ' ')}"` : node.value

  const clauses = plan.ast.type === 'and' ? plan.ast.children : [plan.ast]
  for (const clause of clauses) {
    if (clause.type === 'term') {
      all.push(clause.value)
    } else if (clause.type === 'phrase') {
      if (phrase) ok = false
      else phrase = clause.value
    } else if (clause.type === 'or') {
      if (
        any.length ||
        !clause.children.every((c) => c.type === 'term' || c.type === 'phrase')
      ) {
        ok = false
      } else {
        for (const child of clause.children) any.push(formatNode(child))
      }
    } else if (clause.type === 'not') {
      const child = clause.child
      if (child.type === 'term' || child.type === 'phrase') {
        excludes.push(formatNode(child))
      } else {
        ok = false
      }
    } else if (clause.type === 'field') {
      const field = clause.field
      if (field === 'after') {
        if (form.dateFrom) ok = false
        else form.dateFrom = normalizeDateBound(clause.value, false)
      } else if (field === 'before') {
        if (form.dateTo) ok = false
        else form.dateTo = normalizeDateBound(clause.value, true)
      } else if (field === 'type') {
        const type = normalizeTypeFilter(clause.value)
        if (!type || form.type) ok = false
        else form.type = type
      } else if (field === 'date') {
        if (form.dateFrom || form.dateTo) {
          ok = false
        } else {
          const p = parseDateParts(clause.value)
          if (!p) {
            ok = false
          } else {
            const from = p.m
              ? p.d
                ? `${p.y}-${p.m}-${p.d}`
                : `${p.y}-${p.m}-01`
              : `${p.y}-01-01`
            const to = p.m
              ? p.d
                ? `${p.y}-${p.m}-${p.d}`
                : normalizeDateBound(`${p.y}-${p.m}`, true)
              : `${p.y}-12-31`
            form.dateFrom = from
            form.dateTo = to
          }
        }
      } else {
        ok = false
      }
    } else {
      ok = false
    }
  }

  if (!ok) {
    form.complex = true
    form.allWords = plan.raw
    form.exactPhrase = ''
    form.anyWords = ''
    form.excludeWords = ''
    form.dateFrom = ''
    form.dateTo = ''
    form.type = ''
    return form
  }

  form.allWords = all.join(' ')
  form.exactPhrase = phrase
  form.anyWords = any.join(' ')
  form.excludeWords = excludes.join(' ')
  return form
}

/* ------------------------------------------------------------------ */
/* 旧版子串匹配                                                        */
/* ------------------------------------------------------------------ */

function docHay(doc) {
  return `${normalizeForMatch(doc.t)} ${normalizeForMatch(doc.c)} ${normalizeForMatch(doc.d)} ${normalizeForMatch(doc.s || '')}`
}

function legacyLeafScore(doc, hay, node) {
  const title = normalizeForMatch(doc.t)
  const text = normalizeForMatch(doc.c)
  const date = normalizeForMatch(doc.d)
  const needle = normalizeForMatch(node.value)
  if (!needle || !hay.includes(needle)) return null

  let score = 0
  if (title.includes(needle)) score += 30
  if (date.includes(needle)) score += 6
  let idx = text.indexOf(needle)
  let count = 0
  while (idx !== -1 && count < 6) {
    count++
    idx = text.indexOf(needle, idx + needle.length)
  }
  score += count * 4
  if (!title.includes(needle) && count === 0) score += 1
  return score
}

function evaluateLegacyStructured(docs, ast) {
  const out = []
  for (const doc of docs) {
    const hay = docHay(doc)

    const evaluate = (node) => {
      if (node.type === 'term' || node.type === 'phrase') {
        const score = legacyLeafScore(doc, hay, node)
        return { matched: score !== null, score: score ?? 0 }
      }
      if (node.type === 'field') {
        return { matched: fieldMatches(doc, node.field, node.value), score: 0 }
      }
      if (node.type === 'not') {
        return { matched: !evaluate(node.child).matched, score: 0 }
      }
      if (node.type === 'and') {
        let total = 0
        for (const child of node.children) {
          const r = evaluate(child)
          if (!r.matched) return { matched: false, score: 0 }
          total += r.score
        }
        return { matched: true, score: total }
      }
      if (node.type === 'or') {
        let matched = false
        let total = 0
        for (const child of node.children) {
          const r = evaluate(child)
          if (r.matched) {
            matched = true
            total += r.score
          }
        }
        return { matched, score: matched ? total : 0 }
      }
      return { matched: false, score: 0 }
    }

    const result = evaluate(ast)
    if (result.matched) out.push({ doc, score: result.score })
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      String(b.doc.d || '').localeCompare(String(a.doc.d || ''))
  )
}

/** 旧版搜索：普通查询为所有空格分隔词的子串 AND；带高级语法时按 AST 求值 */
export function searchLegacy(docs, query) {
  const plan = parseSearchQuery(query)
  if (!plan.active || !plan.hasPositive) return []
  if (plan.hasSyntax) return evaluateLegacyStructured(docs, plan.ast)

  const terms = String(query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!terms.length) return []

  const out = []
  for (const doc of docs) {
    const title = String(doc.t || '').toLowerCase()
    const text = String(doc.c || '').toLowerCase()
    const date = String(doc.d || '').toLowerCase()
    const summary = String(doc.s || '').toLowerCase()
    const hay = `${title} ${text} ${date} ${summary}`
    let ok = true
    let score = 0
    for (const term of terms) {
      if (!hay.includes(term)) {
        ok = false
        break
      }
      if (title.includes(term)) score += 30
      if (date.includes(term)) score += 6
      let idx = text.indexOf(term)
      let count = 0
      while (idx !== -1 && count < 6) {
        count++
        idx = text.indexOf(term, idx + term.length)
      }
      score += count * 4
      if (!title.includes(term) && count === 0) score += 1
    }
    if (ok) out.push({ doc, score })
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      String(b.doc.d || '').localeCompare(String(a.doc.d || ''))
  )
}

/* ------------------------------------------------------------------ */
/* BM25                                                                */
/* ------------------------------------------------------------------ */

export function buildBm25Index(docs) {
  const N = docs.length
  const postings = new Map()
  const lengths = new Array(N)
  const descPostings = new Map()
  const descLengths = new Array(N).fill(0)
  let totalLen = 0
  let totalDescLen = 0
  let descDocs = 0

  for (let i = 0; i < N; i++) {
    const doc = docs[i]
    const text = `${doc.t || ''} ${doc.d || ''} ${doc.c || ''}`
    const tokens = tokenize(text, { query: false })
    const tf = new Map()
    for (const token of tokens) {
      tf.set(token, (tf.get(token) || 0) + 1)
    }
    lengths[i] = tokens.length
    totalLen += tokens.length

    for (const [token, freq] of tf) {
      let list = postings.get(token)
      if (!list) {
        list = []
        postings.set(token, list)
      }
      list.push([i, freq])
    }

    const summary = String(doc.s || '').trim()
    if (summary) {
      const descTokens = tokenize(summary, { query: false })
      descLengths[i] = descTokens.length
      totalDescLen += descTokens.length
      descDocs++
      const descTf = new Map()
      for (const token of descTokens) {
        descTf.set(token, (descTf.get(token) || 0) + 1)
      }
      for (const [token, freq] of descTf) {
        let list = descPostings.get(token)
        if (!list) {
          list = []
          descPostings.set(token, list)
        }
        list.push([i, freq])
      }
    }
  }

  const avgdl = N ? totalLen / N : 0
  const idf = new Map()
  for (const [term, list] of postings) {
    const df = list.length
    idf.set(term, Math.log(1 + (N - df + 0.5) / (df + 0.5)))
  }
  const vocab = [...postings.keys()].sort()
  const descVocab = [...descPostings.keys()].sort()
  const descAvgdl = descDocs ? totalDescLen / descDocs : 0

  return {
    N,
    avgdl,
    docs,
    lengths,
    postings,
    idf,
    vocab,
    descAvgdl,
    descLengths,
    descPostings,
    descVocab,
  }
}

function resolvePostingTerm(postings, vocab, term) {
  const result = new Map()

  if (ASCII_PREFIX_RE.test(term) && term.length >= 2) {
    let lo = 0
    let hi = vocab.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (vocab[mid] < term) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < vocab.length && vocab[i].startsWith(term); i++) {
      for (const [docIndex, freq] of postings.get(vocab[i])) {
        result.set(docIndex, (result.get(docIndex) || 0) + freq)
      }
    }
    return result
  }

  const list = postings.get(term)
  if (list) {
    for (const [docIndex, freq] of list) result.set(docIndex, freq)
  }
  return result
}

/** 收集查询词对应的文档 tf 映射：中文/短词按精确 token；英文长词支持前缀匹配（如 phi -> phigros） */
function resolveTermPostings(index, term) {
  return resolvePostingTerm(index.postings, index.vocab, term)
}

function resolveDescPostings(index, term) {
  if (!index.descAvgdl || !index.descPostings?.size) return new Map()
  return resolvePostingTerm(index.descPostings, index.descVocab || [], term)
}

function descScoreTerm(index, docIndex, freq, termIdf, k1, b) {
  const normBase = k1 * (1 - b)
  const normScale = (k1 * b) / (index.descAvgdl || 1)
  const norm = freq + normBase + normScale * index.descLengths[docIndex]
  return (BM25_DESC_WEIGHT * termIdf * freq * (k1 + 1)) / norm
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function caseMatchWord(text, word) {
  const re = new RegExp(
    `(?<![A-Za-z0-9])${escapeRegExp(word)}(?![A-Za-z0-9])`
  )
  return re.test(text)
}

/** 查询中显式保留大小写的 ASCII 词（如 CSP、QQ），命中相同大小写时按词数小幅提升分数 */
function applyCaseBoost(index, scores, rawQuery) {
  const words = [
    ...new Set(
      (String(rawQuery || '').match(/[A-Za-z][A-Za-z0-9._'-]*/g) || []).filter(
        (word) => word.length >= 2 && /[A-Z]/.test(word)
      )
    ),
  ]
  if (!words.length) return

  const { N, docs } = index
  for (let i = 0; i < N; i++) {
    if (!scores[i]) continue
    const doc = docs[i]
    const text = `${doc.t || ''} ${doc.s || ''} ${doc.c || ''} ${doc.d || ''}`
    let matched = 0
    for (const word of words) {
      if (caseMatchWord(text, word)) matched++
    }
    if (matched) scores[i] *= 1 + CASE_MATCH_BOOST * matched
  }
}

function bm25ScoreText(index, text, k1, b) {
  const { N, avgdl, lengths } = index
  const scores = new Float64Array(N)
  const terms = [...new Set(tokenize(text, { query: true }))]
  const normBase = k1 * (1 - b)
  const normScale = (k1 * b) / (avgdl || 1)

  for (const term of terms) {
    const docTf = resolveTermPostings(index, term)
    if (!docTf.size) continue
    const df = docTf.size
    const termIdf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
    for (const [docIndex, freq] of docTf) {
      const norm = freq + normBase + normScale * lengths[docIndex]
      scores[docIndex] += (termIdf * freq * (k1 + 1)) / norm
    }
  }

  for (const term of terms) {
    const descTf = resolveDescPostings(index, term)
    if (!descTf.size) continue
    const df = descTf.size
    const termIdf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
    for (const [docIndex, freq] of descTf) {
      scores[docIndex] += descScoreTerm(index, docIndex, freq, termIdf, k1, b)
    }
  }

  return scores
}

function evaluateBm25Structured(index, ast, { k1 = BM25_K1, b = BM25_B } = {}) {
  const { N, docs } = index
  const hays = docs.map((doc) => docHay(doc))
  const cache = new Map()

  function resultFor(node) {
    if (cache.has(node)) return cache.get(node)
    const match = new Uint8Array(N)
    const scores = new Float64Array(N)

    if (node.type === 'term' || node.type === 'phrase') {
      const needle = normalizeForMatch(node.value)
      if (needle) {
        const termScores = bm25ScoreText(index, node.value, k1, b)
        if (/[A-Z]/.test(node.value)) {
          applyCaseBoost(index, termScores, node.value)
        }
        for (let i = 0; i < N; i++) {
          if (hays[i].includes(needle)) {
            match[i] = 1
            scores[i] = termScores[i]
          }
        }
      }
    } else if (node.type === 'field') {
      for (let i = 0; i < N; i++) {
        if (fieldMatches(docs[i], node.field, node.value)) match[i] = 1
      }
    } else if (node.type === 'not') {
      const child = resultFor(node.child)
      for (let i = 0; i < N; i++) match[i] = child.match[i] ? 0 : 1
    } else if (node.type === 'and') {
      const children = node.children.map(resultFor)
      for (let i = 0; i < N; i++) {
        let ok = true
        let total = 0
        for (const child of children) {
          if (!child.match[i]) {
            ok = false
            break
          }
          total += child.scores[i]
        }
        if (ok) {
          match[i] = 1
          scores[i] = total
        }
      }
    } else if (node.type === 'or') {
      const children = node.children.map(resultFor)
      for (let i = 0; i < N; i++) {
        let any = false
        let total = 0
        for (const child of children) {
          if (child.match[i]) {
            any = true
            total += child.scores[i]
          }
        }
        if (any) {
          match[i] = 1
          scores[i] = total
        }
      }
    }

    const result = { match, scores }
    cache.set(node, result)
    return result
  }

  const root = resultFor(ast)
  const out = []
  for (let i = 0; i < N; i++) {
    if (root.match[i]) out.push({ doc: docs[i], score: root.scores[i] })
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      String(b.doc.d || '').localeCompare(String(a.doc.d || ''))
  )
}

/**
 * BM25 评分。
 * 普通查询：
 * 1. 命中全部查询词的文档优先返回。
 * 2. 无全命中时（连续短语，无空格）：
 *    - 显式多词查询（含空格分隔，如 "音游 吉他"）保持 AND 语义，不回退到任意词，避免返回大量只命中一个词的误召回；
 *    - 连续查询按查询 token 覆盖率回退，只保留覆盖率达到 minCoverage 的文档，兼顾长句不被单个二元组带偏与语义近似查询有结果。
 * 带高级语法时使用结构化严格布尔查询，不做覆盖率回退。
 */
export function searchBm25(
  index,
  query,
  { k1 = BM25_K1, b = BM25_B, minCoverage = 0.25 } = {}
) {
  const plan = parseSearchQuery(query)
  if (!plan.active || !plan.hasPositive) return []
  if (plan.hasSyntax) return evaluateBm25Structured(index, plan.ast, { k1, b })

  const rawQuery = String(query || '').trim()
  const explicitMultiTerm = /\s/.test(rawQuery)
  const terms = [...new Set(tokenize(query, { query: true }))]
  if (!terms.length) return []

  const { N, avgdl, lengths, docs } = index
  const scores = new Float64Array(N)
  const matchedCounts = new Uint16Array(N)
  const boundaryMatched = new Uint8Array(N)
  const normBase = k1 * (1 - b)
  const normScale = (k1 * b) / (avgdl || 1)
  const firstTerm = terms[0]
  const lastTerm = terms[terms.length - 1]

  for (const term of terms) {
    const docTf = resolveTermPostings(index, term)
    const matchedDocs = new Set()
    if (docTf.size) {
      const df = docTf.size
      const termIdf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
      for (const [docIndex, freq] of docTf) {
        const norm = freq + normBase + normScale * lengths[docIndex]
        scores[docIndex] += (termIdf * freq * (k1 + 1)) / norm
        matchedDocs.add(docIndex)
      }
    }
    const descTf = resolveDescPostings(index, term)
    if (descTf.size) {
      const df = descTf.size
      const termIdf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
      for (const [docIndex, freq] of descTf) {
        scores[docIndex] += descScoreTerm(index, docIndex, freq, termIdf, k1, b)
        matchedDocs.add(docIndex)
      }
    }
    const isBoundary = term === firstTerm || term === lastTerm
    for (const docIndex of matchedDocs) {
      matchedCounts[docIndex]++
      if (isBoundary) boundaryMatched[docIndex]++
    }
  }

  applyCaseBoost(index, scores, rawQuery)

  const anyMatched = []
  const allMatched = []
  for (let i = 0; i < N; i++) {
    const matched = matchedCounts[i]
    if (!matched) continue
    const item = {
      doc: docs[i],
      score: scores[i],
      matched,
      boundary: boundaryMatched[i],
    }
    anyMatched.push(item)
    if (matched === terms.length) allMatched.push(item)
  }

  if (allMatched.length) {
    return allMatched.sort(
      (a, b) =>
        b.score - a.score ||
        String(b.doc.d || '').localeCompare(String(a.doc.d || ''))
    )
  }
  if (explicitMultiTerm) return []

  const minMatched = minCoverage * terms.length
  const list = anyMatched.filter(
    (item) =>
      item.matched >= minMatched - 1e-9 &&
      // 连续查询回退时，至少需要两个词元命中或命中查询首/尾词元，避免单个内部二元组造成误召回
      (item.matched >= 2 || item.boundary > 0)
  )
  // 回退结果优先按命中词元数排序，其次按 BM25 分数
  return list.sort(
    (a, b) =>
      b.matched - a.matched ||
      b.score - a.score ||
      String(b.doc.d || '').localeCompare(String(a.doc.d || ''))
  )
}
