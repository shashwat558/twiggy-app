import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { eq } from "drizzle-orm";
import { existsSync } from "node:fs";
import { db, schema } from "./db/client.js";

const app = new Hono();
app.use("*", logger());

app.get("/api/health", (c) => c.json({ ok: true }));

app.get("/api/restaurants/:id", async (c) => {
  const [restaurant] = await db
    .select()
    .from(schema.restaurants)
    .where(eq(schema.restaurants.id, c.req.param("id")));
  if (!restaurant) return c.json({ error: "not_found" }, 404);
  return c.json(restaurant);
});

const webDist = "../web/dist";
if (existsSync(webDist)) {
  app.use("/*", serveStatic({ root: webDist }));
  app.get("*", serveStatic({ path: `${webDist}/index.html` }));
}

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => console.log(`Twiggy on http://localhost:${port}`));
