/* ================================================================
   学习资料页面交互
   1. 文件夹开合（默认全部关闭）+ 搜索 + 分类筛选
   2. 预览弹窗（PDF / 图片 / 文本），「新窗口打开」打开预览地址
      微信 / QQ 等内置浏览器 PDF 用 pdf.js 逐页按需渲染（见 openPdfPreview）；
      桌面与常规手机浏览器保留原生 iframe，加载慢时可一键切换到分页渲染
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
     PDF 预览：手机端用 pdf.js 逐页渲染
     手机浏览器自带的 PDF 查看器通常要等整份文件下载/解析完才显示，
     大文件在手机上容易一直转圈或失败。这里在手机/触屏端改用 pdf.js：
     按需分块请求、先渲染第一页，其余页滚动到附近再渲染，离开后释放内存。
     ------------------------------------------------------------ */
  var PDFJS_BASE = "/study/vendor/pdfjs/";
  var pdfjsPromise = null;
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
    //    统一用 pdf.js 逐页渲染。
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
    // 4) 桌面 Chrome / Edge / Firefox / Safari：原生查看器，首屏最快，保留缩放/搜索/文字选择
    return false;
  }

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsPromise) return pdfjsPromise;
    pdfjsPromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = PDFJS_BASE + "pdf.min.js";
      script.onload = function () {
        if (!window.pdfjsLib) {
          reject(new Error("pdfjs unavailable"));
          return;
        }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_BASE + "pdf.worker.min.js";
        resolve(window.pdfjsLib);
      };
      script.onerror = function () {
        pdfjsPromise = null;
        reject(new Error("pdfjs load error"));
      };
      document.head.appendChild(script);
    });
    return pdfjsPromise;
  }

  function openPdfPreview(src, title, loader, finish) {
    var wrap = document.createElement("div");
    wrap.className = "study-pdf";
    wrap.setAttribute("role", "document");
    wrap.setAttribute("aria-label", title);
    body.appendChild(wrap);
    body.appendChild(loader);

    var disposed = false;
    var doc = null;
    var observer = null;
    var loadingTask = null;
    var rendered = new Map();

    function releasePage(el) {
      var entry = rendered.get(el);
      if (!entry) return;
      rendered.delete(el);
      if (entry.task) {
        try {
          entry.task.cancel();
        } catch (e) {}
      }
      if (entry.canvas) {
        entry.canvas.width = 0;
        entry.canvas.height = 0;
        if (entry.canvas.parentNode) entry.canvas.parentNode.removeChild(entry.canvas);
      }
      el.classList.remove("is-ready");
    }

    function renderPage(el) {
      if (disposed || !doc || rendered.has(el) || el.getAttribute("data-busy") === "1") return;
      var num = Number(el.getAttribute("data-page"));
      el.setAttribute("data-busy", "1");
      doc
        .getPage(num)
        .then(function (page) {
          if (disposed) return;
          var width = wrap.clientWidth - 16;
          if (width < 120) width = 120;
          var base = page.getViewport({ scale: 1 });
          var dpr = Math.min(window.devicePixelRatio || 1, 2);
          var viewport = page.getViewport({ scale: (width / base.width) * dpr });
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          var ctx = canvas.getContext("2d", { alpha: false });
          var task = page.render({ canvasContext: ctx, viewport: viewport });
          rendered.set(el, { canvas: canvas, task: task });
          return task.promise.then(function () {
            if (disposed) return;
            var label = el.querySelector(".study-pdf-pageno");
            if (label) label.parentNode.removeChild(label);
            el.appendChild(canvas);
            el.classList.add("is-ready");
            finish();
          });
        })
        .catch(function (err) {
          if (disposed) return;
          if (err && err.name === "RenderingCancelledException") return;
          el.classList.add("is-error");
          var label = el.querySelector(".study-pdf-pageno");
          if (label) label.textContent = "第 " + num + " 页加载失败";
          finish();
        })
        .then(function () {
          el.removeAttribute("data-busy");
        });
    }

    loadPdfJs()
      .then(function (pdfjsLib) {
        if (disposed) return;
        loadingTask = pdfjsLib.getDocument({
          url: src,
          rangeChunkSize: 65536,
          disableAutoFetch: true,
          disableStream: false,
        });
        return loadingTask.promise.then(function (pdfDoc) {
          if (disposed) {
            pdfDoc.destroy();
            return;
          }
          doc = pdfDoc;
          return doc.getPage(1).then(function (firstPage) {
            if (disposed) return;
            var base = firstPage.getViewport({ scale: 1 });
            for (var i = 1; i <= doc.numPages; i++) {
              var el = document.createElement("div");
              el.className = "study-pdf-page";
              el.setAttribute("data-page", String(i));
              el.style.aspectRatio = base.width + " / " + base.height;
              var no = document.createElement("span");
              no.className = "study-pdf-pageno";
              no.textContent = "第 " + i + " 页";
              el.appendChild(no);
              wrap.appendChild(el);
            }
            observer = new IntersectionObserver(
              function (entries) {
                entries.forEach(function (entry) {
                  if (entry.isIntersecting) renderPage(entry.target);
                  else releasePage(entry.target);
                });
              },
              { root: wrap, rootMargin: "800px 0px" }
            );
            Array.prototype.forEach.call(wrap.children, function (el) {
              observer.observe(el);
            });
          });
        });
      })
      .catch(function () {
        if (disposed) return;
        // pdf.js 加载失败时退回浏览器原生 iframe 预览
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        var iframe = document.createElement("iframe");
        iframe.className = "study-frame";
        iframe.title = title;
        iframe.setAttribute("allowfullscreen", "");
        iframe.src = src + "#view=FitH";
        iframe.addEventListener("load", finish);
        body.insertBefore(iframe, loader);
      });

    activeCleanup = function () {
      disposed = true;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      rendered.forEach(function (entry) {
        if (entry.task) {
          try {
            entry.task.cancel();
          } catch (e) {}
        }
      });
      rendered.clear();
      if (loadingTask) {
        try {
          loadingTask.destroy();
        } catch (e) {}
        loadingTask = null;
      }
      doc = null;
    };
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

  // 需要 pdf.js 的环境：页面加载完后空闲时预热，首次点预览不用再等 1.5MB 的脚本和 worker
  if (shouldUsePdfJs()) {
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    var slowNet = conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ""));
    if (!slowNet) {
      var warm = function () {
        setTimeout(function () {
          loadPdfJs()
            .then(function () {
              // 顺手把 worker 也放进浏览器缓存，真正打开预览时不用再等
              if (window.fetch) {
                fetch(PDFJS_BASE + "pdf.worker.min.js", { cache: "force-cache" }).catch(function () {});
              }
            })
            .catch(function () {});
        }, 900);
      };
      if (document.readyState === "complete") warm();
      else window.addEventListener("load", warm, { once: true });
    }
  }

  modal.querySelectorAll("[data-close]").forEach(function (el) {
    el.addEventListener("click", closeModal);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !modal.hidden) closeModal();
  });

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
