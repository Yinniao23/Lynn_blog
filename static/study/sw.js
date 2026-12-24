/* 学习资料页：为微信 / QQ 等内置浏览器提供「原文件名」下载代理。
 *
 * 这些内置浏览器会忽略 <a download>，并且不支持 blob: 下载（会提示链接无效），
 * 所以这里拦截同源的 /study/__dl/<slug 路径> 请求：取回 /study/files/ 下的文件，
 * 在响应头里用 Content-Disposition 指定原文件名（从 download-names.json 查表），
 * 页面链接本身仍然是纯英文/拼音，不含中文编码。
 */
"use strict";

var SCOPE = new URL(self.registration.scope);
var PREFIX = SCOPE.pathname + "__dl/";
var namesPromise = null;

function loadNames() {
  if (!namesPromise) {
    namesPromise = fetch(new URL("download-names.json", SCOPE.href), { cache: "no-cache" })
      .then(function (res) {
        return res.ok ? res.json() : {};
      })
      .catch(function () {
        return {};
      });
  }
  return namesPromise;
}

function asciiFallback(name) {
  var ext = "";
  var dot = name.lastIndexOf(".");
  if (dot > -1 && name.length - dot <= 12) ext = name.slice(dot);
  return "download" + ext;
}

function handleDownload(rel) {
  return loadNames().then(function (names) {
    var name = names[rel] || rel.split("/").pop() || "download";
    var upstreamUrl = new URL("files/" + rel, SCOPE.href);
    return fetch(upstreamUrl, { credentials: "same-origin" }).then(function (upstream) {
      if (!upstream.ok) {
        return new Response("文件不存在", { status: upstream.status });
      }
      var headers = new Headers();
      headers.set("Content-Type", upstream.headers.get("Content-Type") || "application/octet-stream");
      var len = upstream.headers.get("Content-Length");
      var enc = upstream.headers.get("Content-Encoding");
      if (len && !enc) headers.set("Content-Length", len);
      headers.set(
        "Content-Disposition",
        'attachment; filename="' + asciiFallback(name) + '"; filename*=UTF-8\'\'' + encodeURIComponent(name)
      );
      headers.set("Cache-Control", "no-store");
      return new Response(upstream.body, { status: 200, statusText: "OK", headers: headers });
    });
  });
}

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== SCOPE.origin) return;
  if (!url.pathname.startsWith(PREFIX)) return;
  var rel = "";
  try {
    rel = decodeURIComponent(url.pathname.slice(PREFIX.length));
  } catch (e) {
    return;
  }
  if (!rel || rel.indexOf("..") !== -1 || rel.charAt(0) === "/") return;
  event.respondWith(handleDownload(rel));
});
