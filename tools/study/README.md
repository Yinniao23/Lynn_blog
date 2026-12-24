# 学习资料页面（/study/）维护说明

页面数据来自 `data/study.json`，由 `tools/study/build_study.py` 扫描桌面「学习资料」文件夹生成。
**不要直接手改 `data/study.json`**，增删文件后重跑脚本即可。

## 一、目录与规则

```
桌面「学习资料」/                    ← 你的源文件
├── English/                        ← 课程文件夹（「学习资料」的直接子文件夹），对应页面上的筛选按钮
│   └── 2017-2020四级.zip            ← >=20MB，走 GitHub Release
├── 数字电路实验/
│   ├── 数字电路实验1.pdf
│   └── 往年资料/                    ← 子文件夹（可继续往里套，层数不限）
│       └── 2024/                    ← 再套一层
│           └── 真题.pdf
├── 通识与公共课/
│   └── 近代史期末宝典.docx
└── 25秋大心UOOC期末答案final.txt     ← 直接放在根目录，归入「通识与公共课」
```

页面上的呈现：

- 搜索框下面的筛选按钮**只列课程文件夹**（「学习资料」的直接子文件夹），更深层的子文件夹不会出现在按钮里；
- 每个文件夹是一行，右边有小三角开关，**默认全部关闭**，点整行（或三角）展开/收起；子文件夹同样可开合，逐级缩进并带竖向引导线；
- **只有含文件的文件夹才会显示**：空文件夹（随手建的备注文件夹、还没放东西的目录）不会出现在页面上，也不影响构建；
- **以 `_` 开头的文件或文件夹会被整个忽略**：不上传、不复制、不生成预览、不出现在页面上。适合放备注、草稿或暂时不想公开的资料（例如 `大学物理实验/_提示：…`、`数字电路实验/_草稿.docx`、`_待整理/`）。想公开时去掉 `_` 再重跑脚本即可；
- 搜索时自动展开包含匹配文件的文件夹，并隐藏不匹配的文件夹；清空搜索后恢复为手动开合状态。

仓库里的对应产物：

```
tools/study/
├── build_study.py        # 扫描资料、复制小文件、生成 data/study.json 与任务清单
├── slugs.json            # 手动指定 slug（下载链接里的英文名）
├── convert_previews.ps1  # 用本机 Office 把 doc/docx/ppt/pptx 转成 PDF 预览（增量，结束后自动线性化）
├── optimize_previews.py  # 用 Ghostscript 把预览 PDF 线性化（Fast Web View，增量）
├── upload_large.py       # 把 >=20MB 的大文件上传到 GitHub Release（增量）
└── .build/               # 中间产物与日志（已 gitignore，可随便删）
static/study/
├── files/<分类>/<slug>.<ext>     # <20MB 的原件（GitHub Pages 托管，可预览 + 下载）
└── preview/<分类>/<slug>.pdf     # PDF 预览：Office 转换件 + >=1MB 原始 PDF 的线性化副本
data/study.json           # 页面清单（分类、分组、文件、大小、下载/预览地址）
```

| 文件大小 | 存放位置 | 能力 |
| --- | --- | --- |
| < 20MB | 仓库 `static/study/files/` | 在线预览 + 下载（需随 git 推送） |
| >= 20MB | GitHub Release `study-materials-v1` | 仅下载（需单独上传，单文件上限 2GB） |

预览能力：PDF 原生预览；doc/docx/ppt/pptx 用本机 Office 转成 PDF 预览；png/jpg 等图片、txt/md/csv 文本直接预览；其余（zip/rar/xls 等）只能下载。
预览弹窗里的「新窗口打开」打开的是**预览地址**（Office 文档即转换后的 PDF），在浏览器新标签里直接看，不会触发下载；「下载」才是下载原文件。

下载文件名：仓库内的小文件（`< 20MB`）在手机端会以**原文件名**保存——普通手机浏览器用 `fetch` + Blob 链接；微信 / QQ 等内置浏览器不支持 `blob:` 下载，改由 `static/study/sw.js`（Service Worker）拦截 `/study/__dl/<slug 路径>`，用响应头 `Content-Disposition` 指定原文件名（文件名映射来自 `static/study/download-names.json`，由 `build_study.py` 自动生成）。链接本身仍是纯英文/拼音。桌面端仍直接使用 `<a download>`。大文件（GitHub Releases）受 GitHub 下载响应限制，文件名仍为 Release 资源名（`分类id-slug.ext`）。

PDF 预览引擎按环境自动选择：

- **桌面 Edge / Chrome**、**微信（含电脑版）、企业微信、QQ / TIM、钉钉、支付宝、微博、百度/UC/夸克等内置或国产浏览器**：用本地托管的 **pdf.js 4.5.136 legacy 官方查看器**（`static/study/vendor/pdfjs/`，与学校学习平台同款）：通过 HTTP Range 分块/流式加载，先显示第一页、后台继续拉取，大文件不用等整份下载完；内置页码跳转、缩放、搜索、目录、打印（查看器自带的下载/打开本地文件按钮已隐藏，避免和弹窗头部的「下载原文件」混淆）。微信电脑版这样也不会再被 iframe 触发下载；
- **Android / HarmonyOS 手机浏览器**：同样走 pdf.js 官方查看器（Chrome 等对 iframe 内嵌 PDF 支持差）；**iOS Safari** 保留原生查看器；
- **桌面 Firefox / Safari**：原生 PDF 查看器（iframe），保留缩放/搜索/文字选择；如果 8 秒还没加载出来，遮罩上会出现「切换到分页预览」按钮（即切换到 pdf.js 查看器）；
- **预览 PDF 线性化**：`static/study/preview/` 下的预览 PDF 会被 Ghostscript 处理成线性化（Fast Web View）——第一页数据放在文件最前面，查看器只读前几块就能显示第一页。`>=1MB` 的原始 PDF 会额外复制一份线性化副本用于预览，原文件仍保持原样供下载（`<1MB` 的直接预览原件；本身就是线性化的如 18MB 雅思书不再复制）。找不到 Ghostscript 时这一步自动跳过，页面仍可正常预览，只是大文件首屏会慢一些。

预览框支持拖动右下角调整宽高（尺寸记在浏览器 localStorage，双击手柄恢复默认），右上角有最大化/还原按钮；手机端自动占满屏幕并隐藏这些控件。`static/study/vendor/` 不要删，构建脚本不会清理它。

## 二、增删文件 / 压缩包

1. **改源文件**：在桌面「学习资料」里增删文件或目录。源文件放在别的盘也可以，用 `--source` 指定：
   ```bash
   python tools/study/build_study.py --source "D:\其他资料"
   ```
2. **重新生成清单并同步小文件**：
   ```bash
   python tools/study/build_study.py
   ```
   会做五件事：重新扫描、把 <20MB 的文件复制到 `static/study/files/`、为大 PDF 复制预览副本、生成 `data/study.json`、用 Ghostscript 线性化还没处理的预览 PDF，并清掉已经不在清单里的旧文件和旧预览。重复执行是安全的（已线性化的预览会自动跳过）。
   - 需要 `pypinyin` 把中文转拼音；没装的话脚本会自动执行 `python -m pip install pypinyin`，失败时才需要手动装。
   - 只看清单不复制文件：加 `--no-copy`。
   - 调整大文件阈值：加 `--threshold-mb 50`（默认 20）。
   - 查看每个文件最终的 slug：加 `--list`。
3. **（仅当新增了 Office 文档）生成 PDF 预览**：
   ```bash
   powershell -ExecutionPolicy Bypass -File tools/study/convert_previews.ps1
   ```
   需要本机装了 Microsoft Office；已存在的预览会自动跳过，源文件更新过的会重新转换，结束后会自动调用 `optimize_previews.py` 线性化。
   也可以单独运行 `python tools/study/optimize_previews.py`（`--check` 只检查不修改）。Ghostscript 会优先找 `STUDY_GS` 环境变量、`gswin64c`/`gs`，Windows 上也能直接用 MiKTeX 自带的 `mgs.exe`。
4. **（仅当新增了 >=20MB 的文件）上传大文件**：
   ```bash
   python tools/study/upload_large.py
   ```
   需要先 `gh auth login`（或设置环境变量 `GITHUB_TOKEN`）。已上传的资源会自动跳过，中断后重新执行就是续传；同名文件有改动时加 `--force` 重传；只传某一个加 `--only 资源名`。上传过程中会实时打印百分比、速度和剩余时间。
   脚本是 Python 写的，命令行里直接 `python tools/study/upload_large.py` 即可。**不要用 `bash tools/study/...`**：Windows 上的 `bash` 会调起 WSL，WSL 里没有你登录过的 gh，会报「未检测到 GitHub 登录状态」。
5. 本地看效果：`hugo server`，打开 http://localhost:1313/study/ 。
6. 提交并推送：`git add -A && git commit -m "update study materials" && git push`，GitHub Actions 自动构建发布。

### 也可以手动上传大文件（不想跑脚本时）

打开 Release 页面 https://github.com/Yinniao23/Lynn_blog/releases/tag/study-materials-v1 ，把文件拖进去，
**文件名必须和 `python tools/study/build_study.py --list` 里显示的 `asset` 一致**（即 `分类id-slug.扩展名`，例如 `english-2017-2020-cet4.zip`），
否则页面检测不到，会一直显示「上传中」。传完刷新页面即可。

### 注意

- **改了 slug 等于改了下载地址**：`static/study/files/` 里的文件名、Release 里的资源名都会变。如果那个文件在 Release 上，需要重新 `python tools/study/upload_large.py --force`，并手动删掉 Release 里旧名字的资源。
- 页面通过 GitHub API 检测 Release 资源是否存在，未上传完的大文件显示「上传中」且不可点，不影响其余文件。
- 删除文件后重跑脚本会清理仓库里的旧文件，但 Release 上的大文件需要自己去页面删。
- 仓库 + Pages 有体积上限（建议整个仓库 < 1GB），小文件别越堆越大，必要时把阈值调小让大文件走 Release。
- 新增课程文件夹：默认用拼音当分类 id、目录名当展示名；想指定英文 id / 中文展示名，在 `build_study.py` 的 `CATEGORIES` 里加一行。已有映射：`通识与公共课`、`English`、`线性代数`、`电路与电子学`、`数字电路实验`、`计算机导论`、`计算机系统1实验`、`大学物理实验`、`改革开放与深圳特区实践`。
- 子文件夹随便套，层数不限，不需要改任何配置；分类 id 只由课程文件夹决定，所以深层文件也放在 `static/study/files/<分类id>/` 下。

## 三、设置 slug（下载链接里的英文名）

默认规则：文件名先过 `build_study.py` 里的 `GLOSSARY` 术语表（中文词 → 英文），剩下的中文转拼音，非字母数字转连字符，
最后去掉相邻重复词；同一分类内重名会自动加 4 位哈希后缀。

想精确控制某个文件，**不用改脚本**，编辑 `tools/study/slugs.json`：

```json
{
  "_说明": "键 = 文件相对「学习资料」的路径（用 / 分隔），根目录文件写文件名；值 = 想要的 slug",
  "线性代数/深圳大学《线性代数》期末试卷及参考答案.pdf": "linear-algebra-final-exam-answers",
  "通识与公共课/25秋大心UOOC期末答案final.txt": "25-autumn-mental-health-uooc-final-answers"
}
```

- 值只保留小写字母、数字、连字符（大写、空格、下划线会被自动转成 `-`）。
- 以 `_` 开头的键会被忽略，可以拿来写备注。
- 键写错（没匹配到任何文件）时，脚本会打印 `[提示] slugs.json 里的键没有匹配到任何文件: ...`。
- 同一分类里两个文件写了同一个 slug，后一个会自动加哈希后缀。
- 改完重跑 `python tools/study/build_study.py` 生效，`--list` 可以核对结果。
- 想批量改善自动命名，就在 `build_study.py` 的 `GLOSSARY` 里加词条（长词放前面），例如 `("实验报告", " lab-report "),`。

## 四、当前已知限制

- 大文件只能下载，不能在线预览（GitHub Release 不支持 PDF 内嵌预览）。
- xls/xlsx 暂无预览（需要的话可以在 `convert_previews.ps1` 里加 Excel COM 转换）。
- 页面上「上传中」状态依赖 GitHub API，未登录时匿名请求有每小时 60 次的额度限制；额度用完会误显示为上传中，稍后刷新即可。
