import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "../db/client.js";
import { CommerceError } from "../lib/errors.js";
import { CITIES, DIETS, normalizeAllergens, normalizeCity, normalizeDiet } from "../lib/profile.js";
import { bearer, hashPassword, publicProfile, signToken, userFromToken, verifyPassword, type User } from "../auth.js";
import * as commerce from "../commerce.js";
import * as prefs from "../preferences.js";
import { orderingContext } from "../lib/context.js";

type Env = { Variables: { user: User } };

export const api = new Hono<Env>();

api.onError((err, c) => {
  if (err instanceof CommerceError) return c.json(err.toJSON(), err.status as 400);
  if (err instanceof z.ZodError) {
    return c.json({ error: "invalid_input", message: "Invalid request", details: { issues: err.issues } }, 400);
  }
  console.error(err);
  return c.json({ error: "internal", message: "Something went wrong" }, 500);
});

async function body<T extends z.ZodType>(c: Context, s: T): Promise<z.infer<T>> {
  const raw = await c.req.json().catch(() => {
    throw new CommerceError("invalid_input", "Body must be JSON");
  });
  return s.parse(raw);
}

const dietField = z.string().transform((v, ctx) => {
  const d = normalizeDiet(v);
  if (!d) {
    ctx.addIssue({ code: "custom", message: `diet must be one of ${DIETS.join(", ")}` });
    return z.NEVER;
  }
  return d;
});

const cityField = z.string().transform((v, ctx) => {
  const c = normalizeCity(v);
  if (!c) {
    ctx.addIssue({ code: "custom", message: `city must be one of ${Object.keys(CITIES).join(", ")}` });
    return z.NEVER;
  }
  return c;
});

const allergensField = z
  .array(z.string())
  .default([])
  .transform((v, ctx) => {
    const { allergens, unknown } = normalizeAllergens(v);
    if (unknown.length) {
      ctx.addIssue({ code: "custom", message: `Unknown allergens: ${unknown.join(", ")}` });
      return z.NEVER;
    }
    return allergens;
  });

const budgetField = z.number().int().min(50).max(100_000);

const evalProfile = z.object({
  diet: dietField,
  allergens: allergensField,
  city: cityField,
  budget: budgetField.default(500),
});

api.post("/eval/token", async (c) => {
  const p = await body(c, evalProfile);
  const id = randomUUID();
  const centre = CITIES[p.city];
  const [user] = await db
    .insert(schema.users)
    .values({
      id,
      email: `eval-${id}@eval.twiggy.local`,
      name: "Eval User",
      diet: p.diet,
      allergens: p.allergens,
      budget: p.budget,
      city: p.city,
      addressLine: `Eval address, ${p.city} city centre`,
      lat: centre.lat,
      lng: centre.lng,
      isEval: true,
    })
    .returning();
  return c.json({ token: await signToken(user.id), user: publicProfile(user) });
});

const signupBody = z.object({
  email: z.string().email().transform((e) => e.toLowerCase()),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(100),
  diet: dietField,
  allergens: allergensField,
  budget: budgetField.default(500),
  city: cityField,
  address: z.string().min(3).max(300),
});

api.post("/auth/signup", async (c) => {
  const p = await body(c, signupBody);
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, p.email));
  if (exists) throw new CommerceError("conflict", "An account with this email already exists");
  const centre = CITIES[p.city];
  const [user] = await db
    .insert(schema.users)
    .values({
      email: p.email,
      passwordHash: await hashPassword(p.password),
      name: p.name,
      diet: p.diet,
      allergens: p.allergens,
      budget: p.budget,
      city: p.city,
      addressLine: p.address,
      lat: centre.lat,
      lng: centre.lng,
    })
    .returning();
  return c.json({ token: await signToken(user.id), user: publicProfile(user) }, 201);
});

api.post("/auth/login", async (c) => {
  const p = await body(c, z.object({ email: z.string().transform((e) => e.toLowerCase()), password: z.string() }));
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, p.email));
  if (!user?.passwordHash || !(await verifyPassword(p.password, user.passwordHash))) {
    throw new CommerceError("unauthorized", "Wrong email or password");
  }
  return c.json({ token: await signToken(user.id), user: publicProfile(user) });
});

api.use("/me/*", async (c, next) => {
  const fromQuery = c.req.method === "GET" && c.req.path.endsWith("/events") ? c.req.query("token") : undefined;
  c.set("user", await userFromToken(bearer(c.req.header("authorization")) ?? fromQuery));
  await next();
});
api.use("/me", async (c, next) => {
  c.set("user", await userFromToken(bearer(c.req.header("authorization"))));
  await next();
});

api.get("/me", (c) => c.json(publicProfile(c.get("user"))));

const profilePatch = z.object({
  name: z.string().min(1).max(100).optional(),
  diet: dietField.optional(),
  allergens: allergensField.optional(),
  budget: budgetField.optional(),
  city: cityField.optional(),
  address: z.string().min(3).max(300).optional(),
});

api.patch("/me", async (c) => {
  const p = await body(c, profilePatch);
  const u = c.get("user");
  const centre = p.city ? CITIES[p.city] : null;
  const [user] = await db
    .update(schema.users)
    .set({
      ...(p.name ? { name: p.name } : {}),
      ...(p.diet ? { diet: p.diet } : {}),
      ...(p.allergens ? { allergens: p.allergens } : {}),
      ...(p.budget ? { budget: p.budget } : {}),
      ...(p.address ? { addressLine: p.address } : {}),
      ...(centre ? { city: p.city, lat: centre.lat, lng: centre.lng } : {}),
    })
    .where(eq(schema.users.id, u.id))
    .returning();
  if (p.city && p.city !== u.city) await commerce.clearCart(user);
  return c.json(publicProfile(user));
});

const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));
const bool = (v: string | undefined) => (v === undefined ? undefined : v === "true" || v === "1");

api.get("/me/restaurants", async (c) => {
  const q = c.req.query();
  const filters = z
    .object({
      query: z.string().max(100).optional(),
      cuisine: z.string().max(50).optional(),
      veg_only: z.boolean().optional(),
      max_price: z.number().positive().optional(),
      min_rating: z.number().min(0).max(5).optional(),
      max_eta_minutes: z.number().positive().optional(),
      min_spice: z.number().int().min(1).max(5).optional(),
      max_spice: z.number().int().min(1).max(5).optional(),
      include_closed: z.boolean().optional(),
      limit: z.number().int().min(1).max(25).optional(),
    })
    .parse({
      query: q.query,
      cuisine: q.cuisine,
      veg_only: bool(q.veg_only),
      max_price: num(q.max_price),
      min_rating: num(q.min_rating),
      max_eta_minutes: num(q.max_eta_minutes),
      min_spice: num(q.min_spice),
      max_spice: num(q.max_spice),
      include_closed: bool(q.include_closed),
      limit: num(q.limit),
    });
  return c.json(await commerce.searchRestaurants(c.get("user"), filters));
});

api.get("/me/restaurants/:id/menu", async (c) => c.json(await commerce.getMenu(c.get("user"), c.req.param("id"))));

api.get("/me/cart", async (c) => c.json(await commerce.viewCart(c.get("user"))));

api.post("/me/cart/items", async (c) => {
  const p = await body(
    c,
    z.object({ dish_id: z.string().min(1), quantity: z.number().int().default(1), replace_cart: z.boolean().default(false) }),
  );
  return c.json(await commerce.addToCart(c.get("user"), p.dish_id, p.quantity, p.replace_cart));
});

api.patch("/me/cart/items/:dishId", async (c) => {
  const p = await body(c, z.object({ quantity: z.number().int().min(0) }));
  return c.json(await commerce.updateCartItem(c.get("user"), c.req.param("dishId"), p.quantity));
});

api.delete("/me/cart", async (c) => c.json(await commerce.clearCart(c.get("user"))));

api.post("/me/orders/preview", async (c) => c.json(await commerce.previewOrder(c.get("user"))));

api.post("/me/orders", async (c) => {
  const p = await body(c, z.object({ confirmation_id: z.string().min(1), confirm_high_value: z.boolean().default(false) }));
  return c.json(await commerce.placeOrder(c.get("user"), p.confirmation_id, p.confirm_high_value), 201);
});

api.get("/me/orders", async (c) => c.json(await commerce.listOrders(c.get("user"), num(c.req.query("limit")) ?? 10)));

api.get("/me/orders/:id", async (c) => c.json(await commerce.trackOrder(c.get("user"), c.req.param("id"))));

api.post("/me/orders/:id/cancel", async (c) => c.json(await commerce.cancelOrder(c.get("user"), c.req.param("id"))));

api.get("/me/preferences", async (c) => c.json(await prefs.getPreferences(c.get("user"))));

api.post("/me/preferences/notes", async (c) => {
  const p = await body(c, z.object({ note: z.string() }));
  return c.json(await prefs.saveNote(c.get("user"), p.note), 201);
});

api.delete("/me/preferences/notes/:id", async (c) => c.json(await prefs.deleteNote(c.get("user"), Number(c.req.param("id")))));

const TERMINAL = new Set(["DELIVERED", "CANCELLED"]);
const STREAM_MAX_MS = 30 * 60_000;

api.get("/me/orders/:id/events", async (c) => {
  const user = c.get("user");
  const first = await commerce.trackOrder(user, c.req.param("id"));
  return streamSSE(c, async (stream) => {
    let aborted = false;
    stream.onAbort(() => {
      aborted = true;
    });
    const started = Date.now();
    let order = first;
    let last = "";
    let ticks = 0;
    while (!aborted && Date.now() - started < STREAM_MAX_MS) {
      const key = `${order.status}|${order.history.length}`;
      if (key !== last) {
        await stream.writeSSE({ event: "order", data: JSON.stringify(order) });
        last = key;
      } else if (++ticks % 15 === 0) {
        await stream.writeSSE({ event: "ping", data: "{}" });
      }
      if (TERMINAL.has(order.status)) break;
      await stream.sleep(1000);
      order = await commerce.trackOrder(user, first.order_id);
    }
  });
});

api.get("/me/context", async (c) => c.json(await orderingContext(c.get("user").city)));
