# System design

[Documentation index](../README.md) · [Data model](data-model.md) · [API contracts](api.md) · [Roadmap](roadmap.md)

**Local implementation.** The browser, API, database, disposable compiler and scoring worker run together. Hosted services are configured through adapters and still need staging validation. The diagram shows the intended hosted setup. See [development](development.md) for the local alternative.

## What must stay true

- Hosted accounts get one interview per week across devices. Local profiles have no weekly cap. Reopening it keeps the same deadline and problem.
- The interviewer can discuss recent edits. A test result always belongs to the revision that ran.
- Each interview has one original program for grading. Follow-ups use the selected interview mode. Hidden checks start only after the interview ends.
- Only the owner can retrieve a report or final program. The public repository and browser bundle contain no production secrets or private grading cases.

## System boundary

```mermaid
flowchart TD
    B[Browser and editor] -->|Google sign-in| G[Supabase Auth]
    B <-->|HTTPS and app events| A[Axum API on Tokio]
    B <-->|WebRTC audio| V[Voice service]
    A <-->|Interview control| V
    A <-->|Sessions and jobs| D[(PostgreSQL)]
    A <-->|Visible runs| J[Isolated code runner]
    W[Grading worker] <-->|Claims and reports| D
    W <-->|Hidden runs| J
    W <-->|Rubric and evidence| M[Feedback model]
```

One Rust service can host the API and grading worker initially. Store the deadline, draft revision, grading jobs, and weekly usage in PostgreSQL. Restarting a process must leave enough state to recover the same interview. The browser uses a separate connection for live audio and keeps editing while a run is pending.

| Boundary | Responsibility | Data that crosses it |
| --- | --- | --- |
| Candidate browser | React, TypeScript, CSS and CodeMirror provide the editor, voice controls, timer, and history. | It sends access tokens, duration, language, drafts, events, and run requests to Axum. |
| Axum and Tokio | Authorize requests, own the clock, enforce limits, select problems, and coordinate voice and scoring. | The API returns the current public problem and only the signed-in candidate’s data. |
| Supabase | Google sign-in and managed PostgreSQL. SQLx handles application queries and migrations. | Verify the access token. Use its account ID for every operation that touches user data. |
| OpenAI Realtime | Carry the conversation over WebRTC. The Rust server steers it through a separate WebSocket. | Browser audio travels directly to the voice service. The server supplies relevant code, visible results and hint guidance. |
| Hosted Judge0 | Compile and run untrusted programs in an isolated environment. | Send only the selected runtime, source, input and limits. Compare expected output in the app. |
| Report job | Check the final program, validate feedback, and publish a single private report. | Send a text model the rubric, selected observations and verified outcomes. Keep hidden inputs and expected answers private. |

## Repository layout

| Location | Responsibility |
| --- | --- |
| [src/main.rs](../src/main.rs) | Configuration, Google identity verification, Axum routes, static assets and startup |
| [src/sessions.rs](../src/sessions.rs) and [migrations](../migrations) | Interview lifecycle, weekly charges, revisions, run records and SQLx schema |
| [src/voice.rs](../src/voice.rs) and [web/src/audio.ts](../web/src/audio.ts) | WebRTC setup, server WebSocket, media readiness, speech and interruption handling |
| [src/runner.rs](../src/runner.rs) and [runner](../runner) | Hosted Judge0 adapter, local disposable containers and result checks |
| [src/chatgpt](../src/chatgpt) and [src/turns.rs](../src/turns.rs) | Local OAuth registrations, streamed inference and proactive text questions |
| [src/reports.rs](../src/reports.rs) | Deadline sweep, grading lease, validated ratings and practice fallback |
| [content](../content) and [src/problems.rs](../src/problems.rs) | Versioned statements, synthetic examples, selection and starters |
| [web/src](../web/src) | React app, CodeMirror, API, controls, history and report |
| [tests](../tests) and [web/tests](../web/tests) | Local journeys, fixture checks and browser logic tests |

**Current boundaries.** The browser polls authenticated HTTP endpoints for presence, runs and reports. The temporary voice connection map lives in one Rust process. Reconnect through setup after a restart. The public release needs multi-instance coordination or a single designated call owner, global admission limits, provider validation and a restoration policy for outages. The local Docker image is for developer-owned examples only.

## One interview, end to end

1. **Get ready.** The candidate signs in through [Google with Supabase Auth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google). Axum verifies the [access token](https://supabase.com/docs/guides/auth/jwts), checks ownership and eligibility, and returns any resumable interview. Obtain microphone permission before reserving an external call.
2. **Prepare voice.** Axum exchanges the browser’s WebRTC offer for a connection answer. The browser sends audio directly to the voice provider. Rust uses [Tokio Tungstenite](https://docs.rs/tokio-tungstenite/) for a [server control connection](https://developers.openai.com/api/docs/guides/voice-server-controls?voice-api=realtime). Keep credentials and the provider call ID server-side.
3. **Reveal once.** When voice is ready, check the allowance again and commit the problem assignment, weekly attempt, start time and deadline together. Return the public problem. A retry after a lost response retrieves the same interview.
4. **Work.** The editor saves drafts independently of the snapshots shown to the AI. A run copies the accepted revision and input. The runner returns bounded output and diagnostics. The application matches results to revisions and supplies the interviewer with visible results only.
5. **Finish.** Stop the voice session and freeze one revision. Queue grading in the same database transaction that freezes the program. Close expired sessions on the server even when no browser remains connected.
6. **Publish.** A background worker runs the private cases, builds a report from recorded evidence, and stores one result. The user can leave and return to history while scoring is in progress.

## Screens and controls

| Screen | Candidate actions | Important state |
| --- | --- | --- |
| Homepage | Sign in with Google, choose 30 or 45 minutes, select a language, check the microphone, and start. | Show a resume option before checking for a new allowance. If unavailable, show the next eligible time or a short service message. |
| Interview | Read the problem, talk, edit a full program, run samples or custom input, and finish. | Keep the editor usable during runs. Show saving status, microphone state, time remaining, reconnect state and the revision associated with each result. |
| Report | Review the final code, results, category scores, examples and practice goals. | Show progress while scoring. Distinguish an unverified result from a wrong answer. |
| History | Reopen a past session from another device. | List date, problem, language, duration, and report status. Keep results private to the account. |

## Failure and recovery targets

| Failure | Expected behavior |
| --- | --- |
| Microphone permission denied, setup timeout or no service capacity | Release temporary reservations. Keep the allowance and problem rotation intact. |
| A second tab opens | Offer to resume the current session. Hand off control and retire the old voice connection before accepting edits from the new tab. |
| An active tab reloads | Restore the saved draft, time remaining, problem and prior hint context. Replace a lost voice connection without issuing a second charge. |
| A stale run finishes | Label the earlier revision. Preserve the newer draft and its save status. |
| A provider fails | Distinguish infrastructure failure from a wrong answer. Retry recoverable work. If the interview cannot resume after a confirmed service failure, restore its allowance once. |
| The scoring worker crashes | Reclaim the expired job, reuse completed checks, and publish once. |
| A deployment interrupts the server | Stop admitting new interviews, drain calls where possible, and recover remaining sessions from the database. |

## Running public and private installations

**Source distribution.** The public repository can ship original problem statements, sample cases, a format specification, and synthetic development fixtures. A hosted installation imports its private answer keys, hidden cases, and interview guidance separately. Keep them out of client assets, Git history, build logs, public container images, and test artifacts. Local contributors must be able to exercise the grading path with substitute cases.

**Code isolation.** Run candidate programs only in a sandbox. The proposed [Judge0 service](https://ce.judge0.com/languages) must support all four runtimes with network access disabled. Check CPU, wall time, memory, process, output, and input limits before launch. Send only the source, approved runtime, required input, and limits. Compare expected answers inside the application. Never pass credentials, transcript data, or account identifiers to a program.

**Candidate privacy.** Keep sensitive tables accessible only to the backend and enforce ownership on every request. Keep raw audio and full transcripts out of account history. Exclude source, custom input, private outputs, tokens and conversation content from telemetry. Review provider retention separately from the [application retention policy](data-model.md#data-lifetime).

**Operating limits.** One weekly interview per account cannot cap total demand from public registrations. Reserve capacity for active calls and scoring before admitting new starts. Apply server-side limits to repeated signups and runs. Monitor [voice usage](https://developers.openai.com/api/docs/guides/voice-latency-cost?voice-api=realtime), test submissions, report calls and retries. Set a sitewide spending ceiling based on staging measurements.

## Deployment assumptions

Serve the frontend over HTTPS and run the Rust service on a host that supports long-lived connections and background work. Use separate development, staging and production credentials. Test migrations from clean and existing databases, restart recovery, and rollback before accepting public traffic. See the [release checks](roadmap.md#7-verify-the-public-release).
