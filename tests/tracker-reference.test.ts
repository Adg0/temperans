import { afterEach, expect, it, vi } from "vitest";
import { parse, stringify } from "yaml";
import { HabitStore } from "../src/data";
import { evaluateDailyLog } from "../src/evaluation";
import { renderAddHabitForm } from "../src/habit-form";
import { EditHabitModal, HabitLogModal } from "../src/modals";
import type { HabitDefinition } from "../src/types";
import { memoryVault } from "./helpers/memory-vault";
import { Element } from "./helpers/obsidian-ui";

vi.mock("obsidian", async original => ({ ...await original<object>(), parseYaml: parse, stringifyYaml: stringify }));
vi.mock("../src/dropdown", () => ({ createTemperansDropdown: vi.fn() }));

const day = "2026-11-02";
const tracker: HabitDefinition = {
  id: "weight", name: "Weight", unit: "kg", type: "tracker", cadence: "daily", enabled: true,
  targetHistory: [{ effectiveDate: "2026-10-01" }, { effectiveDate: "2026-10-20", min: 70, max: 75 }]
};
const change = (root: Element, name: string, value: string) => root.field(name).controls[0].change(value);
afterEach(() => vi.useRealTimers());

it("creates optional tracker references and dates later edits without replacing older limits", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(day + "T12:00:00Z"));
  const f = memoryVault();
  f.put("Habit Logs/Settings.md", `---\n${stringify({ timezone: "UTC", habits: [tracker] })}---\n`);
  const store = new HabitStore(f.app, "Habit Logs");
  const form = new Element();
  await renderAddHabitForm(form.element(), store, vi.fn());
  form.find(node => node.attrs["aria-label"] === "Metric tracker").onclick!();
  change(form, "Habit name", "Mood");
  change(form, "Reference maximum (count)", "8");
  await form.button("Create habit").onclick!();
  const created = (await store.loadSettings()).habits.find(h => h.id === "mood");
  expect(created?.targetHistory).toEqual([{ effectiveDate: day, max: 8 }]);

  async function edit(habit: HabitDefinition, min: string, max: string) {
    const saved = vi.fn<(updated: HabitDefinition) => Promise<void>>().mockResolvedValue();
    const dialog = new EditHabitModal(f.app, habit, "UTC", saved);
    dialog.onOpen();
    const root = dialog.contentEl as unknown as Element;
    change(root, "Reference minimum (kg)", min);
    change(root, "Reference maximum (kg)", max);
    await root.find(node => node.cls.includes("temperans-modal-save-row")).setting!.controls[0].click();
    return saved.mock.calls[0]?.[0];
  }
  expect(await edit(tracker, "80", "70")).toBeUndefined();
  const edited = await edit(tracker, "72", "74");
  expect(edited.targetHistory).toEqual([...tracker.targetHistory, { effectiveDate: day, min: 72, max: 74 }]);
  const cleared = await edit(edited, "", "");
  expect(cleared.targetHistory).toEqual([...tracker.targetHistory, { effectiveDate: day }]);
  expect((await edit(cleared, "", "")).targetHistory).toEqual(cleared.targetHistory);

  const sleep = new EditHabitModal(f.app, { ...tracker, id: "sleep", unit: "hours" }, "UTC", vi.fn());
  sleep.onOpen();
  expect((sleep.contentEl as unknown as Element).field("Reference minimum (minutes)")).toBeDefined();
});

it("preserves note-only tracker days, counts an explicit zero, and removes cleared readings on disk", async () => {
  vi.useFakeTimers();
  const f = memoryVault();
  f.put("Habit Logs/Settings.md", `---\n${stringify({ timezone: "UTC", habits: [tracker] })}---\n`);
  const store = new HabitStore(f.app, "Habit Logs");
  const root = new Element();
  Object.assign(root, { ownerDocument: { defaultView: globalThis } });
  const modal = new HabitLogModal(f.app, store, day, [tracker], undefined, undefined, undefined, true);
  await modal.mountInline(root.element());
  const readSaved = async () => {
    await vi.advanceTimersByTimeAsync(801);
    store.invalidate();
    return store.getLog(day);
  };
  change(root, "Session remark", "Check-in");
  let saved = await readSaved();
  expect(saved.metricNotes.weight).toBe("Check-in");
  expect(saved.metrics.weight).toBeUndefined();
  change(root, "Progress amount", "0");
  expect(root.textContent).toContain("✓ Logged");
  saved = await readSaved();
  expect(saved.metrics.weight).toBe(0);
  expect(evaluateDailyLog(saved, day, { habits: [tracker], timezone: "UTC" }).eligible).toBe(0);
  root.button("Clear").onclick!();
  saved = await readSaved();
  expect(saved.metrics.weight).toBeUndefined();
  expect(saved.metricNotes.weight).toBe("Check-in");
  change(root, "Session remark", "");
  saved = await readSaved();
  expect(saved.metricNotes.weight).toBeUndefined();
  expect(parse(f.contents.get(await store.pathFor(day))!.split("---")[1])).not.toHaveProperty("weight");

  const sessions = [{ title: "Morning check-in", note: "Before breakfast", count: 1 }];
  await store.updateLog(day, log => ({
    ...log, metrics: { weight: 72.1 }, metricSources: { weight: "health-connect" }, sessions: { weight: sessions }
  }));
  change(root, "Session remark", "Imported measurement");
  saved = await readSaved();
  expect(saved.metrics.weight).toBe(72.1);
  expect(saved.metricSources.weight).toBe("health-connect");
  root.button("Clear").onclick!();
  saved = await readSaved();
  expect(saved.metrics.weight).toBeUndefined();
  expect(saved.sessions.weight).toEqual(sessions);
  expect(saved.metricNotes.weight).toBe("Imported measurement");
});
