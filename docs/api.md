# HTTP and voice contracts

[Architecture](architecture.md) · [Browser client](../web/src/api.ts) · [Executable journey](../tests/journey.py)

JSON paths below are relative to `/api/v1`. Use the same origin and preserve the session cookie. Start with `GET /config`. Send the returned `csrf` as `X-CSRF-TOKEN` with every JSON mutation. Reload the configuration after authentication. Use `application/json` and UUID strings. Ownership comes from the server session.

## Identity

| Method and path | Contract |
| --- | --- |
| `GET /config` | Returns `local`, `voice`, `google`, `email` and `csrf`. Establishes a demo session only in local mode. |
| `POST /account/email` | `email` and `purpose` of `register`, `reset` or `link`. Generic acknowledgment for ineligible addresses. Linking needs the existing session. |
| `POST /account/password` | Single-use `token` from the URL fragment and `password` of at least 12 characters and at most 72 UTF-8 bytes. |
| `POST /account/google` | Records link intent for the signed-in account before the Google redirect. |
| `GET /me` | `eligible`, active session or null, next weekly `reset`. Final admission also checks capacity and spending. |

Outside the API prefix, form posts to `/login` use `username`, `password` and `_csrf`. Google starts at `/oauth2/authorization/google`. After authentication Spring completes the local authorization code flow through `/oauth2/authorization/roundstride`. Registered callbacks end with `/login/oauth2/code/google` or `/login/oauth2/code/roundstride`. Submit `_csrf` to `POST /logout`.

## Interviews

`POST /interviews` takes `minutes` (30 or 45) and `language` (`cpp`, `python`, `java` or `kotlin`). A fresh preparation returns `id` and `state` only. A resumed interview returns its saved view. `GET /interviews` lists up to 100 scoring and completed entries, newest first.

The following paths are relative to `/api/v1/interviews/{id}`.

| Method and suffix | Contract |
| --- | --- |
| `GET` or `GET /report` | Interview state. Once started the view includes options, revision, source, problem, start time, deadline, server time and a nullable report. A follow-up appears in discussion. |
| `POST /control` | Claim the interview with `{}`. Returns a new `controller` UUID and invalidates the previous tab. |
| `POST /abandon` | `controller`. Releases only a preparation still owned by this tab. Returns `released`. |
| `POST /voice` | `controller` and WebRTC `sdp` offer. Returns answer `sdp`, `controller` and connection UUID `connection` in live mode. |
| `POST /start` | `controller`, `minutes` and `language`. Reveal after initial audio is ready. Repeated starts restore the existing interview. |
| `POST /presence` | `controller` and optional `connection` with `ready` or `close`. Returns `active`, `state` and `connected`. |
| `PUT /draft` | `controller`, `revision` and `source` up to 65,536 bytes. Returns the new view. |
| `POST /runs` | `controller`, saved `revision`, unique `request_id` and either a zero-based `sample_id` or custom `input` up to 16,384 bytes. Returns run `id` and revision. |
| `GET /runs/{run}` | `revision`, `kind`, `status` and temporary `result` with stdout, stderr and nullable expected output. |
| `POST /discuss` | Same body as draft. Freezes source. With 90 seconds or less left this submits directly. |
| `POST /finish` | Same body as draft. Preserves any frozen answer. Repeating this request returns the existing state. |

One run can be pending at a time. Each interview permits 60 visible runs. Replaying the same request ID with the same input and current revision returns the existing ID. Samples compare whitespace-separated tokens. Custom runs have no expected answer. Run statuses include `pending`, `completed`, `passed`, `wrong_answer`, `compile_error`, `runtime_error`, `time_limit`, `output_limit` and `unavailable`.

Poll the report while `state` is `scoring`. A completed report contains `checks` (verdicts), `runs` (summaries), `ran_final`, `ai` and five `ratings`. Missing evidence yields a null score. Unavailable checks indicate infrastructure failures.

## Recovery

The browser checks presence every five seconds. On audio loss it repeats `/voice` with the same controller, then sends `ready` with the new connection UUID. Retry delays grow to 30 seconds. The server permits up to 20 call attempts per interview, at least two seconds apart. A stale close cannot end a newer call. A tab that loses control closes its microphone and stops writing.

Handle 401 for sign-in, 403 for failed CSRF, 404 for an unavailable or foreign record, 409 for stale control or revision, 422 for invalid fields, 429 for limits and 503 for service, capacity or budget constraints. API business errors contain an `error` message. Security filters can return an empty body.
