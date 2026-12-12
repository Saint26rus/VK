"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import {
  getMotionPaused,
  MOTION_PREFERENCE_EVENT,
  setMotionPaused,
} from "@/lib/motion-preference";

export default function MotionToggle() {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const update = () => {
      const value = getMotionPaused();
      setPaused(value);
      document.body.dataset.motionPaused = String(value);
    };
    update();
    window.addEventListener(MOTION_PREFERENCE_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(MOTION_PREFERENCE_EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return (
    <button
      type="button"
      className="motion-toggle"
      aria-label={paused ? "Включить анимацию" : "Остановить анимацию"}
      aria-pressed={paused}
      title={paused ? "Включить анимацию" : "Остановить анимацию"}
      onClick={() => setMotionPaused(!paused)}
    >
      {paused ? <Play size={16} /> : <Pause size={16} />}
      <span>{paused ? "Движение выключено" : "Движение"}</span>
    </button>
  );
}
