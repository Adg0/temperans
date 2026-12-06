import { describe, expect, it } from "vitest";
import { buildAnalyticsReport, defaultReportSelection, reportDates, reportPeriods, shiftReportSelection } from "../src/analytics-report";
import { emptyDailyLog } from "../src/log-schema";
import type { DailyLog, HabitDefinition } from "../src/types";

const base: HabitDefinition = {
  id: "habit", name: "Habit", unit: "reps", enabled: true, cadence: "daily",
  targetHistory: [{ effectiveDate: "2020-01-01", min: 10 }]
};
const log = (date: string, value?: number): [string, DailyLog] => {
  const entry = emptyDailyLog(date);
  if (value !== undefined) entry.metrics.habit = value;
  return [date, entry];
};

describe("analytics report windows", () => {
  it("opens the current Monday–Sunday week through today and navigates to the completed week", () => {
    const today = "2027-01-01";
    const selection = defaultReportSelection(today);
    const week = reportPeriods(selection, today);
    expect(week.current).toEqual({
      start: "2026-12-28", end: "2027-01-03", through: "2027-01-01"
    });
    expect(week.previous.through).toBe("2026-12-25");
    expect(reportPeriods({ ...selection, kind: "month" }, today).current.start).toBe("2027-01-01");
    const last = shiftReportSelection(selection, -1);
    expect(reportPeriods(last, today).current.through).toBe("2026-12-27");
    expect(reportPeriods(shiftReportSelection(last, 1), today)).toEqual(week);
  });

  it("compares completed months in full and caps incomplete comparisons at the previous month's end", () => {
    const selection = { kind: "month" as const, anchor: "2028-03-15" };
    expect(reportPeriods(selection, "2028-04-01").previous.through).toBe("2028-02-29");
    expect(reportPeriods(selection, "2028-03-30").previous.through).toBe("2028-02-29");
    expect(reportPeriods(selection, "2028-03-12").previous.through).toBe("2028-02-12");
    expect(shiftReportSelection(selection, 1).anchor).toBe("2028-04-01");
  });

  it("omits disabled habits and earlier history for an open comparison goal", () => {
    const dates = reportPeriods({kind: "week", anchor: "2027-01-11"}, "2027-01-12");
    expect(reportDates([{ ...base, enabled: false }], dates)).toEqual([]);
    const december = reportPeriods({kind: "week", anchor: "2027-01-04"}, "2027-01-04");
    // The prior Monday (Dec 28) comparison does not require the rest of that year.
    const requested = reportDates([{ ...base, cadence: "annual" }], december);
    expect(requested).toEqual(["2026-12-28", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]);
  });
});

describe("report metrics", () => {
  const week = reportPeriods({ kind: "week", anchor: "2026-11-23" }, "2026-12-01");
  it("keeps zero readings, respects target changes and leaves note-only, absent and untargeted days unscored", () => {
    const tracker: HabitDefinition = { ...base, type: "tracker", targetHistory: [
      { effectiveDate: "2026-11-27", max: 7 }, { effectiveDate: "2026-11-24", min: 3, max: 8 },
      { effectiveDate: "2026-11-29" }
    ] };
    const note = log("2026-11-28");
    note[1].metricNotes.habit = "Only a note";
    const logs = new Map([log("2026-11-23", 9), log("2026-11-24", 0), log("2026-11-25", 8),
      log("2026-11-27", 8), note, log("2026-11-29", 2)]);
    const stats = buildAnalyticsReport([tracker], logs, week, "UTC").habits[0].current;
    expect(stats).toMatchObject({ loggedDays: 5, eligibleDays: 7, dueGoals: 0, completedGoals: 0,
      currentStreak: 0, target: { effectiveDate: "2026-11-29" },
      measurement: { min: 0, max: 9, median: 8, latest: 2, comparable: 3, below: 1, within: 1, above: 1 } });
    expect(stats.days?.map(day => day.value)).toEqual([9, 0, 8, null, 8, null, 2]);
    expect(stats.targetChanges).toEqual([...tracker.targetHistory].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate)));
  });

  it("uses the mean of the two central readings and leaves an empty previous period without a synthetic reading", () => {
    const tracker: HabitDefinition = { ...base, type: "tracker", targetHistory: [] };
    const [result] = buildAnalyticsReport([tracker], new Map([log("2026-11-23", 10), log("2026-11-29", 12)]), week, "UTC").habits;
    expect(result.current.measurement).toMatchObject({ median: 11, comparable: 0 });
    expect(result.previous.measurement).toMatchObject({ min: null, max: null, median: null, latest: null });
    expect(reportDates([tracker], week)).toHaveLength(14);
  });

  it("uses the imported daily measurement when a companion record also has session details", () => {
    const tracker: HabitDefinition = { ...base, type: "tracker", unit: "kg" };
    const record = log("2026-11-29", 78.6);
    record[1].sessions.habit = [{ title: "Measurement detail", count: 2 }];
    const cleared = log("2026-11-28");
    cleared[1].sessions.habit = [{ title: "Measurement detail after clearing", count: 1 }];
    const stats = buildAnalyticsReport([tracker], new Map([record, cleared]), week, "UTC").habits[0].current;
    expect(stats.measurement?.median).toBe(78.6);
    expect(stats.loggedDays).toBe(1);
  });

  it("counts unlogged avoidance days as clean while counting only recorded Boolean tracker responses", () => {
    const logs = new Map([log("2026-11-23", 1), log("2026-11-24", 0)]);
    const tracker = { ...base, unit: "boolean", type: "tracker" as const };
    const avoidance = { ...base, unit: "boolean", type: "avoidance" as const, targetHistory: [{ effectiveDate: "2026-11-23" }] };
    const result = buildAnalyticsReport([tracker, avoidance], logs, week, "UTC").habits;
    expect(result[0].current).toMatchObject({ loggedDays: 2, totalVolume: 1, dueGoals: 0 });
    expect(result[0].current.measurement).toBeUndefined();
    expect(result[1].current).toMatchObject({ loggedDays: 2, completedGoals: 6, dueGoals: 7, currentStreak: 6, bestStreak: 6 });
    expect(result[1].current.days?.map(day => day.value)).toEqual([1, 0, null, null, null, null, null]);
    expect(result[1].previous.dueGoals).toBe(0);
  });

  it("uses the daily limit in effect and ends the streak immediately on a breach today", () => {
    const avoidance: HabitDefinition = { ...base, type: "avoidance", targetHistory: [
      { effectiveDate: "2026-11-24", max: 2 }, { effectiveDate: "2026-11-26", max: 1 }
    ] };
    const current = reportPeriods({ kind: "week", anchor: "2026-11-26" }, "2026-11-26");
    const logs = new Map([log("2026-11-23", 10), log("2026-11-25", 2), log("2026-11-27", 10)]);
    const summarize = () => buildAnalyticsReport([avoidance], logs, current, "UTC").habits[0].current;
    expect(summarize()).toMatchObject({ loggedDays: 1, dueGoals: 3, completedGoals: 3, currentStreak: 3, bestStreak: 3 });
    logs.set(...log("2026-11-26", 2));
    expect(summarize()).toMatchObject({ loggedDays: 2, completedGoals: 2, currentStreak: 0, bestStreak: 2 });
  });

  it("scores avoidance by the native period total and holds an open streak until the limit is exceeded", () => {
    const avoidance: HabitDefinition = { ...base, type: "avoidance", cadence: "weekly",
      targetHistory: [{ effectiveDate: "2026-11-04", max: 2 }] };
    const current = reportPeriods({ kind: "month", anchor: "2026-11-25" }, "2026-11-25");
    const logs = new Map([log("2026-11-03", 9), log("2026-11-06", 1), log("2026-11-07", 1),
      log("2026-11-23", 2), log("2026-11-28", 6)]);
    const summarize = () => buildAnalyticsReport([avoidance], logs, current, "UTC").habits[0].current;
    expect(summarize()).toMatchObject({ loggedDays: 3, dueGoals: 3, completedGoals: 3,
      currentStreak: 3, bestStreak: 3, goal: { value: 2 } });
    logs.set(...log("2026-11-25", 1));
    expect(summarize()).toMatchObject({ dueGoals: 3, completedGoals: 3, currentStreak: 0, bestStreak: 3, goal: { value: 3 } });
  });

  it("uses a weekly goal's full period for attainment but only in-month sessions for volume and active days", () => {
    const month = reportPeriods({ kind: "month", anchor: "2026-11-15" }, "2026-12-02");
    const weekly = { ...base, cadence: "weekly" as const, type: "session" as const };
    const sessions = log("2026-11-01");
    sessions[1].sessions.habit = [{ title: "First", reps: 3 }, { title: "Second", reps: 2 }];
    const logs = new Map([log("2026-10-31", 5), sessions, log("2026-11-29", 10), log("2026-11-30", 6)]);
    const requested = reportDates([weekly, base, weekly], month);
    expect(new Set(requested).size).toBe(requested.length);
    expect(requested[0]).toBe("2026-09-28");
    const stats = buildAnalyticsReport([weekly], logs, month, "UTC").habits[0].current;
    expect(stats).toMatchObject({ completedGoals: 2, dueGoals: 5, totalVolume: 21, averageActiveDay: 7,
      activeDays: 3, averageCadence: 4, goal: { start: "2026-11-30", end: "2026-12-06", value: 6 } });
  });

  it("excludes pre-effective activity and keeps an unfinished native monthly goal out of weekly consistency", () => {
    const habit: HabitDefinition = { ...base, cadence: "monthly", targetHistory: [{ effectiveDate: "2026-11-20", min: 100 }] };
    const logs = new Map([log("2026-11-12", 99), log("2026-11-20", 15), log("2026-11-26", 25)]);
    const stats = buildAnalyticsReport([habit], logs, week, "UTC").habits[0].current;
    expect(stats).toMatchObject({ totalVolume: 25, completedGoals: 0, dueGoals: 0, averageCadence: null,
      goal: { start: "2026-11-01", end: "2026-11-30", value: 40 } });
  });

  it("keeps Sunday's weekly goal open through Sunday, then records it as due on Monday", () => {
    const weekly: HabitDefinition = { ...base, cadence: "weekly" };
    const selection = { kind: "week" as const, anchor: "2026-11-29" };
    const logs = new Map([log("2026-11-27", 10)]);
    const sunday = buildAnalyticsReport([weekly], logs, reportPeriods(selection, "2026-11-29"), "UTC");
    const monday = buildAnalyticsReport([weekly], logs, reportPeriods(selection, "2026-11-30"), "UTC");
    expect(sunday.habits[0].current).toMatchObject({ dueGoals: 0, goal: { value: 10 } });
    expect(monday.habits[0].current).toMatchObject({ dueGoals: 1, completedGoals: 1 });
    const bounded = { ...weekly, targetHistory: [{ effectiveDate: "2020-01-01", min: 5, max: 12 }] };
    expect(buildAnalyticsReport([bounded], logs, reportPeriods(selection, "2026-11-29"), "UTC")
      .habits[0].current.currentStreak).toBe(0);
  });
});
