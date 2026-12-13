import { expect, it, vi } from "vitest";
import { evaluateDailyLog } from "../src/evaluation";
import { calculateHabitAnalytics } from "../src/analytics";
import { buildAnalyticsReport, reportPeriods } from "../src/analytics-report";
import { emptyDailyLog } from "../src/log-schema";
import type { HabitDefinition } from "../src/types";
import { categoryFilterValue } from "../src/dashboard/filter";
import type { WidgetContext } from "../src/dashboard/types";
import { StatsWidget } from "../src/dashboard/widgets/stats-widget";
import { CalendarWidget } from "../src/dashboard/widgets/calendar-widget";
import { DayDetailWidget } from "../src/dashboard/widgets/day-detail-widget";
import { PeriodGoalsWidget } from "../src/dashboard/widgets/period-goals-widget";
import { Element } from "./helpers/obsidian-ui";

vi.mock("obsidian", () => import("./helpers/obsidian-ui"));

function fixture() {
  const dates = ["2026-03-01", "2026-03-02", "2026-03-03"];
  const goal: HabitDefinition = { id: "walk", name: "Walk", category: "Fitness", cadence: "daily", enabled: true,
    unit: "count", targetHistory: [{ effectiveDate: dates[1], min: 1 }] };
  const settings = { timezone: "UTC", habits: [
    goal,
    { ...goal, id: "swim", name: "Swim", targetHistory: [{ effectiveDate: dates[2], min: 1 }] },
    { ...goal, id: "plank", name: "Plank", cadence: "weekly" as const },
    { ...goal, id: "study", name: "Study", category: "Study" },
    { ...goal, id: "essays", name: "Essays", category: "Writing", cadence: "weekly" as const }
  ] };
  const logs = new Map(dates.map(date => {
    const log = emptyDailyLog(date);
    log.metrics = { walk: 1, plank: 1 };
    return [date, log];
  }));
  const evaluations = new Map(dates.map(date => [date, evaluateDailyLog(logs.get(date)!, date, settings)]));
  return { dates, logs, evaluations, settings, today: dates[2], year: 2026, month: 3, dayButtons: new Map(), selectedDate: dates[2],
    habitFilter: categoryFilterValue("Fitness") } as WidgetContext;
}

function trackerFixture(unit: string, readings: (number | null)[]) {
  const ctx = fixture();
  ctx.analytics = new Map();
  ctx.habitFilter = "measure";
  const habit: HabitDefinition = { id: "measure", name: "Check-in", type: "tracker", unit, cadence: "daily", enabled: true,
    targetHistory: unit === "boolean" ? [] : [{ effectiveDate: ctx.dates[1], min: 1 }, { effectiveDate: ctx.today, max: 2 }] };
  ctx.settings.habits.push(habit);
  ctx.dates.forEach((date, index) => {
    const log = ctx.logs.get(date)!;
    if (readings[index] !== null) log.metrics.measure = readings[index];
    else log.metricNotes.measure = "Just a note";
    ctx.evaluations.set(date, evaluateDailyLog(log, date, ctx.settings));
  });
  return { ctx, habit };
}

it("uses the dated reference for each reading, including zero and readings before the first reference", async () => {
  const { ctx, habit } = trackerFixture("kg", [4, 0, 2]);
  const stats = new Element(), detail = new Element();
  const summary = calculateHabitAnalytics(habit, ctx.dates, ctx.logs, ctx.today);
  const period = reportPeriods({ kind: "month", anchor: ctx.today }, ctx.today);
  expect(summary.measurement).toEqual(buildAnalyticsReport([habit], ctx.logs, period, "UTC").habits[0].current.measurement);
  expect(summary).toMatchObject({ activeDays: 3, currentStreak: 3, averageActiveDays: 2, measurement: { below: 1, comparable: 2, within: 1 } });
  const stock = ["consistency", "total-volume", "active-average", "peak-day", "current-streak", "best-streak"];
  for (const cards of [undefined, stock]) {
    await new StatsWidget().render(stats.element(), ctx, { cards });
    expect(stats.children.map(card => card.textContent)).toEqual([
      "2 kgLatest reading", "0–4 kgObserved range", "1 / 2Within target", "3 / 3Days logged", "3 daysLogging streak", "3 daysBest logging streak"
    ]);
  }
  ctx.selectedDate = ctx.dates[1];
  new DayDetailWidget().render(detail.element(), ctx);
  expect(detail.textContent).toContain("Below range");
  expect(detail.textContent).not.toContain("not-applicable");
  await new StatsWidget().render(stats.element(), ctx, { cards: ["median", "latest"] });
  expect(stats.children.map(card => card.textContent)).toEqual(["2 kgMedian", "2 kgLatest reading"]);
});

it("counts No as logged, keeps a note-only day blank and does not score either as a goal", async () => {
  const { ctx, habit } = trackerFixture("boolean", [null, 1, 0]);
  const stats = new Element(), calendar = new Element(), detail = new Element();
  habit.cadence = "annual";
  await new StatsWidget().render(stats.element(), ctx);
  expect(stats.children.map(card => card.textContent)).toEqual([
    "1Yes", "1No", "67%Logging rate", "2 / 3Days logged", "2 daysLogging streak", "2 daysBest logging streak"
  ]);
  new CalendarWidget().render(calendar.element(), ctx, { mode: "month" });
  expect(calendar.textContent).toContain("2 recorded days");
  expect(ctx.dayButtons.get(ctx.today)?.getAttribute("aria-label")).toContain("No");
  expect(ctx.dayButtons.get(ctx.today)?.className).toContain("intensity-4");
  expect(ctx.dayButtons.get(ctx.dates[0])?.className).toContain("intensity-0");
  new DayDetailWidget().render(detail.element(), ctx);
  expect(detail.textContent).toContain("NoLogged");
  ctx.selectedDate = ctx.dates[0];
  new DayDetailWidget().render(detail.element(), ctx);
  expect(detail.textContent).toContain("Not logged");
  expect(detail.textContent).toContain("Just a note");
  expect(ctx.evaluations.get(ctx.today)?.habits.at(-1)?.status).toBe("not-applicable");
});

it("does not use other habits to color an inactive day or count excess volume as extra completed days", () => {
  const ctx = fixture();
  ctx.habitFilter = "swim";
  ctx.logs.get(ctx.today)!.metrics.swim = 5;
  ctx.evaluations.set(ctx.today, evaluateDailyLog(ctx.logs.get(ctx.today)!, ctx.today, ctx.settings));
  const calendar = new Element();
  new CalendarWidget().render(calendar.element(), ctx, { mode: "month" });
  expect(ctx.dayButtons.get(ctx.dates[1])?.className).toContain("is-ineligible");
  expect(calendar.textContent).toContain("100% consistency across 1 active day");
});

it("keeps the category cards, day details and period indicators in agreement", async () => {
  const ctx = fixture();
  const stats = new Element(), detail = new Element(), periods = new Element();
  await new StatsWidget().render(stats.element(), ctx);
  expect(stats.children.map(card => card.textContent)).toEqual([
    "75%Daily consistency", "1Complete days", "1Partial days", "0Missed days", "1Streak before today", "1Best streak this year"
  ]);
  new DayDetailWidget().render(detail.element(), ctx);
  expect(detail.find(el => el.cls === "temperans-category-heading").textContent).toBe("Fitness1 / 2 complete");
  expect(detail.find(el => el.cls === "temperans-detail-period-goals").textContent).toContain("Plank (weekly)");
  expect(detail.textContent).not.toMatch(/Study|Essays/);

  new PeriodGoalsWidget().render(periods.element(), ctx);
  expect(periods.textContent).toContain("Plank");
  expect(periods.textContent).not.toContain("Essays");
});

it("shows an undefined daily rate with the period goal for a weekly-only category", async () => {
  const ctx = fixture();
  ctx.habitFilter = categoryFilterValue("Writing");
  const stats = new Element(), periods = new Element();
  await new StatsWidget().render(stats.element(), ctx);
  expect(stats.children[0].textContent).toBe("—Daily consistency");
  new PeriodGoalsWidget().render(periods.element(), ctx);
  expect(periods.textContent).toContain("Essays");
  expect(periods.textContent).not.toContain("Plank");
});

it("shows clean streaks in weeks for a selected weekly avoidance habit", async () => {
  const ctx = fixture();
  ctx.habitFilter = "scroll";
  ctx.settings.habits.push({ id: "scroll", name: "Scrolling", type: "avoidance", cadence: "weekly", enabled: true,
    unit: "minutes", targetHistory: [{ effectiveDate: "2026-03-01", max: 0 }] });
  ctx.analytics = new Map();
  const stats = new Element();
  await new StatsWidget().render(stats.element(), ctx);
  const cards = stats.children.map(card => card.textContent);
  expect(cards).toContain("1 / 1Completed periods");
  expect(cards.slice(-2)).toEqual(["1 weekClean streak", "1 weekBest clean streak"]);
});

it.each(["year", "month"])("scopes %s calendar cells to active category goals and preserves date selection", mode => {
  const ctx = fixture(), container = new Element(), calendar = new CalendarWidget();
  const cell = (date: string) => ctx.dayButtons.get(date)!;
  calendar.render(container.element(), ctx, { mode });
  expect(container.textContent).toContain("Fitness · daily consistency");
  expect(cell(ctx.dates[0]).className).toContain("is-ineligible");
  expect(cell(ctx.dates[0]).getAttribute("aria-label")).toContain("No active daily goals");
  expect(cell(ctx.dates[1]).className).toContain("intensity-4");
  expect(cell(ctx.dates[1]).getAttribute("aria-label")).toContain("Fitness · 1 of 1 goal met · 100%");
  expect(cell(ctx.today).className).toContain("intensity-2");
  expect(cell(ctx.today).getAttribute("aria-label")).toContain("Fitness · 1 of 2 goals met · 50%");
  if (mode === "month") {
    expect(container.textContent).toContain("75% daily consistency across 2 active days");
    expect(cell("2026-03-04").disabled).toBe(true);
  }

  ctx.habitFilter = categoryFilterValue("Writing");
  calendar.update(container.element(), ctx, { mode });
  expect(container.textContent).toContain("No daily goals in this category.");
  expect(container.textContent).not.toContain("Less");
  expect(cell(ctx.today).className).toContain("is-ineligible");
  expect(cell(ctx.today).tabIndex).toBe(0);
  ctx.onSelectDay = vi.fn();
  container.find(el => el.attrs["data-date"] === ctx.dates[0]).onclick?.();
  expect(ctx.onSelectDay).toHaveBeenCalledWith(ctx.dates[0]);
});
