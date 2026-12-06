import { groupByHabitCategory, normalizeHabitCategory } from "../habit-category";
import type { DayEvaluation, HabitDefinition } from "../types";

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
