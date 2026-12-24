#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建「学习资料」页面数据。

流程：
  1. 扫描桌面「学习资料」文件夹，过滤临时文件（~$、. 开头）和以 _ 开头的文件/文件夹（备注或暂不公开）；
  2. 按一级目录分类，按二级目录分组；
  3. 小文件（< LARGE_THRESHOLD）复制到 static/study/files/<category>/<slug>.<ext>，
     由 GitHub Pages 直接托管（支持在线预览 + 下载）；
  4. 大文件（>= LARGE_THRESHOLD）记录为 GitHub Release 资源，只提供下载；
  5. 生成 data/study.json 供 Hugo 模板渲染；
  6. 输出 tools/study/.build/convert-jobs.json（Office 文档转 PDF 预览任务）
     与 tools/study/.build/upload-jobs.txt（大文件上传任务）。

用法：
  python tools/study/build_study.py            # 完整构建（复制小文件 + 生成清单）
  python tools/study/build_study.py --no-copy  # 只重新生成清单，不复制文件

之后按需执行：
  tools/study/convert_previews.ps1   # Office 文档转 PDF 预览（增量，跳过已存在的）
  python tools/study/upload_large.py   # 上传大文件到 GitHub Release（已上传的会跳过）
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

try:
    from pypinyin import lazy_pinyin
except ImportError:  # 首次使用自动安装，避免换一个 python 就报 ModuleNotFoundError
    import subprocess

    print("未检测到 pypinyin，正在自动安装：python -m pip install pypinyin ...", file=sys.stderr)
    subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "pypinyin"], check=False)
    try:
        from pypinyin import lazy_pinyin
    except ImportError:
        print(
            "自动安装 pypinyin 失败，请手动执行：\n"
            f'  "{sys.executable}" -m pip install pypinyin',
            file=sys.stderr,
        )
        raise SystemExit(1)

# ---------------------------------------------------------------- 配置
REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SOURCE = Path(r"C:\Users\liyinan\Desktop\学习资料")
LARGE_THRESHOLD = 20 * 1024 * 1024  # >= 20MB 走 GitHub Release
PDF_PREVIEW_THRESHOLD = 1 * 1024 * 1024  # >= 1MB 的 PDF 额外生成线性化预览副本（原文件仍供下载）
RELEASE_TAG = "study-materials-v1"
RELEASE_REPO = "Yinniao23/Lynn_blog"
RELEASE_BASE = f"https://github.com/{RELEASE_REPO}/releases/download/{RELEASE_TAG}"

BUILD_DIR = REPO_ROOT / "tools" / "study" / ".build"
STATIC_FILES = REPO_ROOT / "static" / "study" / "files"
STATIC_PREVIEW = REPO_ROOT / "static" / "study" / "preview"
DATA_FILE = REPO_ROOT / "data" / "study.json"
DOWNLOAD_NAMES_FILE = REPO_ROOT / "static" / "study" / "download-names.json"
SLUG_OVERRIDES_FILE = REPO_ROOT / "tools" / "study" / "slugs.json"

# 分类：目录名 -> (id, 展示名)，顺序即页面展示顺序；未列出的目录回退为拼音 slug
CATEGORIES = {
    "__general__": ("general", "通识与公共课"),  # 直接放在根目录的文件
    "通识与公共课": ("general", "通识与公共课"),
    "English": ("english", "英语"),
    "线性代数": ("linear-algebra", "线性代数"),
    "电路与电子学": ("circuits-electronics", "电路与电子学"),
    "数字电路实验": ("digital-circuits-lab", "数字电路实验"),
    "计算机导论": ("computer-intro", "计算机导论"),
    "计算机系统1实验": ("computer-systems-lab", "计算机系统Ⅰ实验"),
    "大学物理实验": ("college-physics-lab", "大学物理实验"),
    "改革开放与深圳特区实践": ("reform-opening", "改革开放与深圳特区实践"),
}

# 常用词替换表（长词优先），让 slug 更可读；未覆盖部分走拼音
GLOSSARY = [
    ("计算机系统", " computer-systems "),
    ("大学物理实验", " college-physics-lab "),
    ("改革开放与深圳特区实践", " reform-and-opening "),
    ("大学生心理健康", " mental-health "),
    ("大学生国家安全教育", " national-security "),
    ("思想道德与法治", " ethics-and-law "),
    ("计算机导论", " intro-to-computers "),
    ("数字电路", " digital-circuits "),
    ("电路与电子学", " circuits-electronics "),
    ("线性代数", " linear-algebra "),
    ("四级真题", " cet4-papers "),
    ("四级", " cet4 "),
    ("六级", " cet6 "),
    ("真题", " past-papers "),
    ("期末试卷", " final-exam "),
    ("期末复习", " final-review "),
    ("期末", " final "),
    ("考点总结", " key-points "),
    ("复习资料", " review-materials "),
    ("复习", " review "),
    ("试卷", " exam-paper "),
    ("模拟试卷", " mock-exam "),
    ("答案详解", " solutions "),
    ("答案", " answers "),
    ("详解", " solutions "),
    ("纯图版", " scanned "),
    ("基于", " based-on "),
    ("综合", " comprehensive "),
    ("简单游戏", " simple-game "),
    ("编程", " programming "),
    ("分布", " distribution "),
    ("特性", " characteristics "),
    ("求成绩等级", " grade "),
    ("线代", " linear-algebra "),
    ("模拟", " mock "),
    ("交流电路", " ac-circuit "),
    ("元件参数", " component-parameters "),
    ("功率因数", " power-factor "),
    ("语言", " language "),
    ("求", " "),
    ("的", " "),
    ("基本特性测量", " basic-characteristics "),
    ("特性测量", " characteristics "),
    ("安装和使用", " install-and-usage "),
    ("计算证明题", " calculation-proof "),
    ("试题套卷", " exam-sets "),
    ("参考答案", " reference-answers "),
    ("模拟题", " mock-exam "),
    ("两套", " two-sets "),
    ("作业", " homework "),
    ("设计", " design "),
    ("测量", " measurement "),
    ("汇报", " presentation "),
    ("姓名", " name "),
    ("大心", " mental-health "),
    ("秋", " autumn "),
    ("及", " and "),
    ("试验", " lab "),
    ("实验10", " lab-10 "),
    ("实验1", " lab-1 "),
    ("实验2", " lab-2 "),
    ("实验3", " lab-3 "),
    ("实验4", " lab-4 "),
    ("实验5", " lab-5 "),
    ("实验6", " lab-6 "),
    ("实验7", " lab-7 "),
    ("实验8", " lab-8 "),
    ("实验9", " lab-9 "),
    ("实验报告模板", " lab-report-template "),
    ("实验报告", " lab-report "),
    ("报告模板", " report-template "),
    ("报告", " report "),
    ("实验", " lab "),
    ("使用指南", " user-guide "),
    ("使用手册", " user-manual "),
    ("手册", " manual "),
    ("指南", " guide "),
    ("习题", " exercises "),
    ("课后", " after-class "),
    ("考卷", " exam-papers "),
    ("宝典", " guide "),
    ("资料", " materials "),
    ("近代史", " modern-history "),
    ("军事理论", " military-theory "),
    ("大计", " intro-to-computers "),
    ("计导", " intro-to-computers "),
    ("多普勒效应测声速", " doppler-effect "),
    ("光敏电阻", " photoresistor "),
    ("准稳态", " quasi-steady-state "),
    ("比热导热系数", " thermal-conductivity "),
    ("杨氏模量", " youngs-modulus "),
    ("等厚干涉", " equal-thickness-interference "),
    ("薄透镜", " thin-lens "),
    ("费米-狄拉克", " fermi-dirac "),
    ("费米狄拉克", " fermi-dirac "),
    ("磁特性", " magnetic-properties "),
    ("电子称", " electronic-scale "),
    ("电源设计", " power-supply-design "),
    ("一阶电路", " first-order-circuit "),
    ("电路定理验证", " circuit-theorems "),
    ("直流基本实验", " dc-basics "),
    ("电表改装", " meter-conversion "),
    ("积分", " integral "),
    ("微分", " derivative "),
    ("比例", " proportional "),
    ("求和", " summing "),
    ("中断", " interrupts "),
    ("机器码", " machine-code "),
    ("汇编语言", " assembly "),
    ("简单游戏设计", " simple-game "),
    ("成绩等级", " grade "),
    ("仿真器", " simulator "),
    ("深圳大学", " szu "),
    ("第一学期", " semester-1 "),
    ("第二学期", " semester-2 "),
    ("课文内容对照版", " text-companion "),
    ("小测用", " quiz "),
    ("已勘误", " corrected "),
    ("年", " "),
    ("月", " "),
]

OFFICE_PREVIEW_EXT = {"doc", "docx", "ppt", "pptx"}  # 这些会用本机 Office 转成 PDF 预览
IMAGE_EXT = {"png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"}
TEXT_EXT = {"txt", "md", "csv", "log", "json", "xml", "yml", "yaml"}

JUNK_PREFIXES = ("~$", ".", "_")  # 以 _ 开头的文件/文件夹视为备注或暂不公开，直接忽略
JUNK_NAMES = {"thumbs.db", "desktop.ini", ".ds_store"}


def slugify(text: str) -> str:
    """中文走拼音，英文数字保留，其余转连字符。"""
    s = text
    for zh, en in GLOSSARY:
        s = s.replace(zh, en)
    s = "".join(lazy_pinyin(s))
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    s = re.sub(r"-{2,}", "-", s).strip("-")
    s = collapse_repeats(s)
    return s or "file"


def collapse_repeats(slug: str) -> str:
    """去掉相邻重复的词组，如 intro-to-computers-intro-to-computers -> intro-to-computers。"""
    tokens = slug.split("-")
    changed = True
    while changed:
        changed = False
        for n in range(1, 7):
            i = 0
            while i + 2 * n <= len(tokens):
                if tokens[i:i + n] == tokens[i + n:i + 2 * n]:
                    del tokens[i + n:i + 2 * n]
                    changed = True
                else:
                    i += 1
    return "-".join(tokens)


def short_hash(text: str, n: int = 4) -> str:
    return hashlib.md5(text.encode("utf-8")).hexdigest()[:n]


def unique_slug(base: str, used: set[str], full_path: str) -> str:
    slug = base
    if slug in used:
        slug = f"{base}-{short_hash(full_path)}"
    i = 2
    while slug in used:
        slug = f"{base}-{short_hash(full_path, 4)}-{i}"
        i += 1
    used.add(slug)
    return slug


def normalize_slug(value: str) -> str:
    """把手动指定的 slug 规范成小写字母/数字/连字符。"""
    s = value.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return re.sub(r"-{2,}", "-", s).strip("-")


def load_slug_overrides() -> dict[str, str]:
    """读取 tools/study/slugs.json（手动指定的 slug），键为相对「学习资料」的路径或文件名。"""
    if not SLUG_OVERRIDES_FILE.exists():
        return {}
    raw = json.loads(SLUG_OVERRIDES_FILE.read_text(encoding="utf-8"))
    overrides: dict[str, str] = {}
    for key, value in raw.items():
        if key.startswith("_") or not isinstance(value, str):
            continue
        slug = normalize_slug(value)
        if slug:
            overrides[key.replace("\\", "/").strip("/")] = slug
    return overrides



def copy_file(src: Path, dest: Path) -> None:
    """复制文件，并保证目标文件可写（源文件常是只读的，copy2 会把只读属性带过来）。"""
    if dest.exists():
        try:
            os.chmod(dest, 0o644)
        except OSError:
            pass
    shutil.copyfile(src, dest)
    os.chmod(dest, 0o644)


def is_junk(name: str) -> bool:
    low = name.lower()
    if low in JUNK_NAMES:
        return True
    return any(name.startswith(p) for p in JUNK_PREFIXES)


def human_size(num: int) -> str:
    if num >= 1024 ** 3:
        return f"{num / 1024 ** 3:.2f} GB"
    if num >= 1024 ** 2:
        return f"{num / 1024 ** 2:.1f} MB"
    if num >= 1024:
        return f"{num / 1024:.0f} KB"
    return f"{num} B"


def category_info(dirname: str) -> tuple[str, str]:
    if dirname in CATEGORIES:
        return CATEGORIES[dirname]
    return slugify(dirname), dirname


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default=str(DEFAULT_SOURCE))
    parser.add_argument("--no-copy", action="store_true", help="只生成清单，不复制/清理文件")
    parser.add_argument("--threshold-mb", type=int, default=LARGE_THRESHOLD // (1024 * 1024))
    parser.add_argument("--list", action="store_true", help="构建后打印每个文件的路径与 slug")
    args = parser.parse_args()

    source = Path(args.source)
    if not source.is_dir():
        print(f"源目录不存在: {source}", file=sys.stderr)
        return 1
    threshold = args.threshold_mb * 1024 * 1024
    overrides = load_slug_overrides()
    used_overrides: set[str] = set()
    listing = []
    expected_files: set[Path] = set()
    expected_previews: set[Path] = set()
    download_names: dict[str, str] = {}

    # 1. 收集文件
    entries = []
    for root, dirs, files in os.walk(source):
        dirs[:] = sorted(d for d in dirs if not is_junk(d))
        for fn in sorted(files):
            if is_junk(fn):
                continue
            full = Path(root) / fn
            rel = full.relative_to(source)
            entries.append((rel, full, full.stat().st_size))
    entries.sort(key=lambda e: [p.lower() for p in e[0].parts])

    STATIC_FILES.mkdir(parents=True, exist_ok=True)
    STATIC_PREVIEW.mkdir(parents=True, exist_ok=True)
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)

    # 2. 归类（支持任意层级的子文件夹，生成树形结构）
    cats: dict[str, dict] = {}
    used_slugs: dict[str, set[str]] = {}
    convert_jobs = []
    upload_jobs = []
    total_size = 0
    total_files = 0

    def get_cat(cat_id: str, cat_name: str, order: int) -> dict:
        if cat_id not in cats:
            cats[cat_id] = {
                "id": cat_id,
                "name": cat_name,
                "order": order,
                "children": [],
                "folders": {},  # 相对分类的文件夹路径 tuple -> 节点
                "count": 0,
                "size": 0,
            }
            used_slugs[cat_id] = set()
        return cats[cat_id]

    def get_folder(cat: dict, cat_dir: str, sub_parts: tuple[str, ...]) -> dict:
        """按需创建嵌套文件夹节点，返回最内层节点；sub_parts 为空时返回分类根。"""
        parent = cat
        for i in range(len(sub_parts)):
            key = sub_parts[: i + 1]
            node = cat["folders"].get(key)
            if node is None:
                node = {
                    "type": "folder",
                    "name": sub_parts[i],
                    "path": "/".join((cat_dir,) + key),
                    "children": [],
                    "count": 0,
                    "size": 0,
                }
                cat["folders"][key] = node
                parent["children"].append(node)
            parent = node
        return parent

    def finalize(node: dict) -> tuple[int, int]:
        """排序子节点（文件夹在前、文件在后，各自按名称）并汇总数量/大小。"""
        folders = [c for c in node["children"] if c["type"] == "folder"]
        files = [c for c in node["children"] if c["type"] == "file"]
        folders.sort(key=lambda c: c["name"].lower())
        files.sort(key=lambda c: c["name"].lower())
        count = len(files)
        size_sum = sum(f["size"] for f in files)
        for f in folders:
            c, sz = finalize(f)
            f["count"], f["size"], f["sizeText"] = c, sz, human_size(sz)
            count += c
            size_sum += sz
        node["children"] = folders + files
        return count, size_sum

    cat_order = {cid: i for i, (cid, _) in enumerate(CATEGORIES.values())}

    for rel, full, size in entries:
        parts = rel.parts
        if len(parts) == 1:
            cat_id, cat_name = CATEGORIES["__general__"]
            cat_dir = "general"
            sub_parts: tuple[str, ...] = ()
        else:
            cat_id, cat_name = category_info(parts[0])
            cat_dir = parts[0]
            sub_parts = parts[1:-1]
        cat = get_cat(cat_id, cat_name, cat_order.get(cat_id, 999))
        cat["order"] = min(cat["order"], cat_order.get(cat_id, 999))
        folder = get_folder(cat, cat_dir, sub_parts)

        stem, ext = os.path.splitext(rel.name)
        ext = ext.lstrip(".").lower() or "file"
        rel_key = rel.as_posix()
        override = overrides.get(rel_key) or overrides.get(rel.name)
        if override:
            base_slug = override
            used_overrides.add(rel_key if rel_key in overrides else rel.name)
        else:
            base_slug = slugify(stem)
            if len(base_slug) > 56:
                cut = base_slug[:56]
                base_slug = cut[: cut.rfind("-")] if "-" in cut[20:] else cut
        slug = unique_slug(base_slug, used_slugs[cat_id], str(rel))
        filename = f"{slug}.{ext}"

        item = {
            "type": "file",
            "id": f"{cat_id}/{slug}",
            "name": rel.name,
            "ext": ext,
            "size": size,
            "sizeText": human_size(size),
            "slug": slug,
            "preview": "",
            "previewUrl": "",
            "source": "repo",
            "url": f"/study/files/{cat_id}/{filename}",
            "asset": "",
            "search": " ".join(list(parts) + [ext, human_size(size), cat_name]).lower(),
        }

        if size >= threshold:
            # 大文件 -> GitHub Release
            asset = collapse_repeats(f"{cat_id}-{slug}") + f".{ext}"
            item["source"] = "release"
            item["asset"] = asset
            item["url"] = f"{RELEASE_BASE}/{asset}"
            upload_jobs.append({"src": str(full), "asset": asset, "size": size})
        else:
            # 小文件 -> 仓库 static/study/files
            dest = STATIC_FILES / cat_id / filename
            dest.parent.mkdir(parents=True, exist_ok=True)
            expected_files.add(dest)
            download_names[f"{cat_id}/{filename}"] = rel.name
            if not args.no_copy:
                copy_file(full, dest)
            if ext == "pdf":
                item["preview"] = "pdf"
                preview_dest = STATIC_PREVIEW / cat_id / f"{slug}.pdf"
                head = b""
                try:
                    with full.open("rb") as fh:
                        head = fh.read(2048)
                except OSError:
                    pass
                if size >= PDF_PREVIEW_THRESHOLD and b"/Linearized" not in head:
                    # 大 PDF：单独生成一份线性化的预览副本（第一页在文件开头，可边下边看），
                    # 原文件保持不变，仍作为下载文件
                    item["previewUrl"] = f"/study/preview/{cat_id}/{slug}.pdf"
                    expected_previews.add(preview_dest)
                    if not args.no_copy:
                        preview_dest.parent.mkdir(parents=True, exist_ok=True)
                        if (not preview_dest.exists()) or preview_dest.stat().st_mtime < full.stat().st_mtime:
                            copy_file(full, preview_dest)
                else:
                    item["previewUrl"] = item["url"]
            elif ext in IMAGE_EXT:
                item["preview"] = "image"
                item["previewUrl"] = item["url"]
            elif ext in TEXT_EXT:
                item["preview"] = "text"
                item["previewUrl"] = item["url"]
            elif ext in OFFICE_PREVIEW_EXT:
                preview_rel = f"{cat_id}/{slug}.pdf"
                item["preview"] = "pdf"
                item["previewUrl"] = f"/study/preview/{preview_rel}"
                expected_previews.add(STATIC_PREVIEW / cat_id / f"{slug}.pdf")
                convert_jobs.append({
                    "src": str(full),
                    "ext": ext,
                    "dest": str(STATIC_PREVIEW / cat_id / f"{slug}.pdf"),
                    "id": item["id"],
                })

        folder["children"].append(item)
        listing.append((rel_key, slug, item["source"], item["asset"] or item["url"]))
        cat["count"] += 1
        cat["size"] += size
        total_files += 1
        total_size += size

    # 3. 组装清单
    categories = []
    for cat in sorted(cats.values(), key=lambda c: (c["order"], c["name"])):
        finalize(cat)
        categories.append({
            "id": cat["id"],
            "name": cat["name"],
            "count": cat["count"],
            "size": cat["size"],
            "sizeText": human_size(cat["size"]),
            "children": cat["children"],
        })

    manifest = {
        "generated": datetime.now().strftime("%Y-%m-%d"),
        "totalFiles": total_files,
        "totalSize": total_size,
        "totalSizeText": human_size(total_size),
        "categoryCount": len(categories),
        "categories": categories,
    }
    DATA_FILE.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    # slug 路径 -> 原文件名，供 Service Worker 下载时还原文件名（微信等内置浏览器用）
    DOWNLOAD_NAMES_FILE.write_text(
        json.dumps(download_names, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # 删除已不在清单里的旧文件（重命名/删除资料后遗留的文件与预览）
    removed = 0
    if not args.no_copy:
        for root_dir, keep in ((STATIC_FILES, expected_files), (STATIC_PREVIEW, expected_previews)):
            for path in sorted(root_dir.rglob("*"), reverse=True):
                if path.is_file() and path not in keep:
                    path.unlink()
                    removed += 1
                elif path.is_dir() and not any(path.iterdir()):
                    path.rmdir()

    # 把 static/study/preview 里还没线性化的 PDF 用 Ghostscript 线性化（增量，已线性化的会跳过）
    if not args.no_copy:
        try:
            from optimize_previews import optimize_previews

            optimize_previews(quiet=False)
        except Exception as exc:  # noqa: BLE001
            print(f"[提示] 预览 PDF 线性化跳过: {exc}")

    (BUILD_DIR / "convert-jobs.json").write_text(
        json.dumps(convert_jobs, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    with (BUILD_DIR / "upload-jobs.txt").open("w", encoding="utf-8") as f:
        for job in sorted(upload_jobs, key=lambda j: j["size"]):
            f.write(f"{job['src']}\t{job['asset']}\n")

    print(f"文件总数: {total_files}，总大小: {human_size(total_size)}，分类: {len(categories)}")
    for c in categories:
        print(f"  - {c['name']} ({c['id']}): {c['count']} 个文件, {c['sizeText']}")
    print(f"仓库内文件: {total_files - len(upload_jobs)} 个；Release 大文件: {len(upload_jobs)} 个")
    print(f"分类（一级文件夹）: {len(categories)} 个；嵌套子文件夹: {sum(len(c['folders']) for c in cats.values())} 个")
    print(f"待转换预览: {len(convert_jobs)} 个 Office 文档")
    if removed:
        print(f"已清理旧文件: {removed} 个")
    for j in upload_jobs:
        print(f"  大文件: {j['asset']}  ({human_size(j['size'])})")
    for key in sorted(set(overrides) - used_overrides):
        print(f"  [提示] slugs.json 里的键没有匹配到任何文件: {key}")
    if args.list:
        print("\n相对路径 -> slug -> 文件名/地址 (来源)")
        for rel_key, slug, src, target in sorted(listing):
            print(f"  {rel_key}  ->  {slug}  ->  {target}  ({src})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
