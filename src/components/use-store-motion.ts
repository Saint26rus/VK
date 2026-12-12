"use client";

import { useEffect, type RefObject } from "react";
import {
  getMotionPaused,
  MOTION_PREFERENCE_EVENT,
} from "@/lib/motion-preference";

/** Native scrolling, scoped timelines and input-driven depth. Never moves a focused control. */
export function useStoreMotion(
  sceneRef: RefObject<HTMLElement | null>,
  headerRef: RefObject<HTMLElement | null>,
  route: string,
) {
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const header = headerRef.current;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    let generation = 0;
    let dispose: (() => void) | undefined;
    let active = true;
    const headerState = () =>
      header?.classList.toggle("is-scrolled", scrollY > 16);
    window.addEventListener("scroll", headerState, { passive: true });
    headerState();

    function setup() {
      dispose?.();
      const revision = ++generation;
      scene!.classList.remove("motion-ready");
      const chapters = [
        ...scene!.querySelectorAll<HTMLElement>("[data-cinema-chapter]"),
      ];
      const hero = scene!.querySelector<HTMLElement>(".hero");
      const reset = () => {
        for (const chapter of chapters) {
          chapter.style.setProperty("--chapter-progress", "0");
          chapter.style.setProperty("--pointer-x", "0");
          chapter.style.setProperty("--pointer-y", "0");
        }
        hero?.style.setProperty("--pointer-x", "0");
        hero?.style.setProperty("--pointer-y", "0");
      };
      reset();
      const reveal = () =>
        scene!
          .querySelectorAll<HTMLElement>("[data-reveal]")
          .forEach((el) => el.classList.add("is-revealed"));
      if (reduced.matches || getMotionPaused()) {
        reveal();
        dispose = reset;
        return;
      }
      scene!.classList.add("motion-ready");
      let context: { revert(): void } | undefined;
      let observer: MutationObserver | undefined;
      let frame = 0;
      let target: HTMLElement | null = null;
      let px = 0;
      let py = 0;
      const paint = () => {
        frame = 0;
        if (!target) return;
        target.style.setProperty("--pointer-x", px.toFixed(3));
        target.style.setProperty("--pointer-y", py.toFixed(3));
      };
      const pointer = (event: PointerEvent) => {
        if (!fine.matches || event.pointerType === "touch") return;
        const next = (event.target as Element).closest<HTMLElement>(
          "[data-cinema-chapter], .catalog-card, .legal-document-card, .cinema-app-card, .hero",
        );
        if (target && target !== next) {
          target.style.setProperty("--pointer-x", "0");
          target.style.setProperty("--pointer-y", "0");
        }
        target = next;
        if (!target) return;
        const rect = target.getBoundingClientRect();
        px = Math.max(
          -1,
          Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1),
        );
        py = Math.max(
          -1,
          Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1),
        );
        if (!frame) frame = requestAnimationFrame(paint);
      };
      const leave = () => {
        if (target) {
          target.style.setProperty("--pointer-x", "0");
          target.style.setProperty("--pointer-y", "0");
        }
        target = null;
      };
      scene!.addEventListener("pointermove", pointer, { passive: true });
      scene!.addEventListener("pointerleave", leave);
      void Promise.all([import("gsap"), import("gsap/ScrollTrigger")])
        .then(([module, plugin]) => {
          if (!active || revision !== generation) return;
          const gsap = module.gsap;
          const ScrollTrigger = plugin.ScrollTrigger;
          gsap.registerPlugin(ScrollTrigger);
          const registered = new WeakSet<Element>();
          const ownedTriggers = new Map<Element, { kill(): void }>();
          context = gsap.context(() => {
            for (const chapter of chapters) {
              ScrollTrigger.create({
                trigger: chapter,
                start: "top bottom",
                end: "bottom top",
                onUpdate: (self) =>
                  chapter.style.setProperty(
                    "--chapter-progress",
                    self.progress.toFixed(4),
                  ),
              });
              const ambience = chapter.querySelector(".cinema-chapter-halo");
              if (ambience)
                gsap.fromTo(
                  ambience,
                  { scale: 0.8, opacity: 0.35 },
                  {
                    scale: 1.15,
                    opacity: 0.8,
                    ease: "none",
                    scrollTrigger: {
                      trigger: chapter,
                      start: "top bottom",
                      end: "bottom top",
                      scrub: 0.8,
                    },
                  },
                );
            }
          }, scene!);
          const register = () => {
            const elements = scene!.querySelectorAll<HTMLElement>(
              "[data-reveal], .catalog-card, .help-step, .faq-item, .account-panel, .account-order, .installer-workspace, .installer-info, .legal-document-card, .legal-article > section, .order-line",
            );
            context &&
              (context as { add?(fn: () => void): void }).add?.(() => {
                elements.forEach((element, index) => {
                  if (registered.has(element)) return;
                  registered.add(element);
                  const entrance = ScrollTrigger.create({
                    trigger: element,
                    start: "top 96%",
                    once: true,
                    onEnter: () => {
                      element.classList.add("is-revealed");
                      if (
                        element.contains(document.activeElement) ||
                        element.matches("[data-cinema-chapter]")
                      )
                        return;
                      gsap.fromTo(
                        element,
                        { y: 26 },
                        {
                          y: 0,
                          duration: 0.75,
                          delay: Math.min((index % 4) * 0.04, 0.12),
                          ease: "power3.out",
                          clearProps: "transform",
                          overwrite: "auto",
                        },
                      );
                    },
                  });
                  ownedTriggers.set(element, entrance);
                });
              });
            for (const [element, trigger] of ownedTriggers) {
              if (!element.isConnected) {
                trigger.kill();
                gsap.killTweensOf(element);
                ownedTriggers.delete(element);
              }
            }
            ScrollTrigger.refresh();
          };
          register();
          observer = new MutationObserver((records) => {
            if (
              records.some(
                (record) =>
                  record.addedNodes.length > 0 ||
                  record.removedNodes.length > 0,
              )
            )
              register();
          });
          observer.observe(scene!, { childList: true, subtree: true });
        })
        .catch(() => {
          reveal();
          scene!.classList.remove("motion-ready");
        });
      dispose = () => {
        observer?.disconnect();
        context?.revert();
        cancelAnimationFrame(frame);
        scene!.removeEventListener("pointermove", pointer);
        scene!.removeEventListener("pointerleave", leave);
        leave();
        reset();
        reveal();
        scene!.classList.remove("motion-ready");
      };
    }
    setup();
    reduced.addEventListener("change", setup);
    fine.addEventListener("change", setup);
    window.addEventListener(MOTION_PREFERENCE_EVENT, setup);
    window.addEventListener("storage", setup);
    return () => {
      active = false;
      generation++;
      dispose?.();
      window.removeEventListener("scroll", headerState);
      reduced.removeEventListener("change", setup);
      fine.removeEventListener("change", setup);
      window.removeEventListener(MOTION_PREFERENCE_EVENT, setup);
      window.removeEventListener("storage", setup);
    };
  }, [sceneRef, headerRef, route]);
}
