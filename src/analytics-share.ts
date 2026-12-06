import { App, Notice, setIcon, setTooltip } from "obsidian";
import { saveAnalyticsExport } from "./analytics-export";
import type { HabitStore } from "./data";
import type { AnalyticsReport } from "./analytics-report";

const displayedReports = new WeakMap<HTMLElement, AnalyticsReport>();

export function visibleAnalyticsReport(doc: Document): AnalyticsReport | undefined {
  const triggers = doc.querySelectorAll<HTMLElement>(".temperans-analytics-share-trigger");
  const trigger = triggers[triggers.length - 1];
  return trigger && displayedReports.get(trigger);
}

export function renderAnalyticsShareActions(
  parent: HTMLElement,
  app: App,
  store: HabitStore,
  summary: AnalyticsReport
): void {
  const section = parent.createDiv({ cls: "temperans-analytics-share" });
  const shareButton = section.createEl("button", {
    cls: "temperans-analytics-share-trigger",
    attr: {
      type: "button",
      "aria-label": "Share analytics summary",
      "aria-haspopup": "menu",
      "aria-expanded": "false"
    }
  });
  setTooltip(shareButton, "Share analytics summary");
  setIcon(shareButton, "share");
  displayedReports.set(shareButton, summary);

  const menu = section.createDiv({ cls: "temperans-analytics-share-menu" });
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Share analytics summary");

  const jsonButton = createMenuAction(menu, "Save JSON file", "file-json", "Save analytics summary as JSON");
  const csvButton = createMenuAction(menu, "Save CSV file", "file-spreadsheet", "Save analytics summary as CSV");

  let outsidePointerListener: ((event: PointerEvent) => void) | undefined;
  const menuButtons = [jsonButton, csvButton];
  const setOpen = (open: boolean): void => {
    if (section.classList.contains("is-open") === open) return;
    section.toggleClass("is-open", open);
    shareButton.setAttribute("aria-expanded", String(open));
    if (open) {
      outsidePointerListener = (event) => {
        if (!section.contains(event.target as Node)) setOpen(false);
      };
      section.ownerDocument.addEventListener("pointerdown", outsidePointerListener, true);
    } else if (outsidePointerListener) {
      section.ownerDocument.removeEventListener("pointerdown", outsidePointerListener, true);
      outsidePointerListener = undefined;
    }
  };

  shareButton.onclick = () => setOpen(!section.classList.contains("is-open"));
  shareButton.onkeydown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      menuButtons[0].focus();
    }
  };
  section.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && section.classList.contains("is-open")) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      shareButton.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const currentIndex = menuButtons.indexOf(event.target as HTMLButtonElement);
    if (currentIndex < 0) return;
    event.preventDefault();
    const direction = event.key === "ArrowDown" ? 1 : -1;
    menuButtons[(currentIndex + direction + menuButtons.length) % menuButtons.length].focus();
  });
  section.addEventListener("focusout", (event) => {
    if (!event.relatedTarget || !section.contains(event.relatedTarget as Node)) setOpen(false);
  });

  jsonButton.onclick = () => saveExport("json");
  csvButton.onclick = () => saveExport("csv");

  function saveExport(format: "json" | "csv"): void {
    setOpen(false);
    void saveAnalyticsExport(app, store, summary, format)
      .then((path) => new Notice(format === "csv" ? `Saved CSV and period metadata: ${path}` : `Saved JSON summary: ${path}`))
      .catch((error: unknown) => new Notice(error instanceof Error ? error.message : `Could not save ${format.toUpperCase()} summary.`));
  }
}

function createMenuAction(parent: HTMLElement, label: string, icon: string, ariaLabel: string): HTMLButtonElement {
  const button = parent.createEl("button", {
    cls: "temperans-analytics-share-option",
    attr: { type: "button", role: "menuitem", "aria-label": ariaLabel }
  });
  setIcon(button, icon);
  button.createSpan({ text: label });
  return button;
}
