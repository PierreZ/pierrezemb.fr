// Color scheme: light or dark on <html data-theme>. The inline script in <head>
// applies the stored choice (localStorage "bp-theme") or the OS preference before
// paint. This file owns every later change: the nav toggle and the console's
// `theme` command both call window.setTheme, which also swaps the syntax
// stylesheet and fires "theme:changed" so mermaid re-renders.
(function () {
  var root = document.documentElement;

  function current() { return root.getAttribute("data-theme") === "dark" ? "dark" : "light"; }

  function setTheme(t) {
    if (t !== "light" && t !== "dark") return;
    root.setAttribute("data-theme", t);
    try { localStorage.setItem("bp-theme", t); } catch (e) {}
    var l = document.getElementById("syntax-light");
    var d = document.getElementById("syntax-dark");
    if (l) l.disabled = t === "dark";
    if (d) d.disabled = t !== "dark";
    document.dispatchEvent(new Event("theme:changed"));
  }
  window.setTheme = setTheme;

  document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
    b.addEventListener("click", function () { setTheme(current() === "dark" ? "light" : "dark"); });
  });
})();
