---
title: 站内搜索
description: 搜索全部说说与站点文档
outline: false
---

<script setup>
import SiteSearch from '/.vitepress/theme/components/SiteSearch.vue'
</script>

# 站内搜索

支持按正文、标题、日期检索全部说说与站点文档，结果按相关度排序。可以在搜索框中直接输入高级语法，也可以使用「高级搜索」表单和类型筛选，由界面生成对应语法写回搜索框。

## 高级语法

| 语法 | 说明 | 示例 |
|---|---|---|
| `"短语"` | 精确匹配完整短语 | `"第一次漫展"` |
| `-词` / `-"短语"` | 排除包含该词或短语的内容 | `转发 -白羽君` |
| `OR` / `\|` | 匹配任意一侧；空格或 `AND` 表示同时满足 | `猫 OR 奶茶` |
| `(...)` | 分组并控制优先级 | `(明日方舟 OR 音游) -女装` |
| `NOT` | 排除后续条件 | `明日方舟 NOT 女装` |
| `date:...` | 按日期前缀筛选 | `date:2026-08 明日方舟` |
| `after:` / `before:` | 日期范围（含边界），支持 `YYYY`、`YYYY-MM`、`YYYY-MM-DD` 与中文日期写法 | `after:2026-12-01 before:2026-12-31` |
| `type:post` / `type:page` | 只搜索说说或只搜索页面 | `type:page VitePress` |

多个条件使用空格分隔时默认为 AND（同时满足）；`OR` 的优先级低于空格/AND；反斜杠不需要转义，直接输入即可。

<SiteSearch />
