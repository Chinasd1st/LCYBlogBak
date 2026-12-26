<div align="center">

# LCYBlogBak

**李晨煜 QQ 空间说说的本地备份与静态展示站点**

[![Deploy](https://github.com/Chinasd1st/LCYBlogBak/actions/workflows/deploy.yml/badge.svg)](https://github.com/Chinasd1st/LCYBlogBak/actions/workflows/deploy.yml)
[![VitePress](https://img.shields.io/badge/VitePress-2.0.0--alpha.17-646CFF?style=flat-square)](https://vitepress.dev/)
[![Vue](https://img.shields.io/badge/Vue-3.5-42B883?style=flat-square&logo=vue.js&logoColor=white)](https://vuejs.org/)
[![Vite](https://img.shields.io/badge/Vite-7.3-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-11-F69220?style=flat-square&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Python](https://img.shields.io/badge/Python-3-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![GitHub Pages](https://img.shields.io/badge/Deploy-GitHub%20Pages-222222?style=flat-square&logo=githubpages&logoColor=white)](https://chinasd1st.github.io/LCYBlogBak/)

</div>

---

站点基于 VitePress 2 构建，包含按年/月组织的 Markdown 说说、本地图片、时间线、归档目录与客户端全文搜索。

## 数据概览

<table>
  <tr>
    <td align="center" valign="top"><b>291</b><br>说说</td>
    <td align="center" valign="top"><b>404</b><br>本地图片</td>
    <td align="center" valign="top"><b>2025-04-30</b><br>至 2026-12-20</td>
    <td align="center" valign="top"><b>295</b><br>搜索索引文档</td>
  </tr>
</table>

页面中的说说数量、图片数量与时间范围由构建时生成的 `.vitepress/generated/site-meta.json` 提供，不在源文件或 VitePress 页面中硬编码；上表为当前快照的手动摘要。

## 架构

- **数据导入（Python）**：`incremental_import.py` 按 TID 前 12 位检测新说说并生成 `YYYY/MM/*.md`；以 `pic_id` 为唯一键生成稳定图片文件名，通过 `urllib.parse.unquote` 还原 QzoneExporter 下载文件名后复制图片到 `public/downloaded/`。`replace_emoji.py` 使用 `data/emoji.db` 转换 `[em]` 标签，`generate_timeline.py` 生成 `public/timeline.json`，`fix_linebreaks.py` 补充 Markdown 硬换行，`update_all.py` 串联完整流程。
- **站点数据生成（Node.js）**：`scripts/generate_site_data.mjs` 在开发启动与构建时由 `.vitepress/config.mts` 调用，生成 `public/search-index.json`、年月目录页、归档页与动态元数据。
- **展示层（VitePress 2.0.0-alpha.17 / Vue 3.5）**：自定义主题组件提供首页与时间线瀑布流（`HomeTimeline.vue`、`Timeline.vue`）、筛选排序下拉（`FilterSelect.vue`）、图片灯箱（`Lightbox.vue`）、部署计时（`DeployTime.vue`）与站内搜索（`SiteSearch.vue`）。
- **站内搜索**：完全在客户端运行，默认使用 BM25（`?engine=legacy` 可切换旧版子串匹配）。支持精确短语、`-排除`、`OR`/`|`、括号分组、`AND`、`NOT`、`date:`/`after:`/`before:` 日期筛选与 `type:post`/`type:page` 类型筛选。搜索页提供类型标签与高级搜索表单，将条件转换为语法写回搜索框。
- **评测与测试**：`scripts/eval_queries.json` 维护 83 条评测查询（65 条可回答、18 条无答案）；`scripts/eval_search.mjs` 输出 nDCG@10、nDCG@3、MRR、Recall、bootstrap 置信区间、符号检验、置换检验与无答案误召回；`scripts/test_search_syntax.mjs` 验证语法解析与表单往返。
- **构建优化与部署**：Markdown 图片默认懒加载与异步解码；构建插件仅从产物中移除 `og-image.psd` 与 `downloaded/*.mp4`。GitHub Actions 在推送到 `main` 时构建并部署到 GitHub Pages，部署路径为 `/LCYBlogBak/`。

完整说明见 [项目介绍](/intro) 与 [技术细节](/tech)。

## 目录结构

```text
.
├─ YYYY/MM/*.md              # 按年月组织的说说 Markdown
├─ en/                       # 英文页面
├─ public/
│  ├─ downloaded/            # 本地图片 img_xxxxxxxx.jpeg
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
pnpm install
pnpm run dev
pnpm run build
pnpm exec vitepress preview --port 4173
```

本地预览地址通常为 `http://localhost:4173/LCYBlogBak/`（开发服务器默认 `http://localhost:5173/LCYBlogBak/`）。

## 数据更新流程

先通过 QzoneExporter 导出最新数据（`python exporter.py --shuoshuo --download`），再执行：

```bash
python incremental_import.py
python replace_emoji.py
python generate_timeline.py
python fix_linebreaks.py
node scripts/eval_search.mjs
node scripts/test_search_syntax.mjs
pnpm run build
```

也可运行 `python update_all.py` 依次执行前四步与构建验证。增量导入不会覆盖已有的 Markdown 文件；视频说说仅发布封面图，原始 `.mp4` 不进入站点。

## 技术栈

| 类别 | 技术 |
|---|---|
| 静态站点 | VitePress 2.0.0-alpha.17、Vue 3.5、Vite 7.3 |
| 运行时与包管理 | Node.js 22（CI）、pnpm 11 |
| 数据处理 | Python 3 标准库 |
| 数据导出 | QzoneExporter（GPL-3.0） |
| Emoji 数据 | QzEmoji `data/emoji.db` |
| 检索 | 客户端 BM25、倒排索引、CJK 单字/二元组分词、查询 AST |
| 部署 | GitHub Actions、GitHub Pages |

## 评测参考结果

在 65 条可回答查询上，BM25 的 nDCG@10 为 0.937，旧版子串匹配为 0.869（+0.069）；在原始 18 条基线查询上分别为 0.989 与 0.947（+0.042）；无答案查询在当前回退规则下误召回为 0。评测集为人工整理，用于回归与合理性验证。

## 声明

本项目仅用于个人数据归档与阅读，不用于商业用途。说说内容与图片版权归原作者所有。

## 致谢

- [QzoneExporter](https://github.com/wwwpf/QzoneExporter)：QQ 空间数据导出与媒体下载。
- [QzEmoji](https://github.com/aioqzone/QzEmoji)：QQ 空间 Emoji 映射数据。
