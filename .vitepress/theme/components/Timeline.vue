<script setup>
import { ref, computed, watch } from 'vue'
import FilterSelect from './FilterSelect.vue'

const props = defineProps({
  posts: { type: Array, required: true },
  limit: { type: Number, default: 0 },
  showMore: { type: Boolean, default: false },
  showControls: { type: Boolean, default: false }
})

const expanded = ref(false)
const yearFilter = ref('all')
const monthFilter = ref('all')
const mediaFilter = ref('all')
const sourceFilter = ref('all')
const sortBy = ref('newest')

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']

const MONTH_OPTIONS = [
  { value: 'all', label: '全部月份' },
  ...MONTHS.map((label, i) => ({ value: String(i + 1), label }))
]

const MEDIA_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'withImages', label: '含图片' },
  { value: 'textOnly', label: '纯文字' }
]

const SORT_OPTIONS = [
  { value: 'newest', label: '最新优先' },
  { value: 'oldest', label: '最早优先' },
  { value: 'imagesDesc', label: '图片最多' },
  { value: 'imagesAsc', label: '图片最少' }
]

function sourceKey(post) {
  return String(post.source || '').trim()
}

const yearOptions = computed(() => {
  const counts = new Map()
  for (const post of props.posts) {
    const year = new Date(post.ts * 1000).getFullYear()
    counts.set(year, (counts.get(year) || 0) + 1)
  }
  return [
    { value: 'all', label: '全部年份' },
    ...[...counts.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([year, count]) => ({ value: String(year), label: `${year}年`, count }))
  ]
})

const sourceOptions = computed(() => {
  const counts = new Map()
  for (const post of props.posts) {
    const key = sourceKey(post)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return [
    { value: 'all', label: '全部设备 / 来源' },
    ...[...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, count, label: value || '未记录设备' }))
  ]
})

const isFiltered = computed(() =>
  yearFilter.value !== 'all' ||
  monthFilter.value !== 'all' ||
  mediaFilter.value !== 'all' ||
  sourceFilter.value !== 'all'
)

const hasActiveControls = computed(() => isFiltered.value || sortBy.value !== 'newest')

function matchesFilters(post) {
  const d = new Date(post.ts * 1000)
  if (yearFilter.value !== 'all' && String(d.getFullYear()) !== yearFilter.value) return false
  if (monthFilter.value !== 'all' && String(d.getMonth() + 1) !== monthFilter.value) return false
  const imageCount = (post.images || []).length
  if (mediaFilter.value === 'withImages' && imageCount === 0) return false
  if (mediaFilter.value === 'textOnly' && imageCount > 0) return false
  if (sourceFilter.value !== 'all' && sourceKey(post) !== sourceFilter.value) return false
  return true
}

const sortedPosts = computed(() => {
  const list = props.posts.filter(matchesFilters)
  if (sortBy.value === 'imagesDesc' || sortBy.value === 'imagesAsc') {
    const dir = sortBy.value === 'imagesDesc' ? -1 : 1
    return [...list].sort((a, b) => {
      const diff = ((a.images || []).length - (b.images || []).length) * dir
      return diff || b.ts - a.ts
    })
  }
  const dir = sortBy.value === 'oldest' ? 1 : -1
  return [...list].sort((a, b) => (a.ts - b.ts) * dir)
})

const isDateSort = computed(() => sortBy.value === 'newest' || sortBy.value === 'oldest')

const totalCount = computed(() => props.posts.length)
const resultCount = computed(() => sortedPosts.value.length)

const visiblePosts = computed(() => {
  if (props.limit > 0 && !expanded.value) {
    return sortedPosts.value.slice(0, props.limit)
  }
  return expanded.value ? sortedPosts.value : sortedPosts.value.slice(0, 30)
})

watch([yearFilter, monthFilter, mediaFilter, sourceFilter, sortBy], () => {
  expanded.value = false
})

function resetControls() {
  yearFilter.value = 'all'
  monthFilter.value = 'all'
  mediaFilter.value = 'all'
  sourceFilter.value = 'all'
  sortBy.value = 'newest'
}

function formatTime(ts) {
  const d = new Date(ts * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function formatDate(ts, withYear = false) {
  const d = new Date(ts * 1000)
  if (withYear) {
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
  }
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

function getYearMonth(ts) {
  const d = new Date(ts * 1000)
  return `${d.getFullYear()}年${MONTHS[d.getMonth()]}`
}

function getDayOfWeek(ts) {
  const d = new Date(ts * 1000)
  const days = ['日', '一', '二', '三', '四', '五', '六']
  return '周' + days[d.getDay()]
}

function galleryClass(count) {
  if (count <= 1) return 'tl-gallery-single'
  return `tl-gallery-multi ${count === 2 ? 'tl-gallery-cols-2' : 'tl-gallery-cols-3'}`
}

const groupedPosts = computed(() => {
  if (!isDateSort.value) {
    if (!visiblePosts.value.length) return []
    return [{
      label: sortBy.value === 'imagesDesc' ? '按图片数量排序（从多到少）' : '按图片数量排序（从少到多）',
      flat: true,
      posts: visiblePosts.value
    }]
  }

  const groups = []
  let currentKey = null
  let currentGroup = null

  for (const post of visiblePosts.value) {
    const key = getYearMonth(post.ts)
    if (key !== currentKey) {
      currentGroup = { label: key, flat: false, posts: [] }
      groups.push(currentGroup)
      currentKey = key
    }
    currentGroup.posts.push(post)
  }
  return groups
})
</script>

<template>
  <div class="tl">
    <div class="tl-header">
      <span class="tl-count">{{ resultCount }}</span>
      <span class="tl-label">{{ isFiltered ? `/ ${totalCount} 条说说` : '条说说' }}</span>
    </div>

    <div v-if="showControls" class="tl-controls" role="group" aria-label="筛选与排序">
      <div class="tl-controls-grid">
        <div class="tl-control">
          <span>年份</span>
          <FilterSelect v-model="yearFilter" :options="yearOptions" aria-label="年份" />
        </div>
        <div class="tl-control">
          <span>月份</span>
          <FilterSelect v-model="monthFilter" :options="MONTH_OPTIONS" aria-label="月份" />
        </div>
        <div class="tl-control">
          <span>图片</span>
          <FilterSelect v-model="mediaFilter" :options="MEDIA_OPTIONS" aria-label="图片" />
        </div>
        <div class="tl-control">
          <span>排序</span>
          <FilterSelect v-model="sortBy" :options="SORT_OPTIONS" aria-label="排序" />
        </div>
        <div class="tl-control tl-control-source">
          <span>设备 / 来源</span>
          <FilterSelect v-model="sourceFilter" :options="sourceOptions" aria-label="设备 / 来源" />
        </div>
      </div>
      <div class="tl-controls-meta">
        <span v-if="isFiltered">筛选出 {{ resultCount }} / {{ totalCount }} 条</span>
        <span v-else>共 {{ totalCount }} 条说说</span>
        <button
          v-if="hasActiveControls"
          type="button"
          class="tl-reset"
          @click="resetControls"
        >
          重置筛选与排序
        </button>
      </div>
    </div>

    <div v-if="resultCount === 0" class="tl-empty">
      <p class="tl-empty-title">没有符合条件的说说</p>
      <p class="tl-empty-tip">调整筛选条件后再试试。</p>
      <button v-if="showControls" type="button" class="tl-reset" @click="resetControls">
        重置筛选与排序
      </button>
    </div>

    <div v-else class="tl-content">
      <div v-for="group in groupedPosts" :key="group.label" class="tl-group">
        <div class="tl-month">{{ group.label }}</div>

        <div v-for="post in group.posts" :key="post.tid" class="tl-node">
          <div class="tl-time-badge">{{ formatTime(post.ts) }}</div>

          <div class="tl-card">
            <div class="tl-card-meta">
              <span class="tl-weekday">{{ getDayOfWeek(post.ts) }}</span>
              <span class="tl-date">{{ formatDate(post.ts, group.flat) }}</span>
              <span v-if="post.source" class="tl-source">{{ post.source }}</span>
            </div>

            <div class="tl-card-body" v-html="post.content || '<em style=&quot;opacity:0.3&quot;>...</em>'" />

            <div
              v-if="post.images && post.images.length"
              class="tl-gallery"
              :class="galleryClass(post.images.length)"
            >
              <div
                v-for="(img, i) in post.images"
                :key="i"
                class="tl-thumb"
              >
                <img
                  :src="'/LCYBlogBak/downloaded/' + img"
                  :alt="'图片 ' + (i + 1)"
                  loading="lazy"
                />
              </div>
            </div>

            <a v-if="post.link" :href="'/LCYBlogBak' + post.link" class="tl-link">查看原文 →</a>
          </div>
        </div>
      </div>

      <div v-if="showMore" class="tl-more">
        <a href="/LCYBlogBak/timeline">查看更多 →</a>
      </div>
      <button
        v-else-if="!expanded && resultCount > 30"
        type="button"
        class="tl-more tl-more-btn"
        @click="expanded = true"
      >
        展开全部 {{ resultCount }} 条
      </button>
    </div>
  </div>
</template>

<style scoped>
.tl {
  max-width: 700px;
  margin: -1rem auto 0;
}

.tl-header {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
  margin-bottom: 2rem;
}

.tl-count {
  font-size: 2.5rem;
  font-weight: 700;
  color: var(--vp-c-brand-1);
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.tl-label {
  font-size: 0.85rem;
  color: var(--vp-c-text-3);
}

.tl-controls {
  margin-bottom: 1.25rem;
  padding: 0.8rem 0.9rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
}

.tl-controls-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.6rem 0.75rem;
}

.tl-control {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
  font-size: 0.72rem;
  color: var(--vp-c-text-3);
}

.tl-control-source {
  grid-column: span 2;
}

.tl-controls-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem 0.75rem;
  margin-top: 0.65rem;
  font-size: 0.75rem;
  color: var(--vp-c-text-3);
}

.tl-reset {
  padding: 0.28rem 0.65rem;
  font-family: inherit;
  font-size: 0.75rem;
  color: var(--vp-c-brand-1);
  background: transparent;
  border: 1px solid var(--vp-c-brand-1);
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.tl-reset:hover {
  color: var(--vp-c-bg);
  background: var(--vp-c-brand-1);
}

.tl-empty {
  padding: 2.5rem 1rem;
  text-align: center;
  border: 1px dashed var(--vp-c-divider);
  border-radius: 10px;
}

.tl-empty-title {
  margin: 0;
  font-size: 0.95rem;
  color: var(--vp-c-text-2);
}

.tl-empty-tip {
  margin: 0.35rem 0 0.85rem;
  font-size: 0.8rem;
  color: var(--vp-c-text-3);
}

@media (max-width: 560px) {
  .tl-controls-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.tl-content {
  border-top: 1px solid var(--vp-c-divider);
  padding-top: 0.5rem;
}

.tl-group {
  margin-bottom: 0;
}

.tl-month {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--vp-c-text-3);
  padding: 1rem 0 0.5rem;
  border-bottom: 1px solid var(--vp-c-divider);
  margin-bottom: 0.75rem;
  position: sticky;
  top: 55px;
  background: var(--vp-c-bg);
  z-index: 10;
}

.tl-node {
  display: flex;
  gap: 0.75rem;
  padding: 0.625rem 0;
  border-bottom: 1px solid var(--vp-c-divider-light);
  transition: background 0.15s;
}

.tl-node:last-child {
  border-bottom: none;
}

.tl-node:hover {
  background: var(--vp-c-bg-soft);
  margin: 0 -0.75rem;
  padding-left: 0.75rem;
  padding-right: 0.75rem;
  border-radius: 6px;
}

.tl-time-badge {
  flex-shrink: 0;
  width: 48px;
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--vp-c-brand-1);
  font-variant-numeric: tabular-nums;
  padding-top: 0.15rem;
  text-align: right;
}

.tl-card {
  flex: 1;
  min-width: 0;
}

.tl-card-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.2rem;
}

.tl-weekday {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  padding: 0.05rem 0.4rem;
  border-radius: 3px;
}

.tl-date {
  font-size: 0.75rem;
  color: var(--vp-c-text-2);
}

.tl-source {
  font-size: 0.65rem;
  color: var(--vp-c-text-3);
  margin-left: auto;
}

.tl-card-body {
  font-size: 0.9rem;
  line-height: 1.65;
  color: var(--vp-c-text-1);
  word-break: break-word;
  text-wrap: pretty;
  overflow-wrap: break-word;
}

.tl-card-body :deep(p) {
  margin: 0 0 0.35rem;
}

.tl-card-body :deep(p:last-child) {
  margin-bottom: 0;
}

.tl-card-body :deep(a) {
  color: var(--vp-c-brand-1);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.tl-card-body :deep(code) {
  padding: 0.1rem 0.3rem;
  font-size: 0.85em;
  background: var(--vp-c-default-soft);
  border-radius: 4px;
}

.tl-gallery {
  margin-top: 0.5rem;
  font-size: 0;
}

.tl-thumb {
  display: block;
  overflow: hidden;
  border-radius: 8px;
  background: var(--vp-c-default-soft);
  cursor: zoom-in;
}

.tl-thumb img {
  display: block;
  width: 100%;
  height: auto;
  margin: 0;
  border-radius: 0;
  vertical-align: top;
  transition: transform 0.25s ease, opacity 0.2s ease;
}

.tl-thumb:hover img {
  opacity: 0.92;
  transform: scale(1.02);
}

/* 单图：按原比例展示，限制最大高度避免竖图过长 */
.tl-gallery-single {
  line-height: 0;
}

.tl-gallery-single .tl-thumb {
  display: inline-block;
  max-width: 100%;
}

.tl-gallery-single .tl-thumb img {
  width: auto;
  max-width: 100%;
  max-height: min(440px, 70vh);
}

/* 多图：CSS 多列瀑布流，保持原图比例，不裁剪 */
.tl-gallery-multi {
  column-gap: 6px;
  column-fill: balance;
}

.tl-gallery-cols-2 {
  column-count: 2;
}

.tl-gallery-cols-3 {
  column-count: 3;
}

.tl-gallery-multi .tl-thumb {
  width: 100%;
  margin: 0 0 6px;
  break-inside: avoid;
  -webkit-column-break-inside: avoid;
  page-break-inside: avoid;
}

.tl-gallery-multi .tl-thumb:last-child {
  margin-bottom: 0;
}

.tl-gallery-multi .tl-thumb img {
  width: 100%;
  height: auto;
}

@media (max-width: 640px) {
  .tl-gallery-multi {
    column-gap: 4px;
  }

  .tl-gallery-cols-3 {
    column-count: 2;
  }

  .tl-gallery-multi .tl-thumb {
    margin-bottom: 4px;
  }
}

.tl-more {
  text-align: center;
  padding: 0.875rem;
  margin-top: 0.75rem;
  cursor: pointer;
  font-size: 0.8rem;
  color: var(--vp-c-text-3);
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  transition: all 0.2s;
}

.tl-more:hover {
  color: var(--vp-c-brand-1);
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.tl-more-btn {
  display: block;
  width: 100%;
  font-family: inherit;
  font-size: 0.8rem;
  background: transparent;
}

.tl-card-body :deep(em) {
  color: var(--vp-c-text-3);
}

.tl-link {
  display: inline-block;
  margin-top: 0.4rem;
  font-size: 0.75rem;
  color: var(--vp-c-brand-1);
  text-decoration: none;
  opacity: 0.7;
  transition: opacity 0.15s;
}

.tl-link:hover {
  opacity: 1;
}
</style>
