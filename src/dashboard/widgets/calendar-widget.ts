import { setIcon } from "obsidian";
import { daysInMonth, formatDate, monthLongName, monthShortName, weekdayIndexMonday } from "../../date";
import { calculateGoalProgress, earliestEffectiveDate, evaluatePeriodRange } from "../../evaluation";
import { categoryDayScore, DashboardCategory, selectedCategory } from "../filter";
import { cadenceLabel, calendarModeFor, formatValue, targetLabel } from "../format";
import { DashboardWidget, WidgetContext } from "../types";
import { HabitDefinition, HabitEvaluation, PeriodEvaluation } from "../../types";
import { isBooleanUnit } from "../../habit-options";

function intensity(score: number | null): number {
  if (score === null || score <= 0) return 0;
  if (score < 0.35) return 1;
  if (score < 0.70) return 2;
  if (score < 0.999) return 3;
  return 4;
}

function scoreForHabit(item: HabitEvaluation): number {
  return calculateGoalProgress(item.value, item.target, item.habit).progress;
}

interface CalendarSelection {
  habit?: HabitDefinition;
  category?: DashboardCategory;
  periods?: Map<string, PeriodEvaluation>;
}

function calendarSelection(ctx: WidgetContext, month: boolean): CalendarSelection {
  const category = selectedCategory(ctx.settings.habits, ctx.habitFilter);
  if (category || ctx.habitFilter === "overall") return { category };
  const habit = ctx.settings.habits.find(habit => habit.id === ctx.habitFilter);
  if (!habit || habit.cadence === "daily" || habit.type === "tracker") return { habit };
  const dates = month ? daysInMonth(ctx.year, ctx.month) : ctx.dates;
  const end = dates.at(-1);
  if (!end) return { habit };
  return { habit, periods: evaluatePeriodRange(habit, dates[0], end < ctx.today ? end : ctx.today, ctx.logs) };
}

function buildCellTooltip(
  date: string,
  isFuture: boolean,
  selectedHabit: HabitDefinition | undefined,
  habitEvaluation: HabitEvaluation | undefined,
  periodEvaluation: PeriodEvaluation | undefined,
  overallScore: number | null
): string {
  if (isFuture) {
    return `${formatDate(date)} — future date`;
  }
  if (selectedHabit && isBooleanUnit(selectedHabit.unit)) {
    const value = periodEvaluation?.value ?? habitEvaluation?.value ?? 0;
    return `${formatDate(date)} — ${formatValue(value, selectedHabit.unit, selectedHabit)}${periodEvaluation ? ` (${periodEvaluation.startDate}–${periodEvaluation.endDate})` : ""}`;
  }
  if (periodEvaluation && selectedHabit) {
    const goal = calculateGoalProgress(periodEvaluation.value, periodEvaluation.target, selectedHabit);
    const percentText = Math.round(goal.progress * 100) + "%";
    const statusDetail = goal.isOverCeiling
      ? ` (${percentText} — exceeded ceiling by ${formatValue(goal.excess, selectedHabit.unit, selectedHabit)})`
      : ` (${percentText} complete)`;
    return `${formatDate(date)} — ${formatValue(periodEvaluation.value, selectedHabit.unit, selectedHabit)} / ${targetLabel(periodEvaluation.target, selectedHabit)}${statusDetail} (${periodEvaluation.startDate}–${periodEvaluation.endDate})`;
  }
  if (selectedHabit && habitEvaluation) {
    if (selectedHabit.type === "avoidance") {
      const maxLimit = habitEvaluation.target?.max ?? 0;
      if (habitEvaluation.value <= maxLimit) {
        const valDetail = habitEvaluation.value > 0
          ? `${formatValue(habitEvaluation.value, selectedHabit.unit, selectedHabit)} / max ${formatValue(maxLimit, selectedHabit.unit, selectedHabit)}`
          : `0 ${selectedHabit.unit}`;
        return `${formatDate(date)} — Clean day (${valDetail}) — 100% complete`;
      }
      const excess = habitEvaluation.value - maxLimit;
      return `${formatDate(date)} — Slipped: ${formatValue(habitEvaluation.value, selectedHabit.unit, selectedHabit)} (exceeded limit by ${formatValue(excess, selectedHabit.unit, selectedHabit)})`;
    }
    if (!habitEvaluation.target || (habitEvaluation.target.min === undefined && habitEvaluation.target.max === undefined)) {
      return `${formatDate(date)} — ${formatValue(habitEvaluation.value, selectedHabit.unit, selectedHabit)} (no target)`;
    }
    const goal = calculateGoalProgress(habitEvaluation.value, habitEvaluation.target, selectedHabit);
    const percentText = Math.round(goal.progress * 100) + "%";
    if (goal.isOverCeiling) {
      return `${formatDate(date)} — ${formatValue(habitEvaluation.value, selectedHabit.unit, selectedHabit)} / ${targetLabel(habitEvaluation.target, selectedHabit)} (${percentText} — exceeded ceiling by ${formatValue(goal.excess, selectedHabit.unit, selectedHabit)})`;
    }
    return `${formatDate(date)} — ${formatValue(habitEvaluation.value, selectedHabit.unit, selectedHabit)} / ${targetLabel(habitEvaluation.target, selectedHabit)} (${percentText} complete)`;
  }
  return `${formatDate(date)} — ${overallScore === null ? "No active targets" : `${Math.round(overallScore * 100)}% complete`}`;
}

export class CalendarWidget implements DashboardWidget {
  id = "calendar";
  name = "Heat Map & Calendar Grid";
  description = "53-week annual heat map or monthly grid with keyboard navigation.";

  render(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): void {
    container.empty();
    container.addClass("temperans-calendar-section");

    const isMonthView = calendarModeFor(ctx.isCompact, config?.mode) === "month";
    const selection = calendarSelection(ctx, isMonthView);
    const { habit: selectedHabit, category } = selection;
    container.setAttribute("data-calendar-filter", ctx.habitFilter);

    const titleEl = container.createEl("h3", { cls: "temperans-calendar-title" });
    titleEl.createSpan({
      text: category ? `${category.label} · daily consistency`
        : selectedHabit?.type === "tracker" ? `${selectedHabit.name} — recorded days`
        : selectedHabit ? `${selectedHabit.name} — ${cadenceLabel(selectedHabit.cadence)} goal` : "Daily consistency"
    });

    const infoText = category
      ? "Each day shows the share of active daily goals met in this category. Dashed cells had no active daily goals."
      : !selectedHabit
      ? "Darker cells mean more daily targets were completed. Weekly and monthly goals are kept out of this score."
      : selectedHabit.type === "tracker"
      ? "Highlighted days have a recorded measurement."
      : selectedHabit.cadence === "daily"
      ? "Darker cells mean this day’s target was met."
      : `Each cell shows cumulative ${selectedHabit.cadence} progress from the period’s start through that date.`;

    const infoIcon = titleEl.createSpan({
      cls: "temperans-info-icon",
      attr: {
        "aria-label": infoText,
        "data-tooltip-position": "top",
        tabindex: "0"
      }
    });
    setIcon(infoIcon, "info");

    ctx.dayButtons.clear();

    const hasDailyGoals = !category || category.habits.some(habit =>
      habit.cadence === "daily" && habit.type !== "tracker" && habit.targetHistory.some(target =>
        habit.type === "avoidance" || isBooleanUnit(habit.unit) || target.min !== undefined || target.max !== undefined));

    if (!hasDailyGoals) {
      container.createEl("p", { cls: "temperans-empty-detail", text: "No daily goals in this category." });
    } else if (isMonthView) {
      container.createEl("p", { cls: "temperans-month-summary", text: this.getMonthSummaryText(ctx, selection) });
    }

    if (isMonthView) {
      this.renderMonthGrid(container, ctx, selection);
    } else {
      this.renderYearHeatmap(container, ctx, selection);
    }
    if (hasDailyGoals && config?.showLegend !== false) {
      const legend = container.createDiv({ cls: "temperans-legend" });
      if (selectedHabit?.type === "tracker") {
        legend.createSpan({ cls: "temperans-legend-cell intensity-0" });
        legend.createSpan({ text: "Not logged" });
        legend.createSpan({ cls: "temperans-legend-cell intensity-4" });
        legend.createSpan({ text: "Logged" });
        return;
      }
      legend.createSpan({ text: "Less" });
      for (let value = 0; value <= 4; value += 1) legend.createSpan({ cls: `temperans-legend-cell intensity-${value}` });
      legend.createSpan({ text: "More" });
    }
  }

  update(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): void {
    if (container.getAttribute("data-calendar-filter") !== ctx.habitFilter) {
      this.render(container, ctx, config);
      return;
    }
    const isMonthView = calendarModeFor(ctx.isCompact, config?.mode) === "month";
    const selection = calendarSelection(ctx, isMonthView);

    if (isMonthView) {
      const summary = container.querySelector<HTMLElement>(".temperans-month-summary");
      if (summary) {
        summary.textContent = this.getMonthSummaryText(ctx, selection);
      }
    }

    const cellDates = isMonthView ? daysInMonth(ctx.year, ctx.month) : ctx.dates;
    for (const date of cellDates) {
      const cell = ctx.dayButtons.get(date);
      if (cell) this.updateDayCell(cell, date, ctx, selection);
    }
  }

  private renderYearHeatmap(section: HTMLElement, ctx: WidgetContext, selection: CalendarSelection): void {
    const layout = section.createDiv({ cls: "temperans-heatmap-layout" });
    const weekdays = layout.createDiv({ cls: "temperans-weekdays" });
    ["", "Tue", "", "Thu", "", "Sat", ""].forEach((day) => weekdays.createSpan({ text: day }));

    const labels = layout.createDiv({ cls: "temperans-month-labels" });
    const grid = layout.createDiv({ cls: "temperans-heatmap" });
    const firstOffset = ctx.dates.length ? weekdayIndexMonday(ctx.dates[0]) : 0;
    let previousColumn = 0;

    for (let month = 1; month <= 12; month += 1) {
      const first = `${ctx.year}-${String(month).padStart(2, "0")}-01`;
      const index = ctx.dates.indexOf(first);
      if (index < 0) continue;
      const column = Math.floor((index + firstOffset) / 7) + 1;
      if (column <= previousColumn) continue;
      previousColumn = column;
      const label = labels.createSpan({ text: monthShortName(month) });
      label.style.gridColumnStart = String(column);
    }

    ctx.dates.forEach((date, index) => {
      const cell = this.createDayCell(grid, date, ctx, selection);
      const ordinal = index + firstOffset;
      cell.style.gridColumnStart = String(Math.floor(ordinal / 7) + 1);
      cell.style.gridRowStart = String((ordinal % 7) + 1);
    });

    this.bindDayKeyboard(grid, ctx.dates.filter((date) => date <= ctx.today), { leftRight: 7, upDown: 1 }, ctx);
  }

  private getMonthSummaryText(ctx: WidgetContext, { habit: selectedHabit, category, periods }: CalendarSelection): string {
    const monthDates = daysInMonth(ctx.year, ctx.month);
    const monthName = monthLongName(ctx.month);
    if (selectedHabit?.type === "tracker") {
      const logged = monthDates.filter(date => date <= ctx.today && ctx.logs.get(date)?.metrics[selectedHabit.id] !== undefined).length;
      return `${monthName} · ${logged} recorded day${logged === 1 ? "" : "s"}`;
    }
    const effectiveStart = selectedHabit ? earliestEffectiveDate(selectedHabit) : undefined;
    const eligibleDates = monthDates.filter((date) => date <= ctx.today && (!effectiveStart || date >= effectiveStart));

    const monthScores = eligibleDates
      .map((date) => {
        const evaluation = ctx.evaluations.get(date);
        if (!evaluation) return undefined;
        if (category) return categoryDayScore(evaluation, category).score;
        if (selectedHabit) {
          if (selectedHabit.cadence !== "daily") {
            const period = periods?.get(date);
            return period && period.status !== "not-applicable" ? Math.min(1, period.progress) : undefined;
          }
          const item = evaluation.habits.find((h) => h.habit.id === selectedHabit.id);
          if (!item || item.status === "not-applicable") return undefined;
          return item.status === "complete" ? 1 : 0;
        }
        return evaluation.score;
      })
      .filter((score): score is number => score !== null && score !== undefined);

    if (!monthScores.length) {
      return `${monthName} has no active days yet.`;
    }

    const monthAverage = monthScores.reduce((sum, score) => sum + score, 0) / monthScores.length;
    const consistencyLabel = periods ? "average goal progress" : selectedHabit ? "consistency" : "daily consistency";
    return `${monthName}: ${Math.round(monthAverage * 100)}% ${consistencyLabel} across ${monthScores.length} active day${monthScores.length === 1 ? "" : "s"}.`;
  }

  private renderMonthGrid(section: HTMLElement, ctx: WidgetContext, selection: CalendarSelection): void {
    const monthDates = daysInMonth(ctx.year, ctx.month);

    const grid = section.createDiv({ cls: "temperans-month-grid" });
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((day) => grid.createSpan({ text: day, cls: "temperans-month-weekday" }));
    const offset = monthDates.length ? weekdayIndexMonday(monthDates[0]) : 0;
    for (let i = 0; i < offset; i += 1) grid.createDiv({ cls: "temperans-month-pad" });
    for (const date of monthDates) this.createDayCell(grid, date, ctx, selection, true);

    this.bindDayKeyboard(grid, monthDates.filter((date) => date <= ctx.today), { leftRight: 1, upDown: 7 }, ctx);
  }

  private createDayCell(
    parent: HTMLElement,
    date: string,
    ctx: WidgetContext,
    selection: CalendarSelection,
    showDayNumber = false
  ): HTMLButtonElement {
    const cell = parent.createEl("button", { attr: { type: "button", "data-date": date } });
    this.updateDayCell(cell, date, ctx, selection);
    if (showDayNumber) cell.createSpan({ text: String(Number(date.slice(8))), cls: "temperans-day-number" });
    if (ctx.evaluations.has(date)) cell.onclick = () => ctx.onSelectDay(date);
    ctx.dayButtons.set(date, cell);
    return cell;
  }

  private updateDayCell(cell: HTMLButtonElement, date: string, ctx: WidgetContext, { habit, category, periods }: CalendarSelection): void {
    const isFuture = date > ctx.today;
    const evaluation = ctx.evaluations.get(date);
    let score: number | null;
    let tooltip: string;
    if (category && !isFuture) {
      const day = evaluation && categoryDayScore(evaluation, category);
      score = day?.score ?? null;
      const result = day && day.score !== null
        ? `${day.completed} of ${day.eligible} ${day.eligible === 1 ? "goal" : "goals"} met · ${Math.round(day.score * 100)}%`
        : "No active daily goals";
      tooltip = `${formatDate(date)} — ${category.label} · ${result}`;
    } else if (habit?.type === "tracker") {
      const reading = ctx.logs.get(date)?.metrics[habit.id];
      score = isFuture || reading === undefined ? null : 1;
      tooltip = isFuture ? `${formatDate(date)} — future date` : reading !== undefined
        ? `${formatDate(date)} — ${formatValue(reading, habit.unit, habit)}`
        : `${formatDate(date)} — Not logged`;
    } else {
      const item = habit && evaluation?.habits.find(item => item.habit.id === habit.id);
      const period = periods?.get(date);
      score = isFuture ? null : !habit ? evaluation?.score ?? null
        : period ? period.status === "not-applicable" ? null : period.progress
        : item && (item.status !== "not-applicable" || item.value > 0) ? scoreForHabit(item) : null;
      tooltip = habit && !isFuture && score === null ? `${formatDate(date)} — No active goal`
        : buildCellTooltip(date, isFuture, habit, item, period, evaluation?.score ?? null);
    }
    const selected = date === ctx.selectedDate;
    const isToday = date === ctx.today;
    const noGoals = (category || (habit && habit.type !== "tracker")) && !isFuture && score === null;
    cell.className = `temperans-day intensity-${intensity(score)}${noGoals ? " is-ineligible" : ""}${isFuture ? " is-future" : ""}${selected ? " is-selected" : ""}${isToday ? " is-today" : ""}`;
    cell.setAttribute("aria-label", tooltip);
    cell.setAttribute("aria-pressed", selected ? "true" : "false");
    if (isToday) cell.setAttribute("aria-current", "date");
    else cell.removeAttribute("aria-current");
    cell.disabled = isFuture;
    cell.tabIndex = selected && !isFuture ? 0 : -1;
  }

  private bindDayKeyboard(grid: HTMLElement, navigable: string[], steps: { leftRight: number; upDown: number }, ctx: WidgetContext): void {
    grid.addEventListener("keydown", (event: KeyboardEvent) => {
      const deltaByKey: Record<string, number> = {
        ArrowLeft: -steps.leftRight,
        ArrowRight: steps.leftRight,
        ArrowUp: -steps.upDown,
        ArrowDown: steps.upDown
      };
      const delta = deltaByKey[event.key];
      if (delta === undefined) return;
      const current = ctx.selectedDate && navigable.includes(ctx.selectedDate) ? ctx.selectedDate : navigable.at(-1);
      if (!current) return;
      const index = navigable.indexOf(current);
      const next = navigable[Math.max(0, Math.min(navigable.length - 1, index + delta))];
      if (!next || next === current) return;
      event.preventDefault();
      ctx.onSelectDay(next);
      ctx.dayButtons.get(next)?.focus();
    });
  }
}
