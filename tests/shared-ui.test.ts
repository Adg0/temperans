import { beforeEach, describe, expect, it, vi } from "vitest";
import { Element, lastModal, notices, Platform } from "./helpers/obsidian-ui";
import type { App } from "obsidian";
import type TemperansHabitsPlugin from "../src/main";
import type { DashboardActionsHost } from "../src/dashboard-actions-modal";
import type { HabitStore } from "../src/data";
import type { PeerSyncService } from "../src/peer-sync/service";

vi.mock("obsidian", () => import("./helpers/obsidian-ui"));
vi.mock("../src/dropdown", () => ({
  createTemperansDropdown: (parent: Element, config: { onChange(value: string): void }) => { parent.dropdown = config; }
}));

import { TemperansSettingTab } from "../src/settings";
import { DashboardActionsModal } from "../src/dashboard-actions-modal";
import { renderAddHabitForm } from "../src/habit-form";
import { renderHealthConnectPanel } from "../src/integrations/health-connect-panel";
import { renderPeerSyncSettings } from "../src/peer-sync/settings-panel";
import { renderAnalyticsPanel } from "../src/analytics-panel";
import { buildAnalyticsReport, reportPeriods } from "../src/analytics-report";
import type { HabitDefinition } from "../src/types";
import { emptyDailyLog } from "../src/log-schema";

const makeStore = () => ({
  loadSettings: vi.fn().mockResolvedValue({ timezone: "UTC", habits: ["reading", "reading-2"].map(id => ({ id, name: id, unit: "pages", cadence: "daily", enabled: true, targetHistory: [] })) }),
  addHabit: vi.fn().mockResolvedValue(undefined)
});
const storeType = (store: ReturnType<typeof makeStore>) => store as unknown as HabitStore;
const change = (root: Element, name: string, value: unknown) => root.field(name).controls[0].change(value);
const choose = (root: Element, name: string, value: string) => root.field(name).controlEl.dropdown!.onChange(value);
const action = (root: Element, title: string) => root.find(node => node.attrs["aria-label"]?.startsWith(`${title}:`) ?? false).onclick!();

beforeEach(() => { notices.length = 0; Platform.isDesktopApp = true; Platform.isMobileApp = false; });

describe("shared habit creation", () => {
  it.each(["settings", "actions"])("retains the %s entry point, save and return navigation", async (entry) => {
    const store = makeStore();
    const refreshed = vi.fn().mockResolvedValue(undefined);
    let root: Element;
    let settingsPage: Element | undefined;
    if (entry === "settings") {
      const mockApp = { vault: { on: () => ({}) } } as unknown as App;
      const mockPlugin = { store, state: {}, refreshDashboards: refreshed, registerEvent: () => {} } as unknown as TemperansHabitsPlugin;
      const tab = new TemperansSettingTab(mockApp, mockPlugin);
      const defs = tab.getSettingDefinitions();
      const habitsPageDef = (defs[0] as unknown as { items: Array<{ name: string; page: () => { display(): void; containerEl: unknown } }> }).items.find((i) => i.name === "Configure habits")!;
      const page = habitsPageDef.page();
      page.display();
      settingsPage = page.containerEl as unknown as Element;
      await vi.waitFor(() => expect(settingsPage!.all().some((n) => n.attrs["aria-label"]?.startsWith("Create a new habit:") ?? false)).toBe(true));
      await action(settingsPage, "Create a new habit");
      root = (lastModal?.contentEl ?? settingsPage) as unknown as Element;
    } else {
      const modal = new DashboardActionsModal({} as App, { store } as unknown as DashboardActionsHost, refreshed);
      modal.onOpen();
      root = modal.contentEl as unknown as Element;
      await action(root, "Add a habit");
    }
    await vi.waitFor(() => expect(root.field("Habit name")).toBeDefined());
    change(root, "Habit name", " Reading ");
    change(root, "Category", " Study ");
    change(root, "Minimum target", "15");
    change(root, "Maximum target", "60");
    change(root, "Multi-entry sessions", true);
    expect(root.all().some(node => node.setting?.name === "Use H:MM time format")).toBe(false);
    choose(root, "Unit", "custom");
    change(root, "Custom unit name", " pomodoros ");
    choose(root, "Goal cadence", "quarterly");
    await root.button("Create habit").onclick!();
    expect(store.addHabit).toHaveBeenCalledWith(expect.objectContaining({
      id: "reading-3", name: "Reading", category: "Study", unit: "pomodoros", cadence: "quarterly", type: "session",
      enabled: true, targetHistory: [{ effectiveDate: expect.any(String), min: 15, max: 60 }]
    }));
    expect(refreshed).toHaveBeenCalledOnce();
    const returnContainer = settingsPage ?? root;
    expect(returnContainer.all().some((node) => node.textContent?.toLowerCase().includes("habits") || node.textContent?.includes("Habit actions"))).toBe(true);
  });

  it.each(["Avoidance habit", "Metric tracker"])("saves %s with the correct target and keyboard selection", async title => {
    const root = new Element(), store = makeStore();
    await renderAddHabitForm(root.element(), storeType(store), vi.fn());
    change(root, "Habit name", "New Habit");
    const preventDefault = vi.fn();
    root.find(node => node.attrs["aria-label"] === title).onkeydown!({ key: " ", preventDefault });
    await root.button("Create habit").onclick!();
    const habit = store.addHabit.mock.calls[0][0];
    expect(habit.type).toBe(title === "Avoidance habit" ? "avoidance" : "tracker");
    expect(habit.targetHistory[0]).toEqual({ effectiveDate: expect.any(String), ...(title === "Avoidance habit" ? { max: 0 } : {}) });
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it("offers Boolean as a unit and removes numeric targets and session controls", async () => {
    const root = new Element(), store = makeStore();
    await renderAddHabitForm(root.element(), storeType(store), vi.fn());
    change(root, "Habit name", "Stretch");
    choose(root, "Unit", "boolean");
    expect(root.all().some(node => ["Minimum target", "Maximum target", "Multi-entry sessions"].includes(node.setting?.name ?? ""))).toBe(false);
    await root.button("Create habit").onclick!();
    expect(store.addHabit).toHaveBeenCalledWith(expect.objectContaining({
      unit: "boolean", type: "metric", targetHistory: [{ effectiveDate: expect.any(String), min: 1 }]
    }));
  });

  it.each([["", "30", ""], ["date", "30", ""], ["Read", "-1", ""], ["Read", "30", "20"], ["Read", "Infinity", ""]])(
    "rejects invalid input (%s, %s, %s) without writing", async (name, min, max) => {
      const root = new Element(), store = makeStore(), done = vi.fn();
      await renderAddHabitForm(root.element(), storeType(store), done);
      change(root, "Habit name", name);
      change(root, "Minimum target", min);
      change(root, "Maximum target", max);
      await root.button("Create habit").onclick!();
      expect(store.addHabit).not.toHaveBeenCalled();
      expect(done).not.toHaveBeenCalled();
      expect(notices).toHaveLength(1);
    }
  );
});

describe("shared sync and analytics panels", () => {
  it.each([false, true])("imports companion data on mobile=%s", async mobile => {
    Platform.isMobileApp = mobile;
    const root = new Element(), importer = vi.fn().mockResolvedValue({ imported: 4 }), refreshed = vi.fn();
    renderHealthConnectPanel(root.element(), importer, refreshed);
    await root.button("Import companion data").onclick!();
    expect(importer).toHaveBeenCalledOnce();
    expect(refreshed).toHaveBeenCalledOnce();
    expect(root.button("Import companion data").disabled).toBe(false);
  });

  it("restores the import action after a failure and allows retrying", async () => {
    const root = new Element(), importer = vi.fn().mockRejectedValueOnce(new Error("Missing staging file")).mockResolvedValue({ imported: 1 }), refreshed = vi.fn();
    renderHealthConnectPanel(root.element(), importer, refreshed);
    await root.button("Import companion data").onclick!();
    expect(notices).toContain("Missing staging file");
    expect(refreshed).not.toHaveBeenCalled();
    expect(root.button("Import companion data").disabled).toBe(false);
    await root.button("Import companion data").onclick!();
    expect(refreshed).toHaveBeenCalledOnce();
  });

  it("preserves host controls and paired profile edits", async () => {
    const root = new Element(), refresh = vi.fn();
    const service = {
      app: {} as App,
      isHosting: false, configuredPort: 43887, setHostPort: vi.fn(), startHost: vi.fn(),
      getRemoteProfile: vi.fn().mockResolvedValue({ url: "", secret: "" }),
      saveRemoteProfile: vi.fn(), compare: vi.fn().mockResolvedValue({ plan: [] }), forgetRemoteProfile: vi.fn()
    };
    await renderPeerSyncSettings(root.element(), service as unknown as PeerSyncService, refresh);
    await change(root, "Local host port", "45000");
    await root.field("Local host port").controls[1].click();
    expect(service.setHostPort).toHaveBeenCalledWith(45000);
    expect(service.startHost).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    await change(root, "Connection detail", "http://192.168.1.20:43887#abcdefghijklmnop");
    expect(service.saveRemoteProfile).not.toHaveBeenCalled();
    await root.button("Connect").onclick!();
    expect(service.saveRemoteProfile).toHaveBeenCalledWith("http://192.168.1.20:43887", "abcdefghijklmnop");
    await root.button("Change connection").onclick!();
    await root.button("Forget paired device").onclick!();
    expect(service.forgetRemoteProfile).toHaveBeenCalledOnce();
  });

  it("groups analytics by category, averaging only habits with goals due", () => {
    const day = "2025-01-01";
    const habit: HabitDefinition = { id: "reading", name: "Reading", cadence: "daily", unit: "pages", enabled: true, targetHistory: [{ effectiveDate: day, min: 10 }] };
    const summary = buildAnalyticsReport([habit], new Map(), reportPeriods({ kind: "year", anchor: day }, day), "UTC");
    const first = summary.habits[0];
    const entry = (category: string, dueGoals: number, completedGoals: number) => ({
      ...first, habit: { ...habit, category }, current: { ...first.current, dueGoals, completedGoals }
    });
    const root = new Element();
    renderAnalyticsPanel(root.element(), { ...summary, habits: [
      entry("", 1, 1), entry("Fitness", 10, 8), entry(" fitness ", 5, 2),
      entry("Fitness", 0, 0), entry("Study", 0, 0)
    ] });
    const headings = root.all().filter(node => node.cls === "temperans-analytics-group");
    expect(headings.map(node => node.children.map(child => child.textContent))).toEqual([
      ["Fitness", "60% average consistency"], ["Study"], ["Uncategorized", "100% average consistency"]
    ]);
  });

  it.each([true, false])("preserves the annual peak date display for the entry point (%s)", showDate => {
    const day = "2025-01-01";
    const log = emptyDailyLog(day);
    log.metrics.reading = 25;
    const habit: HabitDefinition = { id: "reading", name: "Reading", unit: "pages", cadence: "daily", enabled: true, targetHistory: [{ effectiveDate: day, min: 10 }] };
    const report = buildAnalyticsReport([habit], new Map([[day, log]]), reportPeriods({ kind: "year", anchor: day }, day), "UTC");
    const root = new Element();
    renderAnalyticsPanel(root.element(), report, showDate);
    const row = root.find(node => node.children.some(child => child.textContent === "Single-day peak"));
    expect(row.children[1].textContent.startsWith("25 pages")).toBe(true);
    expect(row.children[1].textContent.includes("2025")).toBe(showDate);
  });

  it("shows seven days for a partial week and distinguishes a zero reading from adjacent missing days", () => {
    const log = emptyDailyLog("2025-01-08");
    log.metrics.pain = 0;
    const tracker: HabitDefinition = { id: "pain", name: "Pain level", type: "tracker", unit: "points", cadence: "daily", enabled: true,
      targetHistory: [{ effectiveDate: "2025-01-07", min: 0, max: 3 }] };
    const report = buildAnalyticsReport([tracker], new Map([[log.date, log]]), reportPeriods({ kind: "week", anchor: log.date }, "2025-01-09"), "UTC");
    const root = new Element();
    renderAnalyticsPanel(root.element(), report);
    const details = root.find(node => node.tag === "details" && node.children[0].textContent === "Daily entries");
    expect(details.children[1].children.map(row => row.children[1].textContent)).toEqual([
      "Before tracking", "Unlogged", "0 points", "Unlogged", "Upcoming", "Upcoming", "Upcoming"
    ]);
    expect(root.textContent).toContain("1 of 1 logged day");
    expect(root.textContent).not.toContain("Total volume");
  });

  it("compares avoidance limits across a week with no entries and a week with a slip", () => {
    const slip = emptyDailyLog("2024-12-30");
    slip.metrics.smoking = 1;
    const habit: HabitDefinition = { id: "smoking", name: "Smoking", type: "avoidance", unit: "count",
      cadence: "daily", enabled: true, targetHistory: [{ effectiveDate: slip.date, max: 0 }] };
    const today = "2025-01-07";
    const report = buildAnalyticsReport([habit], new Map([[slip.date, slip]]), reportPeriods({ kind: "week", anchor: today }, today), "UTC");
    const root = new Element();
    renderAnalyticsPanel(root.element(), report);
    const metrics = root.all().filter(node => node.cls === "temperans-analytics-row");
    const value = (label: string) => metrics.find(row => row.children[0].textContent === label)?.children[1].textContent;
    expect(value("Within limit")).toBe("2 of 2 days (100%)");
    expect(value("Days recorded")).toBe("0 of 2");
    expect(value("Consistency change")).toBe("+50%");
    const comparison = root.find(node => node.tag === "details" && node.cls === "temperans-report-comparison");
    expect(comparison.children[0].tag).toBe("summary");
    expect(comparison.textContent).toContain("Previous1 of 2 · 50%");
    expect(comparison.textContent).toContain("Current2 of 2 · 100%");
    expect(metrics.filter(row => row.children[1].textContent === "No occurrence logged")).toHaveLength(2);
    expect(metrics.filter(row => row.children[1].textContent === "Upcoming")).toHaveLength(5);
  });

  it("displays the absolute yes-rate difference for recorded responses", () => {
    const habit: HabitDefinition = { id: "outdoors", name: "Went outdoors", type: "tracker", unit: "boolean",
      cadence: "daily", enabled: true, targetHistory: [{ effectiveDate: "2026-11-01" }] };
    const logs = new Map<string, ReturnType<typeof emptyDailyLog>>();
    for (const [month, yesDays] of [["11", 5], ["12", 4]] as const) {
      for (let day = 1; day <= 6; day++) {
        const log = emptyDailyLog(`2026-${month}-0${day}`);
        log.metrics.outdoors = Number(day <= yesDays);
        logs.set(log.date, log);
      }
    }
    const day = "2026-12-06";
    const report = buildAnalyticsReport([habit], logs, reportPeriods({ kind: "month", anchor: day }, day), "UTC");
    const root = new Element();
    renderAnalyticsPanel(root.element(), report);
    const comparison = root.find(node => node.tag === "details" && node.cls === "temperans-report-comparison");
    expect(comparison.children[0].textContent).toBe("Yes rate change-16.7%");
    expect(comparison.textContent).toContain("Previous5 of 6 · 83.3%");
    expect(comparison.textContent).toContain("Current4 of 6 · 66.7%");
  });
});


it("saves the edited staging path before importing and blocks import if saving fails", async () => {
  const root = new Element(), importer = vi.fn().mockResolvedValue({ imported: 1 }), refreshed = vi.fn();
  const save = vi.fn().mockRejectedValueOnce(new Error("Invalid staging path"));
  renderHealthConnectPanel(root.element(), importer, refreshed, { path: "", defaultPath: "Habit Logs/habit-sync-staging.json", save });
  change(root, "Staging file path", "Habit Logs/Exports/health.json");
  await root.button("Import companion data").onclick!();
  expect(importer).not.toHaveBeenCalled();
  expect(notices).toContain("Invalid staging path");
  await root.button("Import companion data").onclick!();
  expect(save).toHaveBeenLastCalledWith("Habit Logs/Exports/health.json");
  expect(importer).toHaveBeenCalledOnce();
  expect(save.mock.invocationCallOrder[1]).toBeLessThan(importer.mock.invocationCallOrder[0]);
  change(root, "Staging file path", "");
  await root.field("Staging file path").controls[1].click();
  expect(save).toHaveBeenLastCalledWith("");
  expect(root.all().some(node => node.textContent === "File: Habit Logs/habit-sync-staging.json")).toBe(true);
});
