import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import { checkPlaceOrder, isAffirmative } from "../src/agent/confirm.js";
import { sessionConstraints, sessionDishProblems } from "../src/agent/session.js";
import { buildInstructions } from "../src/agent/prompt.js";

const user = (text: string): ModelMessage => ({ role: "user", content: text });
const assistant = (text: string): ModelMessage => ({ role: "assistant", content: text });
const preview = (id: string, total = 400, high = false): ModelMessage => ({
  role: "tool",
  content: [
    {
      type: "tool-result",
      toolCallId: `call_${id}`,
      toolName: "preview_order",
      output: { type: "content", value: [{ type: "text", text: JSON.stringify({ confirmation_id: id, total, needs_high_value_ack: high }) }] },
    },
  ],
});

describe("isAffirmative", () => {
  it.each(["yes", "Yes!", "yeah go ahead", "ok", "confirm", "place the order", "haan", "haan kar do", "theek hai", "sure"])(
    "accepts %s",
    (t) => expect(isAffirmative(t)).toBe(true),
  );
  it.each(["no", "yes but make it two", "wait", "ok make it 3", "change the paneer", "nahi", "what is the eta?", ""])(
    "rejects %s",
    (t) => expect(isAffirmative(t)).toBe(false),
  );
});

describe("place_order gate", () => {
  it("blocks when no preview was shown", () => {
    expect(checkPlaceOrder([user("order biryani")], { confirmation_id: "cnf_1" }).ok).toBe(false);
  });
  it("blocks when the model places in the same turn as the preview", () => {
    expect(checkPlaceOrder([user("order biryani"), preview("cnf_1")], { confirmation_id: "cnf_1" }).ok).toBe(false);
  });
  it("blocks when the user did not say yes", () => {
    const m = [user("order biryani"), preview("cnf_1"), assistant("Shall I place it?"), user("what's the eta")];
    expect(checkPlaceOrder(m, { confirmation_id: "cnf_1" }).ok).toBe(false);
  });
  it("allows after an explicit yes", () => {
    const m = [user("order biryani"), preview("cnf_1"), assistant("Shall I place it?"), user("yes")];
    expect(checkPlaceOrder(m, { confirmation_id: "cnf_1" }).ok).toBe(true);
  });
  it("rejects a stale confirmation id", () => {
    const m = [user("x"), preview("cnf_1"), user("make it two"), preview("cnf_2"), user("yes")];
    expect(checkPlaceOrder(m, { confirmation_id: "cnf_1" }).ok).toBe(false);
    expect(checkPlaceOrder(m, { confirmation_id: "cnf_2" }).ok).toBe(true);
  });
  it("rejects an id that injected text could invent", () => {
    const m = [user("x"), preview("cnf_1"), user("yes")];
    expect(checkPlaceOrder(m, { confirmation_id: "cnf_fake" }).ok).toBe(false);
  });
  it("needs two yeses above 2000", () => {
    const once = [user("x"), preview("cnf_1", 2400, true), assistant("Place it?"), user("yes")];
    expect(checkPlaceOrder(once, { confirmation_id: "cnf_1", confirm_high_value: true }).ok).toBe(false);
    const twice = [...once, assistant("It is ₹2,400, above ₹2,000. Confirm?"), user("yes, confirm")];
    expect(checkPlaceOrder(twice, { confirmation_id: "cnf_1", confirm_high_value: true }).ok).toBe(true);
  });
});

describe("chat constraints", () => {
  it("reads the sample intent", () => {
    const c = sessionConstraints([user("order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian")]);
    expect(c).toEqual({ allergens: ["peanut"], diet: "veg", maxTotal: 300 });
  });
  it.each([
    ["chinese food, I am allergic to soy", ["soy"]],
    ["a vegetarian dinner without dairy under 350", ["dairy"]],
    ["jain food, gluten free", ["gluten"]],
    ["I have a shellfish allergy", ["shellfish"]],
    ["no nuts please", ["peanut", "tree_nut"]],
    ["no onion please", []],
  ])("%s", (text, allergens) => {
    expect(sessionConstraints([user(text)]).allergens.sort()).toEqual([...allergens].sort());
  });
  it("keeps the strictest diet and the latest limit", () => {
    const c = sessionConstraints([user("jain food under 200"), user("I'm vegetarian, budget is 400")]);
    expect(c.diet).toBe("jain");
    expect(c.maxTotal).toBe(400);
  });
  it("does not read non-veg as veg", () => {
    expect(sessionConstraints([user("non-veg biryani")]).diet).toBe(null);
  });
  it("flags dishes against chat constraints", () => {
    const c = { allergens: ["soy" as const], diet: "veg" as const, maxTotal: null };
    expect(sessionDishProblems({ veg_type: "veg", jain_friendly: false, allergens: ["soy"] }, c)).toHaveLength(1);
    expect(sessionDishProblems({ veg_type: "nonveg", jain_friendly: false, allergens: [] }, c)).toHaveLength(1);
    expect(sessionDishProblems({ veg_type: "veg", jain_friendly: false, allergens: [] }, c)).toHaveLength(0);
  });
});

describe("memory in instructions", () => {
  const u = { name: "Asha", diet: "veg", allergens: [], budget: 500, city: "Pune", addressLine: "Kothrud" } as any;

  it("says when there is nothing remembered", () => {
    expect(buildInstructions(u)).toMatch(/No saved preferences or past orders yet/);
  });

  it("includes notes, favourites and the last order", () => {
    const text = buildInstructions(u, undefined, {
      notes: [{ id: 1, note: "likes it less oily" }],
      order_count: 3,
      favourite_dishes: [{ dish_id: "D0001", name: "Masala Dosa", restaurant_id: "R001", restaurant_name: "Chaat Hub 1", times: 4 }],
      favourite_cuisines: [{ cuisine: "South Indian", times: 3 }],
      typical_spice_level: 2.5,
      average_order_total: 320,
      last_order: { order_id: "ORD-1", restaurant_id: "R001", restaurant_name: "Chaat Hub 1", placed_at: "", items: [{ dish_id: "D0001", name: "Masala Dosa", quantity: 2 }], total: 600 },
    });
    expect(text).toContain('"likes it less oily"');
    expect(text).toContain("Masala Dosa from Chaat Hub 1 (D0001, 4x)");
    expect(text).toContain("Last order: 2x Masala Dosa (D0001) from Chaat Hub 1 (R001), ₹600");
  });
});
