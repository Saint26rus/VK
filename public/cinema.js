(() => {
  const chapters = [...document.querySelectorAll(".chapter")];
  const links = [...document.querySelectorAll(".rail a")];
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let active = -1;
  function paint() {
    frame = 0;
    const midpoint = innerHeight * 0.53;
    let best = Infinity;
    let chosen = 0;
    chapters.forEach((section, index) => {
      const box = section.getBoundingClientRect();
      const distance = Math.abs(box.top + Math.min(box.height, innerHeight) / 2 - midpoint);
      if (distance < best) {
        best = distance;
        chosen = index;
      }
      const progress = Math.max(-1, Math.min(1, -box.top / (innerHeight * 0.9)));
      section.style.setProperty("--x", motion.matches ? "0" : progress.toFixed(3));
    });
    if (active !== chosen) {
      links.forEach((link, index) => index === chosen ? link.setAttribute("aria-current", "location") : link.removeAttribute("aria-current"));
      active = chosen;
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule, { passive: true });
  motion.addEventListener("change", schedule);
  schedule();
})();
