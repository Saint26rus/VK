"use client";

import { useEffect, useRef, useState } from "react";
import {
  cinematicAppIcons,
  cinematicPhonePoster,
  cinematicPhotoPosters,
} from "@/lib/cinematic-assets";
import "./cinematic-scene.css";

export type CinematicSceneVariant = "phone" | "orbit" | "installer";

/** Decorative only. Navigation and installation remain ordinary DOM controls. */
export default function CinematicScene({
  variant = "phone",
  className = "",
  photographic = false,
}: {
  variant?: CinematicSceneVariant;
  className?: string;
  photographic?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<
    "poster" | "ready" | "fallback" | "photographic"
  >(photographic ? "photographic" : "poster");

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let intersecting = false;
    const syncVisibility = () => {
      element.dataset.motionVisible = String(intersecting && !document.hidden);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        intersecting = entries.some((entry) => entry.isIntersecting);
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
    if (!element) return;
    if (photographic) {
      setState("photographic");
      return;
    }
    let disposed = false;
    let started = false;
    let release: (() => void) | undefined;
    setState("poster");
    const start = () => {
      if (started || disposed) return;
      started = true;
      void import("@/lib/cinematic-three")
        .then(({ mountCinematicScene }) => {
          if (disposed) return;
          release = mountCinematicScene(element, variant, {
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
  }, [variant, photographic]);

  return (
    <div
      ref={host}
      className={`cinematic-scene cinematic-scene-${variant} ${className}`}
      data-scene-state={state}
      data-presentation={photographic ? "photographic" : "webgl"}
      aria-hidden="true"
    >
      <div className="cinematic-scene-light" />
      <div className="cinematic-scene-poster">
        {photographic ? (
          <div className="cinematic-poster-phone-wrap cinematic-poster-photo-wrap">
            <img
              className="cinematic-poster-photo"
              src={cinematicPhotoPosters[variant]}
              alt=""
              width={836}
              height={1000}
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
              fetchPriority={photographic ? "high" : "auto"}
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
