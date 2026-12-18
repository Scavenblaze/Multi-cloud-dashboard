import type { Provider } from "../types";

export type ExportKind = Provider | "inventory";

export function detectKind(text: string): ExportKind | null {
  const firstLine = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0].toLowerCase();
  if (/lineitem\/unblendedcost|line_item_unblended_cost/.test(firstLine)) return "aws";
  if (/metercategory/.test(firstLine)) return "azure";
  if (/service\.description|service_description|sku\.description|sku description|service description/.test(firstLine)) return "gcp";
  if (/resource_id/.test(firstLine) && /resource_type/.test(firstLine)) return "inventory";
  return null;
}
