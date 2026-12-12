import type { CSSProperties } from "react";
import approvedArtwork from "./approved-app-artwork.json";

export function appArtworkStyle(
  tile?: number,
  appId?: string,
): CSSProperties | undefined {
  const approved = (approvedArtwork as Record<string, string>)[appId || ""];
  if (
    approved &&
    /^\/artwork\/app-icons\/[a-z0-9-]+\.(?:png|jpe?g|webp|svg)$/.test(approved)
  ) {
    return {
      backgroundImage: `url(\'${approved}\')`,
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
    };
  }
  if (tile === undefined || !Number.isInteger(tile) || tile < 0 || tile > 15)
    return undefined;
  return {
    backgroundImage: "url('/artwork/new-app-icons.png')",
    backgroundSize: "400% 400%",
    backgroundPosition: `${((tile % 4) / 3) * 100}% ${(Math.floor(tile / 4) / 3) * 100}%`,
    backgroundRepeat: "no-repeat",
  };
}
