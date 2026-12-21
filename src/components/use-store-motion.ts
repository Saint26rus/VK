"use client";

import { useEffect, type RefObject } from "react";
import { frameSeconds } from "@/lib/cinematic-motion";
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
      let refreshFrame = 0;
      let lastPaint: number | null = null;
      let target: HTMLElement | null = null;
      let pointerX = 0;
      let pointerY = 0;
      let displayedX = 0;
      let displayedY = 0;
      const paint = (time: number) => {
        frame = 0;
        if (!target) return;
        const seconds =
          lastPaint === null ? 1 / 60 : frameSeconds(lastPaint, time);
        lastPaint = time;
        const blend = 1 - Math.exp(-10 * seconds);
        displayedX += (pointerX - displayedX) * blend;
        displayedY += (pointerY - displayedY) * blend;
        const settled =
          Math.abs(pointerX - displayedX) + Math.abs(pointerY - displayedY) <
          0.001;
        if (settled) {
          displayedX = pointerX;
          displayedY = pointerY;
          lastPaint = null;
        }
        target.style.setProperty("--pointer-x", displayedX.toFixed(3));
        target.style.setProperty("--pointer-y", displayedY.toFixed(3));
        if (!settled) frame = requestAnimationFrame(paint);
      };
      const pointer = (event: PointerEvent) => {
        if (!fine.matches || event.pointerType === "touch") return;
        const next = (event.target as Element).closest<HTMLElement>(
          "[data-cinema-chapter], .catalog-card, .legal-document-card, .cinema-featured-app, .product-art, .order-line, .hero",
        );
        if (target && target !== next) {
          target.style.setProperty("--pointer-x", "0");
          target.style.setProperty("--pointer-y", "0");
          lastPaint = null;
          displayedX = 0;
          displayedY = 0;
        }
        target = next;
        if (!target) return;
        const rect = target.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointerX = Math.max(
          -1,
          Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1),
        );
        pointerY = Math.max(
          -1,
          Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1),
        );
        if (!frame) frame = requestAnimationFrame(paint);
      };
      const leave = () => {
        pointerX = 0;
        pointerY = 0;
        if (target && !frame) frame = requestAnimationFrame(paint);
      };
      const resetPointer = () => {
        cancelAnimationFrame(frame);
        frame = 0;
        if (target) {
          target.style.setProperty("--pointer-x", "0");
          target.style.setProperty("--pointer-y", "0");
        }
        target = null;
        lastPaint = null;
        pointerX = pointerY = displayedX = displayedY = 0;
      };
      const visibility = () => {
        if (document.hidden) resetPointer();
      };
      scene!.addEventListener("pointermove", pointer, { passive: true });
      scene!.addEventListener("pointerleave", leave);
      window.addEventListener("blur", leave);
      document.addEventListener("visibilitychange", visibility);
      const imageTriggers = new Map<HTMLElement, { kill(): void }>();
      const resetImage = (image: HTMLElement) => {
        image.classList.remove("motion-image");
        image.style.removeProperty("--image-scroll-y");
        image.style.removeProperty("--image-scroll-turn");
      };
      void Promise.all([import("gsap"), import("gsap/ScrollTrigger")])
        .then(([module, plugin]) => {
          if (!active || revision !== generation) return;
          const gsap = module.gsap;
          const ScrollTrigger = plugin.ScrollTrigger;
          gsap.registerPlugin(ScrollTrigger);
          const registered = new WeakSet<Element>();
          const registeredImages = new WeakSet<Element>();
          const ownedTriggers = new Map<Element, { kill(): void }>();
          context = gsap.context(() => {
            for (const chapter of chapters) {
              // Ease the decorative layers together, including Tapli Pay,
              // without changing native scrolling or moving the text.
              gsap.fromTo(
                chapter,
                { "--chapter-progress": 0 },
                {
                  "--chapter-progress": 1,
                  ease: "none",
                  scrollTrigger: {
                    trigger: chapter,
                    start: "top bottom",
                    end: "bottom top",
                    scrub: 0.36,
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
                scene!
                  .querySelectorAll<HTMLElement>(
                    ".app-icon-artwork, .cinema-app-artwork",
                  )
                  .forEach((image, index) => {
                    if (registeredImages.has(image)) return;
                    registeredImages.add(image);
                    image.classList.add("motion-image");
                    const trigger =
                      image.closest(
                        ".catalog-card, .cinema-featured-app, .product-art, .product-heading, .order-line, .app-row",
                      ) ?? image;
                    const travel = image.offsetWidth > 100 ? 22 : 12;
                    const direction = index % 2 ? -1 : 1;
                    const depth = ScrollTrigger.create({
                      trigger,
                      start: "top bottom",
                      end: "bottom top",
                      onUpdate: (self) => {
                        // Only the artwork moves. Titles, prices and hit areas
                        // keep their position during browsing and checkout.
                        image.style.setProperty(
                          "--image-scroll-y",
                          `${((0.5 - self.progress) * travel).toFixed(2)}px`,
                        );
                        image.style.setProperty(
                          "--image-scroll-turn",
                          `${((self.progress - 0.5) * direction * 3).toFixed(2)}deg`,
                        );
                      },
                    });
                    imageTriggers.set(image, depth);
                  });
              });
            for (const [element, trigger] of ownedTriggers) {
              if (!element.isConnected) {
                trigger.kill();
                gsap.killTweensOf(element);
                ownedTriggers.delete(element);
              }
            }
            for (const [image, trigger] of imageTriggers) {
              if (!image.isConnected) {
                trigger.kill();
                resetImage(image);
                imageTriggers.delete(image);
              }
            }
            ScrollTrigger.refresh();
          };
          register();
          observer = new MutationObserver((records) => {
            if (refreshFrame) return;
            // Scene layers are absolutely positioned and never change layout.
            const layoutChanged = records.some(
              ({ target, addedNodes, removedNodes }) =>
                !(
                  target instanceof Element &&
                  target.closest(".cinematic-scene")
                ) &&
                [...addedNodes, ...removedNodes].some(
                  (node) =>
                    node instanceof Element &&
                    !(node instanceof HTMLCanvasElement),
                ),
            );
            if (!layoutChanged) return;
            refreshFrame = requestAnimationFrame(() => {
              refreshFrame = 0;
              register();
            });
          });
          observer.observe(scene!, { childList: true, subtree: true });
        })
        .catch(() => {
          if (!active || revision !== generation) return;
          dispose?.();
        });
      dispose = () => {
        observer?.disconnect();
        cancelAnimationFrame(refreshFrame);
        context?.revert();
        resetPointer();
        for (const [image, trigger] of imageTriggers) {
          trigger.kill();
          resetImage(image);
        }
        imageTriggers.clear();
        scene!.removeEventListener("pointermove", pointer);
        scene!.removeEventListener("pointerleave", leave);
        window.removeEventListener("blur", leave);
        document.removeEventListener("visibilitychange", visibility);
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
