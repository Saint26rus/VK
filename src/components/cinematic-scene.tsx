"use client";

import { useEffect, useRef, useState } from "react";
import {
  cinematicAppIcons,
  cinematicPhonePoster,
  cinematicPhotoPosters,
} from "@/lib/cinematic-assets";
import { CinematicLightField } from "./cinematic-light-field";
import { CompactScene } from "./compact-scene";
import "./cinematic-scene.css";

export type CinematicSceneVariant = "phone" | "orbit" | "installer";

/** Decorative only. Navigation and installation remain ordinary DOM controls. */
export default function CinematicScene({
  variant = "phone",
  className = "",
  studio = false,
}: {
  variant?: CinematicSceneVariant;
  className?: string;
  studio?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"poster" | "ready" | "fallback">("poster");
  const [presentation, setPresentation] = useState<
    "webgl" | "layers" | "still" | null
  >(null);

  // Decide before importing Three. Coarse pointers also cover landscape iPhones.
  useEffect(() => {
    const compact = matchMedia("(pointer: coarse), (max-width: 760px)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const select = () =>
      setPresentation(
        !compact.matches
          ? "webgl"
          : reduced.matches || !CSS.supports("width", "1cqmin")
            ? "still"
            : "layers",
      );
    select();
    compact.addEventListener("change", select);
    reduced.addEventListener("change", select);
    return () => {
      compact.removeEventListener("change", select);
      reduced.removeEventListener("change", select);
    };
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let intersecting = false;
    const syncVisibility = () => {
      element.dataset.motionVisible = String(intersecting && !document.hidden);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        intersecting =
          latest.isIntersecting && latest.intersectionRatio >= 0.01;
        syncVisibility();
      },
      { threshold: 0.01 },
    );
    observer.observe(element);
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
      delete element.dataset.motionVisible;
    };
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element || !presentation) return;
    if (presentation === "still") {
      setState("fallback");
      return;
    }
    let disposed = false;
    let started = false;
    let release: (() => void) | undefined;
    setState("poster");
    const start = () => {
      if (started || disposed) return;
      started = true;
      if (presentation === "layers") {
        const images =
          element.querySelectorAll<HTMLImageElement>(".compact-stage img");
        void Promise.all(Array.from(images, (image) => image.decode()))
          .then(() => !disposed && setState("ready"))
          .catch(() => !disposed && setState("fallback"));
        return;
      }
      void import("@/lib/cinematic-three")
        .then(async ({ mountCinematicScene, prepareCinematicArt }) => {
          if (disposed) return;
          const artwork = await prepareCinematicArt();
          if (disposed) return;
          release = mountCinematicScene(element, variant, artwork, {
            ready: () => !disposed && setState("ready"),
            fallback: () => !disposed && setState("fallback"),
          });
        })
        .catch(() => !disposed && setState("fallback"));
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          start();
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(element);
    return () => {
      disposed = true;
      observer.disconnect();
      release?.();
    };
  }, [variant, studio, presentation]);

  return (
    <div
      ref={host}
      className={`cinematic-scene cinematic-scene-${variant} ${className}`}
      data-scene-state={state}
      data-presentation={presentation}
      aria-hidden="true"
    >
      <div className="cinematic-scene-light" />
      {studio && presentation && (
        <CinematicLightField
          variant={variant}
          compact={presentation !== "webgl"}
        />
      )}
      {presentation === "layers" && <CompactScene variant={variant} />}
      <div className="cinematic-scene-poster">
        {studio ? (
          <div className="cinematic-poster-phone-wrap cinematic-poster-photo-wrap">
            <img
              className="cinematic-poster-photo"
              src={cinematicPhotoPosters[variant]}
              alt=""
              width={1024}
              height={1024}
              decoding="async"
              loading={variant === "phone" ? "eager" : "lazy"}
              fetchPriority={variant === "phone" ? "high" : "auto"}
            />
          </div>
        ) : variant === "phone" ? (
          <div className="cinematic-poster-phone-wrap">
            {/* The studio product illustration is also the no-WebGL fallback. */}
            <img
              className="cinematic-poster-phone"
              src={cinematicPhonePoster}
              alt=""
              width={1140}
              height={1380}
              decoding="async"
              fetchPriority="auto"
            />
            <div className="cinematic-poster-apps">
              {cinematicAppIcons.map((icon) => (
                <img src={icon} alt="" key={icon} decoding="async" />
              ))}
            </div>
          </div>
        ) : variant === "orbit" ? (
          <div className="cinematic-poster-orbit">
            <span className="cinematic-poster-core">
              tapli<span>.</span>
            </span>
            {cinematicAppIcons.map((icon, index) => (
              <img
                src={icon}
                alt=""
                key={icon}
                decoding="async"
                style={{ "--icon-index": index } as React.CSSProperties}
              />
            ))}
          </div>
        ) : (
          <div className="cinematic-poster-installer">
            <div className="cinematic-poster-file">
              <span>↥</span>
              <strong>.ipa</strong>
            </div>
            <div className="cinematic-poster-destination">
              <span>✓</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
