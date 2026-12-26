import { useState } from "react";
import { label, rupees } from "../lib/api";

export type ToolPart = {
  type: string;
  toolName?: string;
  toolCallId: string;
  state: string;
  input?: any;
  output?: any;
  errorText?: string;
};

export const toolNameOf = (p: ToolPart) => p.toolName ?? p.type.replace(/^tool-/, "");

export function toolData(output: any): any {
  if (output == null) return null;
  if (output.structuredContent) return output.structuredContent;
  const text = output.content?.find?.((c: any) => c.type === "text")?.text;
  if (typeof text !== "string") return output;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

const ICONS: Record<string, string> = {
  search_restaurants: "🔎",
  get_menu: "📋",
  add_to_cart: "➕",
  update_cart_item: "✏️",
  clear_cart: "🧹",
  view_cart: "🛒",
  preview_order: "🧾",
  place_order: "✅",
  track_order: "🛵",
  cancel_order: "✖️",
  get_order_history: "🕘",
  get_preferences: "🧠",
  save_preference: "📝",
  forget_preference: "🗑️",
};

function summary(name: string, input: any, data: any): string {
  if (!data) return "";
  if (data.error) return data.message ?? data.error;
  switch (name) {
    case "search_restaurants":
      return `${data.total_restaurants ?? data.restaurants?.length ?? 0} restaurants in ${data.city ?? "your city"}`;
    case "get_menu":
      return `${data.restaurant?.name ?? ""}: ${data.allowed_dish_count ?? "?"} dishes you can eat`;
    case "add_to_cart":
    case "update_cart_item":
    case "view_cart":
    case "clear_cart":
      return data.items?.length ? `${data.item_count} items · ${rupees(data.total)}` : "cart is empty";
    case "preview_order":
      return `${rupees(data.total)} · confirmation ${data.confirmation_id?.slice(0, 12)}…`;
    case "place_order":
    case "track_order":
    case "cancel_order":
      return `${data.order_id} · ${label(String(data.status ?? "").toLowerCase())}`;
    case "get_preferences":
      return `${data.notes?.length ?? 0} notes · ${data.order_count ?? 0} past orders`;
    case "save_preference":
    case "forget_preference":
      return `${data.notes?.length ?? 0} saved preferences`;
    case "get_order_history":
      return `${data.orders?.length ?? 0} past orders`;
    default:
      return "";
  }
}

function inputText(input: any) {
  if (!input || typeof input !== "object") return "";
  return Object.entries(input)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(", ");
}

export default function ToolCard({ part }: { part: ToolPart }) {
  const [open, setOpen] = useState(false);
  const name = toolNameOf(part);
  const running = part.state === "input-streaming" || part.state === "input-available";
  const data = part.state === "output-available" ? toolData(part.output) : null;
  const failed = part.state === "output-error" || part.output?.isError || data?.error;
  const text = part.state === "output-error" ? part.errorText ?? "failed" : summary(name, part.input, data);

  return (
    <div className={`rounded-lg border text-xs ${failed ? "border-amber-200 bg-amber-50" : "border-stone-200 bg-stone-50"}`}>
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left">
        <span>{ICONS[name] ?? "🔧"}</span>
        <span className="font-mono font-medium text-stone-800">{name}</span>
        <span className="truncate text-stone-500">{inputText(part.input)}</span>
        <span className="ml-auto shrink-0">
          {running ? (
            <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />
          ) : failed ? (
            <span className="text-amber-700">⚠</span>
          ) : (
            <span className="text-green-600">✓</span>
          )}
        </span>
      </button>
      {!running && text && <div className={`px-3 pb-1.5 -mt-0.5 ${failed ? "text-amber-800" : "text-stone-600"}`}>{text}</div>}
      {open && (
        <pre className="max-h-72 overflow-auto border-t border-stone-200 px-3 py-2 text-[11px] leading-snug text-stone-700">
          {JSON.stringify({ input: part.input, output: data ?? part.errorText }, null, 2)}
        </pre>
      )}
    </div>
  );
}
