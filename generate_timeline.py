"""
生成 timeline.json 供 Timeline 组件使用
扫描所有说说 Markdown，提取元数据，并将正文转换为简洁 HTML
"""
import html
import re
import json
from pathlib import Path
from datetime import datetime

LCYBLOG_DIR = Path(r"C:\Users\omen\Desktop\Documents\Projects\LCYBlogBak")


def extract_body(content: str) -> str:
    """提取 TID 元信息之后的正文（移除图片章节和图片 Markdown）"""
    tid_line = re.search(r"^\*\*TID\*\*：`[^`]+`[ \t]*$", content, re.M)
    if tid_line:
        body = content[tid_line.end():]
    else:
        body = content.split("\n\n", 3)[-1] if "\n\n" in content else ""

    # 移除图片章节标题、图片行与分隔线
    body = re.sub(r"^\s*###\s*图片\s*$", "", body, flags=re.M)
    body = re.sub(r"^\s*!\[[^\]]*\]\([^)]*\)\s*$", "", body, flags=re.M)
    body = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", body)
    return body


def render_inline(text: str) -> str:
    """转换行内 Markdown 语法为 HTML（先转义，避免注入）"""
    s = html.escape(text)

    # 行内代码
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)

    # 链接（仅允许 http/https）
    def link_repl(match):
        label, url = match.group(1), match.group(2)
        if re.match(r"^https?://", url):
            return (
                f'<a href="{url}" target="_blank" rel="noreferrer">'
                f"{label}</a>"
            )
        return label

    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link_repl, s)

    # 加粗、删除线、斜体
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"__(.+?)__", r"<strong>\1</strong>", s)
    s = re.sub(r"~~(.+?)~~", r"<del>\1</del>", s)
    s = re.sub(r"(?<!\*)\*(?!\s)(.+?)(?<!\s)\*(?!\*)", r"<em>\1</em>", s)
    s = re.sub(r"(?<!_)_(?!\s)(.+?)(?<!\s)_(?!_)", r"<em>\1</em>", s)
    return s


def markdown_to_html(md: str) -> str:
    """将说说正文转为段落 HTML，合并多余空行，行内换行转为 <br>"""
    blocks = []
    current = []

    def flush():
        if not current:
            return
        text = "\n".join(line.rstrip() for line in current).strip()
        current.clear()
        if not text:
            return
        blocks.append(render_inline(text).replace("\n", "<br>"))

    for line in md.replace("\r\n", "\n").split("\n"):
        stripped = line.strip()
        if not stripped or re.fullmatch(r"-{3,}", stripped):
            flush()
            continue
        current.append(line)
    flush()

    return "".join(f"<p>{block}</p>" for block in blocks)


output = []

for md_file in sorted(LCYBLOG_DIR.rglob("*.md")):
    if md_file.name in ("index.md", "intro.md", "tech.md", "AGENTS.md"):
        continue
    if md_file.parent.name in ("en", ".vitepress", "node_modules"):
        continue

    try:
        content = md_file.read_text(encoding="utf-8")
    except Exception:
        continue

    # Extract TID
    tid_match = re.search(r"\*\*TID\*\*：`([a-f0-9]+)`", content)
    if not tid_match:
        continue
    tid = tid_match.group(1)

    # Extract timestamp from filename
    ts_match = re.search(r"(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})", md_file.name)
    if ts_match:
        dt = datetime(
            int(ts_match.group(1)), int(ts_match.group(2)), int(ts_match.group(3)),
            int(ts_match.group(4)), int(ts_match.group(5)), int(ts_match.group(6)),
        )
        ts = int(dt.timestamp())
    else:
        ts = 0

    # Extract content (after the metadata block), convert Markdown to HTML
    body = extract_body(content)
    body_html = markdown_to_html(body)

    # Extract source
    source_match = re.search(r"\*\*设备\*\*：(.+?)(?:\s{2}|\n)", content)
    source = source_match.group(1) if source_match else ""

    # Extract images
    images = re.findall(r"/downloaded/(img_[a-f0-9]+\.jpeg)", content)

    rel_path = str(md_file.relative_to(LCYBLOG_DIR)).replace("\\", "/")
    link = "/" + rel_path.replace(".md", ".html")

    output.append({
        "tid": tid[:12],
        "ts": ts,
        "content": body_html,
        "source": source,
        "images": images,
        "hasImages": len(images) > 0,
        "link": link,
    })

output.sort(key=lambda x: x["ts"])

# Write to public/
out_path = LCYBLOG_DIR / "public" / "timeline.json"
out_path.write_text(
    json.dumps(output, ensure_ascii=False, separators=(",", ":")),
    encoding="utf-8",
    newline="\n",
)
print(f"生成 timeline.json: {len(output)} 条说说")
