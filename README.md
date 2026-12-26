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
