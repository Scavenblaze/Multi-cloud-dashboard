// Runs in <head> before first paint (see client/index.html): applies the saved light/dark choice, or the system
// setting, so a dark-mode visitor never sees a flash of the light theme. "theme" is THEME_KEY in lib/theme.ts.
// It's a separate file rather than an inline script so the Content-Security-Policy can stay at script-src 'self'.
(function () {
  try {
    var p = localStorage.getItem("theme");
    if (p !== "light" && p !== "dark") p = "system";
    var d = p === "dark" || (p === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = d ? "dark" : "light";
  } catch {
    // storage is blocked: the page keeps the light theme it was served with
  }
})();
