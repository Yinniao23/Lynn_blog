/* ================================================================
   学习资料页面交互
   1. 文件夹开合（默认全部关闭）+ 搜索 + 分类筛选
   2. 预览弹窗（PDF / 图片 / 文本），「新窗口打开」打开预览地址
      微信 / QQ 等内置浏览器、Edge / Chrome、手机端 PDF 用 pdf.js 官方查看器分块加载（见 openPdfPreview）；
      Firefox / Safari 桌面端保留原生 iframe，加载慢时可一键切换到 pdf.js 查看器
   3. 大文件（GitHub Releases）可用性检测：未上传完成的显示「上传中」
   ================================================================ */
(function () {
  "use strict";

  var page = document.querySelector(".study-page");
  if (!page) return;

  var rows = Array.prototype.slice.call(page.querySelectorAll(".study-file"));
  var folders = Array.prototype.slice.call(page.querySelectorAll("[data-folder]"));
  var chips = Array.prototype.slice.call(page.querySelectorAll(".study-chip"));
  var input = document.getElementById("study-search-input");
  var info = document.getElementById("study-result-info");
  var empty = document.getElementById("study-empty");
  var modal = document.getElementById("study-modal");

  var activeCat = "all";
  var searching = false;
  var collapsedInSearch = [];

  /* ------------------------------------------------------------
     1. 文件夹开合 + 搜索 + 分类筛选
     ------------------------------------------------------------ */
  function folderBody(folder) {
    return folder.querySelector(":scope > .study-folder-body");
  }

  function folderHead(folder) {
    return folder.querySelector(":scope > .study-folder-head");
  }

  function isOpen(folder) {
    var body = folderBody(folder);
    return !!body && !body.hidden;
  }

  function applyFilter() {
    var q = input ? input.value.trim().toLowerCase() : "";
    var tokens = q.split(/\s+/).filter(Boolean);
    var visible = 0;

    rows.forEach(function (row) {
      var text = row.getAttribute("data-search") || "";
      var okCat = activeCat === "all" || row.getAttribute("data-cat") === activeCat;
      var okQuery = tokens.every(function (t) {
        return text.indexOf(t) !== -1;
      });
      var show = okCat && okQuery;
      row.hidden = !show;
      if (show) visible++;
    });

    searching = tokens.length > 0;

    // 自内向外：文件夹里只要有可见文件就显示，否则整格隐藏
    folders.forEach(function (folder) {
      var hasVisible = folder.querySelectorAll(".study-file:not([hidden])").length > 0;
      folder.hidden = !hasVisible;

      var body = folderBody(folder);
      var head = folderHead(folder);
      if (!body) return;

      var open;
      if (searching) {
        // 搜索时自动展开包含匹配文件的文件夹；用户手动收起的保持收起
        open = hasVisible && collapsedInSearch.indexOf(folder) === -1;
      } else {
        open = folder.getAttribute("data-open") === "true";
      }
      body.hidden = !open;
      if (head) head.setAttribute("aria-expanded", open ? "true" : "false");
    });

    var filtering = q !== "" || activeCat !== "all";
    if (info) {
      info.hidden = !filtering;
      info.textContent = "找到 " + visible + " 个文件";
    }
    if (empty) empty.hidden = visible !== 0;
  }

  // 点击文件夹那一格（含右侧小三角）开合；默认全部关闭
  folders.forEach(function (folder) {
    var head = folderHead(folder);
    if (!head) return;
    head.addEventListener("click", function () {
      if (searching) {
        var idx = collapsedInSearch.indexOf(folder);
        if (isOpen(folder)) {
          if (idx === -1) collapsedInSearch.push(folder);
        } else if (idx !== -1) {
          collapsedInSearch.splice(idx, 1);
        }
      } else {
        folder.setAttribute("data-open", isOpen(folder) ? "false" : "true");
      }
      applyFilter();
    });
  });

  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      activeCat = chip.getAttribute("data-cat") || "all";
      chips.forEach(function (c) {
        var on = c === chip;
        c.classList.toggle("is-active", on);
        c.setAttribute("aria-selected", on ? "true" : "false");
      });
      applyFilter();
    });
  });

  if (input) {
    var timer = null;
    input.addEventListener("input", function () {
      collapsedInSearch.length = 0;
      clearTimeout(timer);
      timer = setTimeout(applyFilter, 70);
    });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        input.value = "";
        collapsedInSearch.length = 0;
        applyFilter();
        input.blur();
      }
    });
  }

  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target;
    var tag = t && t.tagName ? t.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || (t && t.isContentEditable)) return;
    if (modal && !modal.hidden) return;
    if (input) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  });

  /* ------------------------------------------------------------
     2. 预览弹窗
     ------------------------------------------------------------ */
  if (!modal) return;

  var body = document.getElementById("study-modal-body");
  var elName = document.getElementById("study-modal-name");
  var elSub = document.getElementById("study-modal-sub");
  var elExt = document.getElementById("study-modal-ext");
  var openLink = document.getElementById("study-modal-open");
  var dlLink = document.getElementById("study-modal-download");
  var closeBtn = modal.querySelector(".study-modal-close");
  var panel = modal.querySelector(".study-modal-panel");
  var resizeHandle = document.getElementById("study-modal-resize");
  var maxBtn = document.getElementById("study-modal-max");
  var lastFocus = null;

  /* ------------------------------------------------------------
     预览框尺寸：拖右下角可调整宽高（记忆到 localStorage），双击恢复默认；
     右上角按钮可最大化 / 还原。手机端隐藏这些控件。
     ------------------------------------------------------------ */
  var SIZE_KEY = "studyPreviewSize";

  function clampPanelSize(w, h) {
    var pad = 24;
    var maxW = Math.max(320, window.innerWidth - pad * 2);
    var maxH = Math.max(280, window.innerHeight - pad * 2);
    var minW = Math.min(480, maxW);
    var minH = Math.min(320, maxH);
    return {
      w: Math.round(Math.min(Math.max(w, minW), maxW)),
      h: Math.round(Math.min(Math.max(h, minH), maxH)),
    };
  }

  function applySavedPanelSize() {
    if (!panel) return;
    // 手机端预览框占满屏幕，不套用桌面端保存的尺寸
    if (window.matchMedia("(max-width: 720px)").matches) {
      panel.style.width = "";
      panel.style.height = "";
      return;
    }
    try {
      var raw = localStorage.getItem(SIZE_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (!saved || !saved.w || !saved.h) return;
      var c = clampPanelSize(Number(saved.w), Number(saved.h));
      panel.style.width = c.w + "px";
      panel.style.height = c.h + "px";
    } catch (e) {}
  }

  function resetPanelSize() {
    if (!panel) return;
    panel.style.width = "";
    panel.style.height = "";
    try {
      localStorage.removeItem(SIZE_KEY);
    } catch (e) {}
  }

  if (panel && resizeHandle) {
    var drag = null;

    function onDragMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var c = clampPanelSize(drag.w + (e.clientX - drag.x), drag.h + (e.clientY - drag.y));
      panel.style.width = c.w + "px";
      panel.style.height = c.h + "px";
    }

    function endDrag(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      drag = null;
      panel.classList.remove("is-resizing");
      window.removeEventListener("pointermove", onDragMove);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
      var w = parseFloat(panel.style.width);
      var h = parseFloat(panel.style.height);
      if (w && h) {
        try {
          localStorage.setItem(SIZE_KEY, JSON.stringify({ w: Math.round(w), h: Math.round(h) }));
        } catch (err) {}
      }
    }

    resizeHandle.addEventListener("pointerdown", function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      panel.classList.remove("is-max");
      if (maxBtn) {
        maxBtn.setAttribute("aria-pressed", "false");
        maxBtn.title = "最大化预览框";
      }
      var rect = panel.getBoundingClientRect();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };
      panel.classList.add("is-resizing");
      // 监听挂在 window 上，指针移出预览框（甚至移到 iframe 上）也能继续拖动
      window.addEventListener("pointermove", onDragMove);
      window.addEventListener("pointerup", endDrag);
      window.addEventListener("pointercancel", endDrag);
    });

    resizeHandle.addEventListener("dblclick", function () {
      panel.classList.remove("is-max");
      if (maxBtn) {
        maxBtn.setAttribute("aria-pressed", "false");
        maxBtn.title = "最大化预览框";
      }
      resetPanelSize();
    });
  }

  if (panel && maxBtn) {
    maxBtn.addEventListener("click", function () {
      var on = panel.classList.toggle("is-max");
      maxBtn.setAttribute("aria-pressed", on ? "true" : "false");
      maxBtn.title = on ? "还原预览框大小" : "最大化预览框";
    });
  }

  window.addEventListener("resize", function () {
    if (!panel || modal.hidden || panel.classList.contains("is-max")) return;
    if (!panel.style.width) return;
    var c = clampPanelSize(parseFloat(panel.style.width) || 0, parseFloat(panel.style.height) || 0);
    panel.style.width = c.w + "px";
    panel.style.height = c.h + "px";
  });

  function baseName(name) {
    var parts = String(name || "").split("/");
    return parts[parts.length - 1];
  }

  function makeLoader() {
    var loader = document.createElement("div");
    loader.className = "study-loader";
    loader.innerHTML =
      '<span class="study-spinner"></span><span class="study-loader-text">正在加载预览…</span>';
    return loader;
  }

  function showError(title, desc) {
    body.innerHTML = "";
    var box = document.createElement("div");
    box.className = "study-modal-error";
    var strong = document.createElement("strong");
    strong.textContent = title;
    var p = document.createElement("span");
    p.textContent = desc;
    box.appendChild(strong);
    box.appendChild(p);
    body.appendChild(box);
  }

  function decodeText(buf) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch (e) {
      try {
        return new TextDecoder("gb18030").decode(buf);
      } catch (e2) {
        return new TextDecoder("utf-8").decode(buf);
      }
    }
  }

  /* ------------------------------------------------------------
     PDF 预览：用 pdf.js 官方查看器（4.5.136 legacy）
     与学校平台的做法一致：查看器用 range/流式请求分块加载 PDF，
     先显示第一页、后台继续拉取，大文件也不用等整份下载完；
     内置页码跳转、缩放、搜索、目录。在 Edge / Chrome（含手机端）、
     微信 / QQ 等内置浏览器、安卓手机启用（见 shouldUsePdfJs）。
     ------------------------------------------------------------ */
  var PDFJS_BASE = "/study/vendor/pdfjs/";
  var activeCleanup = null;

  function cleanupPreview() {
    if (typeof activeCleanup === "function") {
      try {
        activeCleanup();
      } catch (e) {}
    }
    activeCleanup = null;
  }

  function shouldUsePdfJs() {
    var ua = navigator.userAgent || "";
    // 1) 微信（含电脑版）、企业微信、QQ / TIM、钉钉、支付宝、微博、百度/UC/夸克等内置或国产浏览器：
    //    要么没有可用的内嵌 PDF 查看器，要么会把 iframe 里的 PDF 当成下载（微信电脑版就是这样），
    //    统一用 pdf.js 查看器。
    if (
      /MicroMessenger|WindowsWechat|MacWechat|wxwork|QQ\/|MQQBrowser|QQBrowser|TIM\/|DingTalk|AlipayClient|Weibo|baiduboxapp|UCBrowser|Quark|HuaweiBrowser|MiuiBrowser|HeyTapBrowser|VivoBrowser/i.test(
        ua
      )
    ) {
      return true;
    }
    // 2) iOS 的 Safari 自带原生 PDF 查看器很快，保留 iframe；iOS 上其它浏览器（Chrome/Firefox/Edge 等）走 pdf.js
    var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua));
    if (isIOS) {
      var isSafari = /Safari\//i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(ua);
      return !isSafari;
    }
    // 3) Android / HarmonyOS 手机：Chrome 等浏览器对 iframe 内嵌 PDF 支持很差（会变成下载或空白），统一 pdf.js
    if (/Android|Mobile|HarmonyOS/i.test(ua)) return true;
    // 4) 桌面 Edge / Chrome（Chromium 内核）：同样用 pdf.js 官方查看器
    if (/Edg\/|Chrome\/|Chromium\//i.test(ua)) return true;
    // 5) 桌面 Firefox / Safari：原生查看器
    return false;
  }

  function openPdfPreview(src, title, loader, finish) {
    var absolute = src;
    if (/^\//.test(src)) absolute = window.location.origin + src;
    var viewerUrl =
      PDFJS_BASE + "web/viewer.html?file=" + encodeURIComponent(absolute) + "#view=FitH";
    var iframe = document.createElement("iframe");
    iframe.className = "study-frame study-pdf-viewer";
    iframe.title = title;
    iframe.setAttribute("allowfullscreen", "");
    iframe.addEventListener("load", function () {
      finish();
      // 隐藏查看器自带的下载 / 打开本地文件按钮，避免和弹窗头部的「下载原文件」混淆
      try {
        var doc = iframe.contentDocument;
        if (doc && !doc.getElementById("study-hide-toolbar-actions")) {
          var style = doc.createElement("style");
          style.id = "study-hide-toolbar-actions";
          style.textContent =
            "#download, #downloadButton, #openFile, #secondaryDownload, #secondaryOpenFile { display: none !important; }";
          doc.head.appendChild(style);
        }
      } catch (e) {}
    });
    iframe.src = viewerUrl;
    body.appendChild(iframe);
    body.appendChild(loader);
    activeCleanup = function () {};
  }

  function openModal(row, trigger) {
    var d = row.dataset;
    var ext = (d.ext || "").toUpperCase();
    var isRelease = d.source === "release";
    var pending = row.classList.contains("is-pending");

    lastFocus = trigger || null;

    applySavedPanelSize();

    elName.textContent = d.name || "";
    elName.title = d.name || "";
    elExt.textContent = ext || "FILE";
    elSub.textContent =
      (d.sizeText || "") + " · " + ext + " 文件" + (isRelease ? " · 大文件（GitHub Releases）" : "");

    // 顶部操作按钮：「新窗口打开」指向预览地址（Office 文档为转换后的 PDF），避免触发下载
    openLink.href = d.previewUrl || d.url || "#";
    openLink.target = "_blank";
    dlLink.href = d.url || "#";
    dlLink.setAttribute("data-source", d.source || "");
    dlLink.setAttribute("data-filename", baseName(d.name || ""));
    if (isRelease) {
      dlLink.removeAttribute("download");
      dlLink.target = "_blank";
      dlLink.rel = "noopener noreferrer";
    } else {
      dlLink.setAttribute("download", baseName(d.name));
      dlLink.removeAttribute("target");
      dlLink.removeAttribute("rel");
    }
    if (pending) {
      dlLink.classList.add("is-disabled");
      dlLink.setAttribute("aria-disabled", "true");
      openLink.classList.add("is-disabled");
      openLink.setAttribute("aria-disabled", "true");
    } else {
      dlLink.classList.remove("is-disabled");
      dlLink.removeAttribute("aria-disabled");
      openLink.classList.remove("is-disabled");
      openLink.removeAttribute("aria-disabled");
    }

    // 内容区
    cleanupPreview();
    body.innerHTML = "";
    var loader = makeLoader();
    var extraTimer = null;
    var slowTimer = setTimeout(function () {
      var t = loader.querySelector(".study-loader-text");
      if (t) t.textContent = "加载较慢，可点击右上角「新窗口打开」";
    }, 12000);
    function finish() {
      clearTimeout(slowTimer);
      if (extraTimer) {
        clearTimeout(extraTimer);
        extraTimer = null;
      }
      if (loader && loader.parentNode) loader.parentNode.removeChild(loader);
    }

    var type = d.preview || "";
    var src = d.previewUrl || "";

    if (type === "pdf") {
      if (shouldUsePdfJs()) {
        openPdfPreview(src, d.name || "PDF 预览", loader, finish);
      } else {
        var iframe = document.createElement("iframe");
        iframe.className = "study-frame";
        iframe.title = d.name || "PDF 预览";
        iframe.setAttribute("allowfullscreen", "");
        iframe.src = src + "#view=FitH";
        iframe.addEventListener("load", finish);
        body.appendChild(iframe);
        body.appendChild(loader);
        // 原生查看器迟迟没加载出来（大文件/慢网）时，给一个切换到分页渲染的按钮
        extraTimer = setTimeout(function () {
          if (!iframe.parentNode || !loader.parentNode) return;
          var t = loader.querySelector(".study-loader-text");
          if (t) t.textContent = "加载较慢，可以尝试分页预览";
          if (loader.querySelector(".study-loader-btn")) return;
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "study-loader-btn";
          btn.textContent = "切换到分页预览";
          btn.addEventListener("click", function () {
            if (!iframe.parentNode) return;
            if (extraTimer) {
              clearTimeout(extraTimer);
              extraTimer = null;
            }
            iframe.parentNode.removeChild(iframe);
            if (btn.parentNode) btn.parentNode.removeChild(btn);
            var label = loader.querySelector(".study-loader-text");
            if (label) label.textContent = "正在加载预览…";
            openPdfPreview(src, d.name || "PDF 预览", loader, finish);
          });
          loader.appendChild(btn);
        }, 8000);
      }
    } else if (type === "image") {
      var img = document.createElement("img");
      img.className = "study-image";
      img.alt = d.name || "";
      img.addEventListener("load", finish);
      img.addEventListener("error", function () {
        showError("图片加载失败", "请尝试点击右上角「新窗口打开」或直接下载。");
      });
      img.src = src;
      body.appendChild(img);
      body.appendChild(loader);
    } else if (type === "text") {
      body.appendChild(loader);
      fetch(src)
        .then(function (res) {
          if (!res.ok) throw new Error("http " + res.status);
          return res.arrayBuffer();
        })
        .then(function (buf) {
          var pre = document.createElement("pre");
          pre.className = "study-text";
          pre.textContent = decodeText(buf);
          body.insertBefore(pre, loader);
          finish();
        })
        .catch(function () {
          showError("文本加载失败", "请尝试点击右上角「新窗口打开」或直接下载。");
        });
    } else {
      showError("暂不支持在线预览", "该格式无法在浏览器中直接预览，请点击右上角「下载」。");
    }

    modal.hidden = false;
    document.documentElement.classList.add("study-modal-open");
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    if (modal.hidden) return;
    modal.hidden = true;
    document.documentElement.classList.remove("study-modal-open");
    cleanupPreview();
    body.innerHTML = "";
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
    lastFocus = null;
  }

  rows.forEach(function (row) {
    var btn = row.querySelector(".study-preview-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      openModal(row, btn);
    });
  });

  modal.querySelectorAll("[data-close]").forEach(function (el) {
    el.addEventListener("click", closeModal);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !modal.hidden) closeModal();
  });

  /* ------------------------------------------------------------
     2b. 手机端下载时保留原文件名
     普通手机浏览器 / iOS Safari 支持 Blob 下载：先取回文件再生成 Blob 链接，用原文件名保存。
     微信 / QQ 等内置浏览器不支持 blob: 下载（会提示「链接无效」），改为通过
     /study/__dl/<slug 路径> 走 Service Worker 代理，由响应头 Content-Disposition
     指定原文件名；链接本身仍是纯英文/拼音。大文件（GitHub Releases）不走这里。
     ------------------------------------------------------------ */
  function isMobileDownload() {
    var ua = navigator.userAgent || "";
    if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua)) return true;
    if (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua)) return true;
    return false;
  }

  function isInAppDownload() {
    var ua = navigator.userAgent || "";
    return isMobileDownload() && /MicroMessenger|QQ\/|MQQBrowser|DingTalk|Weibo/i.test(ua);
  }

  var swSupported = isMobileDownload() && "serviceWorker" in navigator;
  if (swSupported) {
    navigator.serviceWorker.register("/study/sw.js", { scope: "/study/" }).catch(function () {});
  }

  function saveBlobWithName(url, name) {
    if (!window.fetch || !window.URL || !URL.createObjectURL) {
      window.location.href = url;
      return;
    }
    fetch(url, { credentials: "same-origin" })
      .then(function (res) {
        if (!res.ok) throw new Error("http " + res.status);
        return res.blob();
      })
      .then(function (blob) {
        var objectUrl = URL.createObjectURL(blob);
        var link = document.createElement("a");
        link.href = objectUrl;
        link.download = name;
        link.rel = "noopener";
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        setTimeout(function () {
          if (link.parentNode) link.parentNode.removeChild(link);
          URL.revokeObjectURL(objectUrl);
        }, 60000);
      })
      .catch(function () {
        // 取回失败时退回原始链接，至少还能下载（只是文件名可能是 slug）
        window.location.href = url;
      });
  }

  function proxyDownloadUrl(url) {
    if (url.indexOf("/study/files/") !== 0) return "";
    var rel = url.slice("/study/files/".length);
    if (!rel || rel.indexOf("..") !== -1) return "";
    var parts = rel.split("/").map(function (seg) {
      return encodeURIComponent(seg);
    });
    return "/study/__dl/" + parts.join("/");
  }

  function downloadInApp(url) {
    var proxy = proxyDownloadUrl(url);
    if (!swSupported || !proxy) {
      window.location.href = url;
      return;
    }
    var navigated = false;
    function go() {
      if (navigated) return;
      navigated = true;
      window.location.href = proxy;
    }
    if (navigator.serviceWorker.controller) {
      go();
      return;
    }
    navigator.serviceWorker.addEventListener("controllerchange", go, { once: true });
    navigator.serviceWorker.ready.then(function () {
      if (navigator.serviceWorker.controller) go();
    });
    // 等不到 Service Worker 控制就退回原始链接，保证能下载
    setTimeout(function () {
      if (!navigated) {
        navigated = true;
        window.location.href = url;
      }
    }, 1800);
  }

  if (isMobileDownload()) {
    document.addEventListener("click", function (e) {
      var target = e.target && e.target.closest ? e.target.closest("a.study-download, #study-modal-download") : null;
      if (!target || target.classList.contains("is-disabled")) return;
      var source = target.getAttribute("data-source") || "";
      var name = target.getAttribute("data-filename") || target.getAttribute("download") || "";
      var url = target.getAttribute("href") || "";
      if (source !== "repo" || !name || !url || url === "#") return;
      e.preventDefault();
      if (isInAppDownload()) {
        downloadInApp(url);
      } else {
        saveBlobWithName(url, name);
      }
    });
  }

  /* ------------------------------------------------------------
     3. 大文件（GitHub Releases）可用性检测
     与 tools/study/build_study.py 中的 RELEASE_REPO / RELEASE_TAG 保持一致
     ------------------------------------------------------------ */
  var RELEASE_API =
    "https://api.github.com/repos/Yinniao23/Lynn_blog/releases/tags/study-materials-v1";
  var releaseRows = rows.filter(function (row) {
    return row.getAttribute("data-source") === "release" && row.getAttribute("data-asset");
  });

  if (!releaseRows.length) return;

  function markPending(row) {
    if (row.classList.contains("is-pending")) return;
    row.classList.add("is-pending");
    var btn = row.querySelector(".study-download");
    if (btn) {
      btn._origHtml = btn.innerHTML;
      btn.removeAttribute("href");
      btn.removeAttribute("target");
      btn.removeAttribute("rel");
      btn.classList.add("is-disabled");
      btn.setAttribute("aria-disabled", "true");
      btn.title = "大文件正在上传到 GitHub Releases，上传完成后自动可用";
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg><span>上传中</span>';
    }
    var meta = row.querySelector(".study-file-meta");
    if (meta && !meta.querySelector(".study-tag-pending")) {
      var tag = document.createElement("span");
      tag.className = "study-tag study-tag-pending";
      tag.textContent = "上传中";
      meta.appendChild(tag);
    }
  }

  function markReady(row) {
    if (!row.classList.contains("is-pending")) return;
    row.classList.remove("is-pending");
    var btn = row.querySelector(".study-download");
    if (btn) {
      if (btn._origHtml) btn.innerHTML = btn._origHtml;
      btn.href = row.getAttribute("data-url");
      btn.target = "_blank";
      btn.rel = "noopener noreferrer";
      btn.classList.remove("is-disabled");
      btn.removeAttribute("aria-disabled");
      btn.title = "下载 " + baseName(row.getAttribute("data-name"));
    }
    var tag = row.querySelector(".study-tag-pending");
    if (tag && tag.parentNode) tag.parentNode.removeChild(tag);
  }

  var polls = 0;
  var pollTimer = null;

  function checkRelease() {
    polls++;
    fetch(RELEASE_API, { headers: { Accept: "application/vnd.github+json" } })
      .then(function (res) {
        // Release 还没创建（404）等价于「一个大文件都没上传」
        if (res.status === 404) return { assets: [] };
        if (!res.ok) throw new Error("http " + res.status);
        return res.json();
      })
      .then(function (rel) {
        var names = {};
        (rel.assets || []).forEach(function (a) {
          names[a.name] = true;
        });
        var remaining = 0;
        releaseRows.forEach(function (row) {
          if (names[row.getAttribute("data-asset")]) {
            markReady(row);
          } else {
            markPending(row);
            remaining++;
          }
        });
        if (remaining === 0 && pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      })
      .catch(function () {
        // 接口失败 / 触发限流时保持现状，不影响正常下载
        if (polls > 3 && pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      });
  }

  checkRelease();
  pollTimer = setInterval(function () {
    if (polls >= 120) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }
    checkRelease();
  }, 90000);
})();
