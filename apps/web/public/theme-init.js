/* Applies the remembered colour theme before the page paints. Dark midnight by default (D77); "light" if chosen. */
try {
  var light = localStorage.getItem("nochase-theme") === "light";
  document.documentElement.dataset.theme = light ? "light" : "dark";
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", light ? "#f6f5f0" : "#121a2c");
} catch (e) { /* private window: stay dark */ }
