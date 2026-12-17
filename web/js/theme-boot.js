// Applies the theme (light / dark) before the page paints, so it never flashes the other one.
// A choice saved with the switch wins; otherwise it follows the system setting.
(function () {
  var t = "dark", saved = null;
  try { saved = localStorage.getItem("tri.theme"); } catch (e) { /* default */ }
  if (saved === "light" || saved === "dark") t = saved;
  else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) t = "light";
  document.documentElement.setAttribute("data-theme", t);
  try {
    var l = localStorage.getItem("tri.lang");
    if (l === "en") document.documentElement.lang = "en";
    else if (l === "zh") document.documentElement.lang = "zh-CN";
  } catch (e) { /* default */ }
})();
