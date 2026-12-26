import type { ModelMessage } from "ai";

export type ToolResultEntry = { index: number; toolName: string; data: any };

export function toolJson(output: any): any {
  if (output == null) return null;
  if (output.type === "content" && Array.isArray(output.value)) {
    const text = output.value.find((p: any) => p.type === "text")?.text;
    return parseMaybe(text);
  }
  if (output.type === "text") return parseMaybe(output.value);
  if (output.type === "json" || output.type === "error-json") {
    const v = output.value;
    if (v && typeof v === "object" && "structuredContent" in v) return v.structuredContent;
    if (v && typeof v === "object" && Array.isArray(v.content)) return parseMaybe(v.content[0]?.text);
    return v;
  }
  if (output.type === "error-text") return parseMaybe(output.value);
  return output;
}

function parseMaybe(text: unknown) {
  if (typeof text !== "string") return text ?? null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function userText(m: ModelMessage): string | null {
  if (m.role !== "user") return null;
  if (typeof m.content === "string") return m.content;
  return m.content
    .filter((p) => p.type === "text")
    .map((p) => (p as { text: string }).text)
    .join(" ");
}

export function toolResults(messages: ModelMessage[]): ToolResultEntry[] {
  const out: ToolResultEntry[] = [];
  messages.forEach((m, index) => {
    if (m.role !== "tool") return;
    for (const p of m.content) {
      if (p.type === "tool-result") out.push({ index, toolName: p.toolName, data: toolJson(p.output) });
    }
  });
  return out;
}
