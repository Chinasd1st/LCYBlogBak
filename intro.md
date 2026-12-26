---
title: 项目介绍
description: QQ空间说说备份项目的定位、架构、技术栈与维护流程
---

<script setup>
import stats from '/.vitepress/generated/site-meta.json'
</script>

# 项目介绍

本项目是李晨煜 QQ 空间说说的本地备份与静态展示站点，覆盖 **{{ stats.rangeFullZh }}**，当前共 **{{ stats.postCount }} 条说说**与 **{{ stats.imageCount }} 张本地图片**。数据由 QzoneExporter 导出，经 Python 脚本整理为 Markdown 和本地资源，再由 VitePress 构建为可搜索的静态网站。

## 项目背景

2026 年 4 月 12 日前后，QQ 空间对非好友访客的可见范围调整为最近一年，更早期的说说无法通过访客视角完整访问。为避免历史内容丢失，项目将已导出的说说、图片与元数据保存为本地文件，并以静态站点形式长期维护。

站点数据范围会随增量导入持续更新，页面中的说说数量、图片数量与时间范围均由构建时生成的 `.vitepress/generated/site-meta.json` 动态提供，不在文档中硬编码。

## 系统架构

项目由数据导入、内容生成、站点展示与评测四个部分组成：

### 1. 数据导入与处理（Python）

- **数据源**：QzoneExporter 导出的 `shuoshuo_*.json` 与 `downloaded/` 媒体目录。
- **`incremental_import.py`**：按 TID 前 12 位检测新说说，生成 `YYYY/MM/*.md`；以 JSON 中的 `pic_id` 为唯一标准生成稳定图片文件名，并通过 `urllib.parse.unquote` 还原下载文件名中的原始 URL 完成图片匹配。
- **`replace_emoji.py`**：基于 `data/emoji.db`（QzEmoji，617 条映射）将 `[em]eXXXXXXX[/em]` 转换为 Unicode emoji。
- **`generate_timeline.py`**：从全部 Markdown 提取时间线数据，生成 `public/timeline.json`，正文转换为安全 HTML，供首页与时间线页面按需加载。
- **`fix_linebreaks.py`**：为 Markdown 正文行补充硬换行，避免渲染时段落合并。
- **`update_all.py`**：按顺序编排增量导入、Emoji 转换、时间线导出、换行修复与构建验证。

### 2. 站点数据生成（Node.js）

`scripts/generate_site_data.mjs` 由 `.vitepress/config.mts` 在启动与构建时调用，输出：

- `public/search-index.json`：说说与静态页面的站内搜索索引；
- 各年月目录页 `YYYY/MM/index.md` 与归档页 `archive.md`；
- `.vitepress/generated/site-meta.json`：说说数量、图片数量、时间范围等动态元数据。

生成过程只读取现有内容，不修改原始说说 Markdown 与图片资源。

### 3. 展示层（VitePress 2 / Vue 3）

- **时间线与首页**：`Timeline.vue`、`HomeTimeline.vue` 渲染时间线数据；时间线页面提供年份、月份、图片、来源筛选与排序，多图采用瀑布流布局，单图按原比例限制最大高度；点击图片由 `Lightbox.vue` 全屏查看。
- **站内搜索**：`SiteSearch.vue` 与 `.vitepress/theme/lib/search.mjs` 实现纯前端检索，支持 BM25 与旧版子串匹配切换；支持精确短语、排除词、`OR`、括号分组、`NOT`、日期范围与内容类型等高级语法，并提供高级搜索表单与类型筛选，将图形界面条件转换为语法写回搜索框。
- **界面组件**：`FilterSelect.vue` 提供可键盘操作的自定义下拉选择；`Layout.vue` 注入全局灯箱、部署计时与首页时间线；`DeployTime.vue` 读取 `public/deploy-time.json` 显示最近同步时间。
- **构建优化**：Markdown 图片默认启用懒加载与异步解码；图片使用固定安全文件名与本地路径，避免特殊字符影响 Vite 与 Rollup 的构建解析；构建结束后的 Vite 插件会从产物中移除 `og-image.psd` 与 `downloaded/*.mp4`，原始文件保持不变，避免大文件进入部署包。

### 4. 搜索评测

`scripts/eval_search.mjs` 与 `scripts/eval_queries.json` 提供搜索 A/B 评测，包含 nDCG@10、nDCG@3、MRR、Recall、bootstrap 置信区间、符号检验、置换检验以及无答案/回退场景的误召回统计。`scripts/test_search_syntax.mjs` 用于验证高级搜索语法与表单往返逻辑。

## 技术栈

| 类别 | 技术 |
|---|---|
| 静态站点框架 | VitePress 2.0.0-alpha.17（Vue 3.5、Vite 7.3） |
| 包管理与运行时 | pnpm 11、Node.js 22（CI） |
| 数据处理脚本 | Python 3（仅使用标准库） |
| 外部导出工具 | QzoneExporter（GPL-3.0） |
| Emoji 数据 | QzEmoji `data/emoji.db` |
| 检索实现 | 客户端 BM25、倒排索引、中文单字/二元组分词、高级查询 AST |
| 部署 | GitHub Actions + GitHub Pages |

## 目录结构

```text
.
├─ YYYY/MM/*.md              # 按年月组织的说说 Markdown
├─ en/                       # 英文页面（介绍、技术文档、搜索）
├─ public/
│  ├─ downloaded/            # 本地化图片 img_xxxxxxxx.jpeg
│  ├─ search-index.json      # 构建时生成的搜索索引
│  ├─ timeline.json          # 构建时生成的时间线数据
│  └─ deploy-time.json       # CI 生成的部署时间戳
├─ data/emoji.db             # Emoji 映射数据库
├─ scripts/
│  ├─ generate_site_data.mjs # 索引、目录页、动态元数据生成
│  ├─ eval_search.mjs        # 搜索评测脚本
│  ├─ eval_queries.json      # 评测查询与相关性标注
│  └─ test_search_syntax.mjs # 高级搜索语法测试
├─ .vitepress/
│  ├─ config.mts             # 站点配置与构建插件
│  └─ theme/                 # 自定义 Vue 主题与组件
├─ incremental_import.py     # 增量导入与图片匹配
├─ generate_timeline.py      # 时间线数据生成
├─ replace_emoji.py          # Emoji 转换
├─ fix_linebreaks.py         # 换行修复
└─ update_all.py             # 完整更新流程
```

## 本地运行

```bash
# 安装依赖
pnpm install

# 启动开发服务器
pnpm run dev

# 构建静态站点
pnpm run build

# 预览构建产物
pnpm exec vitepress preview --port 4173
```

站点部署路径为 `/LCYBlogBak/`，本地预览地址通常为 `http://localhost:5173/LCYBlogBak/`。

## 数据更新流程

更新前需先通过 QzoneExporter 导出最新说说与媒体文件（`python exporter.py --shuoshuo --download`），随后在项目根目录执行：

```bash
python incremental_import.py
python replace_emoji.py
python generate_timeline.py
python fix_linebreaks.py
node scripts/eval_search.mjs
node scripts/test_search_syntax.mjs
pnpm run build
```

也可以使用 `python update_all.py` 依次执行前四步并完成构建验证。增量脚本不会覆盖已有的 Markdown 文件；图片与视频处理策略详见[技术细节](/tech)。

## 声明

本项目用于个人数据归档与展示，不用于商业用途。说说与图片内容版权归原作者所有。

## 致谢

- [QzoneExporter](https://github.com/wwwpf/QzoneExporter)：提供 QQ 空间数据导出与媒体下载能力。
- [QzEmoji](https://github.com/aioqzone/QzEmoji)：提供 QQ 空间 Emoji 映射数据。
