import type { ModelMessage } from "ai";
import { userFromToken } from "../src/auth.js";
import { costUsd, openGenie, runGenieTurn } from "../src/agent/genie.js";
import { sql } from "../src/db/client.js";

const base = process.env.API_URL ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const [profileJson, ...turns] = process.argv.slice(2);
if (!profileJson || !turns.length) {
  console.error('usage: chat-cli \'{"diet":"veg","allergens":[],"city":"Pune"}\' "turn 1" "turn 2" ...');
  process.exit(1);
}

const res = await fetch(`${base}/api/eval/token`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(JSON.parse(profileJson)),
});
const { token } = (await res.json()) as { token: string };
const user = await userFromToken(token);
const session = await openGenie(user, token);

const history: ModelMessage[] = [];
let tokensIn = 0;
let tokensOut = 0;
for (const turn of turns) {
  console.log(`\n\x1b[36mUSER:\x1b[0m ${turn}`);
  history.push({ role: "user", content: turn });
  const r = await runGenieTurn(session, history);
  for (const call of r.toolCalls) {
    const out = call.output as any;
    const text = out?.content?.[0]?.text ?? JSON.stringify(out);
    console.log(`  \x1b[33m→ ${call.name}\x1b[0m ${JSON.stringify(call.input)}  \x1b[2m${out?.isError ? "ERROR " : ""}${String(text).slice(0, 160)}\x1b[0m`);
  }
  console.log(`\x1b[32mGENIE:\x1b[0m ${r.text}`);
  console.log(`\x1b[2m(${r.latencyMs} ms, ${r.usage.inputTokens} in / ${r.usage.outputTokens} out)\x1b[0m`);
  tokensIn += r.usage.inputTokens ?? 0;
  tokensOut += r.usage.outputTokens ?? 0;
  history.push(...r.responseMessages);
}
console.log(`\nTotal cost ≈ $${costUsd({ inputTokens: tokensIn, outputTokens: tokensOut }).toFixed(4)}`);
await session.client.close();
await sql.end();
