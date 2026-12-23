# KlishtAlasa --- Database Design

**Status:** Proposed logical schema \| **Version:** 0.1 \| **Date:**
2026-12-15

## 1. Principles

This is a logical baseline for SQLite, SQLAlchemy 2.x, and Alembic---not
a finalized migration or evidence of implementation.

-   Backend-only database access.
-   UUID string primary keys.
-   UTC timestamps; ISO-8601 UTC at API boundaries.
-   Duration as integer seconds.
-   Validated string enums.
-   JSON only for bounded structured data that does not need relational
    querying.
-   Enable SQLite foreign keys.
-   Add indexes for foreign keys and common time-range queries.
-   Define deletion/retention semantics before destructive operations.

## 2. Core entities

### goals

`id`, `title`, `description?`, `category`, `parent_goal_id?`,
`priority`, `status`, `target_date?`, `created_at`, `updated_at`.

Categories: Mathematics, English, Japanese, Academic, Discipline. Parent
goal is optional; hierarchy must not be fixed to a mandatory depth.
Prevent parent cycles.

### tasks

`id`, `goal_id?`, `title`, `description?`, `status`, `priority`,
`due_at?`, `scheduled_start?`, `scheduled_end?`, `completed_at?`,
`created_at`, `updated_at`.

Tasks may be independent of goals. Validate end time after start time.

### activity_events

`id`, `source`, `browser`, `domain`, `started_at`, `ended_at?`,
`duration_seconds`, `category`, `context_note?`, `goal_id?`,
`classification_source`, `classification_confidence?`, `created_at`.

Initial source is `browser`. Categories may include learning, research,
entertainment, communication, other, unclassified. Classification
source: rule, user, ai, unknown. Avoid full URL, query strings, and page
title by default. Never collect passwords, messages, keystrokes, or
screenshots by default.

Recommended indexes: `(started_at)`, `(domain, started_at)`,
`(goal_id, started_at)`, `(category, started_at)`.

#### activity_events: implemented (migration `0002`)

| Column | Type | Notes |
|---|---|---|
| `id` | String(36) PK | UUID string |
| `event_id` | String(36), NOT NULL | client UUID (canonical lowercase), **unique index** = idempotency key |
| `source` | String(20) | `browser` (CHECK) |
| `browser` | String(32) | validated identifier |
| `domain` | String(253) | normalized bare hostname, length CHECK 1--253 |
| `started_at`, `ended_at` | UTCDateTime | stored as naive UTC, returned as aware UTC; CHECK `ended_at > started_at` |
| `duration_seconds` | Integer | backend-computed, CHECK `>= 0` |
| `category` | String(20) | `learning`, `research`, `entertainment`, `communication`, `other`, `unclassified` (CHECK) |
| `classification_source` | String(20) | `rule`, `unknown`, `override` (domain override), legacy `user` (CHECK, widened in migration `0003`) |
| `created_at` | UTCDateTime | server time |

Indexes: unique `ix_activity_events_event_id`, `ix_activity_events_started_at`,
`ix_activity_events_domain_started_at`, `ix_activity_events_category_started_at`.

Deviations from the logical baseline above: no `context_note` and no
`goal_id` (not in this task's scope, no foreign key to goals, so goal
deletion semantics are unaffected); `ended_at` is NOT NULL (only completed
intervals are accepted); `classification_confidence` is omitted because the
deterministic rule classifier has no real confidence value; classification
source `ai` is not allowed yet. There is no URL,
query string, title or content column, by design. Retention and deletion of
activity data are still undecided (no delete endpoint exists).

### achievements

**Status: FINAL design (M4), migration `pt01` (down_revision `ai03`).**

`id`, `goal_id?`, `category`, `title`, `description?`, `quantity?`, `unit?`,
`score?`, `score_max?`, `achieved_at`, `created_at`, `updated_at`.

Manual achievements capture completed work/results; they are not
automatically proof of mastery, and no column links them to activity events.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | String(36) PK | UUID string |
| `goal_id` | String(36) NULL | FK to `goals.id`, `ON DELETE SET NULL` (deleting a goal must not erase evidence, section 7). Indexed |
| `category` | String(20) NOT NULL | CHECK in the five goal categories |
| `title` | String(120) NOT NULL | CHECK length 1--120 |
| `description` | Text NULL | at most 2000 characters (validated in the schema); empty input is stored as NULL |
| `quantity` | Float NULL | IEEE double. CHECK `quantity > 0`; upper bound 1e9 enforced in the schema |
| `unit` | String(30) NULL | CHECK length 1--30 |
| `score`, `score_max` | Float NULL | IEEE double. CHECK `score >= 0`, `score_max > 0`, `score <= score_max`; upper bound 1e9 in the schema |
| `achieved_at` | UTCDateTime NOT NULL | stored naive UTC, returned aware UTC |
| `created_at`, `updated_at` | UTCDateTime NOT NULL | server time |

Pair CHECKs: `(quantity IS NULL) = (unit IS NULL)` and
`(score IS NULL) = (score_max IS NULL)`. Indexes: `ix_achievements_achieved_at`,
`ix_achievements_category_achieved_at`, `ix_achievements_goal_id`.

Time rules are **not** database constraints: "`achieved_at` not in the future
(5 minutes of skew allowed)" and "not before 2000-01-01" depend on the current
time or are policy, so they are enforced only in the application layer. No CHECK
uses the current time. Other application-layer rules: category-independent
association with a goal, rejection of archived goals for new links, and the
1e9 numeric upper bounds.

Deviations from the logical baseline: no `task_id` (the `tasks` table is
documented above but not implemented, so there is nothing to reference; a
nullable `task_id` FK can be added by a later migration), and `updated_at` is
added because achievements can be edited.

### learning_topics

`id`, `category`, `title`, `description?`, `goal_id?`, `created_at`,
`updated_at`.

Knowledge tests must be grounded in a topic/material entered or selected
by the user.

### knowledge_assessments

`id`, `topic_id`, `status`, `difficulty?`, `generated_by`,
`started_at?`, `completed_at?`, `score?`, `feedback?`, `created_at`.

### assessment_items

`id`, `assessment_id`, `position`, `prompt`,
`expected_answer_or_rubric?`, `user_answer?`, `score?`, `feedback?`.

A single short assessment is only one evidence point, not definitive
proof of mastery.

### policies

`id`, `name`, `description?`, `status`, `rule_type`, `rule_config`,
`schedule_config?`, `created_by`, `approved_at?`, `created_at`,
`updated_at`.

Only user-approved policies can be active. AI suggestions remain drafts.
Validate and version `rule_config` on the backend.

**Implemented (migrations `pl01` and `pl02`, after `pt01`):** `policies`,
`audit_events` and `policy_overrides`.
`schedule_config` is not implemented. See
[`M5_POLICY_CONTRACT.md`](M5_POLICY_CONTRACT.md), section 8.

### recommendations

`id`, `kind`, `title`, `rationale`, `payload?`, `status`, `created_at`,
`decided_at?`.

Kinds may include goal, schedule, policy, study, general. Status:
pending, accepted, edited, rejected, expired. Never execute arbitrary
AI-generated payloads; map approved types to explicit backend
operations.

#### AI Supervisor tables: implemented (migrations `ai01`–`ai03`)

All new; each chains from `0002` (`0002 → ai01 → ai02 → ai03`). Ids are UUID
strings, timestamps UTC (`UTCDateTime`). Single-user app: no owner columns.

-   **`source_documents`**: `id`, `title` (1–120), `original_filename`
    (display only), `media_type`, `size_bytes`, `content_sha256` (UNIQUE,
    duplicate detection), `storage_name` (generated `<uuid>.bin`; files live
    under `KLISHTALASA_SOURCES_DIR`, outside any static path), `status`
    (`pending|processing|ready|failed`, indexed), `error_code?`,
    `error_message?`, `processing_attempts`, `page_count?`, `chunk_count`,
    `summary?`, `created_at`, `updated_at`, `processed_at?`.
-   **`document_chunks`**: `id`, `source_id` (FK → source_documents,
    `ON DELETE CASCADE`, indexed), `chunk_index` (UNIQUE with `source_id`),
    `text`, `locator?`, `created_at`.
-   **`document_chunks_fts`**: SQLite FTS5 virtual table (`text`, plus
    unindexed `chunk_id`, `source_id`). It is not a normal table: it has no
    FK, so the application deletes its rows explicitly when a source or its
    chunks are removed. Alembic ignores it and its shadow tables
    (`include_object` in `alembic/env.py`).
-   **`conversations`**: `id`, `title?`, `created_at`, `updated_at` (indexed).
-   **`conversation_messages`**: `id`, `conversation_id` (FK,
    `ON DELETE CASCADE`), `seq` (>= 1, `UNIQUE(conversation_id, seq)` gives
    deterministic order), `role` (`user|assistant`), `content`,
    `grounding?` (`documents|general`), `citations?` (JSON snapshot),
    `context_used?` (JSON counts), `model?`, `usage?` (JSON, provider-reported
    only), `created_at`.
-   **`recommendations`** (extends the design above): adds `evidence`
    (JSON: goal ids, activity window, source/chunk ids), `conversation_id?`
    (FK, `ON DELETE SET NULL`), `model?`, `updated_at`, `completed_at?`.
    `status` additionally allows the approved `completed`. CHECK constraints
    enforce `kind`, `status` and title length. `payload` is stored but never
    executed.

Deleting a source removes its file, chunks and FTS rows. Citations and
recommendation evidence keep historical snapshots and are not cascaded.
Downgrades drop only these tables.

### reports

`id`, `period_start`, `period_end`, `format`, `content`, `generated_at`.

Formats: markdown or json. If report files grow large, consider
filesystem storage with metadata in SQLite later; not required
initially.

## 3. Workspace, Job, and permission model

The product context defines Jobs, Workspaces, and hybrid permissions.
The full generic resource permission model needs validation against MVP
use cases before implementation.

Possible minimal entities: - `workspaces`: id, name, description,
created_at. - `ai_jobs`: id, name, instructions, status, created_at,
updated_at. - `workspace_permissions`: workspace_id, subject_type,
subject_id, permission, created_at. - `resource_permissions`:
resource_type, resource_id, subject_type, subject_id, permission,
effect, created_at, expires_at. - `permission_grants`: scope, grant_type
(one_time/temporary/permanent), granted_at, expires_at, revoked_at.

Do not implement arbitrary resource permissions until resource types and
real MVP workflows are defined. AI Job instructions are not
authorization. Biasa/Malas modes are not permission levels.

## 4. Audit and settings

Consider `audit_events`: `id`, `actor_type`, `actor_id?`, `action`,
`resource_type?`, `resource_id?`, `outcome`, `occurred_at`,
`minimal_metadata?`.

Log security-sensitive and user-authorized actions, but never secrets or
unnecessary page content. Secrets belong in environment variables or an
OS-appropriate secret store, not ordinary settings rows.

## 5. Relationships

``` mermaid
erDiagram
 GOALS ||--o{ GOALS : parent
 GOALS ||--o{ TASKS : contains
 GOALS ||--o{ ACTIVITY_EVENTS : associated
 GOALS ||--o{ ACHIEVEMENTS : supports
 TASKS ||--o{ ACHIEVEMENTS : evidence
 LEARNING_TOPICS ||--o{ KNOWLEDGE_ASSESSMENTS : assessed
 KNOWLEDGE_ASSESSMENTS ||--o{ ASSESSMENT_ITEMS : contains
```

Conceptual only; finalize optionality and `ON DELETE` behavior in
migrations.

## 6. Integrity rules

-   End timestamp cannot precede start timestamp.
-   Duration is non-negative.
-   `score_max`, when present, is greater than zero.
-   Score follows the selected scoring model.
-   Assessment item position is unique per assessment.
-   Active policy requires approval and valid configuration.
-   Accepted recommendation requires decision timestamp.
-   Goal hierarchy cannot contain cycles.
-   Use transactions for related updates.
-   Foreign-key enforcement is enabled for SQLite connections.

## 7. Retention and deletion

Retention periods are undecided. Define defaults for activity and report
retention before implementation. Provide user-controlled export and
deletion. Deleting a goal must not silently erase historical
activity/achievement evidence; choose `RESTRICT`, `SET NULL`, or
archival behavior per relationship.

#### domain_classification_overrides: implemented (migration `0003`)

A user's persistent manual classification of a whole domain. Precedence at
classification time: override > deterministic rule > `unclassified`.

| Column | Type | Notes |
|---|---|---|
| `domain` | String(253) **PK** | normalized bare hostname; the primary key is the uniqueness guarantee |
| `category` | String(20), NOT NULL | the six activity categories (CHECK, `unclassified` allowed) |
| `created_at`, `updated_at` | UTCDateTime | server time |

CHECK constraints: `length(domain) BETWEEN 1 AND 253` and `domain = lower(domain)`
(one row per normalized domain even if a code path forgets to normalize). No
foreign key to `activity_events`: matching is by `domain` value, and activity rows
keep a denormalized `category`/`classification_source` that the override service
keeps consistent (see the policy table in `docs/API.md`).

Migration `0003` creates the table and widens the
`ck_activity_events_classification_source_valid` CHECK to include `override`.
SQLite cannot alter a CHECK in place, so Alembic batch mode recreates
`activity_events` and copies every row (indexes, column order and data are
preserved; covered by a test that upgrades a database containing rows).
Downgrade converts `override` rows to `user` (manual decisions are kept, none
rejected) and drops the table; override records themselves are lost on
downgrade.

## 8. Migration sequence

1.  SQLAlchemy base, session lifecycle, SQLite configuration.
2.  Alembic setup and empty-database migration test.
3.  Goals and tasks.
4.  Activity events and ingestion.
5.  Achievements and learning topics.
6.  Assessments.
7.  Policies and audit.
8.  Recommendations and reports.
9.  Workspace/Job/permission tables only to the extent needed by MVP.

## 9. Decisions required before schema freeze

-   Whether generic Workspace/Job/resource permissions are first-MVP
    scope.
-   URL/title retention and redaction policy.
-   Activity event start/end reconciliation.
-   Retention periods and deletion semantics.
-   Final enum values.
-   Assessment scoring/rubric.
-   Report storage vs on-demand generation.
-   Whether reminders need separate entities beyond scheduled tasks.

## 10. Acceptance criteria

-   Every schema change is an Alembic migration.
-   Backend owns all database reads/writes.
-   Activity, Achievement, Knowledge are distinct.
-   Foreign keys and constraints are tested.
-   UTC timestamps are consistent.
-   Sensitive browser content is not collected by default.
-   Empty-database migration is tested.
