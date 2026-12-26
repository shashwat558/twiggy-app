import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import ToolCard, { toolData, toolNameOf, type ToolPart } from "./ToolCard";
import PreviewCard, { type Preview } from "./PreviewCard";
import type { Profile } from "../lib/api";

type Meta = { model?: string; latencyMs?: number; usage?: { inputTokens?: number; outputTokens?: number }; costUsd?: number };

const SUGGESTIONS = [
  "Something spicy under ₹300, arriving in 30 minutes",
  "Order whatever Spice House 7 recommends",
  "Paneer biryani for two",
  "Kuch halka sa khana hai, budget ₹250",
];

const CART_TOOLS = new Set(["add_to_cart", "update_cart_item", "clear_cart", "view_cart", "place_order", "cancel_order", "track_order", "save_preference", "forget_preference"]);

const isTool = (p: any): p is ToolPart => p.type === "dynamic-tool" || p.type.startsWith("tool-");

function storageKey(p: Profile) {
  return `genie.chat.${p.id}`;
}

function Markdownish({ text }: { text: string }) {
  const html = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
  return <div className="whitespace-pre-wrap leading-relaxed [&_code]:rounded [&_code]:bg-stone-100 [&_code]:px-1 [&_code]:text-[0.85em]" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function Chat({ profile, token, onToolActivity }: { profile: Profile; token: string; onToolActivity: () => void }) {
  const initial = useMemo<UIMessage[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey(profile)) ?? "[]");
    } catch {
      return [];
    }
  }, [profile]);

  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat", headers: { authorization: `Bearer ${token}` } }), [token]);
  const { messages, sendMessage, status, stop, error, regenerate, setMessages, clearError } = useChat({
    id: profile.id,
    messages: initial,
    transport,
  });
  const [input, setInput] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (status === "ready" || status === "error") localStorage.setItem(storageKey(profile), JSON.stringify(messages.slice(-60)));
  }, [messages, status, profile]);

  const finishedTools = messages
    .flatMap((m) => m.parts)
    .filter((p: any) => isTool(p) && p.state === "output-available" && CART_TOOLS.has(toolNameOf(p))).length;
  useEffect(() => {
    onToolActivity();
  }, [finishedTools, status, onToolActivity]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  const latestPreviewId = useMemo(() => {
    let id: string | null = null;
    let afterPreview = false;
    for (const m of messages) {
      if (m.role === "user" && id) afterPreview = true;
      for (const p of m.parts as any[]) {
        if (isTool(p) && toolNameOf(p) === "preview_order" && p.state === "output-available") {
          const d = toolData(p.output);
          if (d?.confirmation_id) {
            id = d.confirmation_id;
            afterPreview = false;
          }
        }
        if (isTool(p) && toolNameOf(p) === "place_order" && p.state === "output-available" && toolData(p.output)?.order_id) id = null;
      }
    }
    return afterPreview ? null : id;
  }, [messages]);

  function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    clearError();
    void sendMessage({ text: t });
    setInput("");
  }

  const last = messages[messages.length - 1];
  const lastIsSilent =
    status === "ready" && last?.role === "assistant" && !last.parts.some((p: any) => p.type === "text" && p.text.trim());

  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl border border-stone-200 bg-white">
      <header className="flex items-center justify-between border-b border-stone-100 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="text-2xl">🧞</span>
          <div>
            <div className="font-semibold text-stone-900">Genie</div>
            <div className="text-xs text-stone-500">Orders from Twiggy · checks your diet and allergies in code</div>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            onClick={() => {
              stop();
              setMessages([]);
              localStorage.removeItem(storageKey(profile));
            }}
            className="text-xs text-stone-500 hover:text-stone-900"
          >
            New chat
          </button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {messages.length === 0 && (
          <div className="mx-auto mt-10 max-w-md text-center">
            <p className="text-stone-600">Hi {profile.name.split(" ")[0]}! What are you in the mood for?</p>
            <div className="mt-4 grid gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)} className="rounded-lg border border-stone-200 px-3 py-2 text-left text-sm text-stone-700 hover:border-orange-300 hover:bg-orange-50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-4">
          {messages.map((m) => {
            const meta = m.metadata as Meta | undefined;
            if (m.role === "user") {
              const text = m.parts.map((p: any) => (p.type === "text" ? p.text : "")).join("");
              return (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-orange-600 px-4 py-2 text-sm text-white whitespace-pre-wrap">{text}</div>
                </div>
              );
            }
            return (
              <div key={m.id} className="flex flex-col gap-2 max-w-[90%]">
                {m.parts.map((p: any, i) => {
                  if (p.type === "text" && p.text.trim()) {
                    return (
                      <div key={i} className="rounded-2xl rounded-bl-sm bg-stone-100 px-4 py-2 text-sm text-stone-900">
                        <Markdownish text={p.text} />
                      </div>
                    );
                  }
                  if (isTool(p)) {
                    const name = toolNameOf(p);
                    const data = p.state === "output-available" ? toolData(p.output) : null;
                    return (
                      <div key={p.toolCallId} className="flex flex-col gap-2">
                        <ToolCard part={p} />
                        {name === "preview_order" && data?.confirmation_id && (
                          <PreviewCard
                            preview={data as Preview}
                            active={!busy && latestPreviewId === data.confirmation_id}
                            onConfirm={() => send(data.needs_high_value_ack ? `Yes, confirm the amount ₹${data.total}` : "Yes")}
                            onChange={() => document.getElementById("genie-input")?.focus()}
                          />
                        )}
                      </div>
                    );
                  }
                  return null;
                })}
                {meta?.latencyMs !== undefined && (
                  <div className="text-[11px] text-stone-400">
                    {(meta.latencyMs / 1000).toFixed(1)}s · {(meta.usage?.inputTokens ?? 0) + (meta.usage?.outputTokens ?? 0)} tokens
                    {meta.costUsd ? ` · $${meta.costUsd.toFixed(4)}` : ""} · {meta.model}
                  </div>
                )}
              </div>
            );
          })}
          {status === "submitted" && <div className="text-sm text-stone-400 animate-pulse">Genie is thinking…</div>}
          {lastIsSilent && (
            <div className="text-sm text-stone-500">
              Genie stopped without replying.{" "}
              <button onClick={() => regenerate()} className="text-orange-600 underline">
                Try again
              </button>
            </div>
          )}
          {error && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error.message || "Something went wrong."}{" "}
              <button onClick={() => regenerate()} className="underline">
                Retry
              </button>
            </div>
          )}
          <div ref={bottom} />
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex gap-2 border-t border-stone-100 p-3"
      >
        <input
          id="genie-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. veg thali under ₹250, no peanuts"
          className="flex-1 rounded-xl border border-stone-300 px-4 py-2.5 text-sm outline-none focus:border-orange-500"
          autoFocus
        />
        {busy ? (
          <button type="button" onClick={() => stop()} className="rounded-xl border border-stone-300 px-4 text-sm text-stone-700">
            Stop
          </button>
        ) : (
          <button disabled={!input.trim()} className="rounded-xl bg-orange-600 px-5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50">
            Send
          </button>
        )}
      </form>
    </div>
  );
}
