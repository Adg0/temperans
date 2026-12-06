import { groupByHabitCategory } from "../../habit-category";
import { refreshInBackground } from "../background-refresh";
import { calendarModeFor } from "../format";
import { categoryFilterValue, selectedCategory } from "../filter";
import { setIcon } from "obsidian";
import { formatMonthYear, yearOf } from "../../date";
import { createTemperansDropdown } from "../../dropdown";
import { DashboardActionsModal } from "../../dashboard-actions-modal";
import { HabitLogModal } from "../../modals";
import { DashboardWidget, WidgetContext } from "../types";
import { DEFAULT_STATE } from "../../default-state";

export class HeaderWidget implements DashboardWidget {
  id = "header";
  name = "Header Controls";
  description = "Title, quick-log action, period navigation, and habit filter dropdown.";

  render(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): void {
    container.empty();
    container.addClass("temperans-header");

    const showActions = config?.showActions !== false;
    const showPeriodNav = config?.showPeriodNav !== false;
    const monthMode = (ctx.calendarMode ?? calendarModeFor(ctx.isCompact)) === "month";
    const showFilter = config?.showFilter !== false;

    const titleText = (typeof config?.title === "string" && config.title.trim())
      || ctx.host.state.dashboardTitle
      || DEFAULT_STATE.dashboardTitle;
    const subtitleText = (typeof config?.subtitle === "string")
      ? config.subtitle
      : (ctx.host.state.dashboardSubtitle ?? DEFAULT_STATE.dashboardSubtitle);

    const title = container.createDiv({ cls: "temperans-header-title" });
    title.createEl("h2", { text: titleText });
    if (subtitleText.trim()) {
      title.createEl("p", { text: subtitleText });
    }

    if (showActions) {
      const actions = container.createDiv({ cls: "temperans-header-actions" });
      const logButton = actions.createEl("button", { cls: "mod-cta", text: "Log today", attr: { type: "button" } });
      logButton.onclick = () => new HabitLogModal(
        ctx.app,
        ctx.host.store,
        ctx.today,
        selectedCategory(ctx.settings.habits, ctx.habitFilter)?.habits ?? ctx.settings.habits.filter((h) => h.enabled),
        undefined,
        async () => refreshInBackground(ctx),
        async (habitId) => {
          await ctx.host.syncEndpointHabit(habitId);
          await ctx.onRefresh();
        }
      ).open();

      const settingsButton = actions.createEl("button", {
        cls: "temperans-icon-button",
        attr: { type: "button", "aria-label": "Open Temperans actions" }
      });
      setIcon(settingsButton, "settings");
      settingsButton.onclick = () => new DashboardActionsModal(ctx.app, ctx.host, async () => ctx.onRefresh()).open();
    }

    if (showPeriodNav || showFilter) {
      const controls = container.createDiv({ cls: "temperans-controls" });

      if (showPeriodNav) {
        const nav = controls.createDiv({ cls: "temperans-nav" });
        const previousBtn = nav.createEl("button", {
          text: "‹",
          attr: {
            type: "button",
            "aria-label": monthMode ? "Previous month" : "Previous year"
          }
        });
        previousBtn.onclick = () => ctx.onNavigatePeriod(-1);

        const onTodayPeriod = monthMode
          ? ctx.year === yearOf(ctx.today) && ctx.month === Number(ctx.today.slice(5, 7))
          : ctx.year === yearOf(ctx.today);

        const periodLabel = nav.createEl("button", {
          text: monthMode ? formatMonthYear(ctx.year, ctx.month) : String(ctx.year),
          cls: "temperans-year",
          attr: onTodayPeriod
            ? { type: "button" }
            : { type: "button", "aria-label": "Jump to today" }
        });
        periodLabel.disabled = onTodayPeriod;
        periodLabel.onclick = () => ctx.onGoToToday();

        const nextBtn = nav.createEl("button", {
          text: "›",
          attr: {
            type: "button",
            "aria-label": monthMode ? "Next month" : "Next year"
          }
        });
        this.updateNextButtonState(nextBtn, ctx);
        nextBtn.onclick = () => ctx.onNavigatePeriod(1);
      }

      if (showFilter) {
        this.renderFilter(controls.createDiv({ cls: "temperans-header-filter" }), ctx);
      }
    }
  }

  update(container: HTMLElement, ctx: WidgetContext, config?: Record<string, unknown>): void {
    const filter = container.querySelector<HTMLElement>(".temperans-header-filter");
    if (filter && filter.dataset.value !== ctx.habitFilter) this.renderFilter(filter, ctx);
    if (config?.showPeriodNav === false) return;
    const monthMode = (ctx.calendarMode ?? calendarModeFor(ctx.isCompact)) === "month";
    const label = container.querySelector<HTMLButtonElement>(".temperans-year");
    if (label) {
      const onTodayPeriod = monthMode
        ? ctx.year === yearOf(ctx.today) && ctx.month === Number(ctx.today.slice(5, 7))
        : ctx.year === yearOf(ctx.today);
      label.textContent = monthMode ? formatMonthYear(ctx.year, ctx.month) : String(ctx.year);
      label.disabled = onTodayPeriod;
    }

    const nextBtn = container.querySelector<HTMLButtonElement>(".temperans-nav button:last-child");
    if (nextBtn) {
      this.updateNextButtonState(nextBtn, ctx);
    }
  }

  private renderFilter(filter: HTMLElement, ctx: WidgetContext): void {
    filter.empty();
    filter.dataset.value = ctx.habitFilter;
    const groups = groupByHabitCategory(ctx.settings.habits.filter(h => h.enabled), h => h.category);
    createTemperansDropdown(filter, {
      value: ctx.habitFilter,
      options: [
        { value: "overall", label: "Overall daily consistency" },
        ...groups.flatMap(group => [
          ...(group.label ? [{
            value: categoryFilterValue(group.items[0]?.category),
            label: group.label,
            selectedLabel: `${group.label} · daily consistency`,
            group
          }] : []),
          ...group.items.map(h => ({ value: h.id, label: `${h.name} (${h.cadence})`, group }))
        ])
      ],
      ariaLabel: "Choose a habit or category heat map",
      className: "temperans-dashboard-dropdown",
      onChange: (value) => {
        filter.dataset.value = value;
        ctx.onSelectHabit(value);
      }
    });
  }

  private updateNextButtonState(nextBtn: HTMLButtonElement, ctx: WidgetContext): void {
    if ((ctx.calendarMode ?? calendarModeFor(ctx.isCompact)) === "month") {
      const todayYear = yearOf(ctx.today);
      const todayMonth = Number(ctx.today.slice(5, 7));
      nextBtn.disabled = ctx.year > todayYear || (ctx.year === todayYear && ctx.month >= todayMonth);
    } else {
      nextBtn.disabled = ctx.year >= yearOf(ctx.today);
    }
  }
}
