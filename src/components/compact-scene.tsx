import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { cinematicAppIcons } from "@/lib/cinematic-assets";
import type { CinematicSceneVariant } from "./cinematic-scene";
import "./compact-scene.css";

// The individual faces come from the studio models, with lighting baked in.
// Each object moves independently in the same CSS perspective space.
function Handset({ rear = false }: { rear?: boolean }) {
  const side = rear ? "rear" : "face";
  return (
    <div className={`compact-handset compact-${side}`}>
      <img src={`/artwork/cinema/${side}-layer.webp`} alt="" decoding="async" />
    </div>
  );
}

export function CompactScene({ variant }: { variant: CinematicSceneVariant }) {
  return (
    <div className="compact-stage">
      <div className="compact-set">
        {variant === "phone" && <Handset rear />}
        <Handset />
        {variant === "orbit" && (
          <div className="compact-ring">
            {[0, 1, 2, 6, 4, 5, 3].map((id, i, icons) => (
              <div
                key={id}
                className="compact-spoke"
                style={
                  { "--phase": `${(-25 * i) / icons.length}s` } as CSSProperties
                }
              >
                <div className="compact-pivot">
                  <img
                    className="compact-tile"
                    src={cinematicAppIcons[id]}
                    alt=""
                    decoding="async"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        {variant === "installer" && (
          <>
            <img
              className="compact-file"
              src="/artwork/cinema/file-layer.webp"
              alt=""
              decoding="async"
            />
            <span className="compact-check">
              <Check />
            </span>
            <span className="compact-transfer" />
          </>
        )}
      </div>
    </div>
  );
}
