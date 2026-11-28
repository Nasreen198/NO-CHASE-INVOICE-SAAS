/* Applies the remembered colour theme before the page paints (design v7). Light by default. */
try {
  if (localStorage.getItem("nochase-theme") === "dark") {
    document.documentElement.dataset.theme = "dark";
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", "#0b1020");
  }
} catch (e) { /* private window: stay light */ }
