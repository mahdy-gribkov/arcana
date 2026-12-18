/**
 * The one quality score scale. auditSkill adds points per check (max AUDIT_MAX_POINTS, a long-file
 * penalty can subtract); every caller sees the score as a percent of that maximum, 0 to 100.
 */
export const AUDIT_MAX_POINTS = 110;

export type QualityRating = "PERFECT" | "STRONG" | "ADEQUATE" | "WEAK";

/** Points to a whole percent, clamped to 0..100. */
export function toPercent(points: number): number {
  return Math.min(100, Math.max(0, Math.round((points / AUDIT_MAX_POINTS) * 100)));
}

/** PERFECT only at 100 (every check passed); STRONG from 80; ADEQUATE from 50; else WEAK. */
export function rateScore(percent: number): QualityRating {
  if (percent >= 100) return "PERFECT";
  if (percent >= 80) return "STRONG";
  if (percent >= 50) return "ADEQUATE";
  return "WEAK";
}
