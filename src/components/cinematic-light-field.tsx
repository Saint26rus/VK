import { useId } from "react";
import type { CinematicSceneVariant } from "./cinematic-scene";
import "./cinematic-light-field.css";

// Each pair of paths describes a fan of fine strands in the same focal plane.
const lightCurves = {
  phone: [
    [270, 210, 610, 475, 110, 880, 450],
    [90, 200, 700, 505, 125, 880, 530],
  ],
  orbit: [
    [535, 220, 650, 560, 155, 880, 208],
    [685, 230, 490, 550, 165, 880, 105],
  ],
  installer: [
    [500, 290, 220, 450, 650, 880, 180],
    [620, 270, 30, 470, 760, 880, 30],
  ],
};

function strands(variant: CinematicSceneVariant) {
  const [start, end] = lightCurves[variant];
  return Array.from({ length: 13 }, (_, index) => {
    const t = (index / 12) ** 1.65;
    const [y, ...curve] = start.map((value, i) =>
      Math.round(value * (1 - t) + end[i] * t),
    );
    return `M-60 ${y} C${curve.join(" ")}`;
  });
}

const ribbons = {
  phone: strands("phone"),
  orbit: strands("orbit"),
  installer: strands("installer"),
};

// Deterministic coordinates keep the first frame identical on server and client.
const dust = Array.from({ length: 54 }, (_, i) => ({
  x: (i * 193 + 77) % 800,
  y: ((i * i * 57 + 93 * i + 113) % 600) + 60,
  size: i % 7 === 0 ? 2.4 : 0.8 + (i % 5) * 0.25,
}));

export function CinematicLightField({
  variant,
  compact = false,
}: {
  variant: CinematicSceneVariant;
  compact?: boolean;
}) {
  const id = useId();
  // The mask, bloom, strands and dust are rendered together once for touch
  // screens. Only the resulting transparent layer moves during playback.
  if (compact) {
    return (
      <div className="cinema-lights cinema-lights-compact" aria-hidden="true">
        <img
          className={
            variant === "orbit"
              ? "cinema-ribbon cinema-orbits"
              : "cinema-ribbon"
          }
          src={`/artwork/cinema/${variant}-glow.webp`}
          alt=""
          width={900}
          height={810}
          loading={variant === "phone" ? "eager" : "lazy"}
          decoding="async"
        />
      </div>
    );
  }
  const lines = ribbons[variant];
  const beam = `url(#${id}-beam)`;
  const orbit = "M 50 364 a 350 145 0 1 1 700 0 a 350 145 0 1 1 -700 0 Z";
  return (
    <div className="cinema-lights" aria-hidden="true">
      <svg viewBox="0 0 800 720" preserveAspectRatio="none" focusable="false">
        <defs>
          <linearGradient id={`${id}-beam`}>
            <stop stopColor="var(--glow)" stopOpacity="0" />
            <stop offset=".18" stopColor="var(--glow)" />
            <stop offset=".32" stopColor="var(--glint)" />
            <stop offset=".54" stopColor="var(--glow)" stopOpacity=".25" />
            <stop offset=".76" stopColor="var(--gleam)" />
            <stop offset="1" stopColor="var(--gleam)" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${id}-flare`}>
            <stop stopColor="white" />
            <stop offset=".09" stopColor="var(--glint)" />
            <stop offset=".27" stopColor="var(--glow)" stopOpacity=".65" />
            <stop offset="1" stopColor="var(--glow)" stopOpacity="0" />
          </radialGradient>
          <filter
            id={`${id}-bloom`}
            x="-20%"
            y="-50%"
            width="140%"
            height="200%"
          >
            <feGaussianBlur stdDeviation="10" />
          </filter>
        </defs>
        <g className="cinema-ribbon" fill="none" stroke={beam}>
          <path
            d={lines[2]}
            filter={`url(#${id}-bloom)`}
            strokeWidth="17"
            opacity=".58"
          />
          {lines.map((d, i) => (
            <path
              key={i}
              d={d}
              strokeWidth={i === 1 ? 2 : 1.1}
              opacity={i === 1 ? 0.96 : 0.44 - i * 0.024}
            />
          ))}
          <path
            className="cinema-pulse"
            d={lines[1]}
            pathLength="1000"
            stroke="var(--glint)"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
        {variant === "orbit" && (
          <g transform="rotate(-21 400 364)" fill="none">
            <g className="cinema-orbits">
              <path
                d={orbit}
                stroke={beam}
                strokeWidth="14"
                opacity=".45"
                filter={`url(#${id}-bloom)`}
              />
              <ellipse
                cx="400"
                cy="364"
                rx="380"
                ry="164"
                stroke="var(--glow)"
                opacity=".32"
              />
              <ellipse
                cx="400"
                cy="364"
                rx="322"
                ry="126"
                stroke={beam}
                opacity=".42"
              />
              <path d={orbit} stroke={beam} strokeWidth="2" opacity=".92" />
              <path
                className="cinema-pulse"
                d={orbit}
                pathLength="1000"
                stroke="var(--glint)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <g fill={`url(#${id}-flare)`}>
                <circle cx="115" cy="448" r="32" />
                <circle cx="678" cy="276" r="24" />
              </g>
            </g>
          </g>
        )}
        {[0, 1].map((layer) => (
          <g
            key={layer}
            className="cinema-dust"
            fill={layer ? "var(--glint)" : "var(--gleam)"}
          >
            {dust
              .slice(layer * 27, layer * 27 + 27)
              .map(({ x, y, size }, i) => (
                <circle
                  key={i}
                  cx={x}
                  cy={y}
                  r={size}
                  opacity={i % 3 === 0 ? 1 : 0.64}
                />
              ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
