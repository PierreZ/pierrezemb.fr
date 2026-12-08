// Seeded replication simulator: pure model, no DOM.
// Works in the browser (window.ReplicationSim) and in Node (module.exports).
(function (root) {
  "use strict";

  var WRITES = 500; // one write every 20 ms over 10 s
  var BUCKETS = 100; // 100 ms per bucket, 5 writes each
  var PER_BUCKET = WRITES / BUCKETS;

  var STRATEGIES = [
    { key: "quorum", name: "Quorum" },
    { key: "fanout", name: "Write-all, fan-out" },
    { key: "chain", name: "Write-all, chain" },
  ];

  // mulberry32: small deterministic PRNG, same seed gives the same run.
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // params:
  //   seed      integer
  //   f         failures to survive (1 or 2)
  //   netLo/netHi    round trip range in ms; each replica draws one value
  //   sizeLo/sizeHi  write size range in KB; each write draws one value (log scale)
  //   slowPct   share of answers that are slow, in percent (0 to 20)
  //   slowMult  how many times slower a slow answer is (>= 1)
  function simulate(p) {
    var f = p.f;
    var r = rng(p.seed);
    var slowP = p.slowPct / 100;
    var i, k;

    // One base round trip per replica slot. Quorum uses the first 2f,
    // write-all the first f, so the three strategies share the same draws.
    var base = [];
    for (i = 0; i < 4; i++) base.push(p.netLo + (p.netHi - p.netLo) * r());

    var roundTrips = []; // [write][replica] in ms
    var localCommit = []; // ms
    var sizes = []; // KB
    for (k = 0; k < WRITES; k++) {
      var row = [];
      for (i = 0; i < 4; i++) {
        var jitter = 0.3 * r();
        var slow = r() < slowP ? p.slowMult - 1 : 0;
        row.push(base[i] * (1 + jitter + slow));
      }
      roundTrips.push(row);
      localCommit.push(0.3 + 0.4 * r());
      sizes.push(p.sizeLo * Math.pow(p.sizeHi / p.sizeLo, r()));
    }

    // Cumulative KB written, and KB written over the trailing second.
    var cumulative = [];
    var perSecond = [];
    var acc = 0;
    for (i = 0; i < BUCKETS; i++) {
      for (k = i * PER_BUCKET; k < (i + 1) * PER_BUCKET; k++) acc += sizes[k];
      cumulative.push(acc);
      var w = 0;
      var from = Math.max(0, (i + 1) * PER_BUCKET - 10 * PER_BUCKET);
      for (k = from; k < (i + 1) * PER_BUCKET; k++) w += sizes[k];
      perSecond.push(w / Math.min(1, (i + 1) * 0.1));
    }

    var out = STRATEGIES.map(function (s) {
      var followers = s.key === "quorum" ? 2 * f : f;
      var copies = s.key === "quorum" ? 2 * f + 1 : f + 1;
      var sends = s.key === "quorum" ? 2 * f : s.key === "chain" ? 1 : f;
      var lats = [];
      for (k = 0; k < WRITES; k++) {
        var rt = roundTrips[k].slice(0, followers);
        var net;
        if (s.key === "quorum") {
          // the leader counts as one vote, so it needs the f fastest followers
          net = rt.slice().sort(function (a, b) { return a - b; })[f - 1];
        } else if (s.key === "fanout") {
          net = Math.max.apply(null, rt); // waits for the slowest replica
        } else {
          net = rt.reduce(function (a, b) { return a + b; }, 0); // sum of hops
        }
        lats.push(localCommit[k] + net);
      }
      var worst = [];
      for (i = 0; i < BUCKETS; i++) {
        worst.push(Math.max.apply(null, lats.slice(i * PER_BUCKET, (i + 1) * PER_BUCKET)));
      }
      var sorted = lats.slice().sort(function (a, b) { return a - b; });
      return {
        key: s.key,
        name: s.name,
        copies: copies,
        sends: sends,
        latencyMs: worst, // worst write per 100 ms
        storageKb: cumulative.map(function (v) { return v * copies; }),
        bandwidthKbPerS: perSecond.map(function (v) { return v * sends; }),
        medianMs: sorted[Math.floor(WRITES * 0.5)],
        p99Ms: sorted[Math.floor(WRITES * 0.99)],
        totalStoredKb: acc * copies,
      };
    });

    return {
      machines: { quorum: 2 * f + 1, writeAll: f + 1, externalVoters: 2 * f + 1 },
      baseRoundTripsMs: base.slice(0, 2 * f),
      timeS: Array.from({ length: BUCKETS }, function (_, j) { return j / 10; }),
      strategies: out,
    };
  }

  var api = { simulate: simulate, STRATEGIES: STRATEGIES, WRITES: WRITES, BUCKETS: BUCKETS };
  root.ReplicationSim = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
