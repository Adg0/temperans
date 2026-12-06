import { App, normalizePath } from "obsidian";
import type { HabitStore } from "./data";
import { reportComparison } from "./analytics-comparison";
import type { AnalyticsReport, HabitReport } from "./analytics-report";
import { isBooleanUnit } from "./habit-options";

export type AnalyticsExportFormat = "json" | "csv";

function periodMetadata({ period, timezone }: AnalyticsReport) {
  return {
    kind: period.kind,
    ...(period.kind === "year" ? { year: Number(period.current.start.slice(0, 4)) } : {}),
    ...period.current,
    timezone,
    comparison: period.previous
  };
}

type ExportRow = Record<string, string | number | object | null | undefined>;

function exportRow(entry: HabitReport, report: AnalyticsReport): ExportRow {
  const { habit, current } = entry;
  const tracker = habit.type === "tracker";
  const boolean = isBooleanUnit(habit.unit);
  const measurement = current.measurement;
  const comparison = reportComparison(entry, report.period);
  const unit = habit.displayFormat === "duration" || habit.id === "sleep" ? "minutes" : habit.unit;
  return {
    habitId: habit.id,
    habitName: habit.name,
    category: report.category === undefined ? habit.category : undefined,
    type: habit.type ?? "metric",
    cadence: habit.cadence,
    unit,
    configuredUnit: unit !== habit.unit ? habit.unit : undefined,
    eligibleDays: current.eligibleDays,
    loggedDays: current.loggedDays,
    targetMin: current.target?.min,
    targetMax: current.target?.max,
    targetChanges: current.targetChanges.length ? current.targetChanges : undefined,
    ...(tracker ? {} : {
      completedGoals: current.completedGoals,
      dueGoals: current.dueGoals,
      consistencyPercent: current.dueGoals ? Number((100 * current.completedGoals / current.dueGoals).toFixed(2)) : undefined,
      ...(report.period.kind === "year" ? { currentStreak: current.currentStreak, bestStreak: current.bestStreak } : {}),
      goalValue: current.goal?.value,
      goalStart: current.goal?.start,
      goalEnd: current.goal?.end
    }),
    ...(!tracker && !boolean ? {
      totalVolume: current.totalVolume,
      activeDays: current.activeDays,
      averageActiveDay: current.activeDays ? current.averageActiveDay : undefined,
      averageCadencePeriod: current.averageCadence ?? undefined,
      peakValue: current.peakValue ?? undefined,
      peakDate: current.peakDate ?? undefined
    } : {}),
    ...(tracker && boolean ? { yesDays: current.totalVolume, noDays: current.loggedDays - current.totalVolume } : {}),
    ...(measurement ? {
      observedMin: measurement.min ?? undefined,
      observedMax: measurement.max ?? undefined,
      median: measurement.median ?? undefined,
      latest: measurement.latest ?? undefined,
      comparableDays: measurement.comparable,
      withinTargetDays: measurement.within,
      belowTargetDays: measurement.below,
      aboveTargetDays: measurement.above
    } : {}),
    ...(comparison ? {
      comparisonMetric: comparison.metric,
      comparisonCurrent: comparison.current,
      comparisonPrevious: comparison.previous,
      comparisonChange: comparison.delta
    } : {}),
    dailyEntries: current.days
  };
}

export function buildAnalyticsJson(summary: AnalyticsReport): string {
  return JSON.stringify({
    format: "temperans-analytics-summary",
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    period: periodMetadata(summary),
    category: summary.category,
    habits: summary.habits.map(entry => exportRow(entry, summary))
  }, null, 2);
}

function csvCell(value: ExportRow[string]): string {
  const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildAnalyticsCsv(summary: AnalyticsReport): string {
  const rows = summary.habits.map(entry => exportRow(entry, summary));
  const columns = new Set(["habitId", "habitName"]);
  for (const row of rows) {
    for (const key of Object.keys(row)) if (row[key] != null) columns.add(key);
  }
  const headers = [...columns];
  return [
    headers.join(","),
    ...rows.map(row => headers.map(column => csvCell(row[column])).join(","))
  ].join("\r\n");
}

export async function saveAnalyticsExport(
  app: App,
  store: HabitStore,
  summary: AnalyticsReport,
  format: AnalyticsExportFormat
): Promise<string> {
  const exportFolder = normalizePath(`${store.folderPath}/Analytics Exports`);
  if (!await app.vault.adapter.exists(exportFolder)) {
    try {
      await app.vault.createFolder(exportFolder);
    } catch (error) {
      if (!await app.vault.adapter.exists(exportFolder)) throw error;
    }
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = `Temperans-Analytics-${summary.period.kind}-${summary.period.current.start}-${timestamp}`;
  const path = normalizePath(`${exportFolder}/${name}.${format}`);
  const content = format === "json" ? buildAnalyticsJson(summary) : buildAnalyticsCsv(summary);
  await app.vault.create(path, content);
  if (format === "csv") {
    const metadataPath = normalizePath(`${exportFolder}/${name}.metadata.json`);
    const metadata = {
      format: "temperans-analytics-csv-metadata",
      schemaVersion: 2,
      period: periodMetadata(summary),
      category: summary.category,
      dataFile: path.slice(path.lastIndexOf("/") + 1)
    };
    await app.vault.create(metadataPath, JSON.stringify(metadata, null, 2));
  }
  return path;
}

