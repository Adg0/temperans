import { addDays } from "./date";
import { earliestEffectiveDate, evaluatePeriodGoal, evaluationStatus, periodBounds, targetForDate, valueForHabit } from "./evaluation";
import { DailyLog, HabitDefinition } from "./types";
import { isBooleanUnit } from "./habit-options";
import { Measurements, type MeasurementStats } from "./measurements";

export interface HabitAnalytics {
  habit: HabitDefinition;
  totalDays: number;
  activeDays: number;
  completedDays: number;
  partialDays: number;
  missedDays: number;
  consistencyRate: number;
  totalVolume: number;
  averageAllDays: number;
  averageActiveDays: number;
  peakValue: number;
  peakDate: string | null;
  currentStreak: number;
  bestStreak: number;
  totalPeriods?: number;
  completedPeriods?: number;
  elapsedPeriods?: number;
  completedElapsedPeriods?: number;
  activePeriodInProgress?: boolean;
  activePeriodCompleted?: boolean;
  periodAverage?: number;
  bestPeriodValue?: number;
  measurement?: MeasurementStats;
}

export function calculateHabitAnalytics(
  habit: HabitDefinition,
  dates: string[],
  logs: Map<string, DailyLog>,
  today: string
): HabitAnalytics {
  const tracker = habit.type === "tracker";
  const readings = tracker && !isBooleanUnit(habit.unit) ? new Measurements() : undefined;
  const firstTarget = earliestEffectiveDate(habit);
  // Trackers may have readings that predate their first optional reference.
  const effectiveStart = tracker && firstTarget
    ? dates.find(d => d < firstTarget && d <= today && logs.get(d)?.metrics[habit.id] !== undefined) ?? firstTarget
    : firstTarget;
  const eligibleDates = dates.filter((d) => d <= today && (!effectiveStart || d >= effectiveStart));
  const totalDays = eligibleDates.length;

  let activeDays = 0;
  let completedDays = 0;
  let partialDays = 0;
  let missedDays = 0;
  let totalVolume = 0;
  let peakValue = 0;
  let peakDate: string | null = null;

  const dayComplete = new Map<string, boolean>();

  for (const date of eligibleDates) {
    const log = logs.get(date);
    const value = log ? valueForHabit(log, habit) : 0;
    const target = targetForDate(habit, date);
    const complete = tracker ? log?.metrics[habit.id] !== undefined : evaluationStatus(value, target, habit) === "complete";

    dayComplete.set(date, complete);

    if (tracker && !complete) continue;
    if (tracker || value > 0) activeDays++;
    if (complete) completedDays++;
    else if (habit.type !== "avoidance" && value > 0) partialDays++;
    else missedDays++;
    readings?.add(value, target);

    totalVolume += value;

    if (value > peakValue || (tracker && peakDate === null)) {
      peakValue = value;
      peakDate = date;
    }
  }

  // Calculate best streak for this habit
  let bestStreak = 0;
  let currentRun = 0;
  for (const date of eligibleDates) {
    if (dayComplete.get(date)) {
      currentRun += 1;
      if (currentRun > bestStreak) bestStreak = currentRun;
    } else {
      currentRun = 0;
    }
  }

  // Calculate current streak for this habit
  const todayComplete = dayComplete.get(today) === true;
  const through = eligibleDates.at(-1) ?? today;
  // A slip already recorded today breaks a clean streak immediately.
  let cursor = habit.type === "avoidance" || through < today ? through : todayComplete ? today : addDays(today, -1);
  let currentStreak = 0;
  while (cursor >= (eligibleDates[0] ?? today)) {
    if (dayComplete.get(cursor)) {
      currentStreak += 1;
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }

  const averageAllDays = totalDays > 0 ? Math.round((totalVolume / totalDays) * 100) / 100 : 0;
  const averageActiveDays = activeDays > 0 ? Math.round((totalVolume / activeDays) * 100) / 100 : 0;
  const consistencyRate = totalDays > 0 ? Math.round((completedDays / totalDays) * 100) / 100 : 0;

  const result: HabitAnalytics = {
    habit,
    totalDays,
    activeDays,
    completedDays,
    partialDays,
    missedDays,
    consistencyRate,
    totalVolume: Math.round(totalVolume * 100) / 100,
    averageAllDays,
    averageActiveDays,
    peakValue: Math.round(peakValue * 100) / 100,
    peakDate,
    currentStreak,
    bestStreak
  };

  if (readings) result.measurement = readings.summary();

  // Evaluate each period once, at its latest eligible date.
  if (!tracker && habit.cadence !== "daily" && eligibleDates.length > 0) {
    const periods = new Map<string, string>();
    for (const date of eligibleDates) periods.set(periodBounds(date, habit.cadence).startDate, date);

    let completedPeriods = 0;
    let elapsedPeriods = 0;
    let completedElapsedPeriods = 0;
    let activePeriodInProgress = false;
    let activePeriodCompleted = false;
    let bestPeriodValue = 0;
    let currentPeriodStreak = 0;
    let bestPeriodStreak = 0;
    const periodCount = periods.size;

    for (const latestDate of [...periods.values()].sort()) {
      const evaluation = evaluatePeriodGoal(habit, latestDate, logs);
      if (evaluation.value > bestPeriodValue) bestPeriodValue = evaluation.value;
      const isPeriodComplete = evaluation.status === "complete";
      if (isPeriodComplete) completedPeriods += 1;

      const isElapsed = evaluation.endDate < today && (habit.type !== "avoidance" || evaluation.endDate <= through);
      if (isPeriodComplete) {
        // The total can still exceed the ceiling during an open avoidance period.
        if (habit.type !== "avoidance" || isElapsed) {
          currentPeriodStreak++;
          bestPeriodStreak = Math.max(bestPeriodStreak, currentPeriodStreak);
        }
      } else if (isElapsed || habit.type === "avoidance") {
        currentPeriodStreak = 0;
      }
      if (isElapsed) {
        elapsedPeriods += 1;
        if (isPeriodComplete) completedElapsedPeriods += 1;
      } else {
        activePeriodInProgress = true;
        if (isPeriodComplete) activePeriodCompleted = true;
      }
    }

    result.totalPeriods = periodCount;
    result.completedPeriods = completedPeriods;
    result.elapsedPeriods = elapsedPeriods;
    result.completedElapsedPeriods = completedElapsedPeriods;
    result.activePeriodInProgress = activePeriodInProgress;
    result.activePeriodCompleted = activePeriodCompleted;
    result.periodAverage = periodCount > 0 ? Math.round((totalVolume / periodCount) * 100) / 100 : 0;
    result.bestPeriodValue = Math.round(bestPeriodValue * 100) / 100;

    result.currentStreak = currentPeriodStreak;
    result.bestStreak = bestPeriodStreak;

    if (elapsedPeriods > 0) {
      result.consistencyRate = Math.round((completedElapsedPeriods / elapsedPeriods) * 100) / 100;
    } else {
      result.consistencyRate = habit.type !== "avoidance" && completedPeriods > 0 ? 1 : 0;
    }
  }

  return result;
}

export function calculateAllHabitsAnalytics(
  habits: HabitDefinition[],
  dates: string[],
  logs: Map<string, DailyLog>,
  today: string
): Map<string, HabitAnalytics> {
  const result = new Map<string, HabitAnalytics>();
  for (const habit of habits.filter((h) => h.enabled)) {
    result.set(habit.id, calculateHabitAnalytics(habit, dates, logs, today));
  }
  return result;
}
