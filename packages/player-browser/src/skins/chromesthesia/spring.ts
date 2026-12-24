/**
 * A damped spring, for everything that follows the player's hand: the select cursor, a pressed button, the light under
 * the pointer. It is solved exactly for each frame's length, so it feels the same at 60 and 144 Hz and never blows up
 * after a stall.
 */
export interface Spring {
  value: number;
  velocity: number;
}

/** How a spring moves. */
export interface SpringFeel {
  /** Swings per second it would make undamped: higher is snappier. */
  readonly frequency: number;
  /** 1 comes to rest without passing its target; a little less passes it once, softly. */
  readonly damping: number;
}

/** The feel of the select cursor: arrives in about a tenth of a second, with the slightest overshoot. */
export const CURSOR_FEEL: SpringFeel = { frequency: 5.2, damping: 0.78 };
/** The feel of a pressed or hovered control. */
export const TOUCH_FEEL: SpringFeel = { frequency: 6.5, damping: 0.62 };
/** The feel of light that trails behind. */
export const DRIFT_FEEL: SpringFeel = { frequency: 1.6, damping: 1 };

/** Moves `spring` toward `target` by `dt` seconds, in place. */
export function stepSpring(spring: Spring, target: number, dt: number, feel: SpringFeel): Spring {
  if (!(dt > 0)) return spring;
  const omega = 2 * Math.PI * feel.frequency;
  const damping = Math.max(0, feel.damping);
  const offset = spring.value - target;
  const decay = Math.exp(-damping * omega * dt);
  if (damping < 1) {
    const swing = omega * Math.sqrt(1 - damping * damping);
    const sine = Math.sin(swing * dt);
    const cosine = Math.cos(swing * dt);
    const lean = (spring.velocity + damping * omega * offset) / swing;
    spring.value = target + decay * (offset * cosine + lean * sine);
    spring.velocity =
      decay * (lean * swing * cosine - offset * swing * sine) - damping * omega * (spring.value - target);
  } else {
    // Critically damped; more than that would only make it slower.
    const lean = spring.velocity + omega * offset;
    spring.value = target + decay * (offset + lean * dt);
    spring.velocity = decay * (lean - omega * (offset + lean * dt));
  }
  return spring;
}

/** Whether `spring` has come to rest on `target`. */
export function springAtRest(spring: Spring, target: number, tolerance = 0.05): boolean {
  return Math.abs(spring.value - target) < tolerance && Math.abs(spring.velocity) < tolerance * 20;
}

/**
 * The scale of something that just landed, `elapsedMs` ago: it starts `amount` too large, dips a touch under its size
 * and settles, like something landing on a drumhead. 1 before it lands and once it rests.
 */
export function popScale(elapsedMs: number, amount: number): number {
  if (!(elapsedMs >= 0) || elapsedMs > 420) return 1;
  return 1 + amount * Math.exp(-elapsedMs / 62) * Math.cos(elapsedMs / 40);
}
