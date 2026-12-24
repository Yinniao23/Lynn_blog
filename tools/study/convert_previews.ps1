# 将 Office 文档（doc/docx/ppt/pptx）转换为 PDF 预览文件
# 读取 tools/study/.build/convert-jobs.json，输出到 static/study/preview/...
# 用法：在仓库根目录执行 powershell -ExecutionPolicy Bypass -File tools/study/convert_previews.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$buildDir = Join-Path $root "tools\study\.build"
if (-not (Test-Path $buildDir)) { New-Item -ItemType Directory -Force -Path $buildDir | Out-Null }
$jobsFile = Join-Path $buildDir "convert-jobs.json"
$logFile = Join-Path $buildDir "convert.log"

function Log([string]$msg) {
    $line = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $msg
    Write-Output $line
    Add-Content -Path $logFile -Value $line -Encoding UTF8
}

$jobs = Get-Content -Path $jobsFile -Raw -Encoding UTF8 | ConvertFrom-Json
Log ("jobs: " + $jobs.Count)

$wordJobs = @($jobs | Where-Object { $_.ext -in @("doc", "docx") })
$pptJobs  = @($jobs | Where-Object { $_.ext -in @("ppt", "pptx") })

# ---------- Word ----------
if ($wordJobs.Count -gt 0) {
    $word = $null
    try {
        $word = New-Object -ComObject Word.Application
        $word.Visible = $false
        $word.DisplayAlerts = 0
        foreach ($job in $wordJobs) {
            $dest = $job.dest
            $dir = Split-Path -Parent $dest
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
            if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 0) -and ((Get-Item $dest).LastWriteTime -ge (Get-Item $job.src).LastWriteTime)) { Log ("SKIP " + $job.id); continue }
            try {
                $doc = $word.Documents.Open($job.src, $false, $true)
                $doc.ExportAsFixedFormat($dest, 17)
                $doc.Close($false)
                $len = (Get-Item $dest).Length
                Log ("WORD OK " + $job.id + " (" + [math]::Round($len / 1KB) + " KB)")
            } catch {
                Log ("WORD FAIL " + $job.id + " : " + $_.Exception.Message)
            }
        }
    } catch {
        Log ("WORD INIT FAIL: " + $_.Exception.Message)
    } finally {
        if ($word -ne $null) { try { $word.Quit() } catch {} }
    }
}

# ---------- PowerPoint ----------
if ($pptJobs.Count -gt 0) {
    $ppt = $null
    try {
        $ppt = New-Object -ComObject PowerPoint.Application
        foreach ($job in $pptJobs) {
            $dest = $job.dest
            $dir = Split-Path -Parent $dest
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
            if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 0) -and ((Get-Item $dest).LastWriteTime -ge (Get-Item $job.src).LastWriteTime)) { Log ("SKIP " + $job.id); continue }
            try {
                $pres = $ppt.Presentations.Open($job.src, $true, $false, $false)
                $pres.SaveAs($dest, 32)
                $pres.Close()
                $len = (Get-Item $dest).Length
                Log ("PPT OK " + $job.id + " (" + [math]::Round($len / 1KB) + " KB)")
            } catch {
                Log ("PPT FAIL " + $job.id + " : " + $_.Exception.Message)
            }
        }
    } catch {
        Log ("PPT INIT FAIL: " + $_.Exception.Message)
    } finally {
        if ($ppt -ne $null) { try { $ppt.Quit() } catch {} }
    }
}

Log "CONVERT DONE"

# 转换完成后顺便把预览 PDF 线性化（需要 Ghostscript，找不到会自动跳过）
try {
    $py = Get-Command python -ErrorAction SilentlyContinue
    if ($py) {
        & $py.Source (Join-Path $root "tools\study\optimize_previews.py") 2>&1 | ForEach-Object { Log $_ }
    }
} catch {
    Log ("OPTIMIZE SKIP: " + $_.Exception.Message)
}
