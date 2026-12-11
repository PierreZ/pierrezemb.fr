// Mermaid diagrams, lazy and theme-aware. The library is vendored (no CDN) and
// only fetched when a .mermaid block approaches the viewport.
// "theme:changed" (theme.js) redraws them in the new colors.
(function () {
  var self = document.getElementById("mermaid-init");
  if (!self || !document.querySelector(".mermaid")) return;
  var libURL = self.dataset.src;
  var loading = false;
  var counter = 0;
  var busy = false;
  var again = false;

  // Colors come from the page's CSS custom properties, so diagrams follow the
  // light and dark schemes with mermaid's "base" theme.
  function themeVars() {
    var cs = getComputedStyle(document.documentElement);
    function v(name) { return cs.getPropertyValue(name).trim(); }
    var bg = v("--bg"), tint = v("--tint"), fg = v("--fg"), muted = v("--muted"), faint = v("--faint");
    return {
      background: bg,
      primaryColor: bg,
      primaryTextColor: fg,
      primaryBorderColor: muted,
      secondaryColor: tint,
      tertiaryColor: tint,
      lineColor: muted,
      textColor: fg,
      mainBkg: bg,
      nodeBorder: muted,
      clusterBkg: tint,
      clusterBorder: faint,
      defaultLinkColor: muted,
      titleColor: fg,
      edgeLabelBackground: bg,
      actorBkg: bg,
      actorBorder: muted,
      actorTextColor: fg,
      actorLineColor: faint,
      signalColor: muted,
      signalTextColor: fg,
      labelBoxBkgColor: tint,
      labelBoxBorderColor: faint,
      labelTextColor: fg,
      loopTextColor: muted,
      noteBkgColor: tint,
      noteTextColor: fg,
      noteBorderColor: faint,
      activationBkgColor: tint,
      activationBorderColor: faint,
      sequenceNumberColor: bg,
      fontSize: "14px", // just under the 16px prose, same in every diagram
    };
  }

  // Keep the readable source when a diagram fails to parse or render.
  function fallback(n) {
    var pre = document.createElement("pre");
    pre.textContent = n.dataset.src;
    n.innerHTML = "";
    n.appendChild(pre);
    n.style.visibility = "";
  }

  // Render one node into its own SVG. The previous SVG stays in place until the
  // new one is ready, so a theme flip does not flash raw source.
  function renderNode(n) {
    // After a restore the node holds fresh raw source: stash it the first time.
    if (!n.dataset.src) n.dataset.src = n.textContent.trim();
    if (!n.querySelector("svg")) n.style.visibility = "hidden"; // hide raw source while drawing
    var id = "mmd-" + (++counter);
    return Promise.resolve().then(function () {
      return window.mermaid.render(id, n.dataset.src);
    }).then(function (res) {
      n.innerHTML = res.svg;
      // Naturally wider than 900px: the CSS lets it use more of a wide screen.
      n.classList.toggle("wide", parseFloat(n.querySelector("svg").getAttribute("width")) > 900);
      n.style.visibility = "";
    }).catch(function () {
      var stray = document.getElementById("d" + id);
      if (stray && stray.parentNode) stray.parentNode.removeChild(stray);
      fallback(n);
    });
  }

  function render() {
    if (!window.mermaid) return;
    if (busy) { again = true; return; }
    var nodes = [].slice.call(document.querySelectorAll(".mermaid"));
    if (!nodes.length) return;
    busy = true;
    // The config reads the live CSS palette, so re-apply on every render (theme flip).
    window.mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      themeVariables: themeVars(),
      securityLevel: "strict",
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--sans").trim() || "sans-serif",
      fontSize: 14, // sequence diagrams copy this into their actor, message and note sizes
      // Intrinsic size (not stretched to the column); CSS scales it down when wider.
      flowchart: { useMaxWidth: false },
      sequence: { useMaxWidth: false },
    });
    // Sequential: mermaid.render shares global state and is not re-entrant.
    nodes.reduce(function (p, n) {
      return p.then(function () { return renderNode(n); });
    }, Promise.resolve()).then(function () {
      busy = false;
      if (window.pzScrollers) window.pzScrollers(); // a wide diagram scrolls on narrow screens
      if (again) { again = false; render(); }
    });
  }

  function ensureLib() {
    if (window.mermaid) { render(); return; }
    if (loading) return;
    loading = true;
    var s = document.createElement("script");
    s.src = libURL;
    s.onload = render;
    s.onerror = function () { loading = false; };
    document.head.appendChild(s);
  }

  // Fetch the 3.3 MB library only once a diagram is near the viewport.
  var observer = null;
  function watch() {
    var nodes = [].slice.call(document.querySelectorAll(".mermaid"));
    if (window.mermaid || !("IntersectionObserver" in window)) { ensureLib(); return; }
    if (observer) observer.disconnect();
    observer = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          observer.disconnect();
          observer = null;
          ensureLib();
          return;
        }
      }
    }, { rootMargin: "600px 0px" });
    nodes.forEach(function (n) { observer.observe(n); });
  }

  watch();
  document.addEventListener("theme:changed", function () { setTimeout(render, 0); });
})();
