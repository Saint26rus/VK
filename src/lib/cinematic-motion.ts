// The closed-form solution for a critically damped spring. Unlike a fixed
// blend per frame it has the same response on 60 Hz and 120 Hz displays.
// Retaining velocity also softens a sudden reversal during a swipe.
export class CameraAxis {
  private value = 0;
  private velocity = 0;

  follow(target: number, seconds: number, rate: number) {
    const offset = this.value - target;
    const impulse = this.velocity + rate * offset;
    const decay = Math.exp(-rate * seconds);
    this.value = target + (offset + impulse * seconds) * decay;
    this.velocity = (this.velocity - rate * impulse * seconds) * decay;
    return this.value;
  }
}

// Only animation frames advance time. After a hidden tab or a long frame,
// leave the camera where it was instead of replaying the missed movement.
export function frameSeconds(previous: number | null, now: number) {
  if (previous === null) return 0;
  return Math.min(1 / 24, Math.max(0, (now - previous) / 1000));
}
