"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import {
  getMotionPaused,
  MOTION_PREFERENCE_EVENT,
  setMotionPaused,
} from "@/lib/motion-preference";
import "./motion-toggle.css";

export function MotionPreferenceSync() {
  useEffect(() => {
    const update = () => {
      document.body.dataset.motionPaused = String(getMotionPaused());
      window.dispatchEvent(new CustomEvent(MOTION_PREFERENCE_EVENT));
    };
    update();
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, []);
  return null;
}

export default function MotionToggle() {
  const [paused, setPaused] = useState(false);
  const [systemReduced, setSystemReduced] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setPaused(getMotionPaused());
    };
    const updateSystem = () => setSystemReduced(reduced.matches);
    update();
    updateSystem();
    window.addEventListener(MOTION_PREFERENCE_EVENT, update);
    window.addEventListener("storage", update);
    reduced.addEventListener("change", updateSystem);
    return () => {
      window.removeEventListener(MOTION_PREFERENCE_EVENT, update);
      window.removeEventListener("storage", update);
      reduced.removeEventListener("change", updateSystem);
    };
  }, []);
  return (
    <div className="motion-setting" role="group" aria-label="Анимация сайта">
      <div className="motion-setting-copy">
        <div className="motion-setting-heading">
          <strong>Анимация сайта</strong>
          <span className="motion-setting-status" aria-live="polite">
            {paused || systemReduced ? "Выключена" : "Включена"}
          </span>
        </div>
        <span className="motion-setting-description">
          {systemReduced
            ? "Уменьшение движения включено в настройках устройства."
            : "Движение фона и 3D-сцен."}
        </span>
      </div>
      {!systemReduced && (
        <button
          type="button"
          className="motion-setting-action"
          aria-label={paused ? "Включить анимацию" : "Остановить анимацию"}
          aria-pressed={paused}
          onClick={() => setMotionPaused(!paused)}
        >
          {paused ? (
            <Play size={15} aria-hidden="true" />
          ) : (
            <Pause size={15} aria-hidden="true" />
          )}
          <span>{paused ? "Включить движение" : "Остановить движение"}</span>
        </button>
      )}
    </div>
  );
}
