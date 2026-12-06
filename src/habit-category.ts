/** Keep category labels readable while treating blank or non-text values as unassigned. */
export function normalizeHabitCategory(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

/** Keep settings order within groups and place unassigned habits last. */
export function groupByHabitCategory<T>(items: T[], categoryOf: (item: T) => unknown) {
  const groups = new Map<string, { label: string; items: T[] }>();
  const unassigned: T[] = [];
  for (const item of items) {
    const label = normalizeHabitCategory(categoryOf(item));
    if (!label) {
      unassigned.push(item);
      continue;
    }
    const key = label.toLowerCase();
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { label, items: [item] });
  }
  const result = [...groups.values()];
  if (unassigned.length) {
    const label = groups.has("uncategorized") ? "No category" : "Uncategorized";
    result.push({ label: groups.size ? label : "", items: unassigned });
  }
  return result;
}
