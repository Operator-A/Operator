// The dark ink behind the open tab (docs/department-pages.md, slice 15). It used to be placed once, when a tab
// opened or the window resized, so anything that changed a tab's width afterwards left it stale: the page font
// arriving after the fallback had been measured, a count appearing or changing, the bar being laid out again.
// The ink then sat too wide or shifted onto the next tab. Now it follows every tab's size and the bar's, and
// places itself again once the fonts are in.
// Self-contained on purpose (no imports, nothing from outside the function): check:tabs runs this same
// function in Chromium to prove the ink stays on the open tab when widths change.

/** Keeps `ink` exactly over the tab in `nav` whose data-tab is `key`. Returns the cleanup. */
export function followInk(nav: HTMLElement, ink: HTMLElement, key: string): () => void {
  let frame = 0;
  const place = () => {
    const el = nav.querySelector<HTMLElement>(`a[data-tab="${CSS.escape(key)}"]`);
    if (!el) return;
    ink.style.width = `${el.offsetWidth}px`;
    ink.style.transform = `translateX(${el.offsetLeft}px)`;
  };
  // one placement per frame, however many tabs changed size at once
  const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
  place();
  let live = true;
  const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(soon);
  if (watch) { watch.observe(nav); nav.querySelectorAll("a[data-tab]").forEach((a) => watch.observe(a)); }
  window.addEventListener("resize", soon);
  document.fonts?.ready.then(() => { if (live) place(); });
  return () => { live = false; cancelAnimationFrame(frame); watch?.disconnect(); window.removeEventListener("resize", soon); };
}
