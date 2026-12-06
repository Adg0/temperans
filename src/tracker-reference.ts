import { Setting } from "obsidian";
import type { TargetVersion } from "./types";

export function referenceFields(target?: Pick<TargetVersion, "min" | "max">) {
  return { min: target?.min?.toString() ?? "", max: target?.max?.toString() ?? "" };
}

export function renderReferenceFields(container: HTMLElement, fields: ReturnType<typeof referenceFields>, unit: string): void {
  for (const [key, label] of [["min", "Reference minimum"], ["max", "Reference maximum"]] as const) {
    new Setting(container).setName(`${label} (${unit})`).addText(input => {
      input.inputEl.type = "number";
      input.inputEl.min = "0";
      input.inputEl.step = "any";
      input.setPlaceholder("Optional").setValue(fields[key]).onChange(value => { fields[key] = value; });
    });
  }
}

export function parseReferenceFields(fields: ReturnType<typeof referenceFields>): Pick<TargetVersion, "min" | "max"> | null {
  const min = fields.min.trim() ? Number(fields.min) : undefined;
  const max = fields.max.trim() ? Number(fields.max) : undefined;
  if (min !== undefined && (!Number.isFinite(min) || min < 0)) return null;
  if (max !== undefined && (!Number.isFinite(max) || max < (min ?? 0))) return null;
  return { ...(min !== undefined && { min }), ...(max !== undefined && { max }) };
}
