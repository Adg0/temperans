import { buildAnalyticsReport, defaultReportSelection, reportDates, reportPeriods } from "./analytics-report";
import type { AnalyticsReport, ReportSelection } from "./analytics-report";
import { checkAbort } from "./async";
import type { HabitStore } from "./data";
import { todayInZone } from "./date";
import type { DailyLog } from "./types";

export async function loadAnalyticsReport(
  store: Pick<HabitStore, "loadSettings" | "logsForDates">,
  selection?: ReportSelection,
  signal?: AbortSignal
): Promise<AnalyticsReport> {
  checkAbort(signal);
  const { habits, timezone } = await store.loadSettings();
  checkAbort(signal);
  const today = todayInZone(timezone);
  const periods = reportPeriods(selection ?? defaultReportSelection(today), today);
  const dates = reportDates(habits, periods);
  const logs = dates.length ? await store.logsForDates(dates, signal) : new Map<string, DailyLog>();
  checkAbort(signal);
  return buildAnalyticsReport(habits, logs, periods, timezone);
}
