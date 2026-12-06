import { afterEach, expect, it, vi } from "vitest";
import { buildAnalyticsCsv, buildAnalyticsJson, saveAnalyticsExport } from "../src/analytics-export";
import { loadAnalyticsReport } from "../src/analytics-report-loader";
import { emptyDailyLog } from "../src/log-schema";
import type { DailyLog, HabitDefinition } from "../src/types";
import type { HabitStore } from "../src/data";
import type { App } from "obsidian";

const weight: HabitDefinition = {
  id: "weight", name: "Body weight", type: "tracker", unit: "kg", enabled: true,
  cadence: "daily", targetHistory: [{ effectiveDate: "2025-12-01", min: 72, max: 74 }]
};

function fixture() {
  const reps: HabitDefinition = {
    ...weight, id: "pullups", name: 'Pull-ups, "wide grip"', type: "metric",
    unit: "reps", cadence: "weekly", targetHistory: [{ effectiveDate: "2025-12-01", min: 50 }]
  };
  const logs = new Map<string, DailyLog>();
  for (const [day, kg, count] of [
    ["2025-12-22", 73, 30], ["2025-12-30", 74.2, 20], ["2026-01-03", 72, 40]
  ] as const) {
    const log = emptyDailyLog(day);
    log.metrics = { weight: kg, pullups: count };
    log.metricNotes = { weight: "private remark" };
    logs.set(day, log);
  }
  return {
    loadSettings: async () => ({ timezone: "Africa/Nairobi", habits: [weight, reps] }),
    logsForDates: vi.fn(async (dates: Iterable<string>) => {
      const requested = new Set(dates);
      return new Map([...logs].filter(([day]) => requested.has(day)));
    })
  };
}

afterEach(() => vi.useRealTimers());

it("shares the current week through today in the vault timezone when no period was selected", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-01-04T22:00:00Z")); // Already Monday in Nairobi.
  const report = await loadAnalyticsReport(fixture());
  expect(JSON.parse(buildAnalyticsJson(report)).period).toMatchObject({
    kind: "week", start: "2026-01-05", through: "2026-01-05", end: "2026-01-11",
    comparison: { start: "2025-12-29", through: "2025-12-29" }
  });
});

it("shares the displayed week across calendar years using one indexed read", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-01-04T22:00:00Z")); // Monday in Nairobi.
  const store = fixture();
  const report = await loadAnalyticsReport(store, { kind: "week", anchor: "2026-01-03" });
  expect(store.logsForDates).toHaveBeenCalledTimes(1);
  const dates = [...store.logsForDates.mock.calls[0][0]];
  expect(dates.length).toBe(new Set(dates).size);
  expect(report.period.current).toMatchObject({ start: "2025-12-29", through: "2026-01-04" });
  const json = JSON.parse(buildAnalyticsJson(report));
  expect(json.period).toMatchObject({
    start: "2025-12-29", through: "2026-01-04", kind: "week", timezone: "Africa/Nairobi",
    comparison: { start: "2025-12-22", through: "2025-12-28" }
  });
  expect(json.habits[0]).toMatchObject({ observedMin: 72, observedMax: 74.2, withinTargetDays: 1, comparableDays: 2, comparisonMetric: "median" });
  expect(json.habits[0]).not.toHaveProperty("totalVolume");
  expect(json.habits[1]).toMatchObject({ totalVolume: 60, activeDays: 2, completedGoals: 1, dueGoals: 1, comparisonChange: 30 });
  const csv = buildAnalyticsCsv(report);
  expect(csv).toContain('"Pull-ups, ""wide grip"""');
  expect(csv.split("\r\n")[0]).not.toContain("timezone");
  expect(csv).not.toContain("private remark");
  expect(JSON.stringify(json)).not.toContain("private remark");
  const writes = new Map<string, string>();
  const app = { vault: { adapter: { exists: async () => true }, create: (path: string, text: string) => writes.set(path, text) } };
  const saved = await saveAnalyticsExport(app as unknown as App, { folderPath: "Habits" } as HabitStore, report, "csv");
  expect(writes.get(saved)).toBe(csv);
  expect(JSON.parse(writes.get(saved.replace(/\.csv$/, ".metadata.json"))!).period).toEqual(json.period);
  expect(store.logsForDates).toHaveBeenCalledTimes(1);
});

it("compares December 1–6 with November 1–6 using the difference between the two consistency rates", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-12-06T12:00:00Z"));
  const habit: HabitDefinition = { id: "walk", name: "Walk", unit: "boolean", cadence: "daily", enabled: true,
    targetHistory: [{ effectiveDate: "2026-11-01" }] };
  const logs = new Map<string, DailyLog>();
  for (const date of ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-07",
    "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"]) {
    const log = emptyDailyLog(date);
    log.metrics.walk = 1;
    logs.set(date, log);
  }
  const report = await loadAnalyticsReport({
    loadSettings: async () => ({ timezone: "UTC", habits: [habit] }),
    logsForDates: async () => logs
  }, { kind: "month", anchor: "2026-12-06" });
  const { period, habits } = JSON.parse(buildAnalyticsJson(report));
  expect(period).toMatchObject({ start: "2026-12-01", through: "2026-12-06", comparison: { start: "2026-11-01", through: "2026-11-06" } });
  const [row] = habits;
  expect(row.comparisonCurrent).toBeCloseTo(100 * 4 / 6);
  expect(row.comparisonPrevious).toBeCloseTo(100 * 5 / 6);
  expect(row.comparisonChange).toBeCloseTo(-100 / 6);
});

it("exports Boolean tracker responses and labels legacy duration totals in minutes", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-12-06T12:00:00Z"));
  const response: HabitDefinition = { ...weight, id: "mood", unit: "boolean", targetHistory: [{ effectiveDate: "2026-10-01" }] };
  const sleep: HabitDefinition = { ...weight, id: "sleep", type: "metric", unit: "hours", displayFormat: "duration",
    targetHistory: [{ effectiveDate: "2026-10-01", min: 420 }] };
  const day = "2026-11-04";
  const log = emptyDailyLog(day);
  log.metrics = { mood: 0, sleep: 420 };
  const report = await loadAnalyticsReport({
    loadSettings: async () => ({ timezone: "UTC", habits: [response, sleep] }),
    logsForDates: async () => new Map([[day, log]])
  }, { kind: "month", anchor: day });
  const { habits } = JSON.parse(buildAnalyticsJson(report));
  expect(habits[0]).toMatchObject({ loggedDays: 1, yesDays: 0, noDays: 1 });
  expect(habits[0]).not.toHaveProperty("consistencyPercent");
  expect(habits[1]).toMatchObject({ totalVolume: 420, unit: "minutes", configuredUnit: "hours" });
  expect(habits[1]).not.toHaveProperty("comparisonChange");
});
