import { groupByHabitCategory, normalizeHabitCategory } from "../habit-category";
import type { DayEvaluation, HabitDefinition } from "../types";
import type { WidgetContext } from "./types";

type DashboardScope = Pick<WidgetContext, "settings" | "habitFilter" | "habitFilters">;

export function dashboardHabitIds(ctx: DashboardScope): ReadonlySet<string> | undefined {
  const category = selectedCategory(ctx.settings.habits, ctx.habitFilter);
  if (category) return category.habitIds;
  if (ctx.habitFilters?.length) return new Set(ctx.habitFilters);
  return ctx.habitFilter === "overall" ? undefined : new Set([ctx.habitFilter]);
}

export function dashboardHabits(ctx: DashboardScope): HabitDefinition[] {
  const ids = dashboardHabitIds(ctx);
  return ctx.settings.habits.filter(h => h.enabled && (!ids || ids.has(h.id)));
}

export function periodicGoals(ctx: DashboardScope, config?: Record<string, unknown>): HabitDefinition[] {
  const cadences = Array.isArray(config?.cadences)
    ? new Set(config.cadences.map(c => String(c).toLowerCase().trim())) : undefined;
  return dashboardHabits(ctx).filter(h => h.type !== "tracker" && h.cadence !== "daily" && (!cadences || cadences.has(h.cadence)));
}

export interface DashboardCategory {
  label: string;
  habits: HabitDefinition[];
  habitIds: ReadonlySet<string>;
}

// The store supplies a new habits array when the settings change.
const categoryIndexes = new WeakMap<HabitDefinition[], Map<string, DashboardCategory>>();

// A colon cannot occur in a habit ID; the empty suffix identifies unassigned habits.
export function categoryFilterValue(label: string | undefined): string {
  return "category:" + (normalizeHabitCategory(label)?.toLowerCase() ?? "");
}

export function selectedCategory(habits: HabitDefinition[], filter: string): DashboardCategory | undefined {
  if (!filter.startsWith("category:")) return undefined;
  let index = categoryIndexes.get(habits);
  if (!index) {
    index = new Map();
    const groups = groupByHabitCategory(habits.filter(habit => habit.enabled), habit => habit.category);
    for (const { label, items } of groups) {
      if (!label) continue;
      const key = categoryFilterValue(items[0].category);
      index.set(key, { label, habits: items, habitIds: new Set(items.map(habit => habit.id)) });
    }
    categoryIndexes.set(habits, index);
  }
  return index.get(filter);
}

export function validDashboardFilter(habits: HabitDefinition[], filter: string): string {
  if (filter === "overall" || habits.some(habit => habit.enabled && habit.id === filter) || selectedCategory(habits, filter)) return filter;
  return "overall";
}

export function categoryDayScore(evaluation: DayEvaluation, category: DashboardCategory): Pick<DayEvaluation, "completed" | "eligible" | "score"> {
  let completed = 0;
  let eligible = 0;
  for (const item of evaluation.habits) {
    if (item.status === "not-applicable" || !category.habitIds.has(item.habit.id)) continue;
    eligible++;
    if (item.status === "complete") completed++;
  }
  return { completed, eligible, score: eligible ? completed / eligible : null };
}
