/* Applies the remembered colour theme before the page paints (design v7). Light by default. */
try {
  if (localStorage.getItem("nochase-theme") === "dark") {
    document.documentElement.dataset.theme = "dark";
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", "#0b0b0c");
  }
} catch (e) { /* private window: stay light */ }
