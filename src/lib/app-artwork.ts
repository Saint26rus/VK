import type { CSSProperties } from "react";

export function appArtworkStyle(tile?: number): CSSProperties | undefined {
  if (tile === undefined || !Number.isInteger(tile) || tile < 0 || tile > 15)
    return undefined;
  return {
    backgroundImage: "url('/artwork/new-app-icons.png')",
    backgroundSize: "400% 400%",
    backgroundPosition: `${((tile % 4) / 3) * 100}% ${(Math.floor(tile / 4) / 3) * 100}%`,
    backgroundRepeat: "no-repeat",
  };
}
