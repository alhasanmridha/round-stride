# Data model and session lifecycle

[System design](architecture.md) · [API contracts](api.md) · [Interview design](interview-design.md)

**Implemented schema.** [Migration 1](../migrations/0001_interviews.sql) creates two tables in the `prep` schema. SQLx keeps its migration ledger in `public`. The design below also describes the intended split as the system grows.

- `prep.interviews` holds owner, duration, versioned problem ID, language, revision, program, temporary notes, deadline, controller, grading progress and published JSON report. The states are `preparing`, `active`, `discussion`, `scoring` and `complete`. Reconnecting replaces the controller. Discussion locks the program.
- The open-session index and unique `(owner, charge_week)` enforce admission. For hosted interviews the UTC Monday date is null until reveal. A transaction locks the session, assigns the problem, and sets charge and deadline. The local browser supplies a random test identity. Hosted mode uses the authenticated account UUID.
- `prep.runs` stores visible run metadata. The queued source and input are held in memory. Pending jobs abandoned for two minutes become unavailable. Raw visible results are cleared on report publication. Hidden checks persist only status strings in the interview row.
- The worker leases a scoring row for two minutes and checkpoints each private outcome. Successful publication clears the controller and temporary observations. A sweep clears remaining notes one day after a session ends and removes abandoned preparations after five minutes. Production deletion and backup windows are pending.
- Problem versions and fixtures live in files. Keep all IDs used by existing sessions available and immutable. The hosted grading file must be provided separately.

[Migration 2](../migrations/0002_local_interviews.sql) adds the mode and an opaque account reference. Local interviews always leave `charge_week` null. Existing historical charges stay untouched. Older open interviews pick up the previous voice configuration on resume. The browser preference only affects new interviews.

Text sessions keep up to 16 recent turns for resuming and up to 12,000 characters of temporary observations for scoring. Ending the interview clears the conversation. A confirmed ChatGPT limit is the exception to the usual note cleanup. The completed report remains visible with a fixed `retry_until` of 168 hours after the end. A manual retry reuses the two-minute lease on that completed row. It never reruns code. Success clears notes immediately. Expiry blocks retry even before the cleanup sweep runs. OAuth credentials stay outside PostgreSQL.

## Proposed normalized relationships

```mermaid
erDiagram
    accounts ||--o{ interviews : owns
    accounts ||--o{ weekly_attempts : uses
    problem_versions o|--o{ interviews : assigned
    problem_versions ||--|{ test_cases : defines
    interviews ||--o| weekly_attempts : charges
    interviews ||--o| session_state : restores
    interviews ||--o{ runs : executes
    runs ||--o| run_payloads : queues
    interviews ||--o| report_jobs : schedules
    interviews ||--o| reports : produces
    interviews ||--o{ service_usage : consumes
```

An interview starts without a problem. Its problem version becomes permanent at reveal. The interview is the parent record for all runs, including runs at earlier revisions. A closed session can have a report pending while the candidate is offline.

## Proposed tables and keys

Use UUIDs for public IDs, timestamps with time zones for deadlines, and foreign keys for every parent record. Migration order follows the tables below. The example fields capture the important relationships. They are a design sketch.

| Table | Key fields | Invariant |
| --- | --- | --- |
| `accounts` | `id` from Supabase Auth, `created_at` | One stable identity per authenticated account. |
| `problem_versions` | `id`, `problem_key`, `version`, `minutes`, `public_spec`, `private_guide`, `active` | Keep prior versions for history. Allow a single active version per problem. |
| `test_cases` | `id`, `problem_version_id`, `visibility`, `ordinal`, `stdin`, `expected`, `checker` | Only sample cases are public. Order is unique within each version and visibility. |
| `interviews` | `id`, `account_id`, `problem_version_id`, `language`, `minutes`, `state`, `started_at`, `deadline`, `ended_at`, `end_reason`, `final_revision`, `final_source` | One preparing or active session per account. A problem is assigned at reveal. Final source becomes immutable. |
| `weekly_attempts` | `account_id`, `week_start`, `interview_id`, `charged_at`, `restored_at` | Unique interview ID and at most one unrestored charge per account and week. |
| `session_state` | `interview_id`, `revision`, `draft`, `last_activity`, `voice_call_id`, `controller_generation`, `warning_sent`, `notes`, `expires_at` | One temporary row per session. Discard stale writes and expire abandoned state. |
| `runs` | `id`, `interview_id`, `revision`, `kind`, `test_case_id`, `status`, `result_summary`, `request_id` | Deduplicate retries. Never expose hidden case payloads, raw hidden output, or provider tokens. |
| `run_payloads` | `run_id`, `source`, `input`, `expires_at` | Temporary immutable copy for each queued visible run. Remove it after completion or expiry. |
| `report_jobs` | `interview_id`, `state`, `attempts`, `lease_until`, `next_try_at`, `last_error_code` | One durable job per interview. Expired leases allow a worker to resume. |
| `reports` | `interview_id`, `rubric_version`, `test_summary`, `ratings`, `evidence`, `next_steps`, `published_at` | One published report per interview. A missing score has a reason. |
| `service_usage` | `interview_id`, `operation_id`, `kind`, `units`, `occurred_at` | Keep a unique operation ID per provider action. Store counts without interview content. |

Use the authenticated account UUID as the primary key of `accounts`. Use `interview_id` as the primary key of `session_state`, `report_jobs`, and `reports`. Use `run_id` as the primary key of `run_payloads`. Require `weekly_attempts.account_id` to match its interview owner.

Keep `test_cases` and private grading material on the server. A custom run has a null `test_case_id`. For grading, deduplicate by interview, frozen revision and private case. Keep a safe summary of each result. Never include raw hidden stdout or stderr in a user response because programs can echo inputs.

## Session transitions

| Transition | Trigger and server action | Recovery rule |
| --- | --- | --- |
| Preparing | Verify the account and reserve capacity briefly. Connect audio before exposing a problem. | Release expired reservations. Denied microphone access consumes neither a problem nor a start. |
| Active | Confirm readiness and reveal the problem. Set the deadline from the server clock. | A repeated start returns the same interview. A refresh restores the acknowledged draft and remaining time. |
| Reconnecting | Replace a lost voice connection on the same interview. Retire the old connection and restore concise notes and hint history. | Keep the deadline. If an unrecoverable service failure prevents continuation, close the session and restore the attempt once. |
| Finalizing | The candidate finishes, the interviewer wraps up, or time expires. Freeze the accepted source and its revision, then create the scoring job in the same transaction. | Repeated finish requests return the original finalization. The server also finalizes expired interviews when a browser disappears. |
| Scoring | Execute private cases, persist results, and request feedback. | Retry only unfinished work. Keep the frozen program available through a temporary outage. |
| Complete | Publish one report with a traceable final revision. Remove temporary evidence according to the retention rule. | Reloading history reads the saved result and never starts another model call. |

**Stop conditions.** Setup cancellation expires the reservation. A voluntary exit after reveal keeps the weekly charge. A confirmed service failure that prevents recovery can close the session and restore the charge once. Record the cause separately from completion. A lost network connection alone does not establish a service failure.

## Concurrency and recovery

### Admission

Use one short [PostgreSQL transaction](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) at reveal. Avoid making external calls while holding database locks.

1. Lock the account record and reload the prepared interview. If a retry already succeeded, return that interview.
2. Check live session ownership, service capacity, and the weekly allowance using server time. The proposed week begins Monday at 00:00 UTC.
3. Assign an unseen problem for the selected duration. Store the start time, deadline and charge atomically.
4. Return the public statement and samples. If the response is lost, resuming by ID retrieves the same problem.

Enforce one preparing, active or reconnecting interview per account and one unrestored charge per account per week with database constraints. Keep the week of the original reveal if the deadline crosses Monday. Reconnecting never starts a new week’s attempt.

### Edits and runs

Maintain a monotonically increasing server revision and one controlling browser generation. Reject old writers on takeover. A save based on the wrong revision returns a conflict. A run copies the acknowledged source and input before execution, so subsequent edits cannot alter a queued run.

### Finalization and reporting

Freeze the latest accepted revision, final program, language, and problem version with the grading job in one transaction. On manual Finish, accept the last buffer in that transaction if it is current and arrives before the deadline. The expiry worker uses the last saved revision when the client disappears.

Workers claim jobs with a bounded lease. Persist private case outcomes separately from the model request. A retry reuses completed work. Write the validated report and completion state together. A unique report key prevents duplicate publication, even when a provider request has to be retried.

### Queries and isolation

Index `interviews(account_id, started_at)` for history, active deadlines for the expiry worker, and `report_jobs(state, next_try_at)` for retries. Select unseen questions by stable problem key within the chosen duration. Do not allow a content edit to reset a candidate’s rotation.

Keep private tables outside public browser access. Scope every server lookup to the authenticated owner, including nested runs and report links. Separate public problem fields from private checks at the API boundary. Rehearse migrations from a blank database and a prior release in staging.

## Data lifetime

| Data | Planned handling |
| --- | --- |
| Final code, problem version, language, run summaries, scores and feedback | Retain in the owner’s account history. |
| Active draft, pending run payload, recent observations and hint history | Use only for the interview, recovery and scoring. Delete completed run payloads promptly. Expire abandoned state and clear remaining notes after scoring. |
| Raw audio and full transcripts | Exclude from account history, application logs, and test fixtures. Verify processing and retention terms separately for each provider. |
| Private grading inputs, answer keys and reference programs | Supply separately per deployment. Exclude from public assets, report data and model prompts. |
| Operational metrics | Keep service usage totals, timings, and error categories. Remove candidate content and credentials. |

Before release, set explicit deletion windows for abandoned and failed sessions, operational logs, and backups. Document the deployed history deletion process and review providers’ retention policies.
