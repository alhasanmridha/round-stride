# System design

[Setup](development.md) · [Data model](data-model.md) · [HTTP contracts](api.md) · [Release checklist](roadmap.md)

Roundstride is a Kotlin modular monolith. One Spring Boot process serves the React build and owns identity, interviews, code execution requests, live conversation and report jobs. Its PostgreSQL database stores durable state. The private beta design uses one application host. A restart drops live media control, so the client reconnects to the same saved interview.

```mermaid
flowchart LR
    Browser[React and CodeMirror] -->|HTTPS| Proxy[Caddy]
    Proxy -->|Loopback| App[Spring Boot on OpenJDK 21]
    App -->|Session and interview data| DB[(Private RDS PostgreSQL)]
    App -->|Verification and reset| SES[Amazon SES]
    Browser -->|Optional sign-in| Google[Google OIDC]
    App -->|Code exchange| Google
    Browser <-->|WebRTC audio| AI[OpenAI]
    App <-->|Realtime control and evaluation| AI
    App -->|Program and stdin| Judge[Private Judge0 CE host]
    Judge --> Sandbox[Isolated language runtime]
```

## Repository layout

The packages below live in [the Kotlin application](../backend/src/main/kotlin/roundstride). Spring MVC uses virtual threads. SQL transactions use JDBC, and Flyway applies [ordered migrations](../backend/src/main/resources/db/migration) on a fresh database.

| Package or directory | Responsibility |
| --- | --- |
| `Application.kt` | Startup, validated environment settings, UTC clock, HTTP client and API errors |
| `accounts` | Spring Authorization Server, password and Google authentication, email links, allowlist, CSRF and session ownership |
| `interviews` | State transitions, deadline, weekly allowance, draft revisions and owner-scoped views |
| `problems` | Public problem views, separate difficulty rotations, starter programs and case version |
| `usage` | Atomic capacity and budget admission, reservations and provider event accounting |
| `execution` | Idempotent visible runs, output comparison, Docker and Judge0 clients |
| `voice` | Tab control, call lifecycle, heartbeat, voice activity and interviewer turns |
| `grading` | Timeout maintenance, resumable claims, hidden checks, evaluation and publication |
| [web](../web) | React, TypeScript, Vite and CodeMirror, microphone controls, history and reports |
| [content](../content) | Problem definitions, public examples and synthetic development fixtures |
| [runner](../runner) | Python execution harness for trusted local development |
| [infra](../infra/README.md) | AWS resources, Caddy, systemd and isolated Judge0 configuration |
| [tests](../tests) and [backend tests](../backend/src/test) | Local journeys, provider simulations, unit tests and opt-in staging checks |

## Important boundaries

- Spring acts as both issuer and confidential browser client. A same-origin HttpOnly session identifies the user. The browser holds a CSRF token and a short-lived controller identifier. Neither grants access on its own. Both sign-in routes check the same email allowlist.
- An interview slot and the estimated provider cost are reserved together before opening a call. The weekly attempt and timer begin when the server publishes the problem. A new controller supersedes earlier tabs. Only the controlling tab can change source or initiate a call.
- The browser sends a WebRTC offer to Spring. Spring exchanges it for a provider answer and opens a sideband WebSocket. The server supplies the current problem, relevant hints, code snapshot, revision, recent turns and latest run when prompting. Voice retries never restart the timer or claim a fresh tab. The editor remains available during voice outages. Network loss can still delay saves.
- The app never executes hosted submissions on its EC2 host. Judge0 receives the program and input. Spring compares full output with the expected answer before truncating visible results. Private tests remain outside Git and the JAR. Report generation receives verdicts only for private checks.
- One grading worker checkpoints verdicts in PostgreSQL. A separate maintenance task expires preparations, closes overdue sessions, releases capacity and cleans stale data. The [data model](data-model.md) describes recovery and retention.

## Software and services

The project retains its [GPL-3.0-only license](../LICENSE). Its stack includes OpenJDK, Kotlin, Spring Boot and Spring Security, PostgreSQL, Flyway Community, React, CodeMirror, Caddy and Judge0 Community Edition. Use a reviewed open-source Redis-compatible queue image on the judge host. Review image and dependency licenses and distribution notices before publishing each release.

AWS infrastructure, SES and RDS are managed services. Google provides optional identity federation. OpenAI processes live interviews and evaluation. Development defaults use no paid service. The [local guide](development.md) and [AWS guide](../infra/README.md) explain which integrations each mode requires.
