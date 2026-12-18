/*!
 * Pramaan website widget.
 *   <script src="https://YOUR-PRAMAAN-DOMAIN/widget.js" data-business="your-slug" async></script>
 * Optional: data-color="#0f6b52"  data-label="Questions? Ask us"  data-position="left"
 *
 * Adds a chat button to any website. The chat itself loads in an iframe from Pramaan only when the
 * visitor opens it, so it can't slow the page down and the site's CSS can't break it (or the other way round).
 */
(function () {
  if (window.__pramaanWidget) return;
  var script = document.currentScript || document.querySelector('script[src*="widget.js"][data-business]');
  if (!script) return;
  var slug = script.getAttribute("data-business");
  if (!slug) return console.warn("Pramaan: add data-business=\"your-slug\" to the widget script tag.");
  window.__pramaanWidget = true;

  var origin = new URL(script.src, location.href).origin;
  var color = script.getAttribute("data-color") || "#0f6b52";
  var label = script.getAttribute("data-label") || "Questions? Ask us";
  var left = script.getAttribute("data-position") === "left";
  var side = left ? "left" : "right";

  var host = document.createElement("div");
  host.setAttribute("data-pramaan", "");
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
  root.innerHTML =
    "<style>" +
    ":host{all:initial}" +
    ".wrap{position:fixed;bottom:20px;" + side + ":20px;z-index:2147483000;font:500 14px/1.3 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".btn{width:58px;height:58px;border-radius:50%;border:0;cursor:pointer;background:" + color + ";color:#fff;display:grid;place-items:center;box-shadow:0 6px 24px -6px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.12);transition:transform .2s}" +
    ".btn:hover{transform:scale(1.05)}.btn:focus-visible{outline:3px solid " + color + ";outline-offset:3px}" +
    ".btn svg{width:26px;height:26px}" +
    ".teaser{position:absolute;bottom:70px;" + side + ":0;white-space:nowrap;background:#fff;color:#1b1c19;padding:10px 14px;border-radius:14px;box-shadow:0 8px 28px -8px rgba(0,0,0,.3);cursor:pointer;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s;pointer-events:none}" +
    ".teaser.show{opacity:1;transform:none;pointer-events:auto}" +
    ".teaser b{color:" + color + "}" +
    ".panel{position:fixed;bottom:90px;" + side + ":20px;width:390px;height:min(640px,calc(100vh - 120px));border-radius:18px;overflow:hidden;background:#f5f4ef;box-shadow:0 20px 60px -12px rgba(0,0,0,.4);opacity:0;transform:translateY(12px) scale(.98);transform-origin:bottom " + side + ";transition:opacity .22s,transform .22s;pointer-events:none}" +
    ".panel.open{opacity:1;transform:none;pointer-events:auto}" +
    ".panel iframe{width:100%;height:100%;border:0;display:block}" +
    "@media (max-width:520px){.panel{inset:0;width:auto;height:auto;border-radius:0}.panel.open~.btn{display:none}}" +
    "@media (prefers-reduced-motion:reduce){.panel,.teaser,.btn{transition:none}}" +
    "</style>" +
    '<div class="wrap">' +
    '<div class="teaser" part="teaser">' + escapeHtml(label) + " <b>→</b></div>" +
    '<div class="panel" role="dialog" aria-label="Chat"></div>' +
    '<button class="btn" type="button" aria-label="Open chat" aria-expanded="false">' + ICON_CHAT() + "</button>" +
    "</div>";

  var btn = root.querySelector(".btn");
  var panel = root.querySelector(".panel");
  var teaser = root.querySelector(".teaser");
  var frame = null;
  var isOpen = false;

  function open() {
    if (!frame) {
      frame = document.createElement("iframe");
      frame.title = "Chat";
      frame.allow = "clipboard-write";
      frame.src = origin + "/embed/" + encodeURIComponent(slug) + "?from=" + encodeURIComponent(location.hostname);
      panel.appendChild(frame);
    }
    isOpen = true;
    panel.classList.add("open");
    teaser.classList.remove("show");
    btn.setAttribute("aria-expanded", "true");
    btn.setAttribute("aria-label", "Close chat");
    btn.innerHTML = ICON_CLOSE();
    try { sessionStorage.setItem("pramaan-seen", "1"); } catch { /* storage blocked: the nudge may repeat, nothing else */ }
    setTimeout(function () {
      if (frame && frame.contentWindow) frame.contentWindow.postMessage({ type: "pramaan:focus" }, origin);
    }, 250);
  }
  function close() {
    isOpen = false;
    panel.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", "Open chat");
    btn.innerHTML = ICON_CHAT();
    btn.focus();
  }

  btn.addEventListener("click", function () {
    if (isOpen) close();
    else open();
  });
  teaser.addEventListener("click", open);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen) close(); });
  window.addEventListener("message", function (e) {
    if (e.origin !== origin || !e.data) return;
    if (e.data.type === "pramaan:close") close();
  });

  // a gentle nudge once per visit
  var seen = false;
  try { seen = sessionStorage.getItem("pramaan-seen") === "1"; } catch { /* storage blocked */ }
  if (!seen) setTimeout(function () { if (!isOpen) teaser.classList.add("show"); }, 4000);

  (document.body || document.documentElement).appendChild(host);

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function ICON_CHAT() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 12.5l2.2 2.2 4.8-4.8"/></svg>';
  }
  function ICON_CLOSE() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  }
})();
