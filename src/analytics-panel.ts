import { App, setIcon } from "obsidian";
import { reportComparison } from "./analytics-comparison";
import { shiftReportSelection, type AnalyticsReport, type HabitReport, type ReportKind, type ReportSelection, type ReportStats } from "./analytics-report";
import { loadAnalyticsReport } from "./analytics-report-loader";
import { renderAnalyticsShareActions } from "./analytics-share";
import type { HabitStore } from "./data";
import { addDays } from "./date";
import { categoryFilterValue } from "./dashboard/filter";
import { cadenceLabel, formatTotalVolume, formatValue, targetLabel } from "./dashboard/format";
import { groupByHabitCategory } from "./habit-category";
import { isBooleanUnit } from "./habit-options";
import type { HabitDefinition, TargetVersion } from "./types";

const periods = { week: "Week", month: "Month", year: "Year" } as const;
const units = { daily: "day", weekly: "week", monthly: "month", quarterly: "quarter", annual: "year" } as const;
const fullDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const signedNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const asDate = (iso: string) => new Date(`${iso}T12:00:00Z`);

function periodLabel(kind: ReportKind, start: string, end: string): string {
  if (kind === "year") return start.slice(0, 4);
  if (kind === "month") return monthName.format(asDate(start));
  return fullDate.formatRange(asDate(start), asDate(end));
}

/** Mount once so keyboard focus stays on the selected control as the report changes. */
export function mountAnalyticsReport(container: HTMLElement, header: HTMLElement, app: App, store: HabitStore, showPeakDate = true): () => void {
  const share = header.createDiv({ cls: "temperans-report-share" });
  const toolbar = container.createDiv({ cls: "temperans-report-toolbar" });
  const modes = toolbar.createDiv({ cls: "temperans-report-modes", attr: { role: "group", "aria-label": "Report period" } });
  const nav = toolbar.createDiv({ cls: "temperans-report-navigation" });
  const previous = nav.createEl("button", { attr: { type: "button", "aria-label": "Previous report" } });
  setIcon(previous, "chevron-left");
  const label = nav.createSpan({ cls: "temperans-report-period", attr: { "aria-live": "polite" } });
  const next = nav.createEl("button", { attr: { type: "button", "aria-label": "Next report" } });
  setIcon(next, "chevron-right");
  const caption = container.createDiv({ cls: "temperans-report-caption" });
  const context = caption.createDiv({ cls: "temperans-report-context", attr: { role: "status" } });
  const category = caption.createEl("select", { attr: { "aria-label": "Filter report by category" } });
  category.hidden = true;
  const content = container.createDiv();
  const buttons = new Map<ReportKind, HTMLButtonElement>();
  let selection: ReportSelection | undefined;
  let request: AbortController | undefined;
  let today: string | undefined;
  let chosenCategory = "";

  for (const kind of Object.keys(periods) as ReportKind[]) {
    const button = modes.createEl("button", { text: periods[kind], attr: { type: "button" } });
    buttons.set(kind, button);
    button.onclick = () => {
      if (selection && selection.kind !== kind) void load({ kind, anchor: selection.anchor });
    };
  }
  previous.onclick = () => { if (selection) void load(shiftReportSelection(selection, -1)); };
  next.onclick = () => { if (selection) void load(shiftReportSelection(selection, 1)); };

  function updateControls(): void {
    for (const [kind, button] of buttons) {
      button.disabled = !selection;
      button.setAttribute("aria-pressed", String(kind === (selection?.kind ?? "week")));
    }
    previous.disabled = !selection;
    next.disabled = !selection || !today || shiftReportSelection(selection, 1).anchor > today;
  }

  async function load(chosen?: ReportSelection): Promise<void> {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    selection = chosen;
    updateControls();
    share.empty();
    content.empty();
    category.disabled = true;
    label.setText("");
    context.setText("Loading report…");
    try {
      const report = await loadAnalyticsReport(store, chosen, controller.signal);
      if (controller.signal.aborted) return;
      const { kind, current, previous: comparison } = report.period;
      today = report.period.today;
      // The current week can begin in the previous month. Switching to Month should still show today.
      selection = { kind, anchor: current.through === today ? today : chosen?.anchor ?? current.start };
      updateControls();
      label.setText(periodLabel(kind, current.start, current.end));
      const currentRange = fullDate.formatRange(asDate(current.start), asDate(current.through));
      const previousRange = fullDate.formatRange(asDate(comparison.start), asDate(comparison.through));
      context.setText(`${currentRange} compared with ${previousRange}`);
      const groups = new Map(groupByHabitCategory(report.habits, entry => entry.habit.category)
        .map(group => [categoryFilterValue(group.items[0].habit.category), group]));
      category.empty();
      category.hidden = groups.size < 2;
      if (category.hidden || !groups.has(chosenCategory)) chosenCategory = "";
      if (!category.hidden) {
        category.createEl("option", { text: "All categories", attr: { value: "" } });
        for (const [key, group] of groups) category.createEl("option", { text: group.label, attr: { value: key } });
        category.value = chosenCategory;
      }
      category.disabled = false;
      const showCategory = (): void => {
        const group = groups.get(chosenCategory);
        const visible = group ? { ...report, category: group.label, habits: group.items } : report;
        content.empty();
        share.empty();
        if (visible.habits.length) renderAnalyticsShareActions(share, app, store, visible);
        renderAnalyticsPanel(content, visible, showPeakDate);
      };
      category.onchange = () => {
        chosenCategory = category.value;
        showCategory();
      };
      showCategory();
    } catch (error) {
      if (controller.signal.aborted) return;
      context.setText(error instanceof Error ? error.message : "Could not load report.");
      content.createEl("button", { text: "Retry", attr: { type: "button" } }).onclick = () => { void load(chosen); };
    }
  }
  void load();
  return () => request?.abort();
}

export function renderAnalyticsPanel(container: HTMLElement, report: AnalyticsReport, showPeakDate = true): void {
  if (!report.habits.length) {
    container.createEl("p", { text: "No enabled habits found in Settings.md." });
    return;
  }
  const grid = container.createDiv({ cls: "temperans-analytics-grid" });
  for (const group of groupByHabitCategory(report.habits, entry => entry.habit.category)) {
    const category = group.label || report.category;
    if (category) {
      const heading = grid.createDiv({ cls: "temperans-analytics-group" });
      heading.createEl("h3", { text: category });
      const scored = group.items.filter(entry => entry.habit.type !== "tracker" && entry.current.dueGoals > 0);
      if (scored.length) {
        const total = scored.reduce((sum, entry) => sum + entry.current.completedGoals / entry.current.dueGoals, 0);
        heading.createSpan({ text: `${Math.round(100 * total / scored.length)}% average consistency` });
      }
    }
    for (const entry of group.items) renderHabitCard(grid, entry, report, showPeakDate);
  }
}

function renderHabitCard(grid: HTMLElement, entry: HabitReport, report: AnalyticsReport, showPeakDate: boolean): void {
  const { habit, current } = entry;
  const card = grid.createEl("section", { cls: "temperans-analytics-card" });
  const header = card.createDiv({ cls: "temperans-analytics-card-header" });
  header.createEl("h3", { text: habit.name });
  header.createSpan({ text: habit.cadence, cls: "temperans-analytics-cadence-badge" });
  if (!current.eligibleDays) {
    card.createDiv({ cls: "temperans-analytics-label", text: "Tracking starts after this period." });
    return;
  }
  const metrics = card.createDiv({ cls: "temperans-analytics-metrics" });
  if (habit.type === "tracker") renderMeasurements(metrics, entry);
  else renderGoals(metrics, entry, report.period, showPeakDate);

  const comparison = reportComparison(entry, report.period);
  if (comparison) {
    const { metric, delta } = comparison;
    if (metric === "consistency" || metric === "yesRate") {
      const details = metrics.createEl("details", { cls: "temperans-report-comparison" });
      const summary = details.createEl("summary", { cls: "temperans-analytics-row" });
      summary.createSpan({ cls: "temperans-analytics-label", text: metric === "consistency" ? "Consistency change" : "Yes rate change" });
      summary.createSpan({ cls: "temperans-analytics-val", text: `${signedNumber.format(delta)}%` });
      const rateValue = (stats: ReportStats, rate: number) => {
        const numerator = metric === "consistency" ? stats.completedGoals : stats.totalVolume;
        const denominator = metric === "consistency" ? stats.dueGoals : stats.loggedDays;
        return `${numerator} of ${denominator} · ${number.format(rate)}%`;
      };
      addRow(details, "Previous", rateValue(entry.previous, comparison.previous));
      addRow(details, "Current", rateValue(current, comparison.current));
    } else {
      const labels = { median: "Median change", volume: "Volume change", dailyAverage: "Daily average change" };
      const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
      const value = formatValue(Math.abs(delta), habit.unit, habit);
      addRow(metrics, labels[metric], `${sign}${value}${metric === "dailyAverage" ? "/day" : ""}`);
    }
  }

  if (current.measurement && current.loggedDays) {
    const extra = detailRows(card, "Measurement details");
    const { median, latest, comparable, below, above } = current.measurement;
    if (median !== null) addRow(extra, "Median", formatValue(median, habit.unit, habit));
    if (latest !== null) addRow(extra, "Latest reading", formatValue(latest, habit.unit, habit));
    if (comparable) addRow(extra, "Outside target", `${below} below · ${above} above`);
  }
  if (current.targetChanges.length) {
    const history = detailRows(card, "Target history");
    for (const target of current.targetChanges) {
      const text = habit.type === "tracker" ? referenceLabel(target, habit) : targetLabel(target, habit);
      addRow(history, fullDate.format(asDate(target.effectiveDate)), text);
    }
  }
  if (current.days) {
    const days = detailRows(card, "Daily entries");
    const values = new Map(current.days.map(day => [day.date, day.value]));
    const { start, end, through } = report.period.current;
    const missing = habit.type === "avoidance" ? "No occurrence logged" : "Unlogged";
    for (let date = start; date <= end; date = addDays(date, 1)) {
      const value = values.get(date);
      const display = date > through ? "Upcoming" : value === undefined ? "Before tracking"
        : value === null ? missing : formatValue(value, habit.unit, habit);
      addRow(days, weekday.format(asDate(date)), display);
    }
  }
}

function renderMeasurements(rows: HTMLElement, { habit, current }: HabitReport): void {
  const { measurement, target, loggedDays, eligibleDays } = current;
  if (measurement) {
    if (target?.min !== undefined || target?.max !== undefined) addRow(rows, "Reference target", referenceLabel(target, habit));
    const { min, max, comparable } = measurement;
    if (min !== null && max !== null) addRow(rows, "Observed range", formatRange(min, max, habit));
    if (comparable) {
      const days = comparable === loggedDays ? countLabel(comparable, "logged day") : `${countLabel(comparable, "day")} with a target`;
      addRow(rows, "Within target", `${measurement.within} of ${days}`);
    }
  } else if (loggedDays) {
    addRow(rows, "Recorded responses", `${current.totalVolume} yes · ${loggedDays - current.totalVolume} no`);
  }
  addRow(rows, "Days recorded", `${loggedDays} of ${eligibleDays}`);
}

function renderGoals(rows: HTMLElement, { habit, current }: HabitReport, period: AnalyticsReport["period"], showPeakDate: boolean): void {
  const { kind } = period;
  const unit = units[habit.cadence];
  const bool = isBooleanUnit(habit.unit);
  if (!bool) {
    if (unit === "day" && current.target && (habit.type === "avoidance" || current.target.min !== undefined || current.target.max !== undefined)) {
      addRow(rows, habit.type === "avoidance" ? "Daily limit" : "Daily goal", targetLabel(current.target, habit));
    }
    const showGoal = unit === kind || kind === "week" || (kind === "month" && unit !== "week");
    if (current.goal && showGoal) {
      const { value, target, start, end } = current.goal;
      const periodName = unit === kind ? "" : ` · ${fullDate.formatRange(asDate(start), asDate(end))}`;
      addRow(rows, `${cadenceLabel(habit.cadence)} goal${periodName}`, `${formatValue(value, habit.unit, habit)} / ${targetLabel(target, habit)}`);
    }
    if (kind === "year" || unit !== kind || !current.goal) addRow(rows, "Total volume", formatTotalVolume(current.totalVolume, habit.unit, habit));
    if (current.activeDays) {
      const days = habit.cadence === "daily" ? "" : ` (${countLabel(current.activeDays, "active day")})`;
      addRow(rows, "Avg / active day", `${formatValue(current.averageActiveDay, habit.unit, habit)}${days}`);
    }
    if (kind === "year" && unit !== "day" && current.averageCadence !== null) {
      addRow(rows, `Avg / ${unit}`, formatValue(current.averageCadence, habit.unit, habit));
    }
  }
  if (current.dueGoals) {
    const label = habit.type === "avoidance" ? "Within limit" : unit === "day" ? "Daily goals met" : `${cadenceLabel(habit.cadence)} goals met`;
    addRow(rows, label, `${current.completedGoals} of ${countLabel(current.dueGoals, unit)} (${Math.round(100 * current.completedGoals / current.dueGoals)}%)`);
  } else if (bool && current.goal) {
    addRow(rows, `${cadenceLabel(habit.cadence)} goal`, "In progress");
  }
  if (habit.type === "avoidance" || bool) addRow(rows, "Days recorded", `${current.loggedDays} of ${current.eligibleDays}`);
  if (kind === "year") {
    if (!bool && current.peakValue !== null && current.peakDate) {
      const date = showPeakDate ? ` (${fullDate.format(asDate(current.peakDate))})` : "";
      addRow(rows, "Single-day peak", `${formatValue(current.peakValue, habit.unit, habit)}${date}`);
    }
    addRow(rows, period.current.through < period.today ? "Streak at period end" : "Current streak", countLabel(current.currentStreak, unit));
    addRow(rows, "Best streak", countLabel(current.bestStreak, unit));
  }
}

function countLabel(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function referenceLabel(target: TargetVersion, habit: HabitDefinition): string {
  if (target.min !== undefined && target.max !== undefined) return formatRange(target.min, target.max, habit);
  if (target.min !== undefined) return `At least ${formatValue(target.min, habit.unit, habit)}`;
  if (target.max !== undefined) return `Up to ${formatValue(target.max, habit.unit, habit)}`;
  return "No reference target";
}

function formatRange(min: number, max: number, habit: HabitDefinition): string {
  const low = formatValue(min, habit.unit, habit);
  if (min === max) return low;
  const high = formatValue(max, habit.unit, habit);
  const firstSpace = low.indexOf(" ");
  const suffix = low.slice(firstSpace);
  if (firstSpace > 0 && !/\d/.test(suffix) && high.slice(high.indexOf(" ")) === suffix) {
    return `${low.slice(0, firstSpace)}–${high}`;
  }
  return `${low} – ${high}`;
}

function detailRows(parent: HTMLElement, title: string): HTMLElement {
  const details = parent.createEl("details", { cls: "temperans-report-details" });
  details.createEl("summary", { text: title });
  return details.createDiv({ cls: "temperans-analytics-metrics" });
}

function addRow(parent: HTMLElement, label: string, value: string): void {
  const row = parent.createDiv({ cls: "temperans-analytics-row" });
  row.createSpan({ text: label, cls: "temperans-analytics-label" });
  row.createSpan({ text: value, cls: "temperans-analytics-val" });
}
