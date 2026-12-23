#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把大文件（>=20MB，单个文件超过 GitHub 100MB 仓库限制）上传到 GitHub Release（study-materials-v1）。

依赖：Python 3（标准库即可）+ 已登录的 GitHub CLI（gh auth login），或用环境变量 GITHUB_TOKEN。
用法（在仓库根目录、PowerShell / CMD / Git Bash 均可）：
  python tools/study/upload_large.py             # 增量上传（已存在的资源自动跳过）
  python tools/study/upload_large.py --force     # 强制重传（先删除同名资源）
  python tools/study/upload_large.py --only english-2017-2020-cet4.zip   # 只传指定资源

说明：上传速度取决于本机上行带宽（1.5GB 约需 1~2 小时），中断后重新执行即可续传剩余文件；
      进度会实时打印，并记录到 tools/study/.build/upload.log。
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

REPO = "Yinniao23/Lynn_blog"
TAG = "study-materials-v1"
RELEASE_NAME = "学习资料大文件 (Study Materials)"
RELEASE_BODY = "学习资料页面（/study/）使用的大文件下载资源。"
API = "https://api.github.com"
UPLOAD_API = "https://uploads.github.com"

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / "tools" / "study" / ".build"
JOBS = BUILD / "upload-jobs.txt"
LOG = BUILD / "upload.log"

CHUNK = 1024 * 1024


def log(msg: str) -> None:
    line = f"[{datetime.now():%H:%M:%S}] {msg}"
    print(line, flush=True)
    BUILD.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def human(num: float) -> str:
    if num >= 1024 ** 3:
        return f"{num / 1024 ** 3:.2f} GB"
    if num >= 1024 ** 2:
        return f"{num / 1024 ** 2:.1f} MB"
    if num >= 1024:
        return f"{num / 1024:.0f} KB"
    return f"{num:.0f} B"


def get_token() -> str:
    for key in ("GITHUB_TOKEN", "GH_TOKEN"):
        val = os.environ.get(key, "").strip()
        if val:
            return val
    gh = shutil.which("gh")
    if not gh:
        sys.exit("未检测到 GitHub 登录状态：请先执行 gh auth login，或设置环境变量 GITHUB_TOKEN")
    try:
        out = subprocess.run([gh, "auth", "token"], capture_output=True, text=True, timeout=30)
    except Exception as exc:  # noqa: BLE001
        sys.exit(f"调用 gh auth token 失败：{exc}")
    token = out.stdout.strip()
    if not token:
        sys.exit("未检测到 GitHub 登录状态：请先执行 gh auth login")
    return token


def build_opener() -> urllib.request.OpenerDirector:
    """自动使用系统/环境变量里的代理（没有则直连）。"""
    proxies = urllib.request.getproxies()
    return urllib.request.build_opener(urllib.request.ProxyHandler(proxies))


def api_request(opener, token: str, method: str, url: str, payload: dict | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "study-uploader",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with opener.open(req, timeout=60) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, (json.loads(body) if body.strip() else None)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        return exc.code, body


def ensure_release(opener, token: str) -> int:
    status, data = api_request(opener, token, "GET", f"{API}/repos/{REPO}/releases/tags/{TAG}")
    if status == 200 and isinstance(data, dict):
        return data["id"]
    log(f"创建 Release {TAG}")
    status, data = api_request(
        opener, token, "POST", f"{API}/repos/{REPO}/releases",
        {"tag_name": TAG, "name": RELEASE_NAME, "body": RELEASE_BODY},
    )
    if status not in (200, 201) or not isinstance(data, dict):
        sys.exit(f"无法创建 Release（HTTP {status}）：{data}")
    return data["id"]


def list_assets(opener, token: str, rel_id: int) -> dict[str, int]:
    assets: dict[str, int] = {}
    page = 1
    while True:
        status, data = api_request(
            opener, token, "GET",
            f"{API}/repos/{REPO}/releases/{rel_id}/assets?per_page=100&page={page}",
        )
        if status != 200 or not isinstance(data, list):
            sys.exit(f"获取 Release 资源列表失败（HTTP {status}）：{data}")
        if not data:
            break
        for a in data:
            assets[a["name"]] = a["id"]
        if len(data) < 100:
            break
        page += 1
    return assets


class ProgressReader:
    """包装文件对象，按块读取并打印上传进度。"""

    def __init__(self, fh, size: int, label: str):
        self.fh = fh
        self.size = size
        self.label = label
        self.sent = 0
        self.start = time.time()
        self.last_report = 0.0

    def read(self, n: int = -1) -> bytes:
        if n is None or n < 0:
            n = CHUNK
        buf = self.fh.read(min(n, CHUNK))
        if buf:
            self.sent += len(buf)
            now = time.time()
            if now - self.last_report >= 10 or self.sent >= self.size:
                self.last_report = now
                elapsed = max(now - self.start, 0.1)
                speed = self.sent / elapsed
                pct = self.sent * 100.0 / self.size if self.size else 100.0
                eta = (self.size - self.sent) / speed if speed > 0 else 0
                log(f"  {self.label}: {pct:5.1f}%  {human(self.sent)} / {human(self.size)}  "
                    f"{human(speed)}/s  剩余约 {int(eta // 60)} 分 {int(eta % 60)} 秒")
        return buf


def upload_asset(opener, token: str, rel_id: int, src: Path, asset: str, size: int) -> bool:
    url = f"{UPLOAD_API}/repos/{REPO}/releases/{rel_id}/assets?name={urllib.request.quote(asset)}"
    for attempt in range(1, 4):
        try:
            with src.open("rb") as fh:
                reader = ProgressReader(fh, size, asset)
                headers = {
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/vnd.github+json",
                    "Content-Type": "application/octet-stream",
                    "Content-Length": str(size),
                    "User-Agent": "study-uploader",
                }
                req = urllib.request.Request(url, data=reader, headers=headers, method="POST")
                with opener.open(req, timeout=600) as resp:
                    if resp.status in (200, 201):
                        return True
                    log(f"  UPLOAD 失败（HTTP {resp.status}），第 {attempt} 次重试")
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")[:300]
            log(f"  UPLOAD HTTP {exc.code}: {body}")
            if exc.code in (401, 403, 422):
                return False
        except Exception as exc:  # noqa: BLE001
            log(f"  UPLOAD 异常（第 {attempt} 次）：{exc}")
        if attempt < 3:
            time.sleep(5)
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="上传学习资料大文件到 GitHub Release")
    parser.add_argument("--force", action="store_true", help="强制重传（先删除同名资源）")
    parser.add_argument("--only", action="append", default=[], help="只上传指定资源名（可多次使用）")
    parser.add_argument("--jobs", default=str(JOBS), help="任务清单文件（默认 tools/study/.build/upload-jobs.txt）")
    args = parser.parse_args()

    jobs_file = Path(args.jobs)
    if not jobs_file.is_file():
        sys.exit(f"缺少任务文件 {jobs_file}，请先运行：python tools/study/build_study.py")

    jobs = []
    for line in jobs_file.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        src, _, asset = line.partition("\t")
        if not asset:
            continue
        if args.only and asset not in args.only:
            continue
        jobs.append((src.strip(), asset.strip()))
    if not jobs:
        log("没有需要处理的任务")
        return 0

    token = get_token()
    opener = build_opener()
    rel_id = ensure_release(opener, token)
    existing = list_assets(opener, token, rel_id)
    log(f"Release #{rel_id} 现有资源 {len(existing)} 个，本次任务 {len(jobs)} 个")

    ok = failed = skipped = 0
    for src_str, asset in sorted(jobs, key=lambda j: Path(j[0]).stat().st_size if Path(j[0]).is_file() else 0):
        src = Path(src_str)
        if asset in existing:
            if not args.force:
                log(f"SKIP (已上传): {asset}")
                skipped += 1
                continue
            status, _ = api_request(opener, token, "DELETE", f"{API}/repos/{REPO}/releases/assets/{existing[asset]}")
            if status not in (204, 200):
                log(f"  删除旧资源失败（HTTP {status}）: {asset}")
            else:
                log(f"已删除旧资源: {asset}")
        if not src.is_file():
            log(f"源文件不存在，跳过: {src}")
            failed += 1
            continue

        size = src.stat().st_size
        log(f"UPLOAD start: {asset} ({human(size)})")
        t0 = time.time()
        if upload_asset(opener, token, rel_id, src, asset, size):
            log(f"UPLOAD done: {asset}（用时 {int(time.time() - t0)} 秒）")
            ok += 1
        else:
            log(f"UPLOAD FAILED: {asset}")
            failed += 1

    log(f"ALL DONE  成功 {ok}，跳过 {skipped}，失败 {failed}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
