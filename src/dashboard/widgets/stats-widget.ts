import { yearOf } from "../../date";
import { calculateHabitAnalytics } from "../../analytics";
import { bestDailyStreak, calculateDailyStreak } from "../../evaluation";
import { categoryDayScore, selectedCategory } from "../filter";
import { cadenceLabel, formatRange, formatStatValue, formatValue } from "../format";
import { DEFAULT_GOAL_CARDS } from "../layout-loader";
import { DashboardWidget, WidgetContext } from "../types";
import { isBooleanUnit } from "../../habit-options";

export class StatsWidget implements DashboardWidget {
  id = "stats";
  name = "Analytics Stats Cards";
  description = "6-card summary displaying consistency, volume, averages, and streaks.";

  async render(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): Promise<void> {
    container.empty();
    container.addClass("temperans-stats");

    const cardsData = await this.getCardsData(ctx, config);
    for (const item of cardsData) {
      const card = container.createDiv({ cls: "temperans-stat" });
      card.createSpan({ text: item.value, cls: "temperans-stat-value" });
      card.createSpan({ text: item.label, cls: "temperans-stat-label" });
    }
  }

  async update(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): Promise<void> {
    const cardsData = await this.getCardsData(ctx, config);
    const existingCards = container.querySelectorAll<HTMLElement>(".temperans-stat");

    if (existingCards.length === cardsData.length) {
      for (let i = 0; i < cardsData.length; i++) {
        const card = existingCards[i];
        const valEl = card.querySelector<HTMLElement>(".temperans-stat-value");
        const lblEl = card.querySelector<HTMLElement>(".temperans-stat-label");
        if (valEl && valEl.textContent !== cardsData[i].value) valEl.textContent = cardsData[i].value;
        if (lblEl && lblEl.textContent !== cardsData[i].label) lblEl.textContent = cardsData[i].label;
      }
    } else {
      await this.render(container, ctx, config);
    }
  }

  private async getCardsData(ctx: WidgetContext, config?: Record<string, unknown>): Promise<Array<{ value: string; label: string }>> {
    const selectedHabit = ctx.habitFilter === "overall" ? undefined : ctx.settings.habits.find((h) => h.id === ctx.habitFilter);
    const booleanHabit = selectedHabit && isBooleanUnit(selectedHabit.unit);
    const availableCards: Record<string, { value: string; label: string }> = {};

    if (selectedHabit) {
      const analytics = ctx.analytics.get(selectedHabit.id) ?? calculateHabitAnalytics(selectedHabit, ctx.dates, ctx.logs, ctx.today);
      const cadenceUnit = selectedHabit.cadence === "daily" ? "day" : selectedHabit.cadence === "weekly" ? "week"
        : selectedHabit.cadence === "monthly" ? "month" : selectedHabit.cadence === "quarterly" ? "quarter" : "year";
      const isAvoidance = selectedHabit.type === "avoidance";
      if (selectedHabit.cadence !== "daily" && selectedHabit.type !== "tracker") {
        const completed = isAvoidance ? analytics.completedElapsedPeriods : analytics.completedPeriods;
        const periods = isAvoidance ? analytics.elapsedPeriods : analytics.totalPeriods;
        availableCards["consistency"] = { label: `${cadenceLabel(selectedHabit.cadence)} consistency`, value: isAvoidance && !periods ? "—" : `${Math.round(analytics.consistencyRate * 100)}%` };
        availableCards["completed-days"] = { label: "Completed periods", value: `${completed ?? 0} / ${periods ?? 0}` };
        availableCards["total-volume"] = { label: "Total volume", value: formatStatValue(analytics.totalVolume, selectedHabit.unit, selectedHabit) };
        availableCards["active-average"] = {
          label: `Avg / ${cadenceUnit}`,
          value: formatStatValue(analytics.periodAverage ?? 0, selectedHabit.unit, selectedHabit)
        };
        availableCards["best-streak"] = { label: "Best period peak", value: formatStatValue(analytics.bestPeriodValue ?? 0, selectedHabit.unit, selectedHabit) };
        availableCards["peak-day"] = { label: "Single-day peak", value: formatStatValue(analytics.peakValue, selectedHabit.unit, selectedHabit) };
      } else {
        const isTracker = selectedHabit.type === "tracker";

        availableCards["consistency"] = {
          label: isTracker ? "Logging rate" : isAvoidance ? "Clean rate" : "Habit consistency",
          value: isTracker && !analytics.totalDays ? "—" : `${Math.round(analytics.consistencyRate * 100)}%`
        };
        availableCards["completed-days"] = {
          label: isTracker ? "Days logged" : isAvoidance ? "Clean days" : "Completed days",
          value: isTracker ? `${analytics.activeDays} / ${analytics.totalDays}` : `${analytics.completedDays} / ${analytics.totalDays}`
        };
        if (isTracker && booleanHabit) {
          availableCards.yes = { label: "Yes", value: String(analytics.totalVolume) };
          availableCards.no = { label: "No", value: String(analytics.activeDays - analytics.totalVolume) };
        } else if (isTracker && analytics.measurement) {
          const { min, max, latest, median, within, comparable } = analytics.measurement;
          const reading = (value: number | null) => value === null ? "—" : formatValue(value, selectedHabit.unit, selectedHabit);
          availableCards.latest = { label: "Latest reading", value: reading(latest) };
          availableCards.range = { label: "Observed range", value: min === null || max === null ? "—" : formatRange(min, max, selectedHabit) };
          availableCards.median = { label: "Median", value: reading(median) };
          if (comparable) availableCards["within-target"] = { label: "Within target", value: `${within} / ${comparable}` };
          availableCards["active-average"] = { label: "Avg / logged day", value: reading(analytics.activeDays ? analytics.averageActiveDays : null) };
          availableCards["peak-day"] = { label: "Highest reading", value: reading(max) };
        } else if (!isTracker) {
          availableCards["partial-days"] = { label: "Partial days", value: String(analytics.partialDays) };
          availableCards["missed-days"] = { label: isAvoidance ? "Slip days" : "Missed days", value: String(analytics.missedDays) };
          availableCards["total-volume"] = {
            label: isAvoidance ? "Total slips" : "Total volume",
            value: formatStatValue(analytics.totalVolume, selectedHabit.unit, selectedHabit)
          };
          availableCards["active-average"] = { label: "Avg / active day", value: formatStatValue(analytics.averageActiveDays, selectedHabit.unit, selectedHabit) };
          availableCards["peak-day"] = { label: "Single-day peak", value: formatStatValue(analytics.peakValue, selectedHabit.unit, selectedHabit) };
        }
        availableCards["current-streak"] = {
          label: isTracker ? "Logging streak" : isAvoidance ? "Clean streak" : "Habit current streak",
          value: `${analytics.currentStreak} day${analytics.currentStreak === 1 ? "" : "s"}`
        };
        availableCards["best-streak"] = {
          label: isTracker ? "Best logging streak" : isAvoidance ? "Best clean streak" : "Habit best streak",
          value: `${analytics.bestStreak} day${analytics.bestStreak === 1 ? "" : "s"}`
        };
      }
      if ((booleanHabit && selectedHabit.type !== "tracker") || (isAvoidance && selectedHabit.cadence !== "daily")) {
        availableCards["current-streak"] = { label: isAvoidance ? "Clean streak" : "Current streak", value: `${analytics.currentStreak} ${cadenceUnit}${analytics.currentStreak === 1 ? "" : "s"}` };
        availableCards["best-streak"] = { label: isAvoidance ? "Best clean streak" : "Best streak", value: `${analytics.bestStreak} ${cadenceUnit}${analytics.bestStreak === 1 ? "" : "s"}` };
      }
    } else {
      const category = selectedCategory(ctx.settings.habits, ctx.habitFilter);
      const evaluations = category
        ? new Map(Array.from(ctx.evaluations, ([date, day]) => [date, categoryDayScore(day, category)]))
        : ctx.evaluations;
      const values = [...evaluations.values()].filter((evaluation) => evaluation.score !== null);
      const complete = values.filter((evaluation) => evaluation.score === 1).length;
      const partial = values.filter((evaluation) => evaluation.score !== null && evaluation.score > 0 && evaluation.score < 1).length;
      const missed = values.filter((evaluation) => evaluation.score === 0).length;
      const average = values.length ? values.reduce((sum, evaluation) => sum + (evaluation.score ?? 0), 0) / values.length : 0;

      const streakResult = calculateDailyStreak(ctx.today, (date) => evaluations.get(date));
      const bestStreak = bestDailyStreak(ctx.dates.filter((date) => date <= ctx.today), (date) => evaluations.get(date));

      availableCards["consistency"] = { label: "Daily consistency", value: category && !values.length ? "—" : `${Math.round(average * 100)}%` };
      availableCards["completed-days"] = { label: "Complete days", value: String(complete) };
      availableCards["partial-days"] = { label: "Partial days", value: String(partial) };
      availableCards["missed-days"] = { label: "Missed days", value: String(missed) };
      availableCards["current-streak"] = { label: streakResult.coversToday ? "Current daily streak" : "Streak before today", value: String(streakResult.streak) };
      availableCards["best-streak"] = { label: ctx.year === yearOf(ctx.today) ? "Best streak this year" : `Best streak (${ctx.year})`, value: String(bestStreak) };
      availableCards["total-volume"] = { label: "Days evaluated", value: String(values.length) };
    }

    if (booleanHabit) {
      delete availableCards["total-volume"];
      delete availableCards["active-average"];
      delete availableCards["peak-day"];
    }

    const requested = Array.isArray(config?.cards) ? config.cards : null;
    // Dashboard.md pins goal cards by default. Adapt that list for trackers without rewriting the vault.
    const stockTrackerLayout = selectedHabit?.type === "tracker" &&
      requested?.length === DEFAULT_GOAL_CARDS.length && DEFAULT_GOAL_CARDS.every((key, i) => requested[i] === key);
    if (requested && requested.length > 0 && !stockTrackerLayout) {
      const filtered: Array<{ value: string; label: string }> = [];
      for (const item of requested) {
        const canonicalKey = String(item).toLowerCase().replace(/[_\s]+/g, "-");
        const found = availableCards[canonicalKey]
          ?? (canonicalKey === "volume" ? availableCards["total-volume"] : undefined)
          ?? (canonicalKey === "streak" ? availableCards["current-streak"] : undefined)
          ?? (canonicalKey === "peak" ? availableCards["peak-day"] : undefined)
          ?? (canonicalKey === "average" ? availableCards["active-average"] : undefined)
          ?? (canonicalKey === "completed" ? availableCards["completed-days"] : undefined);
        if (found) filtered.push(found);
      }
      if (filtered.length > 0) return filtered;
    }

    // Default layout if not specified
    if (selectedHabit?.type === "tracker") {
      const metrics = booleanHabit ? ["yes", "no", "consistency"]
        : ["latest", "range", availableCards["within-target"] ? "within-target" : "median"];
      return [...metrics, "completed-days", "current-streak", "best-streak"].map(key => availableCards[key]);
    }
    if (booleanHabit) {
      return [availableCards["consistency"], availableCards["completed-days"], availableCards["current-streak"], availableCards["best-streak"]];
    }
    if (selectedHabit && selectedHabit.cadence !== "daily") {
      const lastCards = selectedHabit.type === "avoidance" ? ["current-streak", "best-streak"] : ["best-streak", "peak-day"];
      return [
        availableCards["consistency"],
        availableCards["completed-days"],
        availableCards["total-volume"],
        availableCards["active-average"],
        ...lastCards.map(key => availableCards[key])
      ].filter(Boolean);
    }

    return [
      availableCards["consistency"],
      availableCards["completed-days"],
      availableCards[selectedHabit ? "total-volume" : "partial-days"],
      availableCards[selectedHabit ? "active-average" : "missed-days"],
      availableCards["current-streak"],
      availableCards["best-streak"]
    ].filter(Boolean);
  }
}
