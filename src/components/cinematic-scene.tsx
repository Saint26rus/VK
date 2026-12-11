"use client";

import { useEffect, useRef, useState } from "react";
import {
  cinematicAppIcons,
  cinematicPhonePoster,
} from "@/lib/cinematic-assets";
import "./cinematic-scene.css";

export type CinematicSceneVariant = "phone" | "orbit" | "installer";

/** Decorative only. Navigation and installation remain ordinary DOM controls. */
export default function CinematicScene({
  variant = "phone",
  className = "",
}: {
  variant?: CinematicSceneVariant;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"poster" | "ready" | "fallback">("poster");

  useEffect(() => {
    const element = host.current;
    if (!element) return;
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
  }, [variant]);

  return (
    <div
      ref={host}
      className={`cinematic-scene cinematic-scene-${variant} ${className}`}
      data-scene-state={state}
      aria-hidden="true"
    >
      <div className="cinematic-scene-light" />
      <div className="cinematic-scene-poster">
        {variant === "phone" ? (
          <div className="cinematic-poster-phone-wrap">
            {/* This original photo is also the no-WebGL fallback. */}
            <img
              className="cinematic-poster-phone"
              src={cinematicPhonePoster}
              alt=""
              decoding="async"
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
