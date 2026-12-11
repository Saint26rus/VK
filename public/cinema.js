(() => {
  const chapters = [...document.querySelectorAll(".chapter")];
  const scenes = chapters.map((chapter) => ({
    chapter,
    stage: chapter.querySelector(".stage"),
    top: 0,
    height: 0,
    rendered: "",
  }));
  const links = [...document.querySelectorAll(".rail a")];
  const bar = document.querySelector(".bar");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const root = document.documentElement;
  const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
  let frame = 0;
  let previous = 0;
  let active = -1;
  let reset = true;
  let target = window.scrollY;
  let position = target;
  let viewport = 1;
  let scrollRange = 1;

  function layout() {
    target = window.scrollY;
    viewport = root.clientHeight || 1;
    scrollRange = Math.max(1, root.scrollHeight - viewport);
    for (const scene of scenes) {
      const bounds = scene.chapter.getBoundingClientRect();
      scene.top = bounds.top + target;
      scene.height = bounds.height;
    }
    schedule();
  }

  function paint(now) {
    frame = 0;
    const reduce = motion.matches;
    const elapsed = previous ? clamp(now - previous, 1, 50) : 16;
    previous = now;
    if (reset || reduce) {
      position = target;
      reset = false;
    } else {
      position += (target - position) * (1 - Math.exp(-elapsed / 80));
      if (Math.abs(target - position) < 0.3) position = target;
    }
    const moving = !reduce && position !== target;
    let closest = Infinity;
    let selected = 0;
    bar.style.setProperty("--scroll", (reduce ? 0 : clamp(position / scrollRange, 0, 1)).toFixed(4));
    scenes.forEach((scene, index) => {
      const center = scene.top + scene.height / 2;
      const distance = Math.abs(center - (target + viewport * 0.5));
      if (distance < closest) {
        closest = distance;
        selected = index;
      }
      const raw = clamp((position + viewport * 0.5 - center) / (viewport * 0.55), -1, 1);
      const n = reduce ? 0 : raw;
      const fan = reduce ? 1 : 0.26 + 0.74 * (1 - Math.abs(n));
      const lag = (offset) => reduce ? 0 : Math.min(0, n + offset);
      const values = [n, fan, lag(0.42), lag(0.25), lag(0.08)].map(x => x.toFixed(3));
      const key = values.join("|");
      if (scene.rendered !== key) {
        const names = ["--motion", "--fan", "--lag-a", "--lag-b", "--lag-c"];
        names.forEach((name, i) => scene.stage.style.setProperty(name, values[i]));
        scene.rendered = key;
      }
      scene.stage.classList.toggle("in-motion", moving && distance < viewport * 1.15);
    });
    if (active !== selected) {
      links.forEach((link, index) => {
        if (index === selected) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
      active = selected;
    }
    if (moving) schedule();
    else previous = 0;
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  addEventListener("scroll", () => {
    target = window.scrollY;
    schedule();
  }, { passive: true });
  addEventListener("resize", layout, { passive: true });
  motion.addEventListener("change", () => { reset = true; schedule(); });
  addEventListener("pageshow", () => { reset = true; layout(); });
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(layout);
    observer.observe(document.querySelector("main"));
  }
  layout();
})();
