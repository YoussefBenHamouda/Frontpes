/**
 * Cinematic camera flights for the 3D grid map (pure maths, no three.js).
 * ---------------------------------------------------------------------------
 * A flight goes from the live camera pose to a target pose, so a new click,
 * breadcrumb, Back or Esc mid-flight re-targets smoothly (no snap):
 *   - Arc: when the hop is long compared with the view (Grand Tunis → Tataouine,
 *     incident deep links), the camera lifts along a parabola in log-distance
 *     and opens its tilt a little at the apex, then settles.
 *   - Dolly: a drill inside the current footprint glides in a grounded dolly; the
 *     look-at point moves in step with the distance still to cover, so the
 *     destination keeps a steady screen position all the way in (and out).
 * The flight also exposes the crossfade phases the scene and labels follow:
 * old labels fade out over 0–25 %, geometry morphs over 25–75 %, new labels
 * fade in over 75–100 %.
 */

export interface CameraPose {
  readonly x: number;
  readonly z: number;
  /** ln(camera distance in km). */
  readonly logD: number;
  readonly az: number;
  readonly polar: number;
}

export interface MutablePose {
  x: number;
  z: number;
  logD: number;
  az: number;
  polar: number;
}

interface Plan {
  readonly from: CameraPose;
  readonly to: CameraPose;
  /** Extra ln-distance at the apex (0 = grounded dolly). */
  readonly lift: number;
  readonly dolly: boolean;
  readonly start: number;
  readonly duration: number;
}

export interface FlightPhases {
  /** 1 → 0 over the first 25 %. */
  readonly labelsOut: number;
  /** 0 → 1 over the middle 50 % (smoothstep). */
  readonly morph: number;
  /** 0 → 1 over the last 25 %. */
  readonly labelsIn: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Ease-in-out with gentle shoulders (smootherstep): zero velocity and acceleration at both ends. */
function ease(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function phasesAt(progress: number): FlightPhases {
  return {
    labelsOut: 1 - smoothstep(0, 0.25, progress),
    morph: smoothstep(0.25, 0.75, progress),
    labelsIn: smoothstep(0.75, 1, progress),
  };
}

export class CameraFlight {
  private plan: Plan | null = null;
  /** 0–1 while flying, 1 at rest. */
  progress = 1;

  get active(): boolean {
    return this.plan !== null;
  }

  /** Duration (ms) of the current or last planned flight. */
  get duration(): number {
    return this.lastDuration;
  }

  private lastDuration = 0;

  cancel() {
    this.plan = null;
    this.progress = 1;
  }

  /**
   * Plans a flight from the live pose. `reduced` (prefers-reduced-motion) returns false: the caller
   * applies the target pose at once.
   */
  start(from: CameraPose, target: CameraPose, now: number, reduced: boolean): boolean {
    // Shortest turn to the target heading.
    const to: CameraPose = { ...target, az: from.az + Math.atan2(Math.sin(target.az - from.az), Math.cos(target.az - from.az)) };
    if (reduced) {
      this.cancel();
      return false;
    }
    const lateral = Math.hypot(to.x - from.x, to.z - from.z);
    const view = Math.exp(Math.max(from.logD, to.logD));
    // Hop length in "views": ≤ ~0.6 stays grounded, beyond it the camera arcs over.
    const hop = lateral / Math.max(1e-6, view);
    const lift = hop > 0.6 ? clamp(Math.log(1 + (hop - 0.6) * 0.9), 0, 1.6) : 0;
    const zoom = Math.abs(to.logD - from.logD);
    const dolly = lift === 0 && zoom > 0.3;
    const duration = clamp(0.95 + 0.13 * zoom + 0.42 * lift, 0.9, 2.4) * 1000;
    this.plan = { from, to, lift, dolly, start: now, duration };
    this.lastDuration = duration;
    this.progress = 0;
    return true;
  }

  /** Writes the pose for `now` into `out`; returns false once the flight has landed. */
  sample(now: number, out: MutablePose): boolean {
    const plan = this.plan;
    if (plan === null) return false;
    const t = clamp((now - plan.start) / plan.duration, 0, 1);
    this.progress = t;
    const e = ease(t);
    const { from, to } = plan;
    const apex = 4 * e * (1 - e);
    const logD = from.logD + (to.logD - from.logD) * e + plan.lift * apex;
    let u = e;
    if (plan.dolly) {
      const d0 = Math.exp(from.logD);
      const d1 = Math.exp(to.logD);
      u = clamp((d0 - Math.exp(logD)) / (d0 - d1), 0, 1);
    }
    out.x = from.x + (to.x - from.x) * u;
    out.z = from.z + (to.z - from.z) * u;
    out.logD = logD;
    out.az = from.az + (to.az - from.az) * e;
    // At the apex of an arc the view opens up a little (more top-down), then tilts back in.
    out.polar = from.polar + (to.polar - from.polar) * e - Math.min(0.18, plan.lift * 0.14) * apex;
    if (t >= 1) {
      this.plan = null;
      this.progress = 1;
      return false;
    }
    return true;
  }
}
