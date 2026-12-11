// Read modes, on every page but the 404 (its console is not a toggle). window.pzRead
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
// console is clicked back to quorum.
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
  // With `progressive` (a toggle), the words flip one after the other down the page,
  // in about 600ms, then `done` is called.
  function setWord(w, corrupt) {
    // screen readers and copy/paste keep the original word
    if (corrupt) w.el.innerHTML = '<span aria-hidden="true">' + w.x + '</span><span class="sr-only">' + w.o + "</span>";
    else w.el.textContent = w.o;
    w.el.classList.toggle("bad", corrupt);
  }
  function show(progressive, done) {
    var corrupt = mode === "single", i = 0;
    term.setAttribute("aria-pressed", corrupt ? "true" : "false");
    term.title = corrupt ? "click for a quorum read" : "click for a single read (R=1, no cross-check)";
    if (!progressive || !words.length) {
      words.forEach(function (w) { setWord(w, corrupt); });
      if (done) done();
      return;
    }
    (function next() {
      setWord(words[i++], corrupt);
      if (i < words.length) setTimeout(next, Math.min(60, 600 / words.length));
      else if (done) done();
    })();
  }
  function read(next, progressive, done) {
    if (!progressive) log.textContent = ""; // not a toggle: no steps to show
    mode = next;
    r.paint(mode);
    show(progressive, done);
    try { sessionStorage.setItem("bp-read", mode); } catch (e) {}
  }
  // The read as it happens, one line per step like the output of a shell, 350ms
  // apart: the replicas contacted, each answer, the repair if one is needed. The
  // steps stay above the final result (line 2, paint()) until the next toggle.
  var log = document.createElement("div");
  log.id = "term-log";
  term.insertBefore(log, document.getElementById("term-res"));
  function stream(next, done) {
    var q = r.quorum, f = r.faulty, steps;
    function n(i) { return "n" + i; }
    if (next === "single") {
      steps = ["→ single read R=1 · contacting " + n(f), "← " + n(f) + " answered"];
    } else {
      steps = ["→ quorum read R=2 · contacting " + n(q[0]) + "," + n(q[1])];
      q.forEach(function (i) { steps.push("← " + n(i) + (i === f ? " checksum mismatch" : " ok")); });
      if (q.indexOf(f) !== -1) steps.push("→ read-repairing " + n(f));
    }
    log.textContent = "";
    document.getElementById("term-res").textContent = "";
    (function step() {
      log.appendChild(document.createElement("div")).textContent = steps.shift();
      setTimeout(steps.length ? step : done, 350);
    })();
  }

  // The toggle is typed like in a shell: a cursor sits after the flag, erases it,
  // types the other one, then "enter" runs the read (line 2 is blank meanwhile),
  // streamed step by step, and the words flip down the page at the end.
  // Instant under prefers-reduced-motion. A toggle during the typing is ignored.
  var typing = false;
  var still = matchMedia("(prefers-reduced-motion: reduce)");
  function toggle() {
    var next = mode === "quorum" ? "single" : "quorum";
    var flag = document.getElementById("term-flag");
    if (typing) return;
    if (still.matches || !flag) return read(next);
    var steps = [], cur = flag.textContent, i;
    for (i = cur.length - 1; i >= 0; i--) steps.push(cur.slice(0, i));
    for (i = 1; i <= next.length; i++) steps.push(next.slice(0, i));
    typing = true;
    term.classList.add("typing");
    (function step() {
      if (steps.length) {
        flag.textContent = steps.shift();
        return setTimeout(step, 55);
      }
      setTimeout(function () { // enter
        term.classList.remove("typing");
        stream(next, function () {
          read(next, true, function () { typing = false; });
        });
      }, 250);
    })();
  }

  pick();
  show();
  root.removeAttribute("data-read-pending"); // text was hidden until scrambled
  term.setAttribute("role", "button");
  // A fixed name: without it the name is the whole console text and changes on every toggle.
  term.setAttribute("aria-label", "Read mode: toggle the faulty single-replica read");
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
