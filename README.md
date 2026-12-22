# KlishtAlasa

KlishtAlasa is a personal productivity assistant project designed to help its user reduce digital distractions, manage daily activities, and stay consistent with long-term goals. Its current primary use case is supporting preparation for the MEXT scholarship to Japan.

> **Project status:** Planning and architecture decisions. The features described here are planned decisions, not claims that they have already been implemented.

## Project goals

- Organize schedules, tasks, and daily activities.
- Reduce distractions from selected entertainment websites.
- Observe productivity patterns and support periodic evaluation.
- Connect completed work with context-aware entertainment rewards.
- Track long-term learning progress without relying only on screen time.
- Keep the user in control of goals and important decisions.

The AI may recommend, evaluate, and help enforce user-approved rules, but it must not become the absolute owner of the user's goals. The user can define, approve, edit, or reject their main goals.

## Core product decisions

### 1. AI architecture

- Use **one AI assistant**, not a multi-agent system.
- Support customizable **AI Jobs**. Users can create, edit, and remove jobs; templates may be offered as starting points.
- Allow switching between **Local AI** and **External AI**, depending on user choice and availability. Automatic model selection is not currently a requirement.
- Provide full persona customization.
- Use hybrid workspace permissions: workspace-level defaults with per-resource overrides for files, folders, databases, and tools.
- Support manual integrations and periodic evaluation.

### 2. Productivity workspace: Alasa

The productivity page is named **Alasa** (replacing the earlier label “List”).

Its layout should take inspiration from both approved references:
- A schedule/timeline planner.
- An activity and to-do dashboard.

Preserve the overall composition and layout direction of those references while adapting the controls and their functions to KlishtAlasa. The controls themselves may change when needed.

### 3. Rewards and entertainment

- The AI selects an appropriate entertainment category using completed work and current context.
- Rewards are connected to productivity rather than being arbitrary.
- The user retains control over main goals and important decisions.

### 4. Browser monitoring and distraction controls

The planned system consists of a local dashboard, a browser extension, and backend services for activity processing and restriction rules.

Initial categories:

| Category | Examples |
|---|---|
| Social media | YouTube, X |
| Anime | Websites added manually by the user |
| Art | Pinterest, DeviantArt |

The following games are explicitly out of scope for blocking for now:
- Uma Musume Pretty Derby
- Riichi City
- Minecraft

Two supervision modes are planned:

| Mode | Permission behavior |
|---|---|
| **Biasa** | Requires explicit permission before blocking websites or accessing browsing history. |
| **Malas** | Allows the AI to block websites and access browsing history according to the configured rules. |

A persistent permission choice labelled **“Izinkan secara permanen”** is desired. Permissions and monitoring must remain transparent to the user.

### 5. MEXT progress measurement

Use a **hybrid measurement** approach:

1. **AI observation:** observe relevant learning activity.
2. **Manual records:** the user enters learning outcomes and achievements.
3. **AI verification:** provide short tests related to the material the user has studied.

This is intended to measure learning outcomes, not merely time spent using a device.

### 6. API separation

The planned design separates two API responsibilities:

| API | Responsibility |
|---|---|
| Main API | Chat and AI interaction |
| Supporting API | Rewards, judgment/evaluation, source documents, and daily tracker |

The separation is intended to keep responsibilities clear and make the system easier to develop and maintain.

## Development responsibilities

| Contributor / tool | Responsibility |
|---|---|
| Claude | Browser extension and backend |
| ChatGPT | Project management and prompt engineering for other AI tools |
| Antigravity | Frontend development |
| GitHub Copilot | Frontend development assistance |
| Project owner | Product decisions and approval |

These are the current intended responsibilities and may be revised as implementation progresses.

## Scope notes

- This project is currently intended for personal use.
- The primary long-term goal is MEXT scholarship preparation.
- The previous Kenki-chan persona, Muriyari Taida personality preset, and related character assets are postponed. Persona customization remains fully custom for now.
- The current architecture is a single-AI design; older multi-agent concepts are not part of the current plan.

## Current implementation status

This repository is the project source of truth for implementation artifacts. The decisions above document the agreed direction; they do not imply that the corresponding features are already implemented.

The AI Supervisor backend and chat frontend are integrated. The interface supports
activity context selection and defaults to a 7-day web activity context,
conversation persistence, safe Markdown rendering, and pending-response
indicators. Automated test suites and manual end-to-end verification have been
completed, including real AI responses. Production AI calls remain provider and
user configuration dependent.

M4 Progress Tracker and manual achievements are complete. Remaining roadmap
work includes M5 Policy & Restriction Engine and M7 Weekly reports and
end-to-end validation. M0 through M4 and the AI Supervisor integration
checkpoint have
implementation artifacts in this repository.

## License

This project is distributed under the MIT License. See [LICENSE](LICENSE).
