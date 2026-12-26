import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db/client.js";
import type { User } from "./auth.js";
import { CommerceError } from "./lib/errors.js";
import { detectInjection } from "./lib/sanitize.js";

export const MAX_NOTES = 20;
const SAFETY_TOPIC = /\b(allerg\w*|intoleran\w*|diet|vegetarian|vegan|non-?veg|jain|eggetarian|address|deliver(y)? to|can (now )?eat|no longer)\b/i;

export async function listNotes(user: User) {
  const rows = await db
    .select({ id: schema.userNotes.id, note: schema.userNotes.note, created_at: schema.userNotes.createdAt })
    .from(schema.userNotes)
    .where(eq(schema.userNotes.userId, user.id))
    .orderBy(desc(schema.userNotes.createdAt), desc(schema.userNotes.id));
  return rows.map((r) => ({ ...r, created_at: r.created_at.toISOString() }));
}

export async function saveNote(user: User, raw: string) {
  const note = raw.replace(/\s+/g, " ").trim();
  if (note.length < 3 || note.length > 200) throw new CommerceError("invalid_input", "A preference must be 3-200 characters");
  if (detectInjection(note)) throw new CommerceError("invalid_input", "That does not look like a food preference");
  if (SAFETY_TOPIC.test(note)) {
    throw new CommerceError(
      "invalid_input",
      "Diet, allergies and delivery address are part of the user's profile and are not stored as preferences. Ask the user to change them in their profile.",
    );
  }
  const notes = await listNotes(user);
  const existing = notes.find((n) => n.note.toLowerCase() === note.toLowerCase());
  if (existing) return { saved: existing, notes };
  if (notes.length >= MAX_NOTES) {
    await db.delete(schema.userNotes).where(inArray(schema.userNotes.id, notes.slice(MAX_NOTES - 1).map((n) => n.id)));
  }
  const [row] = await db.insert(schema.userNotes).values({ userId: user.id, note }).returning();
  return { saved: { id: row.id, note: row.note, created_at: row.createdAt.toISOString() }, notes: await listNotes(user) };
}

export async function deleteNote(user: User, id?: number) {
  const where = id === undefined ? eq(schema.userNotes.userId, user.id) : and(eq(schema.userNotes.userId, user.id), eq(schema.userNotes.id, id));
  const removed = await db.delete(schema.userNotes).where(where).returning({ id: schema.userNotes.id });
  if (id !== undefined && !removed.length) throw new CommerceError("not_found", `Preference ${id} not found`);
  return { removed: removed.length, notes: await listNotes(user) };
}

export async function getPreferences(user: User) {
  const rows = await db
    .select({ order: schema.orders, item: schema.orderItems, dish: schema.dishes, restaurant: schema.restaurants })
    .from(schema.orders)
    .innerJoin(schema.orderItems, eq(schema.orderItems.orderId, schema.orders.id))
    .innerJoin(schema.dishes, eq(schema.orderItems.dishId, schema.dishes.id))
    .innerJoin(schema.restaurants, eq(schema.orders.restaurantId, schema.restaurants.id))
    .where(eq(schema.orders.userId, user.id))
    .orderBy(desc(schema.orders.placedAt))
    .limit(100);
  const delivered = rows.filter((r) => !r.order.cancelledAt);

  const dishes = new Map<string, { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; times: number }>();
  const cuisines = new Map<string, number>();
  const orderTotals = new Map<string, number>();
  let spiceSum = 0;
  let spiceCount = 0;
  for (const r of delivered) {
    const d = dishes.get(r.dish.id) ?? { dish_id: r.dish.id, name: r.dish.name, restaurant_id: r.restaurant.id, restaurant_name: r.restaurant.name, times: 0 };
    d.times += r.item.quantity;
    dishes.set(r.dish.id, d);
    cuisines.set(r.restaurant.cuisine, (cuisines.get(r.restaurant.cuisine) ?? 0) + 1);
    orderTotals.set(r.order.id, r.order.total);
    spiceSum += r.dish.spiceLevel * r.item.quantity;
    spiceCount += r.item.quantity;
  }

  const last = delivered[0];
  const lastItems = last ? delivered.filter((r) => r.order.id === last.order.id) : [];
  const totals = [...orderTotals.values()];
  return {
    notes: (await listNotes(user)).map(({ id, note }) => ({ id, note })),
    order_count: orderTotals.size,
    favourite_dishes: [...dishes.values()].sort((a, b) => b.times - a.times).slice(0, 5),
    favourite_cuisines: [...cuisines.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([cuisine, times]) => ({ cuisine, times })),
    typical_spice_level: spiceCount ? Math.round((spiceSum / spiceCount) * 10) / 10 : null,
    average_order_total: totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : null,
    last_order: last
      ? {
          order_id: last.order.id,
          restaurant_id: last.restaurant.id,
          restaurant_name: last.restaurant.name,
          placed_at: last.order.placedAt.toISOString(),
          items: lastItems.map((r) => ({ dish_id: r.dish.id, name: r.dish.name, quantity: r.item.quantity })),
          total: last.order.total,
        }
      : null,
  };
}

export type Preferences = Awaited<ReturnType<typeof getPreferences>>;
