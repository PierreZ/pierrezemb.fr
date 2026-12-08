// Replication simulator widget: wires ReplicationSim (the pure model) to inputs
// and three inline-SVG line charts. Vanilla JS, no dependencies.
//
// read.js rewrites .prose innerHTML when the read mode changes, which replaces
// our DOM (listeners, SVG) and may scramble its text nodes. So the whole widget
// is built from JS inside an empty mount, mount() is idempotent (wipe + rebuild
// from the module-level state), and we call it again on "readmode:changed".
(function () {
  "use strict";

  var MOUNT_ID = "replication-sim";
  var S = window.ReplicationSim && window.ReplicationSim.STRATEGIES;
  if (!S) return;

  // Short preset names are what goes in the URL hash.
  var NETS = [
    { key: "rack", range: [0.2, 0.5], label: "Same rack, 0.2 to 0.5 ms" },
    { key: "dc", range: [0.5, 2], label: "Same datacenter, 0.5 to 2 ms" },
    { key: "zones", range: [1, 5], label: "Across zones, 1 to 5 ms" },
    { key: "regions", range: [10, 100], label: "Across regions, 10 to 100 ms" },
  ];
  var SIZES = [
    { key: "small", range: [1, 16], label: "Small, 1 to 16 KB" },
    { key: "mixed", range: [4, 1024], label: "Mixed, 4 KB to 1 MB" },
    { key: "large", range: [1024, 8192], label: "Large, 1 to 8 MB" },
  ];
  var FIELDS = ["f", "net", "size", "seed", "slow", "mult"];

  // Kept across remounts so the user's inputs survive a read.js rewrite.
  var state = { f: "2", net: "dc", size: "mixed", seed: "42", slow: "1", mult: "5" };
  var scrollPending = false;

  function find(list, key) {
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }

  // Only a hash that starts with "#sim&" belongs to us, anything else is a heading anchor.
  (function readHash() {
    if (location.hash.indexOf("#sim&") !== 0) return;
    var h = new URLSearchParams(location.hash.slice(5));
    if (h.get("f") === "1" || h.get("f") === "2") state.f = h.get("f");
    if (find(NETS, h.get("net"))) state.net = h.get("net");
    if (find(SIZES, h.get("size"))) state.size = h.get("size");
    ["seed", "slow", "mult"].forEach(function (k) {
      if (h.has(k)) state[k] = h.get(k).slice(0, 12);
    });
    scrollPending = true;
  })();

  function writeHash() {
    var h = FIELDS.map(function (k) { return k + "=" + encodeURIComponent(state[k]); });
    history.replaceState(null, "", "#sim&" + h.join("&"));
  }

  function ms(v) { return v >= 100 ? String(Math.round(v)) : v >= 10 ? v.toFixed(0) : v.toFixed(1); }
  function sz(kb) {
    if (kb >= 1e6) return (kb / 1e6).toFixed(1) + " GB";
    if (kb >= 1000) return (kb / 1000).toFixed(kb >= 1e4 ? 0 : 1) + " MB";
    return Math.round(kb) + " KB";
  }

  var CHARTS = [
    { id: "lat", field: "latencyMs", height: 200, thick: false,
      title: "Write latency, worst per 100 ms",
      aria: "Simulated write latency over ten seconds, one line per replication strategy",
      fmt: function (v) { return ms(v) + " ms"; } },
    { id: "sto", field: "storageKb", height: 180, thick: true,
      title: "Storage used over time",
      aria: "Simulated storage used over ten seconds, one line per replication strategy",
      fmt: sz },
    { id: "bw", field: "bandwidthKbPerS", height: 180, thick: true,
      title: "Sent per second by the busiest node",
      aria: "Simulated bandwidth of the busiest node over ten seconds, one line per replication strategy",
      fmt: function (v) { return sz(v) + "/s"; } },
  ];
  // Fan-out is drawn first and chain over it: they share the storage line, and
  // the thicker amber dashes stay visible underneath.
  var DRAW_ORDER = [1, 2, 0];

  function options(list, selected) {
    return list.map(function (o) {
      return '<option value="' + o.key + '"' + (o.key === selected ? " selected" : "") + ">" + o.label + "</option>";
    }).join("");
  }
  function swatch(key) {
    return '<svg class="rsim-sw" width="26" height="8" aria-hidden="true"><line class="rsim-s-' + key +
      '" x1="1" y1="4" x2="25" y2="4"/></svg>';
  }

  function template() {
    return '<div class="rsim-grid">' +
      '<label class="rsim-field">Failures to survive<select data-k="f">' +
        '<option value="1">1 failure</option><option value="2">2 failures</option></select></label>' +
      '<label class="rsim-field">Network round trip<select data-k="net">' + options(NETS, state.net) + "</select></label>" +
      '<div class="rsim-field rsim-full rsim-machines"><div class="rsim-lab">Machines needed</div>' +
        '<div class="rsim-line-t" data-r="mq"></div><div class="rsim-line-t" data-r="mw"></div>' +
        '<div class="rsim-hint" data-r="mh"></div></div>' +
      '<label class="rsim-field">Write size<select data-k="size">' + options(SIZES, state.size) + "</select></label>" +
      '<label class="rsim-field">Seed<input data-k="seed" type="number" step="1" inputmode="numeric"></label>' +
      '<label class="rsim-field">Slow answers, %<input data-k="slow" type="number" min="0" max="20" step="0.5" inputmode="decimal"></label>' +
      '<label class="rsim-field">Slow answer, times slower<input data-k="mult" type="number" min="1" max="100" step="1" inputmode="numeric"></label>' +
      "</div>" +
      '<div class="rsim-row"><div class="rsim-err" data-r="err" role="alert"></div>' +
        '<button class="rsim-btn" type="button" data-r="reroll">New seed</button></div>' +
      '<div class="rsim-legend">' + S.map(function (s) {
        return '<span class="rsim-leg">' + swatch(s.key) + s.name + "</span>";
      }).join("") + "</div>" +
      CHARTS.map(function (c) {
        return '<div class="rsim-title">' + c.title + "</div>" +
          '<div class="rsim-readout" data-ro="' + c.id + '"></div>' +
          '<div class="rsim-chart" data-chart="' + c.id + '" role="img" aria-label="' + c.aria + '"></div>' +
          '<div class="rsim-stats" data-stats="' + c.id + '"></div>' +
          '<div class="rsim-cap" data-r="cap-' + c.id + '"></div>';
      }).join("") +
      '<div class="rsim-note" data-r="note"></div>';
  }

  // Smallest 1/2/5 x 10^k step that covers max in at most 5 intervals.
  function niceScale(max) {
    if (!(max > 0)) return { step: 1, n: 1 };
    var exp = Math.floor(Math.log(max / 5) / Math.LN10);
    var mults = [1, 2, 5, 10];
    for (var i = 0; i < mults.length; i++) {
      var step = mults[i] * Math.pow(10, exp);
      if (step * 5 >= max * (1 - 1e-9)) return { step: step, n: Math.max(1, Math.ceil(max / step - 1e-9)) };
    }
    return { step: max, n: 1 };
  }

  // Grafana-style legend table, computed on the 100 plotted points of each series.
  function stats(d) {
    var min = Infinity, max = -Infinity, sum = 0, i;
    for (i = 0; i < d.length; i++) { if (d[i] < min) min = d[i]; if (d[i] > max) max = d[i]; sum += d[i]; }
    var mean = sum / d.length, v = 0;
    for (i = 0; i < d.length; i++) v += (d[i] - mean) * (d[i] - mean);
    return [min, mean, Math.sqrt(v / d.length), max]; // population std dev
  }
  function statsHTML(def) {
    var html = '<table class="rsim-table"><thead><tr><th scope="col">Series</th><th scope="col">Min</th>' +
      '<th scope="col">Mean</th><th scope="col">Std dev</th><th scope="col">Max</th></tr></thead><tbody>';
    result.strategies.forEach(function (s, k) {
      html += '<tr><th scope="row"><span class="rsim-ro">' + swatch(S[k].key) + s.name + "</span></th>" +
        stats(s[def.field]).map(function (v) { return "<td>" + def.fmt(v) + "</td>"; }).join("") + "</tr>";
    });
    return html + "</tbody></table>";
  }

  var root = null, observer = null, result = null, hoverIdx = null;
  var charts = [], lastWidth = 0;

  function readoutHTML(c, i) {
    var parts = ['<span class="rsim-t">t = ' + (i / 10).toFixed(1) + " s</span>"];
    result.strategies.forEach(function (s, k) {
      parts.push('<span class="rsim-ro">' + swatch(S[k].key) + s.name + " " + c.def.fmt(s[c.def.field][i]) + "</span>");
    });
    return parts.join("");
  }

  function applyHover(c) {
    var i = hoverIdx === null ? result.strategies[0][c.def.field].length - 1 : hoverIdx;
    c.ro.innerHTML = readoutHTML(c, i);
    if (!c.geo) return;
    c.box.classList.toggle("rsim-on", hoverIdx !== null);
    if (hoverIdx === null) return;
    var x = c.geo.x(i / 10);
    c.guide.setAttribute("x1", x);
    c.guide.setAttribute("x2", x);
    result.strategies.forEach(function (s, k) {
      c.dots[k].setAttribute("cx", x);
      c.dots[k].setAttribute("cy", c.geo.y(s[c.def.field][i]));
    });
  }

  function draw(c) {
    if (!result) return;
    var W = Math.round(c.box.clientWidth);
    if (W < 40) return;
    W = Math.max(W, 260);
    var H = c.def.height;
    var series = result.strategies.map(function (s) { return s[c.def.field]; });
    var max = 0;
    series.forEach(function (d) { d.forEach(function (v) { if (v > max) max = v; }); });
    var sc = niceScale(max), top = sc.n * sc.step;
    var longest = 0, ticks = [], i;
    for (i = 0; i <= sc.n; i++) {
      var label = c.def.fmt(i * sc.step);
      ticks.push({ v: i * sc.step, label: label });
      if (label.length > longest) longest = label.length;
    }
    var m = { t: 8, r: 14, b: 24, l: Math.round(longest * 7 + 14) };
    var pw = W - m.l - m.r, ph = H - m.t - m.b;
    var x = function (t) { return m.l + (t / 10) * pw; };
    var y = function (v) { return m.t + (1 - v / top) * ph; };
    c.geo = { x: x, y: y };

    var out = '<svg class="rsim-svg' + (c.def.thick ? " rsim-thick" : "") + '" width="' + W + '" height="' + H +
      '" viewBox="0 0 ' + W + " " + H + '" aria-hidden="true" focusable="false">';
    ticks.forEach(function (t) {
      var ty = y(t.v).toFixed(1);
      out += '<line class="rsim-grid-l" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + ty + '" y2="' + ty + '"/>' +
        '<text class="rsim-tick" x="' + (m.l - 6) + '" y="' + ty + '" text-anchor="end" dominant-baseline="central">' + t.label + "</text>";
    });
    out += '<line class="rsim-axis" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + (m.t + ph) + '" y2="' + (m.t + ph) + '"/>';
    for (i = 0; i <= 10; i += 2) {
      out += '<line class="rsim-axis" x1="' + x(i).toFixed(1) + '" x2="' + x(i).toFixed(1) + '" y1="' + (m.t + ph) + '" y2="' + (m.t + ph + 4) + '"/>' +
        '<text class="rsim-tick" x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' +
        (i === 10 ? "end" : "middle") + '">' + i + " s</text>";
    }
    DRAW_ORDER.forEach(function (k) {
      var pts = series[k].map(function (v, j) { return x(j / 10).toFixed(1) + "," + y(v).toFixed(1); }).join(" ");
      out += '<polyline class="rsim-line rsim-s-' + S[k].key + '" points="' + pts + '"/>';
    });
    out += '<line class="rsim-guide" x1="0" x2="0" y1="' + m.t + '" y2="' + (m.t + ph) + '"/>';
    S.forEach(function (s) { out += '<circle class="rsim-dot rsim-s-' + s.key + '" r="3.5" cx="0" cy="0"/>'; });
    out += "</svg>";
    c.box.innerHTML = out;
    c.guide = c.box.querySelector(".rsim-guide");
    c.dots = [].slice.call(c.box.querySelectorAll(".rsim-dot"));
    applyHover(c);
  }

  function drawAll() { charts.forEach(draw); }

  function hoverAt(clientX) {
    var c0 = charts[0];
    if (!c0.geo) return;
    var r = c0.box.getBoundingClientRect();
    var t = ((clientX - r.left - c0.geo.x(0)) / (c0.geo.x(10) - c0.geo.x(0))) * 10;
    var i = Math.max(0, Math.min(99, Math.round(t * 10)));
    if (i === hoverIdx) return;
    hoverIdx = i;
    charts.forEach(applyHover);
  }
  function clearHover() {
    if (hoverIdx === null) return;
    hoverIdx = null;
    charts.forEach(applyHover);
  }

  function $(sel) { return root.querySelector(sel); }
  function setText(name, text) { $('[data-r="' + name + '"]').textContent = text; }

  function run() {
    var seed = parseInt(state.seed, 10), pct = parseFloat(state.slow), mult = parseFloat(state.mult);
    var err = function (msg) { setText("err", msg); };
    if (isNaN(seed)) return err("Enter a seed first");
    if (isNaN(pct) || pct < 0 || pct > 20) return err("Enter a share from 0 to 20");
    if (isNaN(mult) || mult < 1 || mult > 100) return err("Enter a multiplier from 1 to 100");
    err("");
    var f = +state.f, net = find(NETS, state.net).range, size = find(SIZES, state.size).range;
    var res = ReplicationSim.simulate({ seed: seed, f: f, netLo: net[0], netHi: net[1],
      sizeLo: size[0], sizeHi: size[1], slowPct: pct, slowMult: mult });
    result = res;

    var m = res.machines;
    setText("mq", "Quorum: " + m.quorum + " machines, reconfiguration included");
    setText("mw", "Write-all: " + m.writeAll + " machines, plus an external service for reconfiguration");
    setText("mh", "The external service is a small quorum of its own, " + m.externalVoters +
      " voters here. It holds a member list, not the data, and one service can serve many groups.");
    setText("cap-lat", "Round trips drawn for this seed: " + res.baseRoundTripsMs.map(ms).join(", ") +
      " ms. Quorum has " + (2 * f) + " followers and waits for the fastest " + f +
      ". Fan-out waits for the slowest of its " + f + ". The chain adds its " + f + (f > 1 ? " hops." : " hop."));
    setText("cap-sto", "After 10 s: " + res.strategies.map(function (s) {
      return s.name + " " + sz(s.totalStoredKb) + " in " + s.copies + " copies"; }).join(", ") +
      ". Fan-out and chain share one line. The external service stores next to nothing.");
    setText("cap-bw", res.strategies.map(function (s) {
      return s.name + " sends each write " + s.sends + (s.sends > 1 ? " times" : " time"); }).join(", ") + "." +
      (f === 1 ? " With 2 machines, fan-out and chain share one line." : ""));
    setText("note", "Simulated model, not a benchmark. Seed " + seed +
      ": 500 writes over 10 s, no failures, sizes drawn from the range. Latency ignores write size in this version. Median / p99 in ms: " +
      res.strategies.map(function (s) { return s.name + " " + ms(s.medianMs) + " / " + ms(s.p99Ms); }).join(", ") + "." +
      (f === 1 ? " With 2 machines, fan-out and chain are the same thing: one hop to one replica." : ""));
    CHARTS.forEach(function (def) { $('[data-stats="' + def.id + '"]').innerHTML = statsHTML(def); });
    drawAll();
  }

  function mount() {
    root = document.getElementById(MOUNT_ID);
    if (observer) { observer.disconnect(); observer = null; }
    if (!root) return;
    root.innerHTML = template();
    hoverIdx = null;
    result = null;
    lastWidth = 0;

    FIELDS.forEach(function (k) {
      var el = $('[data-k="' + k + '"]');
      el.value = state[k];
      el.addEventListener(el.tagName === "SELECT" ? "change" : "input", function () {
        state[k] = el.value;
        run();
        writeHash();
      });
    });
    $('[data-r="reroll"]').addEventListener("click", function () {
      state.seed = String(Math.floor(Math.random() * 100000));
      $('[data-k="seed"]').value = state.seed;
      run();
      writeHash();
    });

    charts = CHARTS.map(function (def) {
      var c = { def: def, box: $('[data-chart="' + def.id + '"]'), ro: $('[data-ro="' + def.id + '"]'), geo: null };
      c.box.addEventListener("pointermove", function (e) { hoverAt(e.clientX); });
      c.box.addEventListener("pointerdown", function (e) { hoverAt(e.clientX); });
      c.box.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") clearHover(); });
      return c;
    });

    run();

    if ("ResizeObserver" in window) {
      observer = new ResizeObserver(function () {
        var w = Math.round(root.clientWidth);
        if (w !== lastWidth) { lastWidth = w; drawAll(); }
      });
      observer.observe(root);
    }
    if (scrollPending) {
      scrollPending = false;
      root.scrollIntoView({ block: "start" });
      // Fonts and images above can still shift the layout: look once more after load.
      window.addEventListener("load", function () { root.scrollIntoView({ block: "start" }); }, { once: true });
    }
  }

  // Run after read.js has taken its snapshot of .prose, so the snapshot holds the empty mount.
  if (document.readyState === "complete") mount();
  else document.addEventListener("DOMContentLoaded", mount);
  window.addEventListener("resize", function () { if (!observer) drawAll(); });
  document.addEventListener("readmode:changed", function () { setTimeout(mount, 0); });
})();
