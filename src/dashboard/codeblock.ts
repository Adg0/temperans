import { abortable, checkAbort, isAbort } from "../async";
import { App, MarkdownRenderChild, Notice } from "obsidian";
import { daysInYear, monthOf, todayInZone, yearOf } from "../date";
import { defaultWidgetRegistry } from "./registry";
import { DashboardHost, WidgetContext } from "./types";
import { parseCodeblockConfig } from "./codeblock-parser";
import { calendarModeFor } from "./format";
import { StagedDashboard, WidgetEntry } from "./staged-renderer";
import { VisibilityGate } from "./visibility";
import { validDashboardFilter } from "./filter";
export { parseCodeblockConfig, parseYamlSafe } from "./codeblock-parser";
export type { CodeblockConfig } from "./codeblock-parser";

export class TemperansCodeblockChild extends MarkdownRenderChild {
  private disposed = false;
  private controller?: AbortController;
  private visibility?: VisibilityGate;
  constructor(private readonly app: App, private readonly host: DashboardHost, private readonly source: string,
    containerEl: HTMLElement, private readonly onUnloadCallback?: (child: TemperansCodeblockChild) => void) { super(containerEl); }
  onload(): void {
    this.visibility = new VisibilityGate(this.containerEl, visible => {
      if (visible) void this.render(); else this.controller?.abort();
    });
    void this.visibility.start().then(() => {
      if (!this.disposed) void this.render();
    });
  }
  async render(): Promise<void> {
    if (this.disposed || this.visibility && !this.visibility.visible) return;
    const activeEl = this.containerEl.ownerDocument?.activeElement;
    if (activeEl && this.containerEl.contains(activeEl) && (activeEl.instanceOf(HTMLInputElement) || activeEl.instanceOf(HTMLTextAreaElement))) {
      return;
    }
    this.controller?.abort(); this.controller = new AbortController();
    try { await renderTemperansCodeblock(this.app, this.host, this.source, this.containerEl, this.controller.signal, () => this.render()); }
    catch (error) { if (!isAbort(error)) new Notice(error instanceof Error ? error.message : "Dashboard refresh failed."); }
  }
  cancelRender(): void { this.controller?.abort(); }
  onunload(): void {
    this.disposed = true; this.controller?.abort(); this.visibility?.stop();
    this.onUnloadCallback?.(this); this.containerEl.empty();
  }
}
const renders = new WeakMap<HTMLElement, { controller: AbortController; source: string; filter?: string }>();
export async function renderTemperansCodeblock(app: App, host: DashboardHost, source: string, el: HTMLElement,
  parentSignal?: AbortSignal, refresh?: () => Promise<void>): Promise<void> {
  const previous = renders.get(el);
  previous?.controller.abort();
  const controller = new AbortController();
  const state = { controller, source, filter: previous?.source === source ? previous.filter : undefined };
  renders.set(el, state);
  parentSignal?.addEventListener("abort", () => controller.abort(), { once: true });
  if (parentSignal?.aborted) controller.abort();
  const signal = controller.signal;
  checkAbort(signal);
  el.empty(); el.addClass("temperans-dashboard", "temperans-embedded-dashboard");
  el.style.setProperty("--temperans-accent", host.state.heatmapColor);
  const { habitFilters, year, date: configuredDate, widgets } = parseCodeblockConfig(source);
  el.toggleClass("is-logger-only", widgets.length === 1 && widgets[0].widget === "logger");
  const settings = await abortable(host.store.loadSettings(), signal);
  checkAbort(signal);
  const today = todayInZone(settings.timezone), dates = daysInYear(year);
  const enabledIds = new Set(settings.habits.filter(h => h.enabled).map(h => h.id));
  const validFilters = habitFilters?.filter(id => enabledIds.has(id));
  const validHabit = habitFilters
    ? validFilters?.length === 1 ? validFilters[0] : "overall"
    : validDashboardFilter(settings.habits, state.filter ?? "overall");
  state.filter = validHabit;
  const eligible = dates.filter(date => date <= today);
  const selectedDate = configuredDate && yearOf(configuredDate) === year
    ? configuredDate
    : yearOf(today) === year
    ? today
    : eligible.at(-1) ?? null;
  const isCompact = el.clientWidth > 0 && el.clientWidth <= 720;
  const calendar = widgets.find(item => item.widget === "calendar" || item.widget === "heatmap");
  let staged: StagedDashboard;
  const ctx: WidgetContext = {
    app, host, container: el, year, month: selectedDate ? monthOf(selectedDate) : 1, selectedDate, habitFilter: validHabit,
    ...(validFilters && validFilters.length > 0 ? { habitFilters: validFilters } : {}),
    settings, logs: new Map(), evaluations: new Map(), analytics: new Map(), dates, today, isCompact,
    calendarMode: calendarModeFor(isCompact, calendar?.config?.mode), dayButtons: new Map(),
    onSelectDay: date => {
      const previous = ctx.selectedDate ? ctx.dayButtons.get(ctx.selectedDate) : undefined;
      previous?.removeClass("is-selected"); previous?.setAttr("aria-pressed", "false"); if (previous) previous.tabIndex = -1;
      const next = ctx.dayButtons.get(date); next?.addClass("is-selected"); next?.setAttr("aria-pressed", "true"); if (next) next.tabIndex = 0;
      void staged.selectDay(date).catch(error => { if (!isAbort(error)) new Notice(error instanceof Error ? error.message : "Could not load the selected day."); });
    },
    onSelectHabit: filter => {
      state.filter = filter;
      void staged.selectFilter(filter).catch(error => {
        if (!isAbort(error)) new Notice(error instanceof Error ? error.message : "Could not filter the dashboard.");
      });
    },
    onNavigatePeriod: () => {}, onGoToToday: () => { if (yearOf(today) === year) ctx.onSelectDay(today); },
    onRefresh: refresh ?? (() => renderTemperansCodeblock(app, host, source, el))
  };
  const entries: WidgetEntry[] = [];
  for (const item of widgets) {
    const widget = defaultWidgetRegistry.get(item.widget);
    // A note with an explicit habit list has a fixed scope.
    const config = widget?.id === "header" && habitFilters?.length ? { ...item.config, showFilter: false } : item.config;
    if (widget) entries.push({ widget, config, container: el.createDiv({ cls: "temperans-widget temperans-widget-" + widget.id }) });
  }
  staged = new StagedDashboard(entries, ctx, signal);
  await staged.run();
}
