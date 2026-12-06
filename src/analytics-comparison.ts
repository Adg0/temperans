import type { HabitReport, ReportPeriods } from "./analytics-report";
import { isBooleanUnit } from "./habit-options";

type ComparisonMetric = "median" | "volume" | "dailyAverage" | "consistency" | "yesRate";

function change(metric: ComparisonMetric, current: number, previous: number) {
  return { metric, current, previous, delta: current - previous };
}

export function reportComparison({ habit, current, previous }: HabitReport, periods: ReportPeriods) {
  if (habit.type !== "avoidance" && (!current.loggedDays || !previous.loggedDays)) return undefined;
  if (habit.type === "tracker") {
    if (isBooleanUnit(habit.unit)) {
      return change("yesRate", 100 * current.totalVolume / current.loggedDays, 100 * previous.totalVolume / previous.loggedDays);
    }
    const currentMedian = current.measurement?.median;
    const previousMedian = previous.measurement?.median;
    if (currentMedian == null || previousMedian == null) return undefined;
    return change("median", currentMedian, previousMedian);
  }
  if (habit.type === "avoidance" || isBooleanUnit(habit.unit)) {
    if (!current.dueGoals || !previous.dueGoals) return undefined;
    return change("consistency", 100 * current.completedGoals / current.dueGoals, 100 * previous.completedGoals / previous.dueGoals);
  }
  if (periods.kind !== "week" || current.eligibleDays !== previous.eligibleDays) {
    return change("dailyAverage", current.averageAllDays, previous.averageAllDays);
  }
  return change("volume", current.totalVolume, previous.totalVolume);
}
