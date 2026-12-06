"use client";

import { useEffect, type RefObject } from "react";

/** Small, input-driven movement. No render loop or React state on scroll. */
export function useStoreMotion(
  sceneRef: RefObject<HTMLElement | null>,
  headerRef: RefObject<HTMLElement | null>,
  route: string,
) {
  useEffect(() => {
    const scene = sceneRef.current;
    const header = headerRef.current;
    if (!scene) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    let dispose: (() => void) | undefined;

    function setup() {
      dispose?.();
      const currentScene = scene!;
      const hero = currentScene.querySelector<HTMLElement>(".hero");
      const canMove = !reduced.matches && finePointer.matches;
      let frame = 0;
      let pointerX = 0;
      let pointerY = 0;
      let observer: IntersectionObserver | undefined;
      let mutations: MutationObserver | undefined;
      const targets = new Set<HTMLElement>();

      const paint = () => {
        frame = 0;
        header?.classList.toggle("is-scrolled", window.scrollY > 16);
        if (!hero || !canMove) return;
        const rect = hero.getBoundingClientRect();
        const scroll = Math.max(0, Math.min(1, -rect.top / rect.height));
        hero.style.setProperty("--pointer-x", pointerX.toFixed(3));
        hero.style.setProperty("--pointer-y", pointerY.toFixed(3));
        hero.style.setProperty("--scroll-progress", scroll.toFixed(3));
      };
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(paint);
      };
      const move = (event: PointerEvent) => {
        if (event.pointerType === "touch" || !hero) return;
        const rect = hero.getBoundingClientRect();
        pointerX = Math.max(
          -1,
          Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2),
        );
        pointerY = Math.max(
          -1,
          Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2),
        );
        schedule();
      };
      const leave = () => {
        pointerX = 0;
        pointerY = 0;
        schedule();
      };

      if (!reduced.matches && "IntersectionObserver" in window) {
        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              entry.target.classList.add("is-revealed");
              observer?.unobserve(entry.target);
              targets.delete(entry.target as HTMLElement);
            }
          },
          { threshold: 0.06, rootMargin: "0px 0px -16px 0px" },
        );
        const register = (element: HTMLElement) => {
          if (targets.has(element) || element.classList.contains("is-revealed"))
            return;
          // Keyboard navigation must never move focus to an invisible control.
          if (element.contains(document.activeElement)) {
            element.classList.add("is-revealed");
            return;
          }
          targets.add(element);
          observer!.observe(element);
        };
        const discover = (element: HTMLElement) => {
          if (element.matches("[data-reveal]")) register(element);
          element
            .querySelectorAll<HTMLElement>("[data-reveal]")
            .forEach(register);
        };
        discover(currentScene);
        currentScene.classList.add("motion-ready");
        mutations = new MutationObserver((records) => {
          for (const record of records) {
            for (const element of record.removedNodes) {
              if (!(element instanceof HTMLElement)) continue;
              for (const target of targets) {
                if (element === target || element.contains(target)) {
                  observer!.unobserve(target);
                  targets.delete(target);
                }
              }
            }
            for (const element of record.addedNodes) {
              if (element instanceof HTMLElement) discover(element);
            }
          }
        });
        mutations.observe(currentScene, { childList: true, subtree: true });
      }

      const revealFocused = (event: FocusEvent) => {
        if (!(event.target instanceof HTMLElement)) return;
        let element = event.target.closest<HTMLElement>("[data-reveal]");
        while (element) {
          element.classList.add("is-revealed");
          observer?.unobserve(element);
          targets.delete(element);
          element =
            element.parentElement?.closest<HTMLElement>("[data-reveal]") ||
            null;
        }
      };
      currentScene.addEventListener("focusin", revealFocused);
      window.addEventListener("scroll", schedule, { passive: true });
      window.addEventListener("resize", schedule, { passive: true });
      if (canMove && hero) {
        hero.addEventListener("pointermove", move, { passive: true });
        hero.addEventListener("pointerleave", leave);
      }
      paint();

      dispose = () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        mutations?.disconnect();
        targets.clear();
        currentScene.classList.remove("motion-ready");
        currentScene.removeEventListener("focusin", revealFocused);
        window.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        hero?.removeEventListener("pointermove", move);
        hero?.removeEventListener("pointerleave", leave);
        hero?.style.removeProperty("--pointer-x");
        hero?.style.removeProperty("--pointer-y");
        hero?.style.removeProperty("--scroll-progress");
      };
    }

    setup();
    reduced.addEventListener("change", setup);
    finePointer.addEventListener("change", setup);
    return () => {
      dispose?.();
      reduced.removeEventListener("change", setup);
      finePointer.removeEventListener("change", setup);
    };
  }, [sceneRef, headerRef, route]);
}
