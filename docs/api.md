# API contracts

[System design](architecture.md) · [Data model](data-model.md) · [Interview rules](interview-design.md) · [Executable journey](../tests/journey.py)

Paths are relative to `/api/v1`. Send JSON for request bodies. Except for `GET /config`, all routes require `Authorization: Bearer <token>`. Hosted mode verifies the Supabase user and Google provider. Local mode accepts `demo-<uuid>` for loopback development only. The server derives the owner from this credential.

## Routes

| Method and path | Request | Result |
| --- | --- | --- |
| `GET /config` | Public | Supabase URL and publishable key pair or null, plus the local and voice flags |
| `GET /me` | Account | Eligibility, next UTC reset (null locally) and active interview or null |
| `POST /interviews` | `minutes`, `language` | Prepare without revealing a problem or return the current session |
| `POST /interviews/{id}/voice` | `sdp` offer for live audio, empty object for practice or text | New controller UUID plus the SDP answer or null |
| `POST /interviews/{id}/start` | `controller`, `minutes`, `language` after media readiness | Atomic reveal or resume with problem, deadline, server time, source and revision |
| `POST /interviews/{id}/presence` | `controller`, optional `close` boolean | Check controller ownership and live connection, or release this voice connection |
| `GET /interviews/{id}` | Interview ID | Public session fields, source and report if complete |
| `PUT /interviews/{id}/draft` | `controller`, `revision`, `source` | Acknowledged draft and revision |
| `POST /interviews/{id}/runs` | `controller`, `revision`, `request_id` UUID and exactly one of `sample_id` or `input` | Run ID and captured revision |
| `GET /interviews/{id}/runs/{run}` | Run ID | Status, revision, kind and visible result while available |
| `POST /interviews/{id}/discuss` | Same as draft | Freeze source and return a follow-up, or start scoring if 90 seconds or less remain |
| `POST /interviews/{id}/finish` | Same as draft | Freeze final content once and enter scoring. Source stays frozen during discussion. |
| `GET /interviews` | Account | Latest 100 scoring or completed interviews plus older reports eligible for retry |
| `GET /interviews/{id}/report` | Interview ID | Session with state and a nullable report |

## Local ChatGPT routes

In local mode pass `mode` (`practice`, `chatgpt` or configured `voice`) at preparation and start. For text also pass `account`, the opaque registration ID from the account list. Use the stored mode and account on resume. Outside the API prefix, `GET /auth/start` checks a one-use browser cookie before redirecting to OpenAI. The OAuth return is `GET /auth/callback` on the API loopback listener. It checks the pending state and browser cookie before exchanging the code.

| Method and path | Request | Result |
| --- | --- | --- |
| `GET /chatgpt/accounts` | Local owner | Selected ID, account labels and connection/permission flags |
| `POST /chatgpt/connect` | Optional saved `account` | Browser sign-in URL and short-lived HTTP-only cookie |
| `POST /chatgpt/disconnect` | `account` | Whether remote revocation was confirmed |
| `POST /interviews/{id}/turns` | `controller`, `revision`, unique `request_id`, `message` (up to 2,000 characters, null for an idle check-in) | Reply and revision, or `skipped` for an ineligible check-in |
| `POST /interviews/{id}/report/retry` | Original `account` | Updated report after a manual scoring attempt |

The service selects the first visible model from the account catalog. It reads the [Responses stream](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) to completion before publishing an answer. The session exposes recent turns during active work, `plan_limited`, `feedback` and `retry_until`. Feedback can be `ready`, `limited`, `retryable`, `retrying` or `expired`. A retry keeps the interview complete and leaves local results available. Reads never trigger plan usage.

## Walkthrough

1. Send `{"minutes":30,"language":"python"}` to prepare. Valid durations are 30 and 45. Language values are `cpp`, `python`, `java` and `kotlin`.
2. Exchange the voice offer. A new controller supersedes the previous tab. In live mode wait for the audio track and data channel before sending the controller and choices to start. Preparation and failed setup leave the allowance available. Successful reveal assigns a versioned problem, records the UTC Monday charge in hosted mode and starts the clock.
3. Save the full program with the last acknowledged revision. The server increments the revision when content changes. Retrying identical content keeps the current revision. Source is limited to 65,536 UTF-8 bytes.
4. Run an acknowledged version. Sample indices start at zero. Custom input accepts at most 16,384 UTF-8 bytes. The server permits one pending run and up to 60 visible runs per interview.

```json
{
  "controller": "bcb93305-b825-441b-ad70-2ca06407240c",
  "revision": 7,
  "request_id": "2d3c326e-97d9-4485-81cf-149501fed847",
  "sample_id": 0
}
```

The request UUID is the run ID. Generate a new one whenever input changes. Poll until the status leaves `pending`. A late response stays attached to revision 7 even if the editor has already saved revision 8. A sample compares whitespace-separated tokens in order. Successful custom input returns `completed` without a correctness verdict.

```json
{
  "revision": 7,
  "kind": "sample-0",
  "status": "wrong_answer",
  "result": {"stdout": "0 0", "stderr": "", "expected": "0 1"}
}
```

5. Finish with the latest source. The worker also closes expired sessions using the last acknowledged draft. A repeated finish returns the original frozen session. Poll the report until `state` is `complete`. The report contains run summaries, hidden verdicts, whether the candidate ran the final revision, and five category ratings with nullable scores. It omits hidden inputs, expected output, raw private output and voice notes.

## Voice and updates

The browser connects to the provider over WebRTC. Rust exchanges SDP with a server credential, reads the provider call ID, and steers the session over a separate WebSocket. The server waits for readiness, observes candidate speech, supplies the current saved program and last visible run when prompting, and ends the call when control changes or time expires. The browser checks presence every five seconds. A separate application event WebSocket and single-use tickets remain future work.

## Recovery

| Status | Action |
| --- | --- |
| `401` | Sign in again and resume. |
| `404` | The record is unavailable to this owner. |
| `409` | Preserve unsaved edits, then refresh and resume with a new controller. |
| `422` | Correct the duration, language, input or source size. |
| `429` | Check the hosted reset, pending run, interview run cap or ChatGPT plan usage as indicated. |
| `503` | Retry setup or reconnect when the service is available. |

Run outcomes distinguish `passed`, `completed`, `wrong_answer`, `compile_error`, `runtime_error`, `time_limit`, `output_limit` and `unavailable`. A provider failure cannot establish that a solution is wrong.
