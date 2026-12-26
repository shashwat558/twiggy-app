import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { cors } from "hono/cors";
import { existsSync } from "node:fs";
import { api } from "./routes/api.js";
import { mcp } from "./mcp/route.js";
import { chat } from "./routes/chat.js";

const app = new Hono();
app.use("*", logger((line, ...rest) => console.log(line.replace(/([?&]token=)[^&\s]+/g, "$1***"), ...rest)));
app.use("/api/*", cors());
app.use(
  "/mcp",
  cors({
    origin: "*",
    allowHeaders: ["authorization", "content-type", "mcp-protocol-version", "mcp-session-id", "last-event-id"],
    allowMethods: ["POST", "GET", "DELETE", "OPTIONS"],
    exposeHeaders: ["mcp-session-id", "www-authenticate"],
  }),
);

app.get("/api/health", (c) => c.json({ ok: true }));
app.route("/api/chat", chat);
app.route("/api", api);
app.route("/mcp", mcp);

const webDist = "../web/dist";
if (existsSync(webDist)) {
  app.use("/*", serveStatic({ root: webDist }));
  app.get("*", serveStatic({ path: `${webDist}/index.html` }));
}

export { app };
