import type { TargetVersion } from "./types";

export interface MeasurementStats {
  min: number | null;
  max: number | null;
  median: number | null;
  latest: number | null;
  within: number;
  below: number;
  above: number;
  comparable: number;
}

export function referencePosition(value: number, target?: TargetVersion): "below" | "above" | "within" | undefined {
  if (target?.min === undefined && target?.max === undefined) return undefined;
  if (target.min !== undefined && value < target.min) return "below";
  if (target.max !== undefined && value > target.max) return "above";
  return "within";
}

/** Feed readings in date order, using the reference in force on each date. */
export class Measurements {
  private readonly values: number[] = [];
  private readonly counts = { below: 0, above: 0, within: 0, comparable: 0 };

  add(value: number, target?: TargetVersion): void {
    this.values.push(value);
    const position = referencePosition(value, target);
    if (position) {
      this.counts.comparable++;
      this.counts[position]++;
    }
  }

  summary(): MeasurementStats {
    const latest = this.values.at(-1) ?? null;
    const sorted = [...this.values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = !sorted.length ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return { min: sorted[0] ?? null, max: sorted.at(-1) ?? null, median, latest, ...this.counts };
  }
}
