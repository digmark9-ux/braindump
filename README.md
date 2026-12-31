# 🧠 BrainDump

**Describe any task in plain English. We'll automate it.**

A "brain-dump to done" AI engine where users describe repetitive tasks in plain English, and the system figures out how to automate them — writing, testing, and running the workflow itself.

## Architecture

```
User types sentence
       ↓
  Gemini API → JSON Blueprint (or asks clarifying question)
       ↓
  Gemini API → TypeScript automation script
       ↓
  Sandbox preview → Dry run with sample data
       ↓
  User approves → Runs for real against their Gmail/Sheets/Calendar
```

## Tech Stack (V0)

| Layer | Choice |
|-------|--------|
| Framework | Next.js 14 (App Router) |
| LLM | Gemini API (free tier) |
| Database | SQLite via Prisma |
| Auth | NextAuth + Google OAuth |
| Connectors | Gmail, Google Sheets, Google Calendar |
| Execution | In-process with VM sandbox (V0) |

## Quick Start

### 1. Install dependencies

```bash
cd braindump
npm install
```

### 2. Set up environment variables

```bash
cp .env.example .env
```

Then fill in:

- **GOOGLE_CLIENT_ID** + **GOOGLE_CLIENT_SECRET** — from [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
  - Create an OAuth 2.0 Client ID (Web application)
  - Add `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI
  - Enable Gmail API, Google Sheets API, and Google Calendar API
- **GEMINI_API_KEY** — from [Google AI Studio](https://aistudio.google.com/apikey) (free)
- **NEXTAUTH_SECRET** — run `openssl rand -base64 32` and paste the output

### 3. Set up the database

```bash
npm run db:generate
npm run db:push
```

### 4. Start the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Test your prompts (no UI needed)

Before touching the web app, iterate on your LLM prompts:

```bash
npm run test:prompts
```

This runs the blueprint + codegen prompts against 10+ sample inputs and shows you exactly what Gemini produces. Tweak the prompts in `src/lib/prompts/` until the output quality is good.

## Project Structure

```
braindump/
├── prisma/
│   └── schema.prisma          # Database schema (SQLite for V0)
├── scripts/
│   └── prompt-test.ts         # Prompt test harness — iterate here first
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/          # NextAuth config (Google OAuth)
│   │   │   ├── automate/      # POST: text → blueprint + code
│   │   │   └── run/           # POST: execute an automation
│   │   ├── layout.tsx
│   │   ├── page.tsx           # The one-page UI
│   │   └── globals.css
│   └── lib/
│       ├── db.ts              # Prisma client singleton
│       ├── gemini.ts          # Gemini API wrapper
│       ├── prompts/
│       │   ├── blueprint.ts   # Prompt #1: text → JSON blueprint
│       │   └── codegen.ts     # Prompt #2: blueprint → code
│       ├── connectors/
│       │   ├── index.ts       # Context builder + re-exports
│       │   ├── gmail.ts       # Gmail API helpers
│       │   ├── sheets.ts      # Google Sheets API helpers
│       │   └── calendar.ts    # Google Calendar API helpers
│       └── sandbox/
│           └── execute.ts     # Script executor (V0: in-process)
├── .env.example
├── next.config.js
├── package.json
└── README.md
```

## Key Design Decisions (V0)

1. **No container sandbox yet** — Scripts run in a Node VM context with restricted access. Good enough for dev, NOT for production with real users. Add Docker/gVisor in V1.

2. **No scheduler** — Automations run once when approved. Add cron/webhook triggers in V1.

3. **Single Next.js app** — No monorepo, no separate backend. API routes handle everything.

4. **SQLite** — Zero config, file-based. Migrate to PostgreSQL when you need concurrent access.

5. **Dry-run first** — Every automation runs with sample data before touching real accounts. This builds trust.

## The Two Prompts That Matter

### Prompt #1: Blueprint Generator (`src/lib/prompts/blueprint.ts`)

Converts plain English → structured JSON blueprint. Has a fixed "vocabulary" of available actions per connector so the LLM can't hallucinate impossible operations.

**When to iterate:** If users' requests get wrong blueprints, or if vague requests don't trigger clarifications.

### Prompt #2: Code Builder (`src/lib/prompts/codegen.ts`)

Converts validated blueprint → standalone TypeScript script. Injects connector helper descriptions so the LLM knows the exact API to call.

**When to iterate:** If generated code has errors, uses wrong function names, or misses error handling.

## What to Build Next (V1)

- [ ] Docker sandbox for script execution
- [ ] Cron scheduler (BullMQ + Redis)
- [ ] More connectors (Notion, Slack, GitHub)
- [ ] Automation dashboard (list, edit, pause, delete)
- [ ] Self-healing v1 (alert + "Let AI fix it" button)
- [ ] OAuth token refresh (currently V0 only handles initial token)
- [ ] Migration from SQLite to PostgreSQL

## License

MIT
