import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitepress'
import { generateSiteData } from '../scripts/generate_site_data.mjs'

// 生成搜索索引、每月目录页与归档目录页（不修改任何原始说说文件）
const { months, stats } = generateSiteData({ quiet: true })

const years = [...new Set(months.map((m) => m.year))]

const zhSidebar = [
  {
    text: '站点导航',
    items: [
      { text: '项目介绍', link: '/intro' },
      { text: '时间线', link: '/timeline' },
      { text: '归档目录', link: '/archive' },
      { text: '站内搜索', link: '/search' },
      { text: '技术细节', link: '/tech' },
    ],
  },
  ...years.map((year) => ({
    text: `${year}年`,
    collapsed: false,
    items: months
      .filter((m) => m.year === year)
      .map((m) => ({
        text: `${Number(m.month)}月`,
        link: m.link,
      })),
  })),
]

const enSidebar = [
  {
    text: 'Guide',
    items: [
      { text: 'About', link: '/en/intro' },
      { text: 'Search', link: '/en/search' },
      { text: 'Tech', link: '/en/tech' },
    ],
  },
]

/**
 * 构建结束后从产物中移除不参与网页展示的大文件（原始文件保持不变）。
 * - og-image.psd：设计源文件，网页只使用 og-image.png
 * - downloaded/*.mp4：原始视频不随站点发布（Markdown 仅引用封面图）
 */
function stripNonWebAssets() {
  let outDir = ''
  return {
    name: 'strip-non-web-assets',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      if (!outDir) return
      const psd = path.join(outDir, 'og-image.psd')
      if (fs.existsSync(psd)) fs.rmSync(psd, { force: true })
      const downloaded = path.join(outDir, 'downloaded')
      if (fs.existsSync(downloaded)) {
        for (const file of fs.readdirSync(downloaded)) {
          if (file.toLowerCase().endsWith('.mp4')) {
            fs.rmSync(path.join(downloaded, file), { force: true })
          }
        }
      }
    },
  }
}

// https://vitepress.dev/reference/site-config
export default defineConfig({
  title: "李晨煜 QQ空间说说备份",
  description: `李晨煜 QQ空间说说完整备份 · ${stats.rangeZh}`,
  base: "/LCYBlogBak/",
  lastUpdated: true,
  srcExclude: ["**/AGENTS.md", "**/README.md"],
  sitemap: {
    hostname: "https://chinasd1st.github.io/LCYBlogBak",
  },
  head: [
    ["meta", { name: "author", content: "李晨煜" }],
    ["meta", { property: "og:title", content: "李晨煜 QQ空间说说备份" }],
    ["meta", { property: "og:description", content: `${stats.postCount} 条说说完整备份 · ${stats.rangeZh}` }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:locale", content: "zh_CN" }],
    ["meta", { property: "og:locale:alternate", content: "en_US" }],
    ["meta", { property: "og:image", content: "/LCYBlogBak/og-image.png" }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ["meta", { name: "twitter:image", content: "/LCYBlogBak/og-image.png" }],
  ],

  markdown: {
    image: {
      lazyLoading: true,
    },
    config(md) {
      const renderImage = md.renderer.rules.image
      md.renderer.rules.image = (tokens, idx, options, env, self) => {
        const token = tokens[idx]
        token.attrSet('loading', 'lazy')
        token.attrSet('decoding', 'async')
        return renderImage(tokens, idx, options, env, self)
      }
    },
  },

  vite: {
    plugins: [stripNonWebAssets()],
  },

  transformPageData(pageData) {
    const fm = pageData.frontmatter
    if (pageData.relativePath === 'index.md') {
      fm.hero = fm.hero || {}
      fm.hero.tagline = `${stats.rangeZh} 完整存档 · 共 ${stats.postCount} 条说说`
      const archive = Array.isArray(fm.features)
        ? fm.features.find((f) => f && f.title === '完整存档')
        : null
      if (archive) {
        archive.details = `${stats.rangeFullZh}全部说说 · 持续更新中`
      }
    } else if (pageData.relativePath === 'en/index.md') {
      fm.hero = fm.hero || {}
      fm.hero.tagline = `${stats.rangeZh} Complete archive · ${stats.postCount} posts`
      const archive = Array.isArray(fm.features)
        ? fm.features.find((f) => f && f.title === 'Full Archive')
        : null
      if (archive) {
        archive.details = `All posts from ${stats.rangeFullEn} · Continuously updated`
      }
    }
  },

  locales: {
    root: {
      label: "中文",
      lang: "zh-CN",
      themeConfig: {
        nav: [
          { text: "首页", link: "/" },
          { text: "归档", link: "/archive" },
          { text: "时间线", link: "/timeline" },
          { text: "项目介绍", link: "/intro" },
          { text: "技术细节", link: "/tech" },
          { text: "搜索", link: "/search" },
        ],
        sidebar: zhSidebar,
        lastUpdated: { text: "最后更新" },
        docFooter: { prev: "上一篇", next: "下一篇" },
        outline: { label: "页面导航" },
        returnToTopLabel: "回到顶部",
        sidebarMenuLabel: "菜单",
        darkModeSwitchLabel: "主题",
        lightModeSwitchTitle: "切换到浅色模式",
        darkModeSwitchTitle: "切换到深色模式",
      },
    },
    en: {
      label: "English",
      lang: "en-US",
      title: "Lichenyu Qzone Backup",
      description: `Complete backup of Lichenyu's Qzone posts · ${stats.rangeZh}`,
      themeConfig: {
        nav: [
          { text: "Home", link: "/en/" },
          { text: "About", link: "/en/intro" },
          { text: "Search", link: "/en/search" },
          { text: "Tech", link: "/en/tech" },
        ],
        sidebar: enSidebar,
        lastUpdated: { text: "Last updated" },
        docFooter: { prev: "Previous", next: "Next" },
        outline: { label: "On this page" },
        returnToTopLabel: "Return to top",
        sidebarMenuLabel: "Menu",
        darkModeSwitchLabel: "Appearance",
        lightModeSwitchTitle: "Switch to light mode",
        darkModeSwitchTitle: "Switch to dark mode",
      },
    },
  },

  themeConfig: {
    socialLinks: [
      { icon: "github", link: "https://github.com/chinasd1st/lcyblogbak" },
    ],
  },
});
