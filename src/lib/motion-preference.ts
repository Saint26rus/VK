export const MOTION_PREFERENCE_EVENT = "tapli:motion-change";
const KEY = "tapli.motion-paused.v1";

export function getMotionPaused() {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(KEY) === "true";
  } catch {
    return document.body.dataset.motionPaused === "true";
  }
}

export function setMotionPaused(paused: boolean) {
  document.body.dataset.motionPaused = String(paused);
  try {
    localStorage.setItem(KEY, String(paused));
  } catch {
    /* The preference still works for this page. */
  }
  window.dispatchEvent(new CustomEvent(MOTION_PREFERENCE_EVENT));
}
