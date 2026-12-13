"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import CinematicScene from "./cinematic-scene";

export default function CinematicBackdrop() {
  const path = usePathname();
  const group = path === "/" ? "home" : path.split("/")[1] || "home";
  useEffect(() => {
    document.body.dataset.cinemaRoute = group;
  }, [group]);
  if (path === "/" || path === "/pay") return null;
  const variant =
    path.startsWith("/installer") || path === "/checkout"
      ? "installer"
      : path.startsWith("/account") || path.startsWith("/install/")
        ? "phone"
        : "orbit";
  return (
    <div className="cinema-route-backdrop" aria-hidden="true">
      <CinematicScene key={group} variant={variant} />
      <span className="cinema-backdrop-vignette" />
    </div>
  );
}
