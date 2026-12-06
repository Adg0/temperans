import { App, Modal } from "obsidian";
import type { HabitStore } from "./data";
import { mountAnalyticsReport } from "./analytics-panel";

export class HabitAnalyticsModal extends Modal {
  private disposeReport?: () => void;

  constructor(
    app: App,
    private readonly store: HabitStore
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("temperans-modal", "temperans-analytics-modal");
    const header = this.contentEl.createDiv({ cls: "temperans-analytics-header" });
    header.createEl("h2", { text: "Habit analytics" });
    this.disposeReport = mountAnalyticsReport(this.contentEl, header, this.app, this.store);
  }

  onClose(): void {
    this.disposeReport?.();
    this.contentEl.empty();
  }
}
