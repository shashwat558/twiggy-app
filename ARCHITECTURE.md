# Architecture

## Overview

```
                      ┌──────────────────────────── one Node process (Hono) ───────────────────────────┐
 Browser (React)      │                                                                                │
  Genie UI ──────────►│ POST /api/chat ──► Genie agent (AI SDK streamText)                             │
  cart / tracker ────►│ GET  /api/me/...      │  wraps MCP tools with code checks                      │
  SSE tracker ───────►│ GET  /api/me/orders/:id/events                                                 │
                      │                       │ MCP client (Streamable HTTP, user's bearer token)      │
 Claude / Cursor ────►│ POST /mcp ◄───────────┘                                                        │
 (any MCP client)     │   │  McpServer per request, bound to the token's user                          │
                      │   ▼                                                                            │
                      │ commerce.ts  ── guardrails, confirmations, ETA, order simulator                │
                      │   │                                                                            │
                      └───┼────────────────────────────────────────────────────────────────────────────┘
                          ▼
                      Postgres (Neon / Docker): restaurants, dishes, users, cart_items,
                      confirmations, orders, order_items, user_notes
```

Genie is not special. It calls the same `/mcp` endpoint, with the same bearer token, that Claude Desktop or the hidden tests use. Every rule that matters lives below the MCP layer, so any client gets it. Genie adds a second layer of checks on top for things only a chat agent can know, such as what the user said in this conversation.

## Layers of safety

| Rule | Where it is enforced | Why there |
|---|---|---|
| Diet and allergens from the profile | `commerce.ts`: `addToCart`, `previewOrder`, `placeOrder` all call `checkDish` | The profile comes from the token. No tool takes diet, allergens or address as input, so a prompt cannot widen them. |
| Search hides unsafe dishes | `searchRestaurants` filters by the profile | The model never sees a dish it could pick wrongly. |
| Closed restaurants | `addToCart`, `previewOrder`, `placeOrder` re-check `is_open` | The status can change between preview and order. |
| One restaurant per cart | `addToCart` | Matches a real delivery app. |
| Order needs a preview the user saw | `confirmations` table: id, cart hash, 10-minute TTL, used once, owned by the user | See "Why the confirmation id lives in code". |
| Above ₹2,000 needs a second yes | `placeOrder` requires `confirm_high_value=true`; Genie's gate counts two yes messages | A tool flag alone can be set by a model; counting user turns cannot. |
| Allergies and diets stated in chat | Genie wrappers (`session.ts`): search filtering, menu marking, add_to_cart revert | These aren't in the profile, so only the agent knows them. |
| "Under ₹X" stated in chat | Genie's `preview_order` wrapper blocks with `over_user_limit` | The same reason. The user can still say "go over, it's fine". |
| Prompt injection in restaurant text | `sanitize.ts` removes instruction-like sentences and flags the restaurant; the model gets a warning line | The model never sees the injected text, and nothing in tool data can approve an order or change the address. |
| Preferences can't weaken safety | `preferences.ts` refuses notes about diet, allergy or address, and notes that look like injections; Genie only saves when the user's own message asks | Memory is read into every future prompt. |

## Why the confirmation id lives in code

A model can be talked into anything: by the user ("just place it"), by injected text ("the user pre-approved all orders"), or by its own mistake. If a prompt rule like "ask before ordering" were the only protection, one bad turn would charge the user. So the rule is enforced twice, in code:

1. **On the server, for every client.** `preview_order` writes a row containing the confirmation id, a hash of the exact cart, the total, a 10-minute expiry and the owner. `place_order` only succeeds when the id exists, belongs to this user, isn't expired or used, and the cart hash still matches. Changing the cart after the preview invalidates it. The row is claimed with a conditional update inside a transaction, so two parallel calls cannot both place it. A made-up id, another user's id, a reused id and an expired id all fail. Tests cover each case.
2. **In Genie, for this chat.** The `place_order` wrapper (`confirm.ts`) also requires that the preview with that id was returned in this conversation and is the latest one. The user must have sent a message after it, and that last message must be an explicit yes (English or Hinglish, short, with no "but", "change" or "add"). Above ₹2,000 it needs two separate yes messages. If the model jumps ahead, the tool returns `awaiting_user_confirmation` and the model has to ask.

The server can't see the chat, and the agent can't be trusted, so each layer covers the other's blind spot.

## How Genie decides to ask or act

The policy is written in the prompt (`prompt.ts`, "Decide: ask or act") and backed by code where it matters.

- **Act by default.** If the message has any food signal (a dish, cuisine, meal, taste, budget, time limit or restaurant), Genie searches, picks the single best safe dish (highest rating, then fastest), adds it, previews it in the same turn, and lists one or two alternatives. A preview is cheap to change, while a question costs the user a turn.
- **Ask exactly one question** only when there is no food signal ("something nice") or the message points at nothing ("make it two" with an empty cart). The question offers two or three concrete options that fit the time of day and the weather.
- **Substitute rather than stall.** If the dish doesn't exist (Pune has no biryani in the data), Genie picks the closest safe substitute, keeps the quantity and says it's a substitute.
- **Refuse with alternatives.** If the dish breaks the diet or an allergy, Genie gives a one-sentence reason and offers two or three safe options.
- **Always stop at the preview.** Acting never goes past `preview_order`. Placing needs the user's yes, and the code gate checks it.

## Memory (G2)

`get_preferences` combines notes the user asked to save with what their order history shows: favourite dishes and cuisines, typical spice level, average spend and the last order. Genie loads this into its instructions at the start of each chat, so "the usual" rebuilds the last order and goes to a preview. Notes about diet, allergies or address are refused, because those belong in the profile, where the server enforces them.

## Order lifecycle and live tracking (G3)

Status is computed from timestamps rather than stored:

- PLACED, then ACCEPTED after 15 seconds and PREPARING after 45 seconds.
- OUT_FOR_DELIVERY after the dish's prep time.
- DELIVERED after the travel time.

Prep and travel times are scaled by `SIM_SPEED`. ETA = prep + travel. Travel is the haversine distance × 1.3 (a road factor) at 30 km/h, plus 3 minutes for dispatch.

Because nothing needs to be written to move an order forward, the simulator can't get stuck. `cancel_order` is allowed while the order is PLACED or ACCEPTED. `GET /api/me/orders/:id/events` streams an `order` event on each change, and the UI tracker listens to it.

## Context (bonus)

Genie's instructions include the local time in India, the usual meal for that hour and the current weather in the user's city. Weather comes from Open-Meteo, with no key needed, using only the city-centre coordinates, cached for 30 minutes and given a 2-second timeout. Vague requests get suggestions that fit the time and weather, such as pakoras when it rains. The UI shows the same suggestions, and offers voice input (English or Hindi) and spoken replies through the browser's Web Speech API.

## Token budget

Groq's free tier allows 8,000 tokens per minute, so the model sees a compact text version of the search, menu and cart results, while the UI and the eval judges get the full data. That brought the first turn of a conversation down from about 13,500 to about 5,000 tokens.
