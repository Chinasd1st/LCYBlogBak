<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useData, withBase } from 'vitepress'
import {
  buildBm25Index,
  extractQueryForm,
  parseSearchQuery,
  replaceFieldInQuery,
  searchBm25,
  searchLegacy,
} from '../lib/search.mjs'

const { lang } = useData()

const query = ref('')
const inputEl = ref(null)
const docs = ref([])
const loading = ref(true)
const loadError = ref('')
const engine = ref('bm25')

const isEn = computed(() => String(lang.value || '').startsWith('en'))
const activeLang = computed(() => (isEn.value ? 'en' : 'zh'))

let indexPromise = null
async function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch(withBase('/search-index.json'))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((data) => (Array.isArray(data) ? data : data.docs || []))
      .catch((err) => {
        indexPromise = null
        throw err
      })
  }
  return indexPromise
}

const parsedQuery = computed(() => parseSearchQuery(query.value))
const terms = computed(() => parsedQuery.value.highlightTerms)
const hasQuery = computed(() => parsedQuery.value.active)
const hasPositive = computed(() => parsedQuery.value.hasPositive)
const activeType = computed(() => parsedQuery.value.filters.type || '')

const typeOptions = computed(() => [
  { value: '', label: isEn.value ? 'All' : '全部' },
  { value: 'post', label: isEn.value ? 'Posts' : '说说' },
  { value: 'page', label: isEn.value ? 'Pages' : '页面' },
])

const showAdvanced = ref(false)
const formComplex = ref(false)
function emptyForm() {
  return {
    allWords: '',
    exactPhrase: '',
    anyWords: '',
    excludeWords: '',
    dateFrom: '',
    dateTo: '',
    type: '',
  }
}
const form = ref(emptyForm())

const localDocs = computed(() =>
  docs.value.filter((d) => (d.l || 'zh') === activeLang.value)
)

const postCount = computed(
  () => localDocs.value.filter((d) => d.k === 'post').length
)

const bm25Index = computed(() => buildBm25Index(localDocs.value))

const matched = computed(() => {
  if (!hasQuery.value || !hasPositive.value) return []
  if (engine.value === 'legacy') return searchLegacy(localDocs.value, query.value)
  return searchBm25(bm25Index.value, query.value)
})

const results = computed(() => matched.value.slice(0, 60))

const suggestions = computed(() =>
  [...localDocs.value]
    .sort((a, b) => (b.d || '').localeCompare(a.d || ''))
    .slice(0, 6)
)

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlight(text, ts) {
  const escaped = escapeHtml(text)
  if (!ts || !ts.length) return escaped
  const pattern = [...ts]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRegExp(escapeHtml(t)))
    .join('|')
  if (!pattern) return escaped
  try {
    return escaped.replace(
      new RegExp(`(${pattern})`, 'gi'),
      '<mark class="ss-mark">$1</mark>'
    )
  } catch {
    return escaped
  }
}

function makeSnippet(text, ts) {
  if (!text) return ''
  const lower = text.toLowerCase()
  let pos = -1
  for (const t of ts) {
    const i = lower.indexOf(t)
    if (i >= 0 && (pos < 0 || i < pos)) pos = i
  }
  if (pos < 0) pos = 0
  const start = Math.max(0, pos - 48)
  const end = Math.min(text.length, pos + 112)
  let snippet = text.slice(start, end)
  if (start > 0) snippet = '…' + snippet
  if (end < text.length) snippet = snippet + '…'
  return highlight(snippet, ts)
}

function clearQuery() {
  query.value = ''
  nextTick(() => inputEl.value?.focus())
}

function setTypeFilter(value) {
  const next = value === '' || activeType.value === value ? '' : value
  query.value = replaceFieldInQuery(query.value, 'type', next)
  if (showAdvanced.value) form.value.type = next
  nextTick(() => inputEl.value?.focus())
}

function toggleAdvanced() {
  if (!showAdvanced.value) {
    const extracted = extractQueryForm(query.value)
    formComplex.value = extracted.complex
    form.value = {
      allWords: extracted.allWords,
      exactPhrase: extracted.exactPhrase,
      anyWords: extracted.anyWords,
      excludeWords: extracted.excludeWords,
      dateFrom: extracted.dateFrom,
      dateTo: extracted.dateTo,
      type: extracted.type,
    }
    showAdvanced.value = true
  } else {
    showAdvanced.value = false
  }
}

function splitFormTerms(value) {
  const out = []
  const re = /(?:"[^"]*"|“[^”]*”|「[^」]*」|『[^』]*』|\S+)/g
  let m
  while ((m = re.exec(String(value || '')))) out.push(m[0])
  return out
}

function cleanPhrase(value) {
  return String(value || '')
    .trim()
    .replace(/^["“「『]+|["”」』]+$/g, '')
    .trim()
}

function buildQueryFromForm() {
  const parts = []
  const all = form.value.allWords.trim()
  if (all) parts.push(formComplex.value ? `(${all})` : all)

  const phrase = cleanPhrase(form.value.exactPhrase)
  if (phrase) parts.push(`"${phrase.replace(/"/g, ' ')}"`)

  const anyTokens = splitFormTerms(form.value.anyWords).filter(Boolean)
  if (anyTokens.length === 1) parts.push(anyTokens[0])
  else if (anyTokens.length > 1) parts.push(`(${anyTokens.join(' OR ')})`)

  for (const rawTok of splitFormTerms(form.value.excludeWords)) {
    const tok = rawTok.replace(/^-+/, '')
    if (tok) parts.push(`-${tok}`)
  }

  if (form.value.dateFrom) parts.push(`after:${form.value.dateFrom}`)
  if (form.value.dateTo) parts.push(`before:${form.value.dateTo}`)
  if (form.value.type) parts.push(`type:${form.value.type}`)
  return parts.join(' ').trim()
}

const previewQuery = computed(() => buildQueryFromForm())

function applyAdvanced() {
  query.value = previewQuery.value
  showAdvanced.value = false
  nextTick(() => inputEl.value?.focus())
}

function resetAdvanced() {
  formComplex.value = false
  form.value = emptyForm()
}

function setEngine(value) {
  if (engine.value === value) return
  engine.value = value
  const url = new URL(window.location.href)
  if (value === 'legacy') url.searchParams.set('engine', 'legacy')
  else url.searchParams.delete('engine')
  window.history.replaceState(null, '', url)
}

let urlTimer = null
let mounted = false
watch(query, (value) => {
  if (!mounted) return
  if (urlTimer) clearTimeout(urlTimer)
  urlTimer = setTimeout(() => {
    const url = new URL(window.location.href)
    if (value.trim()) url.searchParams.set('q', value.trim())
    else url.searchParams.delete('q')
    window.history.replaceState(null, '', url)
  }, 200)
})

function onKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    inputEl.value?.focus()
    inputEl.value?.select()
  }
}

onMounted(async () => {
  mounted = true
  const params = new URLSearchParams(window.location.search)
  if (params.get('engine') === 'legacy') engine.value = 'legacy'
  const initial = params.get('q')
  if (initial) query.value = initial
  window.addEventListener('keydown', onKeydown)
  try {
    docs.value = await loadIndex()
    // 预构建 BM25 索引，避免首次输入时才计算
    void bm25Index.value
  } catch (err) {
    loadError.value = String(err?.message || err)
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (urlTimer) clearTimeout(urlTimer)
})
</script>

<template>
  <div class="ss">
    <div class="ss-search">
      <svg class="ss-icon" viewBox="0 0 20 20" aria-hidden="true">
        <path
          d="M13.5 13.5 18 18M8.5 15a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
        />
      </svg>
      <input
        ref="inputEl"
        v-model="query"
        type="search"
        class="ss-input"
        :placeholder="isEn ? 'Search… try &quot;phrase&quot;, -exclude, OR' : '搜索内容，试试 &quot;短语&quot;、-排除、OR…'"
        :aria-label="isEn ? 'Search site' : '站内搜索'"
        autocomplete="off"
        spellcheck="false"
        @keydown.esc="query ? (query = '') : inputEl?.blur()"
      />
      <button
        v-if="query"
        type="button"
        class="ss-clear"
        :aria-label="isEn ? 'Clear search' : '清空搜索'"
        @click="clearQuery"
      >
        ×
      </button>
    </div>

    <div class="ss-hint">
      <p class="ss-hint-text">
        <template v-if="loading">{{ isEn ? 'Loading search index…' : '正在加载搜索索引…' }}</template>
        <template v-else-if="loadError">
          {{ isEn ? 'Failed to load search index: ' : '搜索索引加载失败：' }}{{ loadError }}
        </template>
        <template v-else>
          {{ isEn ? `Indexed ${localDocs.length} entries` : `已索引 ${localDocs.length} 条内容（${postCount} 条说说）` }}
          · <kbd>Ctrl</kbd> + <kbd>K</kbd> {{ isEn ? 'focus search' : '聚焦搜索' }}
        </template>
      </p>
      <div
        v-if="!loading && !loadError"
        class="ss-engine"
        role="group"
        :aria-label="isEn ? 'Search engine' : '搜索匹配方式'"
      >
        <button
          type="button"
          class="ss-engine-btn"
          :class="{ 'is-active': engine === 'bm25' }"
          :aria-pressed="engine === 'bm25'"
          @click="setEngine('bm25')"
        >
          BM25
        </button>
        <button
          type="button"
          class="ss-engine-btn"
          :class="{ 'is-active': engine === 'legacy' }"
          :aria-pressed="engine === 'legacy'"
          @click="setEngine('legacy')"
        >
          {{ isEn ? 'Legacy' : '旧版' }}
        </button>
      </div>
    </div>

    <template v-if="!loading && !loadError">
      <div class="ss-toolbar">
        <div
          class="ss-type-tabs"
          role="group"
          :aria-label="isEn ? 'Content type' : '内容类型'"
        >
          <button
            v-for="opt in typeOptions"
            :key="opt.value || 'all'"
            type="button"
            class="ss-type-btn"
            :class="{ 'is-active': activeType === opt.value }"
            :aria-pressed="activeType === opt.value"
            @click="setTypeFilter(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
        <button
          type="button"
          class="ss-adv-toggle"
          :class="{ 'is-open': showAdvanced }"
          :aria-expanded="showAdvanced"
          aria-controls="ss-advanced-panel"
          @click="toggleAdvanced"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M3 5h14M6 10h8M8.5 15h3"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
          {{ isEn ? 'Advanced search' : '高级搜索' }}
        </button>
      </div>

      <transition name="ss-adv">
        <form
          v-if="showAdvanced"
          id="ss-advanced-panel"
          class="ss-adv-panel"
          @submit.prevent="applyAdvanced"
        >
          <p v-if="formComplex" class="ss-adv-warn">
            {{
              isEn
                ? 'This query contains complex OR/grouping syntax. It was placed in “All words” as-is and will be kept in parentheses when applied.'
                : '当前查询包含复杂 OR/分组语法，已原样放入“包含全部词”；应用时会用括号整体保留。'
            }}
          </p>

          <div class="ss-adv-grid">
            <label class="ss-adv-field ss-adv-span2">
              <span>{{ isEn ? 'All of these words' : '包含全部词' }}</span>
              <input
                v-model="form.allWords"
                type="text"
                :placeholder="isEn ? 'words separated by spaces' : '空格分隔关键词'"
                autocomplete="off"
              />
            </label>
            <label class="ss-adv-field">
              <span>{{ isEn ? 'This exact phrase' : '精确短语' }}</span>
              <input
                v-model="form.exactPhrase"
                type="text"
                :placeholder="isEn ? 'matched exactly' : '完整匹配这个短语'"
                autocomplete="off"
              />
            </label>
            <label class="ss-adv-field">
              <span>{{ isEn ? 'Any of these words' : '任一关键词' }}</span>
              <input
                v-model="form.anyWords"
                type="text"
                :placeholder="isEn ? 'A B → (A OR B)' : 'A B → (A OR B)'"
                autocomplete="off"
              />
            </label>
            <label class="ss-adv-field">
              <span>{{ isEn ? 'None of these words' : '排除词' }}</span>
              <input
                v-model="form.excludeWords"
                type="text"
                :placeholder="isEn ? 'A B → -A -B' : 'A B → -A -B'"
                autocomplete="off"
              />
            </label>
            <div class="ss-adv-field">
              <span>{{ isEn ? 'Content type' : '内容类型' }}</span>
              <div
                class="ss-type-tabs ss-type-tabs-sm"
                role="group"
                :aria-label="isEn ? 'Content type' : '内容类型'"
              >
                <button
                  v-for="opt in typeOptions"
                  :key="'form-' + (opt.value || 'all')"
                  type="button"
                  class="ss-type-btn"
                  :class="{ 'is-active': form.type === opt.value }"
                  :aria-pressed="form.type === opt.value"
                  @click="form.type = opt.value"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>
            <label class="ss-adv-field">
              <span>{{ isEn ? 'Dates from' : '日期从' }}</span>
              <input v-model="form.dateFrom" type="date" />
            </label>
            <label class="ss-adv-field">
              <span>{{ isEn ? 'Dates to' : '日期到' }}</span>
              <input v-model="form.dateTo" type="date" />
            </label>
          </div>

          <div class="ss-adv-preview">
            <span>{{ isEn ? 'Will apply to search box:' : '将应用到搜索框：' }}</span>
            <code>{{ previewQuery || (isEn ? '(empty)' : '（空）') }}</code>
          </div>

          <div class="ss-adv-actions">
            <button type="submit" class="ss-adv-apply">
              {{ isEn ? 'Apply to search box' : '应用到搜索框' }}
            </button>
            <button type="button" class="ss-adv-reset" @click="resetAdvanced">
              {{ isEn ? 'Reset' : '重置' }}
            </button>
          </div>

          <div class="ss-adv-help">
            <p class="ss-adv-help-title">
              {{ isEn ? 'Syntax reference (can also be typed directly)' : '语法速查（也可以直接输入）' }}
            </p>
            <ul>
              <li><code>"短语"</code>{{ isEn ? ' — exact phrase' : ' — 精确匹配短语' }}</li>
              <li><code>-词</code> / <code>-"短语"</code>{{ isEn ? ' — exclude' : ' — 排除词或短语' }}</li>
              <li><code>A OR B</code> / <code>A | B</code>{{ isEn ? ' — either; space / AND requires both' : ' — 任一匹配；空格或 AND 表示同时满足' }}</li>
              <li><code>(A OR B) -C</code>{{ isEn ? ' — grouping' : ' — 括号分组' }}</li>
              <li><code>date:2026-08</code>{{ isEn ? ' — date prefix' : ' — 按日期筛选' }}</li>
              <li><code>after:2026-08-01 before:2026-08-31</code>{{ isEn ? ' — inclusive date range' : ' — 日期范围（含边界）' }}</li>
              <li><code>type:post</code> / <code>type:page</code>{{ isEn ? ' — posts or pages only' : ' — 只搜说说或页面' }}</li>
            </ul>
          </div>
        </form>
      </transition>

      <div v-if="!hasQuery" class="ss-empty">
        <h2 class="ss-section-title">{{ isEn ? 'Browse' : '最近更新' }}</h2>
        <ul class="ss-suggestions">
          <li v-for="doc in suggestions" :key="doc.u">
            <a :href="withBase(doc.u)" class="ss-suggestion-link">
              <span class="ss-suggestion-title">{{ doc.t }}</span>
              <span v-if="doc.d" class="ss-suggestion-date">{{ doc.d }}</span>
            </a>
          </li>
        </ul>
      </div>

      <div v-else-if="results.length === 0" class="ss-no-results">
        <p>{{ isEn ? 'No results found.' : '没有找到相关内容。' }}</p>
        <p class="ss-no-results-tip">
          <template v-if="hasQuery && !hasPositive">
            {{
              isEn
                ? 'Add at least one positive keyword; words starting with - are exclusions.'
                : '请至少输入一个正向关键词；以 - 开头的内容表示排除。'
            }}
          </template>
          <template v-else>
            {{ isEn ? 'Try fewer or more general keywords.' : '试试减少关键词，或换一个更宽泛的词。' }}
          </template>
        </p>
      </div>

      <div v-else class="ss-results-wrap">
        <p class="ss-count">
          {{ isEn ? `${matched.length} result(s)` : `找到 ${matched.length} 条结果` }}
          <span v-if="matched.length > results.length">
            · {{ isEn ? `showing first ${results.length}` : `显示前 ${results.length} 条` }}
          </span>
        </p>
        <ul class="ss-results">
          <li v-for="{ doc } in results" :key="doc.u" class="ss-result">
            <a :href="withBase(doc.u)" class="ss-result-title" v-html="highlight(doc.t, terms)"></a>
            <div class="ss-result-meta">
              <span v-if="doc.d">{{ doc.d }}</span>
              <span class="ss-kind">{{ doc.k === 'post' ? (isEn ? 'Post' : '说说') : (isEn ? 'Page' : '页面') }}</span>
            </div>
            <p v-if="doc.c" class="ss-result-snippet" v-html="makeSnippet(doc.c, terms)"></p>
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>

<style scoped>
.ss {
  margin: 1.5rem 0 3rem;
}

.ss-search {
  position: relative;
  display: flex;
  align-items: center;
}

.ss-icon {
  position: absolute;
  left: 0.9rem;
  width: 1.15rem;
  height: 1.15rem;
  color: var(--vp-c-text-3);
  pointer-events: none;
}

.ss-input {
  width: 100%;
  padding: 0.75rem 2.5rem 0.75rem 2.7rem;
  font-size: 1rem;
  line-height: 1.4;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  outline: none;
  transition: border-color 0.2s, box-shadow 0.2s;
  -webkit-appearance: none;
}

.ss-input:focus {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 3px var(--vp-c-brand-soft);
}

.ss-input::-webkit-search-cancel-button {
  display: none;
}

.ss-clear {
  position: absolute;
  right: 0.6rem;
  width: 1.8rem;
  height: 1.8rem;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--vp-c-text-3);
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.ss-clear:hover {
  background: var(--vp-c-default-soft);
  color: var(--vp-c-text-1);
}

.ss-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem 1rem;
  margin: 0.6rem 0 0.85rem;
  font-size: 0.8rem;
  color: var(--vp-c-text-3);
}

.ss-hint-text {
  margin: 0;
}

.ss-hint kbd {
  padding: 0.1rem 0.35rem;
  font-size: 0.72rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 4px;
  background: var(--vp-c-bg-soft);
}

.ss-engine {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg-soft);
}

.ss-engine-btn {
  padding: 0.15rem 0.5rem;
  font-family: inherit;
  font-size: 0.7rem;
  line-height: 1.4;
  color: var(--vp-c-text-3);
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
}

.ss-engine-btn:hover {
  color: var(--vp-c-text-1);
}

.ss-engine-btn.is-active {
  color: var(--vp-c-brand-1);
  font-weight: 600;
  background: var(--vp-c-bg);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.ss-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.75rem;
  margin: 0 0 1rem;
}

.ss-type-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  padding: 2px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  background: var(--vp-c-bg-soft);
}

.ss-type-btn {
  padding: 0.25rem 0.65rem;
  font-family: inherit;
  font-size: 0.76rem;
  line-height: 1.4;
  color: var(--vp-c-text-3);
  background: transparent;
  border: none;
  border-radius: 5px;
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
}

.ss-type-btn:hover {
  color: var(--vp-c-text-1);
}

.ss-type-btn.is-active {
  color: var(--vp-c-brand-1);
  font-weight: 600;
  background: var(--vp-c-bg);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.ss-type-tabs-sm .ss-type-btn {
  padding: 0.2rem 0.55rem;
  font-size: 0.74rem;
}

.ss-adv-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.65rem;
  font-family: inherit;
  font-size: 0.78rem;
  line-height: 1.3;
  color: var(--vp-c-text-2);
  background: transparent;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background 0.15s;
}

.ss-adv-toggle svg {
  width: 15px;
  height: 15px;
  flex: none;
}

.ss-adv-toggle:hover {
  color: var(--vp-c-brand-1);
  border-color: var(--vp-c-brand-1);
}

.ss-adv-toggle.is-open {
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  border-color: var(--vp-c-brand-1);
}

.ss-adv-panel {
  margin: 0 0 1.25rem;
  padding: 1rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
}

.ss-adv-warn {
  margin: 0 0 0.75rem;
  padding: 0.5rem 0.65rem;
  font-size: 0.78rem;
  line-height: 1.55;
  color: var(--vp-c-warning-1, var(--vp-c-text-1));
  background: var(--vp-c-warning-soft, var(--vp-c-default-soft));
  border-radius: 7px;
}

.ss-adv-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem 0.9rem;
}

.ss-adv-span2 {
  grid-column: span 2;
}

.ss-adv-field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 0;
  font-size: 0.78rem;
  color: var(--vp-c-text-2);
}

.ss-adv-field input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 0.48rem 0.6rem;
  font-family: inherit;
  font-size: 0.85rem;
  line-height: 1.35;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.ss-adv-field input:focus {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 2px var(--vp-c-brand-soft);
}

.ss-adv-field input[type='date'] {
  color-scheme: light dark;
}

.ss-adv-preview {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.45rem;
  margin: 0.85rem 0 0.75rem;
  font-size: 0.78rem;
  color: var(--vp-c-text-3);
}

.ss-adv-preview code {
  padding: 0.15rem 0.4rem;
  font-size: 0.78rem;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider-light);
  border-radius: 5px;
  word-break: break-word;
}

.ss-adv-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.ss-adv-apply {
  padding: 0.42rem 0.85rem;
  font-family: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  line-height: 1.35;
  color: var(--vp-c-white, #fff);
  background: var(--vp-c-brand-1);
  border: none;
  border-radius: 7px;
  cursor: pointer;
  transition: filter 0.15s;
}

.ss-adv-apply:hover {
  filter: brightness(1.08);
}

.ss-adv-reset {
  padding: 0.42rem 0.75rem;
  font-family: inherit;
  font-size: 0.82rem;
  line-height: 1.35;
  color: var(--vp-c-text-2);
  background: transparent;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}

.ss-adv-reset:hover {
  color: var(--vp-c-text-1);
  border-color: var(--vp-c-text-3);
}

.ss-adv-help {
  margin-top: 0.85rem;
  padding-top: 0.75rem;
  font-size: 0.78rem;
  line-height: 1.65;
  color: var(--vp-c-text-3);
  border-top: 1px solid var(--vp-c-divider);
}

.ss-adv-help-title {
  margin: 0 0 0.3rem;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.ss-adv-help ul {
  margin: 0;
  padding-left: 1.1rem;
}

.ss-adv-help li + li {
  margin-top: 0.12rem;
}

.ss-adv-help code {
  padding: 0.04rem 0.3rem;
  font-size: 0.74rem;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider-light);
  border-radius: 4px;
}

.ss-adv-enter-active,
.ss-adv-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.ss-adv-enter-from,
.ss-adv-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (max-width: 640px) {
  .ss-adv-grid {
    grid-template-columns: 1fr;
  }

  .ss-adv-span2 {
    grid-column: auto;
  }
}

.ss-section-title {
  margin: 0 0 0.6rem;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--vp-c-text-3);
}

.ss-suggestions {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--vp-c-divider);
}

.ss-suggestions li {
  border-bottom: 1px solid var(--vp-c-divider-light);
}

.ss-suggestion-link {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  padding: 0.6rem 0.25rem;
  color: var(--vp-c-text-1);
  text-decoration: none;
}

.ss-suggestion-link:hover .ss-suggestion-title {
  color: var(--vp-c-brand-1);
}

.ss-suggestion-title {
  flex: 1;
  min-width: 0;
  font-size: 0.9rem;
  transition: color 0.15s;
}

.ss-suggestion-date {
  flex-shrink: 0;
  font-size: 0.75rem;
  color: var(--vp-c-text-3);
  font-variant-numeric: tabular-nums;
}

.ss-no-results {
  padding: 2.5rem 1rem;
  text-align: center;
  color: var(--vp-c-text-2);
  border: 1px dashed var(--vp-c-divider);
  border-radius: 10px;
}

.ss-no-results-tip {
  margin-top: 0.4rem;
  font-size: 0.8rem;
  color: var(--vp-c-text-3);
}

.ss-count {
  margin: 0 0 0.5rem;
  font-size: 0.8rem;
  color: var(--vp-c-text-3);
}

.ss-results {
  list-style: none;
  margin: 0;
  padding: 0;
}

.ss-result {
  padding: 0.9rem 0;
  border-bottom: 1px solid var(--vp-c-divider-light);
}

.ss-result-title {
  display: inline-block;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.45;
  color: var(--vp-c-brand-1);
  text-decoration: none;
}

.ss-result-title:hover {
  text-decoration: underline;
}

.ss-result-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.2rem;
  font-size: 0.75rem;
  color: var(--vp-c-text-3);
  font-variant-numeric: tabular-nums;
}

.ss-kind {
  padding: 0.02rem 0.35rem;
  font-size: 0.68rem;
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  border-radius: 3px;
}

.ss-result-snippet {
  margin: 0.3rem 0 0;
  font-size: 0.85rem;
  line-height: 1.65;
  color: var(--vp-c-text-2);
  word-break: break-word;
}

.ss-result :deep(.ss-mark) {
  padding: 0 0.1em;
  color: inherit;
  background: var(--vp-c-brand-soft);
  border-radius: 2px;
}
</style>
