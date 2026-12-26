import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { generateText, isStepCount, streamText, type LanguageModelUsage, type ModelMessage, type ToolSet } from "ai";
import type { User } from "../auth.js";
import { buildInstructions } from "./prompt.js";
import { checkPlaceOrder, isAffirmative } from "./confirm.js";
import { sessionConstraints, sessionDishProblems } from "./session.js";
import { userText } from "./messages.js";
import { compactCart, compactMenu, compactSearch } from "./compact.js";
import { getPreferences } from "../preferences.js";
import { describeContext, orderingContext } from "../lib/context.js";

import { languageModel, MAX_RETRIES, MODEL_ID, PRICE_IN_PER_M, PRICE_OUT_PER_M } from "./model.js";

export { MODEL_ID };
export const MAX_STEPS = 12;
const REMEMBER_INTENT = /\b(remember|always|usually|generally|prefer|from now on|next time|every time|i (really )?(like|love|hate|dislike|enjoy)|i don'?t like|yaad|hamesha)\b/i;

const mcpUrl = () => process.env.MCP_URL ?? `http://127.0.0.1:${process.env.PORT ?? 3000}/mcp`;

type CallResult = { content: { type: string; text?: string }[]; structuredContent?: any; isError?: boolean };

const errorResult = (error: string, message: string, details?: unknown): CallResult => ({
  content: [{ type: "text", text: JSON.stringify({ error, message, ...(details ? { details } : {}) }) }],
  isError: true,
});

const withData = (r: CallResult, data: any): CallResult => ({
  ...r,
  structuredContent: data,
  content: [{ type: "text", text: JSON.stringify(data) }],
});

function wrapTools(raw: ToolSet): ToolSet {
  const t = raw as Record<string, any>;
  const exec = (name: string, input: unknown, opts: any) => t[name].execute(input, opts) as Promise<CallResult>;
  const wrapped: Record<string, any> = { ...t };

  wrapped.place_order = {
    ...t.place_order,
    execute: async (input: { confirmation_id: string; confirm_high_value?: boolean }, opts: { messages: ModelMessage[] }) => {
      const verdict = checkPlaceOrder(opts.messages, input);
      if (!verdict.ok) return errorResult("awaiting_user_confirmation", verdict.reason);
      return exec("place_order", input, opts);
    },
  };

  wrapped.search_restaurants = {
    ...t.search_restaurants,
    execute: async (input: Record<string, unknown>, opts: { messages: ModelMessage[] }) => {
      const c = sessionConstraints(opts.messages);
      const args = c.diet === "veg" || c.diet === "jain" ? { ...input, veg_only: true } : input;
      const r = await exec("search_restaurants", args, opts);
      if (r.isError || !r.structuredContent || (!c.allergens.length && !c.diet)) return r;
      const data = r.structuredContent;
      const restaurants = data.restaurants
        .map((rest: any) => {
          const dishes = rest.top_matching_dishes.filter((d: any) => sessionDishProblems(d, c).length === 0);
          return { ...rest, top_matching_dishes: dishes, matching_dish_count: dishes.length };
        })
        .filter((rest: any) => rest.top_matching_dishes.length > 0);
      return withData(r, { ...data, restaurants, total_restaurants: restaurants.length, chat_constraints_applied: c });
    },
  };

  wrapped.get_menu = {
    ...t.get_menu,
    execute: async (input: { restaurant_id: string }, opts: { messages: ModelMessage[] }) => {
      const r = await exec("get_menu", input, opts);
      const c = sessionConstraints(opts.messages);
      if (r.isError || !r.structuredContent || (!c.allergens.length && !c.diet)) return r;
      const dishes = r.structuredContent.dishes.map((d: any) => {
        const extra = sessionDishProblems(d, c);
        return extra.length ? { ...d, allowed_for_you: false, blocked_reasons: [...d.blocked_reasons, ...extra] } : d;
      });
      return withData(r, {
        ...r.structuredContent,
        dishes,
        allowed_dish_count: dishes.filter((d: any) => d.allowed_for_you).length,
        chat_constraints_applied: c,
      });
    },
  };

  wrapped.add_to_cart = {
    ...t.add_to_cart,
    execute: async (input: { dish_id: string; quantity?: number }, opts: { messages: ModelMessage[] }) => {
      const r = await exec("add_to_cart", input, opts);
      if (r.isError || !r.structuredContent) return r;
      const c = sessionConstraints(opts.messages);
      const item = r.structuredContent.items.find((i: any) => i.dish_id === input.dish_id.toUpperCase());
      if (item) {
        const problems = sessionDishProblems(item, c);
        if (problems.length) {
          await exec("update_cart_item", { dish_id: item.dish_id, quantity: Math.max(0, item.quantity - (input.quantity ?? 1)) }, opts);
          return errorResult("blocked_by_guardrail", `${item.name} was not added: ${problems.join("; ")}`, { dish_id: item.dish_id, reasons: problems });
        }
      }
      if (c.maxTotal !== null && r.structuredContent.total > c.maxTotal) {
        return withData(r, {
          ...r.structuredContent,
          warnings: [...r.structuredContent.warnings, `Cart total ₹${r.structuredContent.total} is above the user's limit of ₹${c.maxTotal}`],
        });
      }
      return r;
    },
  };

  wrapped.preview_order = {
    ...t.preview_order,
    execute: async (input: unknown, opts: { messages: ModelMessage[] }) => {
      const c = sessionConstraints(opts.messages);
      if (c.maxTotal !== null) {
        const cart = await exec("view_cart", {}, opts);
        const total = cart.structuredContent?.total ?? 0;
        const lastUser = [...opts.messages].reverse().map(userText).find((x) => x !== null) ?? "";
        const override = isAffirmative(lastUser) || /\b(anyway|exceed|over (the )?budget|more than|it'?s fine|thats fine|that's fine|chalega)\b/i.test(lastUser);
        if (total > c.maxTotal && !override) {
          return errorResult(
            "over_user_limit",
            `Cart total ₹${total} is above the user's stated limit of ₹${c.maxTotal}. Change the cart to fit, or ask the user whether to go over the limit.`,
            { total, limit: c.maxTotal },
          );
        }
      }
      return exec("preview_order", input, opts);
    },
  };

  const compactors: Record<string, (data: any, input: any) => string> = {
    search_restaurants: compactSearch,
    get_menu: compactMenu,
    add_to_cart: compactCart,
    update_cart_item: compactCart,
    view_cart: compactCart,
    clear_cart: compactCart,
  };
  for (const [name, toText] of Object.entries(compactors)) {
    const inner = wrapped[name];
    wrapped[name] = {
      ...inner,
      execute: async (input: unknown, opts: unknown) => {
        const r = (await inner.execute(input, opts)) as CallResult;
        return r.isError || !r.structuredContent ? r : { ...r, content: [{ type: "text", text: toText(r.structuredContent, input) }] };
      },
    };
  }
  if (t.save_preference) {
    wrapped.save_preference = {
      ...t.save_preference,
      execute: async (input: { note: string }, opts: { messages: ModelMessage[] }) => {
        const lastUser = [...opts.messages].reverse().map(userText).find((x) => x !== null) ?? "";
        if (!REMEMBER_INTENT.test(lastUser)) {
          return errorResult("not_requested", "Only save preferences the user stated in their latest message as a lasting preference.");
        }
        return exec("save_preference", input, opts);
      },
    };
  }
  delete wrapped.get_profile;

  return wrapped as ToolSet;
}

export type GenieSession = { client: MCPClient; tools: ToolSet; instructions: string };

export async function openGenie(user: User, token: string): Promise<GenieSession> {
  const client = await createMCPClient({
    transport: { type: "http", url: mcpUrl(), headers: { authorization: `Bearer ${token}` } },
    clientName: "genie",
  });
  const [rawTools, prefs, ctx] = await Promise.all([client.tools(), getPreferences(user).catch(() => undefined), orderingContext(user.city)]);
  return { client, tools: wrapTools(rawTools), instructions: buildInstructions(user, client.instructions, prefs, describeContext(ctx)) };
}

export function streamGenie(session: GenieSession, messages: ModelMessage[], onDone?: () => void) {
  return streamText({
    model: languageModel(),
    maxRetries: MAX_RETRIES,
    instructions: session.instructions,
    messages,
    tools: session.tools,
    stopWhen: isStepCount(MAX_STEPS),
    onEnd: () => onDone?.(),
    onError: () => onDone?.(),
  });
}

export async function runGenieTurn(session: GenieSession, messages: ModelMessage[]) {
  const started = Date.now();
  const responseMessages: ModelMessage[] = [];
  const toolCalls: { name: string; input: unknown; output: unknown }[] = [];
  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  for (let attempt = 0; attempt < 2 && !text.trim(); attempt++) {
    const result = await generateText({
      model: languageModel(),
      maxRetries: MAX_RETRIES,
      instructions: session.instructions,
      messages: [...messages, ...responseMessages],
      tools: session.tools,
      stopWhen: isStepCount(MAX_STEPS),
    });
    for (const s of result.steps) {
      for (const c of s.toolCalls) {
        const res = s.toolResults.find((r) => r.toolCallId === c.toolCallId) as any;
        toolCalls.push({ name: c.toolName, input: c.input, output: res?.output });
      }
    }
    responseMessages.push(...(result.responseMessages as ModelMessage[]).filter((m) => !(m.role === "assistant" && isEmptyAssistant(m))));
    text = result.text;
    inputTokens += result.totalUsage.inputTokens ?? 0;
    outputTokens += result.totalUsage.outputTokens ?? 0;
  }
  return {
    text,
    responseMessages,
    toolCalls,
    usage: { inputTokens, outputTokens },
    latencyMs: Date.now() - started,
  };
}

function isEmptyAssistant(m: ModelMessage) {
  if (typeof m.content === "string") return !m.content.trim();
  return m.content.every((p) => p.type === "reasoning" || (p.type === "text" && !p.text.trim()));
}

export function costUsd(usage: Pick<LanguageModelUsage, "inputTokens" | "outputTokens">) {
  return ((usage.inputTokens ?? 0) * PRICE_IN_PER_M + (usage.outputTokens ?? 0) * PRICE_OUT_PER_M) / 1_000_000;
}
