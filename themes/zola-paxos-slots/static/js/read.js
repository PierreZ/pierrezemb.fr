// Read modes, on the pages that have the console (not on the 404). window.pzRead
// (the inline script after the console in base.html) holds this load's roll: the
// faulty replica and the two replicas the quorum read contacts. Its paint(mode)
// writes line 2 and sets <html data-read> (clean, repaired, single-corrupt), the
// CSS does the rest.
// The words the faulty replica holds corrupted (~5%, 1 to 20) are picked once per
// load. A quorum read shows them as written (when it touched the faulty replica,
// line 2 says it read-repaired it, nothing else changes). A single read always
// lands on the faulty replica and serves them scrambled in red (typoglycemia,
// first and last letter kept). Code, dates, headings and diagrams are never picked.
// The whole console block is the toggle. The mode is kept in sessionStorage
// "bp-read" (single or quorum), so a single read stays on across pages until the
// console is clicked back to quorum. Pages without a console ignore it.
// Scrambling is a text change, not motion, so it also happens under
// prefers-reduced-motion (the CSS only drops the color transition there).
(function () {
  var r = window.pzRead, term = document.getElementById("term");
  if (!r || !term) return;
  var root = document.documentElement;
  var RATE = 0.05, MIN = 1, MAX = 20;
  var SKIP = "pre, code, time, h1, h2, h3, h4, h5, h6, .seq, .aux, .loghead, .mermaid, .rsim, .zola-anchor";
  var words = []; // {el, o: original, x: scrambled}
  var mode = r.mode; // set by the inline script from sessionStorage

  function rnd(n) { return Math.floor(Math.random() * n); }
  function scramble(w) {
    var mid = w.slice(1, -1).split(""), orig = mid.join("");
    for (var tries = 0; tries < 12 && mid.join("") === orig; tries++) {
      for (var i = mid.length - 1; i > 0; i--) {
        var j = rnd(i + 1), t = mid[i]; mid[i] = mid[j]; mid[j] = t;
      }
    }
    return w.charAt(0) + mid.join("") + w.charAt(w.length - 1);
  }

  // Pick the corrupted words across every [data-replicated] region and wrap each
  // one in <span class="w">, in place, so diagrams and widgets are not touched.
  function pick() {
    var nodes = [], parts = [], cands = [], hits = {};
    document.querySelectorAll("[data-replicated]").forEach(function (region) {
      var walker = document.createTreeWalker(region, NodeFilter.SHOW_TEXT, null), n;
      while ((n = walker.nextNode())) {
        if (n.nodeValue.trim() && !n.parentNode.closest(SKIP)) nodes.push(n);
      }
    });
    nodes.forEach(function (node, i) {
      parts[i] = node.nodeValue.split(/(\s+)/);
      parts[i].forEach(function (w, j) { if (/^[A-Za-z]{4,}$/.test(w)) cands.push([i, j]); });
    });
    var total = Math.min(cands.length, Math.max(MIN, Math.min(MAX, Math.round(cands.length * RATE))));
    for (var k = 0; k < total; k++) {
      var x = k + rnd(cands.length - k), c = cands[x];
      cands[x] = cands[k]; cands[k] = c;
      (hits[c[0]] = hits[c[0]] || {})[c[1]] = true;
    }
    Object.keys(hits).forEach(function (i) {
      var frag = document.createDocumentFragment();
      parts[i].forEach(function (p, j) {
        var s = hits[i][j] ? scramble(p) : p;
        if (s === p) return frag.appendChild(document.createTextNode(p)); // nothing to scramble (e.g. "feel")
        var el = frag.appendChild(document.createElement("span"));
        el.className = "w";
        el.textContent = p;
        words.push({ el: el, o: p, x: s });
      });
      nodes[i].parentNode.replaceChild(frag, nodes[i]);
    });
  }

  // Words and toggle state for the current mode (line 2 is paint()'s job).
  function show() {
    var corrupt = mode === "single";
    words.forEach(function (w) {
      // screen readers and copy/paste keep the original word
      if (corrupt) w.el.innerHTML = '<span aria-hidden="true">' + w.x + '</span><span class="sr-only">' + w.o + "</span>";
      else w.el.textContent = w.o;
    });
    term.setAttribute("aria-pressed", corrupt ? "true" : "false");
    term.title = corrupt ? "click for a quorum read" : "click for a single read (R=1, no cross-check)";
  }
  function read(next) {
    mode = next;
    r.paint(mode);
    show();
    try { sessionStorage.setItem("bp-read", mode); } catch (e) {}
  }
  function toggle() { read(mode === "quorum" ? "single" : "quorum"); }

  // Wide code blocks need keyboard focus to be scrollable.
  document.querySelectorAll(".prose pre").forEach(function (p) {
    if (p.scrollWidth > p.clientWidth) p.setAttribute("tabindex", "0");
  });

  pick();
  show();
  root.removeAttribute("data-read-pending"); // text was hidden until scrambled
  term.setAttribute("role", "button");
  term.setAttribute("tabindex", "0");
  term.addEventListener("click", function () {
    if (String(getSelection())) return; // selecting text (to copy the sha) is not a toggle
    toggle();
  });
  term.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    toggle();
  });
  // Back/forward cache: a restored page shows the mode it was left in, follow the stored one.
  addEventListener("pageshow", function (e) {
    var s = null;
    try { s = sessionStorage.getItem("bp-read"); } catch (x) {}
    s = s === "single" ? "single" : "quorum";
    if (e.persisted && s !== mode) read(s);
  });
  window.readMode = { get: function () { return mode; }, set: function (m) { if (m === "quorum" || m === "single") read(m); } };
})();
