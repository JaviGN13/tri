// Applies the saved theme (light / dark) before the page paints, so it never flashes the other one.
(function () {
  var t = "dark";
  try { t = localStorage.getItem("tri.theme") === "light" ? "light" : "dark"; } catch (e) { /* default */ }
  document.documentElement.setAttribute("data-theme", t);
  try { if (localStorage.getItem("tri.lang") === "en") document.documentElement.lang = "en"; } catch (e) { /* default */ }
})();
