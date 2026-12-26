<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useData, withBase } from 'vitepress'

const { lang } = useData()

const query = ref('')
const inputEl = ref(null)
const docs = ref([])
const loading = ref(true)
const loadError = ref('')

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

const terms = computed(() =>
  query.value
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
)

const hasQuery = computed(() => terms.value.length > 0)

const localDocs = computed(() =>
  docs.value.filter((d) => (d.l || 'zh') === activeLang.value)
)

const postCount = computed(
  () => localDocs.value.filter((d) => d.k === 'post').length
)

const matched = computed(() => {
  const ts = terms.value
  if (!ts.length) return []
  const out = []
  for (const doc of localDocs.value) {
    const title = (doc.t || '').toLowerCase()
    const text = (doc.c || '').toLowerCase()
    const date = (doc.d || '').toLowerCase()
    const hay = `${title} ${text} ${date}`
    let ok = true
    let score = 0
    for (const term of ts) {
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
      b.score - a.score || (b.doc.d || '').localeCompare(a.doc.d || '')
  )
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
  const initial = new URLSearchParams(window.location.search).get('q')
  if (initial) query.value = initial
  window.addEventListener('keydown', onKeydown)
  try {
    docs.value = await loadIndex()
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
        :placeholder="isEn ? 'Search posts, titles, dates…' : '搜索说说内容、标题、日期…'"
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

    <p class="ss-hint">
      <template v-if="loading">{{ isEn ? 'Loading search index…' : '正在加载搜索索引…' }}</template>
      <template v-else-if="loadError">
        {{ isEn ? 'Failed to load search index: ' : '搜索索引加载失败：' }}{{ loadError }}
      </template>
      <template v-else>
        {{ isEn ? `Indexed ${localDocs.length} entries` : `已索引 ${localDocs.length} 条内容（${postCount} 条说说）` }}
        · <kbd>Ctrl</kbd> + <kbd>K</kbd> {{ isEn ? 'focus search' : '聚焦搜索' }}
      </template>
    </p>

    <template v-if="!loading && !loadError">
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
          {{ isEn ? 'Try fewer or more general keywords.' : '试试减少关键词，或换一个更宽泛的词。' }}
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
  margin: 0.6rem 0 1.25rem;
  font-size: 0.8rem;
  color: var(--vp-c-text-3);
}

.ss-hint kbd {
  padding: 0.1rem 0.35rem;
  font-size: 0.72rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 4px;
  background: var(--vp-c-bg-soft);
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
