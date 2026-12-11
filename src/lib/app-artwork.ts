import type { CSSProperties } from "react";
import approvedArtwork from "./approved-app-artwork.json";

export function appArtworkStyle(
  _tile?: number,
  appId?: string,
): CSSProperties | undefined {
  const approved = (approvedArtwork as Record<string, string>)[appId || ""];
  if (
    !approved ||
    !/^\/artwork\/app-icons\/[a-z0-9-]+\.(?:png|jpg|webp)$/.test(approved)
  )
    return undefined;
  return {
    backgroundImage: `url('${approved}')`,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  };
}
