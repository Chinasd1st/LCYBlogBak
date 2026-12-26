---
title: Technical Details
description: Architecture, data pipeline, search implementation, and build details of the QQ Zone archive site
---

<script setup>
import stats from '/.vitepress/generated/site-meta.json'
</script>

# Technical Details

This document describes the current architecture and implementation of the backup and static site: data model, import pipeline, derived site data, search engine, UI components, build optimizations, and deployment.

## 1. Data Model and Conventions

- Posts are stored as `YYYY/MM/YYYY-MM-DD_HH-MM-SS_{tid12}.md`.
  - `tid12` is the first 12 hex characters of the 24-character Qzone TID; this prefix is treated as the post identifier.
  - Each file contains Front Matter (`title`, `date`, `description`), publisher/device/TID metadata, body content, optional repost sections, and image Markdown.
- Images are stored in `public/downloaded/` as `img_{md5(url)[:8]}.jpeg`.
- The current snapshot contains {{ stats.postCount }} posts and {{ stats.imageCount }} local images, spanning {{ stats.rangeFullEn }}. All statistics are generated at build time and are not hardcoded in source files.
- For video posts, `incremental_import.py` uses the cover image from `video_info`; raw `.mp4` files are kept out of the published site (`COPY_VIDEOS = False`), while Markdown references only the cover image.

## 2. Incremental Import (`incremental_import.py`)

1. **Scan existing posts**: scan `YYYY/MM/*.md`, extract the 12-character TID prefix, and build an `existing_tids` set in O(N) time.
2. **Read source JSON**: load all QzoneExporter `shuoshuo_*.json` records and filter posts whose `tid[:12]` is not in the set, then sort by `created_time`.
3. **Generate Markdown**: write new posts to the corresponding year/month directory without overwriting existing files.
4. **Resolve images**:
   - Build a `url -> safe_name` mapping strictly from `pic.pic_id` (highest priority, falling back to video cover fields for video posts).
   - For each file in QzoneExporter's `downloaded/` directory, apply `urllib.parse.unquote(file.stem)` to recover the original URL and match it against the mapping.
   - Copy the matched file to `public/downloaded/` under its stable safe name.

### Stable Filename Generation

```python
def get_safe_name(img_url: str) -> str:
    """Generate a stable image filename from the original JSON pic_id URL."""
    if not img_url:
        return "img_noimage.jpeg"
    return "img_" + hashlib.md5(img_url.encode("utf-8")).hexdigest()[:8] + ".jpeg"
```

Design points:

- Generated filenames contain only ASCII letters, digits, and the fixed extension, avoiding special characters such as `*`, `?`, and `<` that break Rollup/VitePress parsing during build.
- The same URL always produces the same filename, keeping Markdown references and local assets consistent.
- 8 hex characters provide a 32-bit space (about 4.2 billion values); the current {{ stats.imageCount }} images have no collisions.
- The `.jpeg` extension is fixed because QzoneExporter downloads images in JPEG format.
- `pic_id` is used instead of `pic_url` fallbacks because it is the image uniqueness key in the exported JSON.

### URL Encoding Restoration

QzoneExporter saves downloaded images under `purge_file_name(url)` filenames. Its encoding is an approximate inverse of `urllib.parse.unquote`:

```python
escape_chars_map = {
    " ": "%20", "/": "%2F", ":": "%3A", "*": "%2A",
    "?": "%3F", '"': "%22", "<": "%3C", ">": "%3E", "|": "%7C",
}

def purge_file_name(filename):
    filename = filename.replace("%", "%25")  # encode % first
    filename = filter_string(filename)
    for k, v in escape_chars_map.items():
        filename = filename.replace(k, v)
    return filename
```

`unquote` restores `%2F` to `/`, `%3A` to `:`, `%25` to `%`, and does not re-decode the restored `%`, so the original URL is recovered exactly for matching. Content-hash verification can compare copied files against QzoneExporter sources to detect mismatches.

### Why Keyword/Fuzzy Matching Is Avoided

- Multiple files share the same CDN prefix, so prefix or fuzzy matching can select the wrong image.
- Source filenames are encoded URLs, so reversing them from `content_hash` is not reliable.
- Matching via `unquote` plus exact URL lookup guarantees a one-to-one mapping between `pic_id`, Markdown URL, and local file.

## 3. Emoji and Line Break Processing

### Emoji Conversion (`replace_emoji.py`)

- Uses SQLite database `data/emoji.db` from QzEmoji (617 mappings: `eid -> text`).
- Matches `\[em\]e(\d+)\[/em\]` and replaces recognized IDs with Unicode emoji; unmatched IDs remain unchanged.
- Known limitation: newer emoji IDs not present in the database are preserved as raw tags.

### Line Break Normalization (`fix_linebreaks.py`)

Scans all post Markdown files and appends two trailing spaces to body lines that do not already have Markdown hard breaks, preventing adjacent lines from merging when rendered.

### Orchestration (`update_all.py`)

Runs incremental import, emoji conversion, timeline generation, line-break fixing, and a VitePress build validation step in sequence, stopping on the first non-zero exit code.

## 4. Timeline Data (`generate_timeline.py`)

`generate_timeline.py` scans `YYYY/MM/*.md`, parses Front Matter and body content, strips image Markdown blocks, converts inline Markdown to safe HTML (with HTML escaping), and writes `public/timeline.json`.

The timeline data is consumed by two components:

- `HomeTimeline.vue`: lazily fetches `timeline.json` on mount and renders the latest 10 entries on the home page with an expand option.
- `Timeline.vue`: used on `/timeline` with `show-controls`; supports filtering by year, month, image presence, device/source, and sorting (newest, oldest, most images, fewest images).

Gallery layout details:

- Multiple images are displayed with CSS multi-column masonry (2 images → 2 columns; 3+ → 3 columns on desktop; 2 columns on screens ≤ 640px).
- Images keep their natural aspect ratio (`break-inside: avoid`, no cropping); single images are capped at `min(440px, 70vh)` height.
- Global `Lightbox.vue` listens for clicks on `.vp-doc img` and `.tl-thumb img`, locks body scroll, and closes on Escape or overlay click.

## 5. Derived Site Data (`scripts/generate_site_data.mjs`)

`generateSiteData()` is imported and called synchronously by `.vitepress/config.mts` during dev startup and production builds. It writes files only when content changes (`writeIfChanged`):

- `public/search-index.json`: normalized search documents for posts and static pages (`u` URL, `t` title, `c` content, `d` date, `k` kind, `l` language; pages may include `s` for the frontmatter description).
- `YYYY/MM/index.md`: monthly directory pages listing that month's posts.
- `archive.md`: year/month archive index with generated counts.
- `.vitepress/generated/site-meta.json`: `postCount`, `imageCount`, first/last dates, and localized date range strings.

`transformPageData` in `config.mts` injects these statistics into the Chinese and English home page hero tagline and archive feature details at build time.

## 6. Search Implementation

Search is fully client-side. `SiteSearch.vue` lazily fetches `search-index.json`, filters documents by current locale (`zh`/`en`), builds a BM25 index in memory (prebuilt on mount), and updates results reactively. The search engine can be switched between BM25 (default) and the legacy substring scorer, persisted via `?engine=legacy`.

### Tokenization (`lib/search.mjs`)

- Text is normalized with NFKC, lowercased, and stripped of `[em]...[/em]` tags.
- Documents emit CJK unigrams and bigrams; queries emit CJK bigrams (or unigram for single-character tokens).
- ASCII alphanumeric tokens are split into letter/digit parts for mixed tokens such as `4dan`, and short ASCII terms support prefix lookup (e.g. `phi` → `phigros`).
- Boundary tokens (digits adjacent to CJK, such as `12月`, `2026年`) are added to reduce false date matches.
- Inverted postings store `(docIndex, termFrequency)` per token.

### BM25 and Fallback Policy

- Parameters: `k1 = 1.2`, `b = 0.75`; scores use IDF and length-normalized term frequency.
- Page `description` (`s` field) is scored as a separate BM25 summary field so long page bodies do not dilute precise summary matches.
- ASCII query terms with uppercase letters (e.g. `CSP`, `QQ`) receive a small boost (15% per matched term) when the document contains the same casing.
- Plain queries with all-term matches return those documents first.
- Explicit multi-term queries containing whitespace keep AND semantics and do not fall back to partial matches.
- Continuous single-phrase queries with no all-term match fall back to documents matching at least 25% of query tokens (`minCoverage = 0.25`), requiring at least 2 matched tokens or a match on the first/last query token to avoid false positives from a single internal bigram. Fallback results sort by matched-token count first, then BM25 score.
- Structured queries (advanced syntax) are evaluated as strict boolean AST expressions without coverage fallback.

### Advanced Query Syntax

The parser in `lib/search.mjs` lexes and parses:

- `"exact phrase"` / `“exact phrase”` / `「exact phrase」`
- `-word`, `-"phrase"`, and `NOT` exclusions
- `OR` / `|`, implicit whitespace AND, explicit `AND`, and `(...)` grouping
- `date:YYYY[-MM[-DD]]` prefix filtering
- `after:` / `before:` inclusive date ranges (supports `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, and Chinese date forms such as `2026年8月`)
- `type:post` / `type:page` filters

Legacy and BM25 both evaluate the same AST: legacy uses normalized substring matching with weighted occurrence scoring; BM25 uses literal substring match for boolean eligibility and BM25 term scores for ranking. Highlighting uses only positive terms/phrases and excludes field values and negated clauses.

### GUI to Syntax Integration

`SiteSearch.vue` exposes:

- Quick type tabs (All / Posts / Pages) that call `replaceFieldInQuery()` to insert, replace, or remove `type:...` in the search box while preserving other syntax.
- An expandable Advanced Search form (all words, exact phrase, any words, excluded words, date range, content type) that extracts the current query via `extractQueryForm()`, previews the generated syntax, and writes it back into the search box when applied. Complex queries with grouping/mixed OR are preserved as a parenthesized base expression.

### Search Evaluation and Tests

- `scripts/eval_queries.json` contains 83 curated queries: 65 answerable and 18 no-answer/fallback cases across entity, mixed, multi-term, date, semantic, fallback, and no-answer categories.
- `scripts/eval_search.mjs` reports nDCG@10, nDCG@3, MRR, Recall, per-query deltas, bootstrap confidence intervals, leave-one-out ranges, sign tests, permutation tests, and empty-query false-positive rates.
- Current reference results: on the 65 answerable queries, BM25 achieves nDCG@10 0.987 vs legacy 0.861 (+0.126); on the original 18-query baseline, 0.989 vs 0.947 (+0.042); no-answer queries have 0 false positives under the current fallback rules. The evaluation set is manually curated and serves as regression/sanity evidence rather than an unbiased sample of real user traffic.
- `scripts/test_search_syntax.mjs` verifies syntax parsing, boolean semantics, field filters, query rewriting, form extraction, semantic fallback, acronym case matching, and page summary field ranking.

## 7. Build Configuration and Optimization (`.vitepress/config.mts`)

- **Framework**: VitePress 2.0.0-alpha.17 with Vue 3.5 and Vite 7.3, deployed under base path `/LCYBlogBak/`.
- **Locales**: Chinese root locale and English locale under `/en/`; sidebars are generated dynamically from detected year/month directories.
- **Dynamic stats**: `transformPageData` updates home page hero tagline and archive feature text for both locales.
- **Image handling**: Markdown images receive `loading="lazy"` and `decoding="async"` via a Markdown renderer hook; `markdown.image.lazyLoading` is also enabled.
- **Asset stripping plugin**: a Vite build plugin removes `og-image.psd` and `downloaded/*.mp4` from the build output only; source files in the repository remain untouched.
- **Sitemap and metadata**: sitemap host points to the GitHub Pages domain; Open Graph and Twitter card metadata reference `og-image.png`.

## 8. Deployment

`.github/workflows/deploy.yml` builds and deploys on pushes to `main` or manual dispatch:

1. Checkout with full history (`fetch-depth: 0`) for last-updated metadata.
2. Set up pnpm (from `packageManager`) and Node.js 22 with pnpm cache.
3. Run `pnpm install --frozen-lockfile`.
4. Write `public/deploy-time.json` with a millisecond timestamp.
5. Run `pnpm run build` with `CI=true`.
6. Upload `.vitepress/dist` and deploy to GitHub Pages using the official Pages actions.

`DeployTime.vue` fetches `/LCYBlogBak/deploy-time.json` on the home page and displays elapsed time since the last deployment.

## 9. Known Limitations

- Image filenames and dates rely on QzoneExporter output consistency; changes to export format require script updates.
- The emoji database covers 617 mappings; newer emoji IDs may remain as literal `[em]` tags.
- Raw videos are excluded from the site to keep build and deployment size manageable; only cover images are shown.
- Search runs entirely in the browser without a backend; the index is small (~90 KB for the current corpus) but client-side scaling beyond this archive size would require a different index strategy.
- Search relevance labels and expanded query batches are maintained in `scripts/eval_queries.json`; results should be revalidated after significant data growth or scoring changes.

## 10. Disclaimer

This project is for personal archival and reading purposes only and is not used commercially. Post content and images belong to their original author.
