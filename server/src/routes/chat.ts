import { Hono } from "hono";
import { convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { bearer, userFromToken } from "../auth.js";
import { CommerceError } from "../lib/errors.js";
import { costUsd, MODEL_ID, openGenie, streamGenie } from "../agent/genie.js";

export const chat = new Hono();

chat.post("/", async (c) => {
  const token = bearer(c.req.header("authorization"));
  let user;
  try {
    user = await userFromToken(token);
  } catch (err) {
    const e = err instanceof CommerceError ? err : new CommerceError("unauthorized", "Unauthorized");
    return c.json(e.toJSON(), 401);
  }
  const { messages } = (await c.req.json()) as { messages: UIMessage[] };
  if (!Array.isArray(messages) || messages.length === 0) {
    return c.json({ error: "invalid_input", message: "messages is required" }, 400);
  }

  const session = await openGenie(user, token!);
  const started = Date.now();
  const result = streamGenie(session, await convertToModelMessages(messages.slice(-40)), () => {
    void session.client.close();
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      onError: (err) => {
        console.error(err);
        return "Genie hit a problem. Please try again.";
      },
      messageMetadata: ({ part }) => {
        if (part.type === "finish") {
          const usage = (part as any).totalUsage ?? {};
          return { model: MODEL_ID, latencyMs: Date.now() - started, usage, costUsd: costUsd(usage) };
        }
        return undefined;
      },
    }),
  });
});
