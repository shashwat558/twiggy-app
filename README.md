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
