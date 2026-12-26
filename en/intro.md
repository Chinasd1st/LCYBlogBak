---
title: About This Project
description: Overview of the Qzone post backup project, its architecture, and its toolchain
---

<script setup>
import stats from '/.vitepress/generated/site-meta.json'
</script>

# About This Project

This project is a local backup and static site for Lichenyu's Qzone posts. It currently covers **{{ stats.rangeFullEn }}**, with **{{ stats.postCount }} posts** and **{{ stats.imageCount }} local images**. Data is exported by QzoneExporter, normalized into Markdown and local assets by Python scripts, and built into a searchable static site with VitePress.

## Background

Around April 12, 2026, Qzone's visibility for non-friend visitors was limited to the most recent year, so earlier posts could not be fully accessed from a visitor's view. To avoid losing historical content, the exported posts, images, and metadata are kept as local files and published as a static site.

The site is updated through incremental imports. Post counts, image counts, and date ranges shown on pages are provided by `.vitepress/generated/site-meta.json`, generated at build time rather than hardcoded.

## System Architecture

The project consists of four parts: data import, site data generation, presentation, and evaluation.

### 1. Data Import and Processing (Python)

- **Source data**: QzoneExporter's `shuoshuo_*.json` files and the `downloaded/` media directory.
- **`incremental_import.py`**: detects new posts by the first 12 characters of the TID and writes `YYYY/MM/*.md` files. Stable image filenames are derived from the `pic_id` URL in the JSON; downloaded filenames are restored with `urllib.parse.unquote` for exact matching.
- **`replace_emoji.py`**: converts `[em]eXXXXXXX[/em]` tags to Unicode emoji using `data/emoji.db` (QzEmoji, 617 mappings).
- **`generate_timeline.py`**: extracts timeline data from all Markdown files into `public/timeline.json`, converting post bodies to safe HTML for lazy loading on the home page and timeline page.
- **`fix_linebreaks.py`**: appends Markdown hard line breaks to body lines so adjacent lines are not merged when rendered.
- **`update_all.py`**: runs incremental import, emoji conversion, timeline export, line-break fixing, and a build check in order.

### 2. Site Data Generation (Node.js)

`scripts/generate_site_data.mjs` is invoked by `.vitepress/config.mts` during dev startup and builds, and outputs:

- `public/search-index.json`: a search index of posts and static pages;
- monthly directory pages `YYYY/MM/index.md` and the archive page `archive.md`;
- `.vitepress/generated/site-meta.json`: dynamic metadata such as post count, image count, and date ranges.

The generator only reads existing content and does not modify original post Markdown or image assets.

### 3. Presentation Layer (VitePress 2 / Vue 3)

- **Timeline and home page**: `Timeline.vue` and `HomeTimeline.vue` render timeline data. The timeline page provides filters for year, month, images, and source, plus sorting options. Multiple images use a masonry layout; single images are scaled with a height cap. Clicking an image opens `Lightbox.vue`.
- **Site search**: `SiteSearch.vue` and `.vitepress/theme/lib/search.mjs` implement fully client-side search with BM25 as the default engine and a legacy substring scorer available for comparison. Supported syntax includes exact phrases, exclusions, `OR`, grouping, `NOT`, date ranges, and content types. An advanced search form and type tabs generate syntax and write it back into the search box.
- **Shared components**: `FilterSelect.vue` provides a keyboard-accessible custom dropdown; `Layout.vue` mounts the global lightbox, deploy timer, and home timeline; `DeployTime.vue` reads `public/deploy-time.json` to show the most recent sync time.
- **Build optimization**: Markdown images enable lazy loading and async decoding by default; stable local image filenames avoid special characters affecting Vite and Rollup build parsing. A post-build Vite plugin removes `og-image.psd` and `downloaded/*.mp4` from output only, keeping source files unchanged.

### 4. Search Evaluation

`scripts/eval_search.mjs` and `scripts/eval_queries.json` provide A/B evaluation between search engines, reporting nDCG@10, nDCG@3, MRR, Recall, bootstrap confidence intervals, sign tests, permutation tests, and false-positive statistics for no-answer/fallback cases. `scripts/test_search_syntax.mjs` covers advanced syntax parsing and form round-trips.

## Tech Stack

| Category | Technology |
|---|---|
| Static site framework | VitePress 2.0.0-alpha.17 (Vue 3.5, Vite 7.3) |
| Package manager and runtime | pnpm 11, Node.js 22 (CI) |
| Data scripts | Python 3 (standard library only) |
| External exporter | QzoneExporter (GPL-3.0) |
| Emoji data | QzEmoji `data/emoji.db` |
| Search implementation | Client-side BM25, inverted index, CJK unigram/bigram tokenization, query AST |
| Deployment | GitHub Actions + GitHub Pages |

## Directory Structure

```text
.
├─ YYYY/MM/*.md              # Post Markdown organized by year/month
├─ en/                       # English pages (intro, technical details, search)
├─ public/
│  ├─ downloaded/            # Local images img_xxxxxxxx.jpeg
│  ├─ search-index.json      # Generated search index
│  ├─ timeline.json          # Generated timeline data
│  └─ deploy-time.json       # Deployment timestamp written by CI
├─ data/emoji.db             # Emoji mapping database
├─ scripts/
│  ├─ generate_site_data.mjs # Search index, directory pages, dynamic metadata
│  ├─ eval_search.mjs        # Search evaluation script
│  ├─ eval_queries.json      # Evaluation queries and relevance labels
│  └─ test_search_syntax.mjs # Advanced search syntax tests
├─ .vitepress/
│  ├─ config.mts             # Site configuration and build plugins
│  └─ theme/                 # Custom Vue theme and components
├─ incremental_import.py     # Incremental import and image matching
├─ generate_timeline.py      # Timeline data generation
├─ replace_emoji.py          # Emoji conversion
├─ fix_linebreaks.py         # Line-break normalization
└─ update_all.py             # Full update pipeline
```

## Local Development

```bash
# Install dependencies
pnpm install

# Start the dev server
pnpm run dev

# Build the static site
pnpm run build

# Preview the build output
pnpm exec vitepress preview --port 4173
```

The site is deployed under `/LCYBlogBak/`; the local dev server is typically at `http://localhost:5173/LCYBlogBak/`.

## Updating Data

First export the latest posts and media with QzoneExporter (`python exporter.py --shuoshuo --download`), then run from the project root:

```bash
python incremental_import.py
python replace_emoji.py
python generate_timeline.py
python fix_linebreaks.py
node scripts/eval_search.mjs
node scripts/test_search_syntax.mjs
pnpm run build
```

Alternatively, `python update_all.py` runs the first four steps and the build check in sequence. Incremental import does not overwrite existing Markdown files. Image and video handling details are documented in [Technical Details](/en/tech).

## Disclaimer

This project is used for personal data archiving and presentation only and is not for commercial use. Post content and images belong to their original author.

## Acknowledgments

- [QzoneExporter](https://github.com/wwwpf/QzoneExporter): Qzone data export and media download.
- [QzEmoji](https://github.com/aioqzone/QzEmoji): Qzone emoji mapping data.
