# KlishtAlasa --- System Architecture

**Status:** MVP architecture baseline \| **Version:** 0.1 \| **Date:**
2026-12-15

## 1. Purpose and scope

KlishtAlasa is a local-first Personal AI Supervisor & Digital Discipline
System supporting preparation for the MEXT Monbukagakusho Specialized
Training College Students (Senshu) scholarship. This document defines
the initial component boundaries and integration rules. It is a design
baseline, not evidence of implementation.

### MVP modules

-   Goal Management
-   Browser Activity Monitor
-   AI Supervisor
-   Policy & Restriction Engine
-   Progress Tracker
-   Manual Achievement Input
-   AI Knowledge Verification
-   Weekly Report Generator

### Explicitly deferred

Desktop-wide monitoring, idle detection, desktop wrapper, Android app,
multi-device sync, multi-user features, automatic ChatGPT integration,
External AI API as a requirement, Multi-Agent architecture, advanced
persona templates/assets, Redis, Celery, Kubernetes, microservices, and
unnecessary real-time infrastructure.

Website-first is the approved delivery approach. Browser monitoring is
provided by an extension; it is not full desktop monitoring.

## 2. Approved technology baseline

  Layer               Technology
  ------------------- ---------------------------------------
  Frontend            React + TypeScript + Vite
  Routing             React Router
  Server state        TanStack Query
  Client state        Zustand only when needed
  Styling             Tailwind CSS + shadcn/ui
  Backend             Python + FastAPI
  Validation/config   Pydantic v2 + Pydantic Settings
  ORM                 SQLAlchemy 2.x
  Migrations          Alembic
  Database            SQLite
  Tests               Pytest
  Extension           WebExtensions API; Manifest V3 target
  API                 REST + JSON + OpenAPI
  Extension bridge    Local HTTP

Exact dependency versions, package manager, directory structure, and
scripts are bootstrap decisions. Validate Manifest V3 and API
compatibility separately in Firefox and Chrome.

## 3. System context

``` mermaid
flowchart LR
 U[User] --> W[React Website]
 W <-->|REST / JSON| B[FastAPI Backend]
 E[Browser Extension] <-->|Local HTTP| B
 B --> D[(SQLite)]
 B --> A[AI Provider Adapter]
 A --> L[Selected Local AI]
 A -. optional future .-> X[External AI]
 B --> R[Markdown / JSON Reports]
 R --> U
```

Backend is the source of truth for persisted data, business rules,
permissions, and approved policies. Frontend and extension never access
SQLite directly.

## 4. Component responsibilities

### Frontend

-   Dashboard and approved Alasa planner composition.
-   Goals, tasks, reminders, progress, activity, policy, assessment, and
    report UI.
-   Loading, empty, error, and confirmation states.
-   Communicate only through documented backend APIs.
-   Never treat client-side checks as authoritative authorization.

Preserve the approved Alasa composition: navigation/sidebar, main
activity/planner area, and contextual detail/summary panel. Do not
redesign the layout from scratch.

### Backend

-   API, validation, domain logic, persistence, authentication/pairing,
    permission enforcement, audit events.
-   Activity ingestion/classification, policy evaluation/distribution,
    AI provider abstraction, progress calculations, report generation.
-   Validate every privileged operation server-side.

### Browser extension

-   Observe supported tab/navigation activity within explicitly granted
    permissions.
-   Collect minimum necessary metadata and send it to the local backend.
-   Fetch and enforce supported, approved browser policies.
-   Clearly expose monitoring status/pause where technically possible.

It does not monitor native desktop apps or idle state. It must not
collect passwords, message contents, keystrokes, or screenshots by
default. It is not the authority for goals, permissions, or policy
approval and must not claim to be impossible to bypass.

### AI Supervisor

Use one AI system with configurable AI Jobs, not Multi-Agent. Local AI
is the practical initial option, subject to hardware/runtime validation.
External AI remains optional. Validate structured AI output before use.
AI recommends; user approves/edits/rejects important changes.

#### Approved extension: optional external AI (AI Supervisor backend)

KlishtAlasa stays local-first: data, application logic, Goals, Activity
Monitor and all existing functionality run locally and never require an
external AI. As an explicitly approved, **optional** extension the backend
can call two external providers, enabled only by
`KLISHTALASA_AI_ENABLED=true` (default `false`; when false, no external
request is made):

-   **Chat role (Groq, default `openai/gpt-oss-120b`):** conversation,
    contextual analysis, recommendations.
-   **Document role (Google Gemini, default `gemini-3.8-flash`):** PDF and
    image understanding for uploaded source documents.

The roles are independent: separate keys, separate adapters behind
provider interfaces (`app/ai`), no cross-provider fallback, keys read from
the environment only and never returned or logged. Data sent is limited to
what an operation needs: the message, explicitly selected document
excerpts, bounded goal fields and, only on request, an aggregate activity
summary (no raw events, URLs or page content). Source retrieval is local
(SQLite FTS5). Uploaded documents are untrusted data. AI output is
validated; recommendations are inert records that require user decisions
and change nothing by themselves. This does not change the single-AI /
no-Multi-Agent decision: it is one Supervisor with two provider roles.

## 5. Main data flows

### Browser activity

1.  Extension observes a supported event.
2.  It sends a minimal event to the backend.
3.  Backend validates and stores/aggregates it.
4.  Activity may be classified by rules, user, or AI.
5.  Reports and Supervisor analysis consume the observation.

A tab being open does not prove attention or learning. Duration is an
observation, not proof of mastery.

### Goals and progress

1.  User creates goals/targets.
2.  AI may suggest plans or decomposition.
3.  User approves, edits, or rejects.
4.  User records achievements manually.
5.  Knowledge verification tests a user-provided topic.
6.  Activity, Achievement, and Knowledge remain separate evidence types.

### Policy

1.  User creates or approves a policy/recommendation.
2.  Backend validates permission and scope.
3.  Backend stores approval and audit event.
4.  Extension retrieves applicable approved policy.
5.  Extension enforces only supported browser restrictions.
6.  User can pause/override under defined rules.

### Weekly evaluation

Backend compiles goals, activity, achievements, assessments, and
policies. The report is exported as Markdown/JSON. User manually uploads
it to ChatGPT for external evaluation and decides whether to apply
recommendations. No automatic ChatGPT API integration is required.

## 6. Permission and authority model

Use hybrid permissions: - Workspace-level defaults. - Resource-specific
overrides. - Least privilege enforced in backend/tool execution, not
only in prompts. - Cross-workspace access explicitly granted as
one-time, temporary, or permanent; permanent grants have clear scope and
can be revoked.

Job = responsibilities; Workspace = context/resources; Permission =
access limits.

The user remains the final authority. AI cannot unilaterally change
important goals, targets, schedules, or policies. Biasa/Malas autonomy
modes remain incompletely specified; neither mode overrides permissions,
user-approved policies, audit, pause, or revocation.

## 7. Local communication security

Local HTTP is preferred for extension-to-backend communication; local
does not mean trusted. Before implementation, address: - Loopback-only
binding. - Host/Origin validation and DNS-rebinding protections. -
Extension pairing/identity and authentication for privileged
operations. - CSRF protection if cookie sessions are used. - CORS
allowlist; CORS is not authentication. - Backend authorization on every
privileged request. - Bounded payloads and safe logging.

Exact pairing/auth protocol remains an implementation decision. Native
Messaging is not required for MVP.

## 8. Privacy and failure behavior

-   Local-first; collect minimum metadata.
-   No private message content, passwords, keylogging, or default
    screenshots.
-   Monitoring pause, transparent status, retention/deletion controls,
    user-controlled exports.
-   Deny access when permission is absent, expired, or revoked.
-   Invalid AI output is rejected, never executed as instructions.
-   Backend unavailable or policy sync stale must be disclosed; do not
    claim monitoring/enforcement is current.
-   Extension limitations and bypassability must be explained.

## 9. Confirmed decisions vs open details

**Confirmed:** single AI; website-first; browser-only monitoring;
approved stack above; SQLite; REST/JSON/OpenAPI; local HTTP; manual
external evaluation.

**Still to specify:** dependency versions; directory layout; local
auth/pairing; event granularity and URL retention; browser compatibility
matrix; AI provider interface/runtime; exact Job/Workspace/permission
schema; Biasa/Malas behavior; any demonstrated need for WebSocket
(default: none).

## 10. Architecture acceptance criteria

-   Frontend/extension use documented APIs only.
-   No direct database access from frontend/extension.
-   Backend is authoritative for policy and permissions.
-   Important changes require user approval.
-   Activity, Achievement, Knowledge remain distinct.
-   Browser-only scope is explicit.
-   MVP runs without Redis, Celery, Docker, Kubernetes, or
    microservices.
