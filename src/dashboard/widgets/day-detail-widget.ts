import { groupByHabitCategory } from "../../habit-category";
import { refreshInBackground } from "../background-refresh";
import { dashboardHabitIds, periodicGoals, selectedCategory } from "../filter";
import { referencePosition } from "../../measurements";
import { setIcon } from "obsidian";
import { formatDate } from "../../date";
import { evaluatePeriodGoal, typingDurationSeconds, typingTestCount } from "../../evaluation";
import { formatTypingDuration } from "../../durations";
import { emptyDailyLog } from "../../log-schema";
import { HabitLogModal } from "../../modals";
import { renderSourceIcon } from "../../source-icon";
import { formatValue, targetLabel } from "../format";
import { DashboardWidget, WidgetContext } from "../types";
import { DailyLog, HabitEvaluation, HabitId } from "../../types";
import { isBooleanUnit } from "../../habit-options";

function noteForHabit(log: DailyLog, habitId: HabitId): string | undefined {
  return habitId === "typing" ? log.typing.note : log.metricNotes[habitId];
}

function typingSummary(log: DailyLog): string {
  const totalSeconds = Math.round(typingDurationSeconds(log));
  const duration = formatTypingDuration(totalSeconds);
  const tests = typingTestCount(log);
  const testPrefix = tests > 0 ? `${formatValue(tests, "tests")} · ` : "";
  return `${testPrefix}${duration}`;
}

export class DayDetailWidget implements DashboardWidget {
  id = "day-detail";
  name = "Day Detail Inspector";
  description = "Detailed list of targets, logged progress, source icons, and session notes for the selected date.";

  render(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): void {
    container.empty();
    container.addClass("temperans-day-detail-panel");

    const detailHeader = container.createDiv({ cls: "temperans-detail-heading" });
    const detailScroll = container.createDiv({ cls: "temperans-day-detail-scroll" });

    this.renderSelectedDay(detailHeader, detailScroll, ctx, config);
  }

  update(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): void {
    const detailHeader = container.querySelector<HTMLElement>(".temperans-detail-heading");
    const detailScroll = container.querySelector<HTMLElement>(".temperans-day-detail-scroll");
    if (detailHeader && detailScroll) {
      this.renderSelectedDay(detailHeader, detailScroll, ctx, config);
    } else {
      this.render(container, ctx, config);
    }
  }

  private renderSelectedDay(header: HTMLElement, scroll: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): void {
    header.empty();
    scroll.empty();
    scroll.scrollTop = 0;

    const date = ctx.selectedDate;
    const evaluation = date ? ctx.evaluations.get(date) : undefined;
    if (!date || !evaluation) {
      header.createEl("h3", { text: "No days yet" });
      scroll.createEl("p", {
        cls: "temperans-empty-detail",
        text: ctx.isCompact
          ? "No habit days are available in this month yet. Log today or choose another month."
          : "No habit days are available in this period yet. Log today or choose another year."
      });
      return;
    }

    const log = ctx.logs.get(date) ?? emptyDailyLog(date);

    const category = selectedCategory(ctx.settings.habits, ctx.habitFilter);
    const filterSet = dashboardHabitIds(ctx);
    const targetHabitId = filterSet?.size === 1 ? [...filterSet][0] : undefined;

    header.createEl("h3", { text: formatDate(evaluation.date) });
    const editButton = header.createEl("button", {
      cls: "temperans-edit-day",
      attr: { "aria-label": `Edit ${formatDate(evaluation.date)}` }
    });
    setIcon(editButton, "square-pen");
    editButton.onclick = () => new HabitLogModal(
      ctx.app,
      ctx.host.store,
      evaluation.date,
      ctx.settings.habits.filter((h) => h.enabled && (!filterSet || filterSet.has(h.id))),
      targetHabitId,
      async () => refreshInBackground(ctx),
      async (habitId) => {
        await ctx.host.syncEndpointHabit(habitId);
        await ctx.onRefresh();
      }
    ).open();

    const detail = scroll.createDiv({ cls: "temperans-day-detail" });
    const daily = evaluation.habits.filter((item) =>
      item.habit.enabled &&
      (item.habit.cadence === "daily" || item.habit.type === "tracker") &&
      (!filterSet || filterSet.has(item.habit.id))
    );
    const periodic = periodicGoals(ctx);

    if (!daily.length && !periodic.length) {
      detail.createEl("p", { cls: "temperans-empty-detail", text: "No enabled tasks. Add one from Temperans actions." });
      return;
    }

    const showSessions = config?.showSessions !== false;
    const showNotes = config?.showNotes !== false;

    const renderRow = (list: HTMLElement, item: HabitEvaluation): void => {
      const isPeriodic = item.habit.cadence !== "daily" && item.habit.type !== "tracker";
      const row = list.createDiv({ cls: `temperans-detail-row is-${item.status}` });
      row.createSpan({ text: isPeriodic ? `${item.habit.name} (${item.habit.cadence})` : item.habit.name, cls: "temperans-detail-name" });
      const valueSpan = row.createSpan({ cls: "temperans-detail-value" });
      const booleanUnit = isBooleanUnit(item.habit.unit);
      const tracker = item.habit.type === "tracker";
      const missing = tracker && log.metrics[item.habit.id] === undefined;
      const actual = missing ? "—" : !tracker && !isPeriodic && item.habit.id === "typing" && !booleanUnit
        ? typingSummary(log) : formatValue(item.value, item.habit.unit, item.habit);
      const position = tracker && !booleanUnit ? referencePosition(item.value, item.target) : undefined;
      const status = missing ? "Not logged" : position ? { above: "Above range", below: "Below range", within: "In range" }[position]
        : tracker ? "Logged" : item.status;
      valueSpan.createSpan({ text: booleanUnit || (tracker && !position) ? actual : `${actual} / ${targetLabel(item.target, item.habit)}` });
      const source = log.metricSources[item.habit.id];
      if (source && source !== "manual") {
        renderSourceIcon(valueSpan, source, setIcon);
      }
      row.createSpan({ text: status, cls: "temperans-status" });
      const note = noteForHabit(log, item.habit.id);
      if (showNotes && note) list.createDiv({ cls: "temperans-detail-note", text: note });
    };
    const periodItems = ctx.periodsPending ? [] : periodic.map(h => evaluatePeriodGoal(h, date, ctx.logs));
    const groups = category
      ? [{ label: category.label, items: daily }]
      : groupByHabitCategory([...daily, ...periodItems], item => item.habit.category);
    const showCategoryHeadings = groups.some(group => group.label);
    if (showCategoryHeadings) {
      for (const group of groups) {
        if (!group.items.length) continue;
        const section = detail.createDiv({ cls: "temperans-detail-list" });
        const heading = section.createDiv({ cls: "temperans-category-heading" });
        heading.createEl("h4", { text: group.label });
        const eligible = group.items.filter(item => item.status !== "not-applicable");
        if (eligible.length) {
          const complete = eligible.filter(item => item.status === "complete").length;
          heading.createSpan({ text: `${complete} / ${eligible.length} complete` });
        }
        for (const item of group.items) renderRow(section, item);
      }
    } else {
      const list = detail.createDiv({ cls: "temperans-detail-list" });
      for (const item of daily) renderRow(list, item);
    }
    if (periodItems.length && (category || !showCategoryHeadings)) {
      const goals = detail.createDiv({ cls: "temperans-detail-period-goals" });
      goals.createEl("strong", { text: "Period goals" });
      for (const item of periodItems) renderRow(goals, item);
    }

    if (periodic.length && ctx.periodsPending) {
      detail.createDiv({ cls: "temperans-loading-status", text: ctx.periodsError ? "Could not load period totals." : "Loading period totals…", attr: { role: "status" } });
      if (ctx.periodsError) detail.createEl("button", { text: "Retry", attr: { type: "button" } }).onclick = () => refreshInBackground(ctx);
    }
    if (!showSessions) return;

    const allSessions = { ...log.sessions };
    if (log.reading?.length && !allSessions.reading) allSessions.reading = log.reading;

    for (const [habitId, sessions] of Object.entries(allSessions)) {
      if (!sessions || !sessions.length) continue;
      if (filterSet && !filterSet.has(habitId)) continue;
      const habitDef = ctx.settings.habits.find((h) => h.id === habitId);
      const habitName = habitDef?.name || (habitId === "reading" ? "Reading" : habitId);
      const sessionBlock = detail.createDiv({ cls: "temperans-reading" });
      sessionBlock.createEl("strong", { text: `${habitName} sessions` });
      for (const session of sessions) {
        const dimensions = session.values?.map((value, index) => {
          const unit = session.units?.[index];
          return value > 0 ? `${value}${unit ? ` ${unit}` : ""}` : "";
        }).filter(Boolean) ?? [];
        const parts = dimensions.length > 0 ? dimensions : [
          session.pages ? `${session.pages} pages` : "",
          session.chapters ? `${session.chapters} chapters` : "",
          session.minutes ? `${session.minutes} min` : "",
          session.reps ? `${session.reps} reps` : "",
          session.count ? `${session.count}` : ""
        ].filter(Boolean);
        const details = parts.length > 0 ? ` — ${parts.join(" · ")}` : "";
        sessionBlock.createDiv({ text: `${session.title}${details}${session.note ? ` · ${session.note}` : ""}` });
      }
    }
  }
}
