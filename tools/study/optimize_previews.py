"""把 static/study/preview 下的 PDF 预览线性化（Fast Web View）。

为什么要做：
  pdf.js / 浏览器原生查看器通过 HTTP Range 分块读取 PDF。普通 PDF 的交叉引用表
  在文件末尾、第一页数据也不一定在开头，pdf.js 需要先发很多次小请求才能拼出第一页；
  线性化（Linearized）后第一页数据在文件最前面，查看器只读前几块就能立刻显示第一页。
  学校平台的预览就是 pdf.js 查看器 + 可 Range 的服务器，这里用 Ghostscript 补齐
  「PDF 线性化」这一步（GitHub Pages 本身支持 Range 请求）。

用法：
  python tools/study/optimize_previews.py           # 优化所有未线性化的预览 PDF
  python tools/study/optimize_previews.py --check   # 只检查，不修改

依赖 Ghostscript（Windows 上 MiKTeX 自带的 mgs.exe 也可以，或 gswin64c / gs）；
找不到时脚本会跳过并提示，不影响页面正常预览。
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PREVIEW_DIR = REPO_ROOT / "static" / "study" / "preview"


def is_linearized(path: Path) -> bool:
    try:
        with path.open("rb") as fh:
            return b"/Linearized" in fh.read(2048)
    except OSError:
        return False


def find_ghostscript() -> str | None:
    env = os.environ.get("STUDY_GS")
    if env and Path(env).exists():
        return env
    for name in ("mgs", "gswin64c", "gswin32c", "gs"):
        found = shutil.which(name)
        if found:
            return found
    # MiKTeX 自带 Ghostscript（mgs.exe）
    local = os.environ.get("LOCALAPPDATA")
    if local:
        for pattern in (
            "Programs/MiKTeX/miktex/bin/x64/mgs.exe",
            "Programs/MiKTeX/miktex/bin/x64/miktex-mgs.exe",
        ):
            cand = Path(local) / pattern
            if cand.exists():
                return str(cand)
    return None


def optimize_previews(quiet: bool = False, check_only: bool = False) -> dict:
    if not PREVIEW_DIR.exists():
        return {"optimized": 0, "skipped": 0, "failed": 0, "before": 0, "after": 0}
    pdfs = sorted(PREVIEW_DIR.rglob("*.pdf"))
    pending = [p for p in pdfs if not is_linearized(p)]
    stats = {
        "optimized": 0,
        "skipped": len(pdfs) - len(pending),
        "failed": 0,
        "before": sum(p.stat().st_size for p in pending),
        "after": 0,
    }
    if not pending:
        if not quiet:
            print("预览 PDF 全部已线性化，无需处理")
        return stats

    gs = find_ghostscript()
    if not gs:
        if not quiet:
            print(f"未找到 Ghostscript，跳过 {len(pending)} 个预览 PDF 的线性化（可安装 Ghostscript 后重试）")
        stats["failed"] = len(pending)
        return stats
    if check_only:
        if not quiet:
            print(f"待线性化预览 PDF: {len(pending)} 个")
        return stats

    if not quiet:
        print(f"正在用 Ghostscript 线性化 {len(pending)} 个预览 PDF ...")
    for src in pending:
        tmp = src.with_suffix(".opt.pdf")
        try:
            cmd = [
                gs,
                "-q",
                "-dNOPAUSE",
                "-dBATCH",
                "-dSAFER",
                "-sDEVICE=pdfwrite",
                "-dCompatibilityLevel=1.7",
                "-dFastWebView=true",
                f"-sOutputFile={tmp}",
                str(src),
            ]
            proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=240)
            if proc.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0 or not is_linearized(tmp):
                raise RuntimeError(f"ghostscript exit={proc.returncode}")
            before = src.stat().st_size
            os.replace(tmp, src)
            stats["optimized"] += 1
            stats["after"] += src.stat().st_size
            if not quiet:
                rel = src.relative_to(PREVIEW_DIR).as_posix()
                print(
                    f"  OK  {rel}  {before / 1048576:.2f} MB -> {src.stat().st_size / 1048576:.2f} MB"
                )
        except Exception as exc:  # noqa: BLE001
            stats["failed"] += 1
            stats["after"] += src.stat().st_size if src.exists() else 0
            if tmp.exists():
                try:
                    tmp.unlink()
                except OSError:
                    pass
            if not quiet:
                print(f"  FAIL {src.relative_to(PREVIEW_DIR).as_posix()} : {exc}")

    if not quiet:
        print(
            "线性化完成: 优化 {optimized} 个，跳过已线性化 {skipped} 个，失败 {failed} 个".format(**stats)
        )
    return stats


def main() -> int:
    parser = argparse.ArgumentParser(description="线性化 static/study/preview 下的 PDF 预览")
    parser.add_argument("--check", action="store_true", help="只检查哪些预览还没线性化")
    args = parser.parse_args()
    optimize_previews(quiet=False, check_only=args.check)
    return 0


if __name__ == "__main__":
    sys.exit(main())
