---
title: 技术细节
description: QQ 空间归档站点的架构、数据管线、搜索实现与构建部署说明
---

<script setup>
import stats from '/.vitepress/generated/site-meta.json'
</script>

# 技术细节

本文档说明项目的当前架构与实现，包括数据模型、增量导入管线、派生站点数据、搜索实现、界面组件、构建优化与部署流程。

## 1. 数据模型与约定

- 说说以 `YYYY/MM/YYYY-MM-DD_HH-MM-SS_{tid12}.md` 格式存放。
  - `tid12` 是 QQ 空间 24 位 TID 的前 12 位十六进制字符，作为说说的唯一标识。
  - 每个文件包含 Front Matter（`title`、`date`、`description`）、发布人/设备/TID 元数据、正文、可选的转发内容与图片 Markdown。
- 图片存放在 `public/downloaded/`，文件名为 `img_{md5(url)[:8]}.jpeg`。
- 当前数据快照包含 {{ stats.postCount }} 条说说与 {{ stats.imageCount }} 张本地图片，时间范围为 {{ stats.rangeFullZh }}。所有统计信息均在构建时生成，不在源文件中硬编码。
- 对于视频说说，`incremental_import.py` 使用 `video_info` 中的封面图作为 `pic_id`；原始 `.mp4` 文件不随站点发布（`COPY_VIDEOS = False`），Markdown 仅引用封面图。

## 2. 增量导入（`incremental_import.py`）

1. **扫描已有说说**：遍历 `YYYY/MM/*.md`，提取 12 位 TID 前缀，构建 `existing_tids` 集合，复杂度为 O(N)。
2. **读取源 JSON**：加载 QzoneExporter 导出的全部 `shuoshuo_*.json`，过滤 `tid[:12]` 不在集合中的记录，并按 `created_time` 排序。
3. **生成 Markdown**：将新说说写入对应的年/月目录，不覆盖已存在的文件。
4. **匹配图片**：
   - 严格以 `pic.pic_id`（视频说说回退到封面图字段）为键，构建 `URL → safe_name` 映射。
   - 遍历 QzoneExporter 的 `downloaded/` 目录，对文件名主干执行 `urllib.parse.unquote(file.stem)` 还原原始 URL，再与映射精确匹配。
   - 将匹配到的文件复制到 `public/downloaded/` 下对应的安全文件名。

### 稳定文件名生成

```python
def get_safe_name(img_url: str) -> str:
    """Generate a stable image filename from the original JSON pic_id URL."""
    if not img_url:
        return "img_noimage.jpeg"
    return "img_" + hashlib.md5(img_url.encode("utf-8")).hexdigest()[:8] + ".jpeg"
```

设计要点：

  - 生成的文件名只包含 ASCII 字母、数字与固定扩展名，避免 `*`、`?`、`<` 等特殊字符导致 Rollup/VitePress 构建解析失败。
- 同一 URL 始终生成同一文件名，保证 Markdown 引用与本地资源一一对应。
- 8 位十六进制提供 32 位空间（约 42 亿种取值），当前 {{ stats.imageCount }} 张图片未出现碰撞。
- 扩展名固定为 `.jpeg`，因为 QzoneExporter 下载的图片统一为 JPEG 格式。
- 以 `pic_id` 而不是 `url1`/`pic_url` 作为输入，因为它是导出 JSON 中图片的唯一性键。

### URL 编码还原

QzoneExporter 将下载文件保存为 `purge_file_name(url)` 形式的文件名。该编码是 `urllib.parse.unquote` 的近似逆操作：

```python
escape_chars_map = {
    " ": "%20", "/": "%2F", ":": "%3A", "*": "%2A",
    "?": "%3F", '"': "%22", "<": "%3C", ">": "%3E", "|": "%7C",
}

def purge_file_name(filename):
    filename = filename.replace("%", "%25")  # 先编码 % 本身
    filename = filter_string(filename)
    for k, v in escape_chars_map.items():
        filename = filename.replace(k, v)
    return filename
```

`unquote` 会把 `%2F` 还原为 `/`、`%3A` 还原为 `:`、`%25` 还原为 `%`，且不会对还原出的 `%` 再次解码，因此能精确恢复原始 URL 用于匹配。导入后可通过内容哈希比对 QzoneExporter 源文件与目标文件，验证复制结果一致。

### 不采用模糊匹配的原因

- 多个文件共享相同的 CDN 前缀，前缀或模糊匹配可能选到错误文件。
- 源文件名是编码后的 URL，无法通过 `content_hash` 反查。
- 通过 `unquote` 还原后做精确 URL 查找，可保证 `pic_id`、Markdown URL 与本地文件之间的严格一对一映射。

## 3. Emoji 与换行处理

### Emoji 转换（`replace_emoji.py`）

- 使用来自 QzEmoji 的 SQLite 数据库 `data/emoji.db`（617 条映射：`eid → text`）。
- 匹配 `\[em\]e(\d+)\[/em\]` 并将可识别的 ID 替换为 Unicode emoji；未匹配的 ID 保持原样。
- 已知限制：数据库中不存在的新表情 ID 会以原始标签保留。

### 换行规范化（`fix_linebreaks.py`）

遍历全部说说 Markdown 文件，为正文中尚未带 Markdown 硬换行的行末尾补充两个空格，避免相邻行在渲染时被合并。

### 流程编排（`update_all.py`）

依次执行增量导入、Emoji 转换、时间线导出、换行修复与 VitePress 构建验证，任一步骤返回非零退出码时立即停止。

## 4. 时间线数据（`generate_timeline.py`）

`generate_timeline.py` 扫描 `YYYY/MM/*.md`，解析 Front Matter 与正文，移除图片 Markdown 块，将行内 Markdown 转换为经过 HTML 转义的安全 HTML，并输出 `public/timeline.json`。

时间线数据由两个组件使用：

- `HomeTimeline.vue`：首页挂载后按需加载 `timeline.json`，展示最近 10 条说说并支持展开查看更多。
- `Timeline.vue`：用于 `/timeline` 页面（启用 `show-controls`），支持按年份、月份、是否有图片、设备/来源筛选，以及按最新、最早、图片最多、图片最少排序。

图片展示细节：

- 多图使用 CSS 多列瀑布流布局（2 张图时为 2 列；3 张及以上在桌面端为 3 列；屏幕宽度 ≤ 640px 时为 2 列）。
- 图片保持原始宽高比（`break-inside: avoid`，不裁剪）；单图最大高度限制为 `min(440px, 70vh)`。
- 全局 `Lightbox.vue` 监听 `.vp-doc img` 与 `.tl-thumb img` 的点击，锁定页面滚动，并支持按 Escape 或点击遮罩关闭。

## 5. 派生站点数据（`scripts/generate_site_data.mjs`）

`.vitepress/config.mts` 在开发启动与生产构建时同步调用 `generateSiteData()`。脚本仅在内容变化时写入文件（`writeIfChanged`）：

- `public/search-index.json`：说说与静态页面的规范化搜索文档（`u` URL、`t` 标题、`c` 正文、`d` 日期、`k` 类型、`l` 语言，页面可选包含 `s` description 摘要）。
- `YYYY/MM/index.md`：列出当月说说的月度目录页。
- `archive.md`：带生成计数的年/月归档页。
- `.vitepress/generated/site-meta.json`：`postCount`、`imageCount`、首末日期及中英文日期范围字符串。

`config.mts` 中的 `transformPageData` 在构建时将这些统计信息注入中英文首页的 hero tagline 与归档介绍。

## 6. 搜索实现

搜索完全在客户端执行。`SiteSearch.vue` 按需加载 `search-index.json`，按当前语言（`zh`/`en`）过滤文档，在挂载时构建内存 BM25 索引并响应式更新结果。搜索引擎默认使用 BM25，可通过 `?engine=legacy` 切换为旧版子串匹配，切换状态会写入 URL 查询参数。

### 分词（`lib/search.mjs`）

- 文本经过 NFKC 规范化、转小写并移除 `[em]...[/em]` 标签。
- 文档侧生成 CJK 单字与二元组；查询侧生成 CJK 二元组（单字词生成单字）。
- ASCII 字母数字混合词（如 `4dan`）拆分为字母与数字部分，短 ASCII 词支持前缀查找（如 `phi` 匹配 `phigros`）。
- 增加边界词元（相邻的数字与 CJK，如 `12月`、`2026年`）以减少日期类误匹配。
- 倒排表按词元记录 `(docIndex, termFrequency)`。

### BM25 与回退策略

- 参数为 `k1 = 1.2`、`b = 0.75`，使用 IDF 与长度归一化词频计分。
- 页面 `description`（`s` 字段）作为独立摘要字段按 BM25 计分，避免长文档正文稀释精确摘要匹配。
- 查询中保留大小写的 ASCII 词（如 `CSP`、`QQ`）命中相同大小写写法时，按命中词数给予小幅加成（15%/词）。
- 普通查询中所有词项均命中的文档优先返回。
- 包含空格的显式多词查询保持 AND 语义，不回退到部分匹配。
- 无全词命中的连续短语查询回退到匹配至少 25% 查询词元的文档（`minCoverage = 0.25`），并要求至少命中 2 个词元或命中查询首/尾词元，避免单个内部二元组造成误召回；回退结果优先按命中词元数排序，其次按 BM25 分数。
- 结构化查询（高级语法）按严格布尔 AST 求值，不做覆盖率回退。

### 高级查询语法

`lib/search.mjs` 中的词法/语法解析器支持：

- `"精确短语"` / `“精确短语”` / `「精确短语」`
- `-词`、`-"短语"` 与 `NOT` 排除
- `OR` / `|`、隐式空格 AND、显式 `AND` 与 `(...)` 分组
- `date:YYYY[-MM[-DD]]` 日期前缀筛选
- `after:` / `before:` 含边界的日期范围（支持 `YYYY`、`YYYY-MM`、`YYYY-MM-DD` 及 `2026年8月` 等中文日期写法）
- `type:post` / `type:page` 内容类型筛选

legacy 与 BM25 共用同一 AST 求值：legacy 使用规范化子串匹配与词频加权计分；BM25 使用子串匹配判断布尔资格、BM25 词项得分排序。高亮仅使用正向词项/短语，不包含字段值与被排除的子句。

### 图形界面与语法联动

`SiteSearch.vue` 提供：

- 快速类型标签（全部 / 说说 / 页面），通过 `replaceFieldInQuery()` 在搜索框中插入、替换或移除 `type:...`，同时保留其他语法。
- 可展开的高级搜索表单（全部词、精确短语、任一关键词、排除词、日期范围、内容类型），通过 `extractQueryForm()` 还原当前查询，实时预览生成的语法，并在应用时写回搜索框。包含分组或混合 OR 的复杂查询会整体加括号作为基础表达式保留。

### 搜索评测与测试

- `scripts/eval_queries.json` 包含 83 条人工标注查询：65 条可回答查询与 18 条无答案/回退场景，按实体、混合、多词、日期、语义、回退、无答案等类别分批组织。
- `scripts/eval_search.mjs` 输出 nDCG@10、nDCG@3、MRR、Recall、逐查询差异、bootstrap 置信区间、留一法区间、符号检验、置换检验以及空结果查询的误召回率。
- 当前参考结果：65 条可回答查询上，BM25 的 nDCG@10 为 0.987，legacy 为 0.860（+0.126）；原始 18 条基线查询上为 0.986 对比 0.944（+0.042）；在当前回退规则下，无答案查询的误召回数为 0。评测集为人工整理，用于回归与合理性验证，不代表真实用户流量的无偏样本。
- `scripts/test_search_syntax.mjs` 校验语法解析、布尔语义、字段筛选、查询改写、表单提取、语义近似回退、缩写大小写加权与页面摘要字段排序。

## 7. 构建配置与优化（`.vitepress/config.mts`）

- **框架**：VitePress 2.0.0-alpha.17，Vue 3.5，Vite 7.3，部署根路径为 `/LCYBlogBak/`。
- **语言**：中文默认语言与 `/en/` 英文语言，侧边栏根据检测到的年/月目录动态生成。
- **动态统计**：`transformPageData` 为中英文首页 hero tagline 与归档特性文案注入统计信息。
- **图片处理**：通过 Markdown 渲染钩子为图片添加 `loading="lazy"` 与 `decoding="async"`，并启用 `markdown.image.lazyLoading`。
- **资源剥离插件**：Vite 构建插件仅在产物中移除 `og-image.psd` 与 `downloaded/*.mp4`，仓库中的源文件保持不变。
- **站点地图与元数据**：sitemap 指向 GitHub Pages 域名；Open Graph 与 Twitter 卡片引用 `og-image.png`。

## 8. 部署

`.github/workflows/deploy.yml` 在推送到 `main` 或手动触发时构建并部署：

1. 使用 `fetch-depth: 0` 检出完整历史，供最近更新时间使用。
2. 依据 `packageManager` 安装 pnpm，并配置 Node.js 22 与 pnpm 缓存。
3. 执行 `pnpm install --frozen-lockfile`。
4. 写入带毫秒时间戳的 `public/deploy-time.json`。
5. 在 `CI=true` 下执行 `pnpm run build`。
6. 上传 `.vitepress/dist` 并部署到 GitHub Pages。

`DeployTime.vue` 在首页获取 `/LCYBlogBak/deploy-time.json`，显示距最近一次部署的时长。

## 9. 已知限制

- 图片文件名与日期依赖 QzoneExporter 输出的一致性；导出格式变化时需要同步更新脚本。
- Emoji 数据库仅覆盖 617 条映射，较新的表情 ID 可能保留为 `[em]` 字面标签。
- 原始视频不进入站点以控制构建与部署体积，仅展示封面图。
- 搜索完全在浏览器端运行，没有后端；当前索引规模较小（约 90 KB），若语料规模显著增长需要调整索引与检索策略。
- 搜索相关性标注与扩展查询批次维护在 `scripts/eval_queries.json`；数据规模或计分规则发生明显变化后应重新验证结果。

## 10. 声明

本项目仅用于个人数据归档与阅读，不用于商业用途。说说内容与图片版权归原作者所有。
