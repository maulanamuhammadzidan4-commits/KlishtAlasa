# KlishtAlasa Web (frontend)

React + TypeScript + Vite + Tailwind CSS + shadcn/ui-compatible shell, React Router, and TanStack Query.
Baseline docs: `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/ROADMAP.md`.

Status: **Goal Management (`/goals`)**, **Activity Monitor (`/activities`)**, and
**AI Supervisor (`/chat`)** are integrated with the FastAPI backend API.
AI chat supports persistent conversations, Activity context selection with a
default 7-day web context, safe Markdown rendering, and pending-response
indicators. **Dashboard (`/`)** and **Schedule (`/schedule`)** remain
placeholder shells preserving the approved layout compositions until Tasks &
Schedule endpoints are implemented.

## Requirements

- Node.js 20+ (verified with Node `v26.15.0` / npm `12.2.3`)

## Setup

Run all commands from `apps/web/`:

```bash
npm install
cp .env.example .env               # Windows: copy .env.example .env
```

## Run

```bash
npm run dev
```

The development server listens on `http://127.0.0.1:5173`.

## Build & Quality Checks

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

## Environment Configuration

Vite exposes variables prefixed with `VITE_` (see `.env.example`):

- `VITE_API_BASE_URL` — Base URL for the FastAPI backend API (default: `http://127.0.0.1:8000/api/v1`).

Never commit `.env` or `.env.local` or secrets.

## Directory Layout

```text
apps/web/
├── public/                 Static assets (favicon)
├── src/
│   ├── app/                App providers, theme provider, and router configuration
│   ├── components/
│   │   ├── layout/         AppShell, PageHeader, WorkspacePanel, EmptyPanelState, ErrorAlert, PaginationControls, ThemeSelector
│   │   └── ui/             shadcn/ui-compatible primitives (Badge, Button, Card, Input, Label, Select, Separator, Textarea)
│   ├── features/
│   │   ├── activities/     Activity Monitor summary, event list, detail & manual classification
│   │   ├── dashboard/      Placeholder panels for Today Activities, Reminders, To-do List, Detail
│   │   ├── goals/          Goal Management list, detail, form, validation, and queries
│   │   └── schedule/       Placeholder panels for Templates, Schedule Timeline, Summary
│   ├── hooks/              Reusable React hooks (useDocumentTitle, useTheme)
│   ├── lib/                env config, apiRequest client, QueryClient, pagination, theme helpers, cn() utility
│   ├── pages/              Route-level pages (DashboardPage, GoalsPage, ActivitiesPage, SchedulePage, NotFoundPage)
│   ├── styles/             Tailwind CSS v4 + shadcn/ui CSS variables (globals.css)
│   ├── test/               Vitest setup
│   ├── types/              Shared API contract types
│   └── main.tsx            Application entrypoint
├── components.json         shadcn/ui CLI configuration
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```
