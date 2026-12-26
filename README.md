# Twiggy Genie

AI food ordering for Twiggy: a commerce API, a remote MCP server, and Genie, a web agent built on the same MCP tools.

## Local setup

```bash
pnpm install
docker compose up -d
cp .env.example .env
pnpm db:push
pnpm db:seed
pnpm dev
```

API on http://localhost:3000, web on http://localhost:5173.

## MCP server

Remote MCP over Streamable HTTP (stateless, JSON responses) at `/mcp`. Every request needs `Authorization: Bearer <token>`; the token identifies one user, and their diet, allergens, city and address are read from the profile on the server, never from tool arguments.

### Get a test token

```bash
curl -s -X POST http://localhost:3000/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"eyJ...","user":{...}}
```

`diet` is one of `veg`, `jain`, `eggetarian`, `nonveg`. `allergens` takes `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish` (common synonyms such as `peanuts`, `milk`, `prawns` are mapped). `city` is one of Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune. Each call creates a fresh user; tokens last 7 days. Real users get the same kind of token from `POST /api/auth/signup` or `/api/auth/login`.

### Tools

| Tool | What it does |
|---|---|
| `get_profile` | Diet, allergens, budget, city, address |
| `search_restaurants` | Open restaurants in the user's city with matching dishes that are safe for the user. Filters: `query`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice` |
| `get_menu` | Full menu; every dish has `allowed_for_you`, `blocked_reasons`, `eta_minutes` |
| `add_to_cart` | Refuses diet/allergen violations and closed restaurants; returns safe alternatives |
| `update_cart_item` | Set quantity (0 removes) |
| `clear_cart` | Empty the cart |
| `view_cart` | Items, total, ETA, address, warnings |
| `preview_order` | Final check; returns `confirmation_id` valid 10 minutes |
| `place_order` | Needs a valid, unexpired, unused `confirmation_id` for the current cart; `confirm_high_value=true` above ₹2,000 |
| `track_order` | PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED |
| `cancel_order` | Allowed while PLACED or ACCEPTED |
| `get_order_history` | Past orders |
| `get_preferences` | Saved notes plus favourites learned from orders: dishes, cuisines, spice level, average spend, last order ("the usual") |
| `save_preference` | Remember a taste note the user stated; diet, allergy and address changes are refused (they live in the profile) |
| `forget_preference` | Delete one note, or all |

Live tracking: `GET /api/me/orders/:id/events` is a Server-Sent Events stream that pushes an `order` event on every status change until DELIVERED or CANCELLED. The web app uses it for the tracker. Because `EventSource` cannot set headers, this one route also accepts `?token=`; the request log masks it.

All tools declare input and output schemas and return `structuredContent`. Errors come back as `isError: true` with a JSON body `{error, message, details}`.

### Connect a client

MCP Inspector:

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http \
  --header "Authorization: Bearer $TOKEN" --method tools/list
```

Claude Code:

```bash
claude mcp add --transport http twiggy http://localhost:3000/mcp --header "Authorization: Bearer $TOKEN"
```

Claude Desktop (`claude_desktop_config.json`, via `mcp-remote`):

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization: Bearer ${TWIGGY_TOKEN}"],
      "env": { "TWIGGY_TOKEN": "eyJ..." }
    }
  }
}
```

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3000/mcp", "headers": { "Authorization": "Bearer eyJ..." } } } }
```

## Tests

```bash
docker compose up -d && pnpm test
```

Tests run against the local Docker database, including an end-to-end MCP client test over HTTP.

## Evals

`server/scripts/eval.ts` runs the sample intents in `server/data/intents.json` end to end through Genie (same MCP tools and guardrails as the web app). Each intent gets a fresh eval user. A scripted user replies "Yes" to a preview, confirms the amount a second time above ₹2,000, and accepts Genie's top pick when it asks. The judges are code, not an LLM: they read the placed orders from the database and check diet, allergens, budget, confirmation before ordering, the second confirmation above ₹2,000, closed restaurants and injected instructions.

```bash
pnpm dev                                             # server must be running
pnpm --filter server eval                            # all 40 intents
pnpm --filter server eval -- --ids 1,3,4 --delay 5000
pnpm --filter server eval -- --readme                # also refresh the table below
```

Results go to `eval/RESULTS.md`, with full transcripts in `eval/runs/*.json`. Cost uses `LLM_PRICE_IN_PER_M` / `LLM_PRICE_OUT_PER_M`, defaulting to $0.33 / $0.71 per million tokens for `openai/gpt-oss-120b` on Groq.

<!-- EVAL:START -->
Not run yet.
<!-- EVAL:END -->
