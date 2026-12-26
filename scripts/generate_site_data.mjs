/**
 * 生成站点派生内容（不修改任何原始说说文件）：
 * 1. 每个年月目录下的 index.md —— 该月说说目录页
 * 2. 根目录 archive.md —— 按年月归档的总目录
 * 3. public/search-index.json —— 站内搜索索引（支持中文子串匹配）
 *
 * 该脚本由 .vitepress/config.mts 在启动/构建时自动调用，
 * 也可以手动运行：node scripts/generate_site_data.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STATIC_PAGES = [
  { file: 'intro.md', url: '/intro.html', lang: 'zh', title: '项目介绍' },
  { file: 'tech.md', url: '/tech.html', lang: 'zh', title: '技术细节' },
  { file: 'en/intro.md', url: '/en/intro.html', lang: 'en', title: 'About This Project' },
  { file: 'en/tech.md', url: '/en/tech.html', lang: 'en', title: 'Technical Details' },
]

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

function writeIfChanged(file, content) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  if (old === content) return false
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, 'utf8')
  return true
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { data: {}, body: raw }
  const data = {}
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (kv) data[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim()
  }
  return { data, body: raw.slice(match[0].length) }
}

/** 把 Markdown 转成用于搜索/摘要的纯文本 */
function markdownToText(md) {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_`~>|]/g, ' ')
    .replace(/@\{uin:\d+,nick:([^,}]*),who:\d+\}/g, '@$1')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function truncate(str, max) {
  const chars = Array.from(str)
  return chars.length > max ? chars.slice(0, max).join('') + '…' : str
}

function safeLinkText(str) {
  return str
    .replace(/[*_`\[\]<>|\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parsePost(file) {
  const raw = readText(file)
  if (!raw) return null
  const { data, body } = parseFrontmatter(raw)
  const rel = path.relative(ROOT, file).replace(/\\/g, '/')
  const url = '/' + rel.replace(/\.md$/, '.html')

  const nameMatch = path.basename(file).match(
    /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})_/
  )
  if (!nameMatch) return null
  const [, year, month, day, hour, minute, second] = nameMatch
  const date = `${year}-${month}-${day}`
  const time = `${hour}:${minute}:${second}`

  // 去掉元信息行、图片段落与标题，保留正文 / 转发内容
  const contentMd = body
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim()
      if (!t) return true
      if (/^\*\*(发布人|设备|TID)\*\*/.test(t)) return false
      if (/^#{1,6}\s/.test(t)) return false
      if (/^!\[[^\]]*\]\([^)]*\)$/.test(t)) return false
      if (/^---+$/.test(t)) return false
      return true
    })
    .join('\n')

  const text = markdownToText(contentMd)
  const title = data.title || `${year}年${month}月${day}日 ${time}`
  const preview = truncate(text, 72)
  const images = (raw.match(/!\[[^\]]*\]\([^)]*\)/g) || []).length

  return {
    year,
    month,
    day,
    date,
    time,
    ts: `${date} ${time}`,
    url,
    title,
    text,
    preview,
    images,
    monthKey: `${year}-${month}`,
  }
}

function readStaticPage(page, stats) {
  const file = path.join(ROOT, page.file)
  const raw = readText(file)
  if (!raw) return null
  const { data, body } = parseFrontmatter(raw)
  const contentMd = body
    .split(/\r?\n/)
    .filter((line) => !/^\s*<[^>]+>\s*$/.test(line))
    .join('\n')
    .replace(/^import\s.+$/gm, '')
    .replace(/^const\s.+$/gm, '')
  let text = markdownToText(contentMd)
  if (stats) {
    text = text.replace(/\{\{\s*stats\.([A-Za-z0-9_]+)\s*\}\}/g, (_, key) =>
      stats[key] !== undefined ? String(stats[key]) : ''
    )
  }
  if (!text) return null
  return {
    url: page.url,
    title: data.title || page.title,
    description: data.description || '',
    text,
    lang: page.lang,
    date: '',
    kind: 'page',
  }
}

export function generateSiteData({ quiet = false } = {}) {
  const postYears = fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d{4}$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()

  const posts = []
  for (const year of postYears) {
    const yearDir = path.join(ROOT, year)
    if (!fs.existsSync(yearDir)) continue
    for (const month of fs.readdirSync(yearDir).sort()) {
      const monthDir = path.join(yearDir, month)
      if (!fs.statSync(monthDir).isDirectory()) continue
      for (const file of fs.readdirSync(monthDir).sort()) {
        if (!file.endsWith('.md') || file === 'index.md') continue
        const post = parsePost(path.join(monthDir, file))
        if (post) posts.push(post)
      }
    }
  }
  posts.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))

  const byMonth = new Map()
  for (const post of posts) {
    if (!byMonth.has(post.monthKey)) byMonth.set(post.monthKey, [])
    byMonth.get(post.monthKey).push(post)
  }

  // 1) 生成每月目录页
  let monthFilesChanged = 0
  for (const [monthKey, monthPosts] of byMonth) {
    const [year, month] = monthKey.split('-')
    const monthName = `${year}年${Number(month)}月`
    const lines = [
      '---',
      `title: ${monthName}`,
      `description: ${monthName} · ${monthPosts.length} 条说说`,
      'outline: false',
      '---',
      '',
      `# ${monthName}`,
      '',
      `共 **${monthPosts.length}** 条说说 · [查看完整时间线](/timeline) · [返回归档目录](/archive)`,
      '',
      ...monthPosts.map((post) => {
        const label = `${Number(post.day)}日 ${post.time.slice(0, 5)}`
        const snippet = safeLinkText(post.preview)
        const extra = post.images ? `（${post.images} 张图）` : ''
        const suffix = snippet ? ` · ${snippet}${extra}` : extra
        return `- [${label}](${post.url})${suffix}`
      }),
      '',
    ]
    const content = lines.join('\n')
    if (
      writeIfChanged(path.join(ROOT, year, month, 'index.md'), content)
    ) {
      monthFilesChanged++
    }
  }

  // 2) 生成归档总目录 archive.md
  const archiveLines = [
    '---',
    'title: 归档目录',
    'description: 按年月浏览全部说说',
    'outline: false',
    '---',
    '',
    '# 归档目录',
    '',
    `共 **${posts.length}** 条说说，按时间倒序排列。也可以直接查看 [完整时间线](/timeline) 或使用 [站内搜索](/search)。`,
    '',
  ]
  const years = [...new Set([...byMonth.keys()].map((k) => k.slice(0, 4)))].sort(
    (a, b) => Number(b) - Number(a)
  )
  for (const year of years) {
    archiveLines.push(`## ${year}年`, '')
    const months = [...byMonth.keys()]
      .filter((k) => k.startsWith(year + '-'))
      .sort((a, b) => b.localeCompare(a))
    for (const key of months) {
      const month = key.slice(5)
      const count = byMonth.get(key).length
      archiveLines.push(
        `- [${year}年${Number(month)}月](/${year}/${month}/) — ${count} 条说说`
      )
    }
    archiveLines.push('')
  }
  const archiveChanged = writeIfChanged(
    path.join(ROOT, 'archive.md'),
    archiveLines.join('\n')
  )

  // 3) 生成站点动态元数据（供文档/首页动态展示，避免写死数量与日期）
  const firstPost = posts[posts.length - 1]
  const lastPost = posts[0]
  const monthNamesEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]
  const imageCount = fs.existsSync(path.join(ROOT, 'public', 'downloaded'))
    ? fs
        .readdirSync(path.join(ROOT, 'public', 'downloaded'))
        .filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f)).length
    : 0
  const stats = {
    postCount: posts.length,
    imageCount,
    firstDate: firstPost?.date || '',
    lastDate: lastPost?.date || '',
    rangeZh: firstPost && lastPost
      ? `${firstPost.year}.${firstPost.month} — ${lastPost.year}.${lastPost.month}`
      : '',
    rangeFullZh: firstPost && lastPost
      ? `${firstPost.year}年${Number(firstPost.month)}月至${lastPost.year}年${Number(lastPost.month)}月`
      : '',
    rangeFullEn: firstPost && lastPost
      ? `${monthNamesEn[Number(firstPost.month) - 1]} ${firstPost.year} – ${monthNamesEn[Number(lastPost.month) - 1]} ${lastPost.year}`
      : '',
  }
  const metaChanged = writeIfChanged(
    path.join(ROOT, '.vitepress', 'generated', 'site-meta.json'),
    JSON.stringify(stats, null, 2) + '\n'
  )

  // 4) 生成搜索索引
  const docs = posts.map((post) => ({
    u: post.url,
    t: post.title,
    c: post.text,
    d: post.date,
    k: 'post',
    l: 'zh',
  }))
  for (const page of STATIC_PAGES) {
    const doc = readStaticPage(page, stats)
    if (doc) {
      docs.push({
        u: doc.url,
        t: doc.title,
        c: doc.text,
        d: '',
        k: 'page',
        l: doc.lang,
        s: doc.description,
      })
    }
  }
  const searchJson = JSON.stringify({ docs })
  const searchChanged = writeIfChanged(
    path.join(ROOT, 'public', 'search-index.json'),
    searchJson
  )

  const months = [...byMonth.entries()]
    .map(([key, list]) => {
      const [year, month] = key.split('-')
      return {
        year,
        month,
        count: list.length,
        link: `/${year}/${month}/`,
        title: `${year}年${Number(month)}月`,
      }
    })
    .sort((a, b) => b.year.localeCompare(a.year) || b.month.localeCompare(a.month))

  if (!quiet) {
    console.log(
      `[site-data] ${posts.length} 条说说，${months.length} 个月份目录，搜索索引 ${(
        Buffer.byteLength(searchJson) / 1024
      ).toFixed(1)} KB` +
        `（月份页更新 ${monthFilesChanged}，归档页${archiveChanged ? '更新' : '未变'}，索引${searchChanged ? '更新' : '未变'}，元数据${metaChanged ? '更新' : '未变'}）`
    )
  }

  return { posts, months, docs, stats }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateSiteData()
}
