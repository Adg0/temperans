import { expect, it, vi } from "vitest";
import { evaluateDailyLog } from "../src/evaluation";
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
