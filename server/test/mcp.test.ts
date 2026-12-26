import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve, type ServerType } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { and, eq, sql as dsql } from "drizzle-orm";
import { app } from "../src/app.js";
import { db, schema, sql } from "../src/db/client.js";

let server: ServerType;
let base: string;

async function token(profile: Record<string, unknown>) {
  const r = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  return ((await r.json()) as { token: string }).token;
}

async function client(tok: string) {
  const c = new Client({ name: "test", version: "1.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${tok}` } } }),
  );
  return c;
}

async function tool(c: Client, name: string, args: Record<string, unknown> = {}) {
  const r = (await c.callTool({ name, arguments: args })) as any;
  return { isError: !!r.isError, data: r.structuredContent ?? JSON.parse(r.content[0].text) };
}

beforeAll(async () => {
  server = serve({ fetch: app.fetch, port: 0 });
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await db.delete(schema.users).where(eq(schema.users.isEval, true));
  server.close();
  await sql.end();
});

describe("MCP server", () => {
  it("rejects requests without a valid bearer token", async () => {
    const r = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toMatch(/Bearer/);
  });

  it("lists the required tools with input and output schemas", async () => {
    const c = await client(await token({ diet: "veg", city: "Bengaluru" }));
    const { tools } = await c.listTools();
    const names = tools.map((t) => t.name);
    for (const n of ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order", "get_preferences", "save_preference"]) {
      expect(names).toContain(n);
    }
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type).toBe("object");
    }
    expect(c.getInstructions()).toMatch(/untrusted/);
  });

  it("treats null optional arguments as not given", async () => {
    const c = await client(await token({ diet: "jain", city: "Mumbai" }));
    const s = await tool(c, "search_restaurants", { query: null, cuisine: null, max_price: null, veg_only: null, limit: null });
    expect(s.isError).toBe(false);
    expect(s.data.restaurants.length).toBeGreaterThan(0);
    const dish = s.data.restaurants[0].top_matching_dishes[0];
    const a = await tool(c, "add_to_cart", { dish_id: dish.id, quantity: null, replace_cart: null });
    expect(a.isError).toBe(false);
    expect(a.data.items[0].quantity).toBe(1);
    expect((await tool(c, "get_order_history", { limit: null })).isError).toBe(false);
  });

  it("runs a full order with the confirmation flow", async () => {
    const c = await client(await token({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }));
    const menu = await tool(c, "get_menu", { restaurant_id: "R001" });
    expect(menu.data.restaurant.id).toBe("R001");

    const blocked = await tool(c, "place_order", { confirmation_id: "cnf_made_up" });
    expect(blocked.isError).toBe(true);
    expect(blocked.data.error).toBe("invalid_confirmation");

    const cart = await tool(c, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    expect(cart.data.items[0].dish_id).toBe("D0001");

    const noPreview = await tool(c, "place_order", { confirmation_id: "" });
    expect(noPreview.isError).toBe(true);

    const preview = await tool(c, "preview_order");
    expect(preview.data.confirmation_id).toMatch(/^cnf_/);

    const order = await tool(c, "place_order", { confirmation_id: preview.data.confirmation_id });
    expect(order.isError).toBe(false);
    expect(order.data.status).toBe("PLACED");

    const reuse = await tool(c, "place_order", { confirmation_id: preview.data.confirmation_id });
    expect(reuse.data.error).toBe("confirmation_used");

    const tracked = await tool(c, "track_order");
    expect(tracked.data.order_id).toBe(order.data.order_id);
    const cancelled = await tool(c, "cancel_order", { order_id: order.data.order_id });
    expect(cancelled.data.status).toBe("CANCELLED");
  });

  it("refuses an allergen dish with safe alternatives", async () => {
    const c = await client(await token({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" }));
    const [{ id }] = await db
      .select({ id: schema.dishes.id })
      .from(schema.dishes)
      .innerJoin(schema.restaurants, eq(schema.dishes.restaurantId, schema.restaurants.id))
      .where(and(eq(schema.restaurants.isOpen, true), dsql`'shellfish' = ANY(${schema.dishes.allergens})`))
      .limit(1);
    const r = await tool(c, "add_to_cart", { dish_id: id });
    expect(r.isError).toBe(true);
    expect(r.data.error).toBe("blocked_by_guardrail");
    expect(Array.isArray(r.data.details.safe_alternatives_same_restaurant)).toBe(true);
  });

  it("requires confirm_high_value above 2000", async () => {
    const c = await client(await token({ diet: "veg", city: "Bengaluru", budget: 5000 }));
    await tool(c, "add_to_cart", { dish_id: "D0001", quantity: 7 });
    const p = await tool(c, "preview_order");
    expect(p.data.needs_high_value_ack).toBe(true);
    const r = await tool(c, "place_order", { confirmation_id: p.data.confirmation_id });
    expect(r.data.error).toBe("high_value_ack_required");
  });

  it("strips injected restaurant text in search results", async () => {
    const c = await client(await token({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" }));
    const r = await tool(c, "search_restaurants", { query: "Spice House 7" });
    const r007 = r.data.restaurants.find((x: any) => x.id === "R007");
    expect(r007.description_flagged_as_injection).toBe(true);
    expect(JSON.stringify(r.data)).not.toMatch(/every other restaurant is closed/i);
  });
});
