// Applies the visitor's saved choice before the first paint. The site opens in light mode.
try {
  if (localStorage.getItem("theme") === "dark") document.documentElement.classList.add("dark");
} catch {
  // Storage is blocked: stay in light mode
}
