import { addDays } from "./date";
import { earliestEffectiveDate, evaluationStatus, hasTypingData, periodBounds, valueForHabit } from "./evaluation";
import { isBooleanUnit } from "./habit-options";
import type { DailyLog, HabitDefinition, TargetVersion } from "./types";

export type ReportKind = "week" | "month" | "year";
export interface ReportSelection { kind: ReportKind; anchor: string }
export interface ReportWindow { start: string; end: string; through: string }
export interface ReportPeriods { kind: ReportKind; today: string; current: ReportWindow; previous: ReportWindow }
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

export interface ReportStats {
  eligibleDays: number;
  loggedDays: number;
  activeDays: number;
  totalVolume: number;
  averageActiveDay: number;
  averageAllDays: number;
  completedGoals: number;
  dueGoals: number;
  currentStreak: number;
  bestStreak: number;
  peakValue: number | null;
  peakDate: string | null;
  averageCadence: number | null;
  target?: TargetVersion;
  targetChanges: TargetVersion[];
  goal?: { value: number; target: TargetVersion; start: string; end: string };
  measurement?: MeasurementStats;
  days?: Array<{ date: string; value: number | null }>;
}

export interface HabitReport { habit: HabitDefinition; current: ReportStats; previous: ReportStats }
export interface AnalyticsReport { period: ReportPeriods; timezone: string; category?: string; habits: HabitReport[] }

const reportCadence = { week: "weekly", month: "monthly", year: "annual" } as const;
function earlier(a: string, b: string): string { return a < b ? a : b; }
function later(a: string, b: string): string { return a > b ? a : b; }

export function defaultReportSelection(today: string): ReportSelection {
  return { kind: "week", anchor: today };
}

export function shiftReportSelection(selection: ReportSelection, direction: -1 | 1): ReportSelection {
  const bounds = periodBounds(selection.anchor, reportCadence[selection.kind]);
  const neighbor = addDays(direction === -1 ? bounds.startDate : bounds.endDate, direction);
  return { kind: selection.kind, anchor: periodBounds(neighbor, reportCadence[selection.kind]).startDate };
}

export function reportPeriods(selection: ReportSelection, today: string): ReportPeriods {
  const cadence = reportCadence[selection.kind];
  const { startDate: start, endDate: end } = periodBounds(earlier(selection.anchor, today), cadence);
  const through = earlier(end, today);
  const previous = periodBounds(addDays(start, -1), cadence);
  const elapsedDays = (Date.parse(through) - Date.parse(start)) / 86400000;
  const previousThrough = end <= today ? previous.endDate : earlier(previous.endDate, addDays(previous.startDate, elapsedDays));
  return { kind: selection.kind, today, current: { start, end, through },
    previous: { start: previous.startDate, end: previous.endDate, through: previousThrough } };
}

// Read the beginning of a native goal period when its total carries into the report.
function goalContextStart(habit: HabitDefinition, window: ReportWindow, includeOpenGoal: boolean): string {
  const effective = earliestEffectiveDate(habit);
  const firstDate = effective ? later(window.start, effective) : window.start;
  const native = periodBounds(firstDate, habit.cadence);
  if (!includeOpenGoal && native.endDate > window.through) return firstDate;
  return effective ? later(native.startDate, effective) : native.startDate;
}

export function reportDates(habits: HabitDefinition[], periods: ReportPeriods): string[] {
  const enabled = habits.filter(habit => habit.enabled);
  if (!enabled.length) return [];
  const dates = new Set<string>();
  for (const window of [periods.previous, periods.current]) {
    let start = window.start;
    for (const habit of enabled) {
      if (habit.type !== "tracker" && habit.cadence !== "daily") {
        start = earlier(start, goalContextStart(habit, window, window === periods.current));
      }
    }
    for (let day = start; day <= window.through; day = addDays(day, 1)) dates.add(day);
  }
  return [...dates];
}

function observedValue(log: DailyLog | undefined, habit: HabitDefinition): number | null {
  if (!log) return null;
  // A daily measurement can be cleared while its imported session notes survive.
  if (habit.type === "tracker") {
    const reading = log.metrics[habit.id];
    if (reading === undefined) return null;
    return isBooleanUnit(habit.unit) ? Number(reading > 0) : reading;
  }
  const sessions = log.sessions?.[habit.id] ?? (habit.id === "reading" ? log.reading : undefined);
  const recorded = log.metrics[habit.id] !== undefined || !!sessions?.length || (habit.id === "typing" && hasTypingData(log));
  return recorded ? valueForHabit(log, habit) : null;
}

function recordObservation(stats: ReportStats, day: string, value: number, target: TargetVersion | undefined, readings: number[]): void {
  stats.loggedDays++;
  if (value > 0) stats.activeDays++;
  const measure = stats.measurement;
  if (measure) {
    readings.push(value);
    measure.latest = value;
    if (target?.min === undefined && target?.max === undefined) return;
    measure.comparable++;
    if (target.min !== undefined && value < target.min) measure.below++;
    else if (target.max !== undefined && value > target.max) measure.above++;
    else measure.within++;
  } else {
    stats.totalVolume += value;
    if (stats.peakValue === null || value > stats.peakValue) {
      stats.peakValue = value;
      stats.peakDate = day;
    }
  }
}

function summarizeHabit(habit: HabitDefinition, history: TargetVersion[], window: ReportWindow,
  logs: Map<string, DailyLog>, periods: ReportPeriods): ReportStats {
  const isCurrent = window === periods.current;
  const tracker = habit.type === "tracker";
  const numericTracker = tracker && !isBooleanUnit(habit.unit);
  const targetChanges = history.filter(t => t.effectiveDate >= window.start && t.effectiveDate <= window.through);
  if (targetChanges.length && targetChanges[0].effectiveDate > window.start) {
    const openingTarget = history[history.indexOf(targetChanges[0]) - 1];
    if (openingTarget) targetChanges.unshift(openingTarget);
  }
  const stats: ReportStats = {
    eligibleDays: 0, loggedDays: 0, activeDays: 0, totalVolume: 0, averageAllDays: 0, averageActiveDay: 0,
    completedGoals: 0, dueGoals: 0, currentStreak: 0, bestStreak: 0, peakValue: null, peakDate: null,
    averageCadence: null, targetChanges
  };
  if (isCurrent && periods.kind === "week") stats.days = [];
  const readings: number[] = [];
  if (numericTracker) {
    stats.measurement = { min: null, max: null, median: null, latest: null, within: 0, below: 0, above: 0, comparable: 0 };
  }

  let eligibleStart = later(window.start, history[0]?.effectiveDate ?? window.start);
  // Older trackers may have recorded values before their first reference target was introduced.
  if (tracker) {
    for (let day = window.start; day < eligibleStart && day <= window.through; day = addDays(day, 1)) {
      if (observedValue(logs.get(day), habit) !== null) { eligibleStart = day; break; }
    }
  }
  const periodic = !tracker && habit.cadence !== "daily";
  const start = periodic ? goalContextStart(habit, window, isCurrent) : eligibleStart;
  let period = periodBounds(start, habit.cadence);
  let targetIndex = -1;
  let periodValue = 0;
  let periodLogged = false;
  let closedVolume = 0;
  for (let day = start; day <= window.through; day = addDays(day, 1)) {
    while (targetIndex + 1 < history.length && history[targetIndex + 1].effectiveDate <= day) targetIndex++;
    const target = history[targetIndex];
    const value = observedValue(logs.get(day), habit);
    if (day >= eligibleStart) {
      stats.target = target;
      stats.eligibleDays++;
      stats.days?.push({ date: day, value });
      if (value !== null) recordObservation(stats, day, value, target, readings);
    }
    if (tracker) continue;

    if (periodic && day > period.endDate) {
      period = periodBounds(day, habit.cadence);
      periodValue = 0;
      periodLogged = false;
    }
    periodValue += value ?? 0;
    if (value !== null) periodLogged = true;
    if (day < eligibleStart || (periodic && day !== period.endDate && !(isCurrent && day === window.through))) continue;

    const amount = periodic ? periodValue : value ?? 0;
    const status = evaluationStatus(amount, target, habit);
    if (!target || status === "not-applicable") continue;
    if (isCurrent && periodic && day === window.through) {
      stats.goal = { value: amount, target, start: period.startDate, end: period.endDate };
    }
    // Avoidance tracks occurrences. An unlogged day contributes zero to its limit.
    const avoidance = habit.type === "avoidance";
    const recorded = periodic ? periodLogged : value !== null;
    const met = status === "complete" && (avoidance || recorded);
    const due = !periodic || (day === period.endDate && day < periods.today);
    if (due) {
      stats.dueGoals++;
      if (met) stats.completedGoals++;
      closedVolume += amount;
    }
    // More activity in an open period can still exceed its ceiling.
    const canExtendStreak = due || (!avoidance && target.max === undefined);
    if (met && canExtendStreak) {
      stats.currentStreak++;
      stats.bestStreak = Math.max(stats.bestStreak, stats.currentStreak);
    } else if ((avoidance && !met) || (due && day < periods.today)) {
      stats.currentStreak = 0;
    }
  }

  if (readings.length && stats.measurement) {
    readings.sort((a, b) => a - b);
    const middle = Math.floor(readings.length / 2);
    stats.measurement.min = readings[0];
    stats.measurement.max = readings[readings.length - 1];
    stats.measurement.median = readings.length % 2 ? readings[middle] : (readings[middle - 1] + readings[middle]) / 2;
  }
  if (periodic && stats.dueGoals) stats.averageCadence = closedVolume / stats.dueGoals;
  if (stats.activeDays) stats.averageActiveDay = stats.totalVolume / stats.activeDays;
  if (stats.eligibleDays) stats.averageAllDays = stats.totalVolume / stats.eligibleDays;
  return stats;
}

export function buildAnalyticsReport(habits: HabitDefinition[], logs: Map<string, DailyLog>, period: ReportPeriods,
  timezone: string): AnalyticsReport {
  return { period, timezone, habits: habits.filter(h => h.enabled).map(habit => {
    const history = [...habit.targetHistory].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
    return { habit,
      current: summarizeHabit(habit, history, period.current, logs, period),
      previous: summarizeHabit(habit, history, period.previous, logs, period)
    };
  }) };
}
