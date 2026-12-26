---
title: 项目介绍
description: 李晨煜 QQ空间说说备份项目介绍 - 基于 QzoneExporter 的完整备份方案
---


<script setup>  
import stats from '/.vitepress/generated/site-meta.json'  
</script>  

# 项目介绍

本项目是 **李晨煜（绝赞stars我一生之敌）** QQ空间说说的**完整备份**（{{ stats.rangeFullZh }}，共 {{ stats.postCount }} 条说说）。  

## 备份缘起

2026年4月12日前后，李晨煜的QQ空间疑似开启了“访客仅能查看最近一年说说”的权限设置，导致更早期的说说内容对非好友访客不可见。  
为了避免多年积累的珍贵记忆再次面临丢失风险，作者决定对说说进行完整本地备份，并以 VitePress 静态站的形式长期保存。  

目前备份范围已扩展至 **{{ stats.rangeFullZh }}** 的全部说说（共 {{ stats.postCount }} 条），后续可继续增量更新。  

所有说说已导出为 Markdown 格式，按 **年/月** 结构组织，支持图片本地化显示，可直接部署在 VitePress 静态站点上，方便永久存档、搜索与阅读。  

## 项目技术基础

### QzoneExporter

本备份主要基于开源项目 **QzoneExporter** 进行数据导出：  

- **仓库地址**：https://github.com/wwwpf/QzoneExporter  
- **功能特点**：  
  - 支持导出说说、日志、相册、留言板等 QQ空间数据  
  - 自动下载说说和相册中的图片、视频至本地  
  - 将导出的数据以网页形式本地化展示（时间轴风格）  
  - 支持 Exif 信息写回等实用功能  

**License**：GPL-3.0 license

## 本项目使用的自定义 Python 脚本

为了让备份更适合 VitePress 阅读，我编写了以下辅助 Python 脚本：  

### 1. 增量导入脚本（`incremental_import.py`）

- 从 QzoneExporter 的 `shuoshuo_*.json` 文件中读取所有说说数据  
- 严格以 JSON 中的 `pic_id` 为图片唯一性标准，计算 **MD5 短哈希** 生成稳定文件名（`img_xxxxxxxx.jpeg`）  
- 通过 `urllib.parse.unquote` 还原下载文件名中的原始 URL，与 JSON 精确匹配  
- 按 **yyyy/mm/** 目录结构生成独立的 `.md` 文件，每条说说包含 Front Matter、正文、图片、转发内容  
- 支持增量导入，不会覆盖已有内容  

### 2. 站点数据生成脚本（`scripts/generate_site_data.mjs`）

- 自动生成站内搜索索引 `public/search-index.json`、每月目录页 `YYYY/MM/index.md` 与归档页 `archive.md`  
- 同时生成动态站点元数据 `.vitepress/generated/site-meta.json`，文档中的说说数量与时间范围均从此读取  
- 由 `.vitepress/config.mts` 在启动和构建时自动调用，无需手动维护统计数字  

### 3. 其他辅助脚本

- `generate_timeline.py`：生成时间线和首页使用的 `public/timeline.json`  
- `replace_emoji.py`：转换 QQ空间的 `[em]` 表情为 Unicode emoji  
- `fix_linebreaks.py`：修复 Markdown 换行  

这些脚本已针对 VitePress 的构建特性进行优化（避免特殊字符导致的 Rollup 解析错误），文件名简洁、安全且稳定。  

## 项目特点

- **完全本地化**：所有图片均为本地文件，无需依赖 QQ空间服务器  
- **结构清晰**：按年/月自动分类，方便浏览历史说说  
- **移动端友好**：VitePress 默认支持响应式布局与暗黑模式  
- **搜索支持**：可通过站点搜索快速找到包含关键词的说说  
- **长期可维护**：后续可继续追加新说说，脚本可重复运行  

## 致谢

- 感谢 [QzoneExporter](https://github.com/wwwpf/QzoneExporter) 项目提供的强大导出能力  

---  

**声明**：  
本项目仅用于**个人数据存档与回忆**，不做任何商业用途。所有内容版权归原作者（李晨煜）所有。  

如果你对备份脚本、部署方式或说说内容有任何疑问，欢迎在 GitHub Issue 中讨论。  
