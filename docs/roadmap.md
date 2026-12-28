# Technical roadmap

[Documentation index](../README.md) · [System design](architecture.md) · [Data model](data-model.md) · [API contracts](api.md)

**Implementation underway.** A [runnable local preview](development.md) covers parts of milestones 1–6. Release checks remain open. The acceptance criteria below include external work that has yet to be verified.

| Verified locally | Still to verify |
| --- | --- |
| PostgreSQL migrations and restart, parallel admission, weekly denial, draft takeover, account isolation | Google callback, cross-device sessions and recovery after provider failures |
| Four local compilers, Python run outcomes, ten problems and 50 fixture checks | Hosted Judge0 limits, all 40 problem and language combinations, difficulty trials |
| Browser refresh, real sample run, read-only follow-up, synthetic grading, history | Live microphone, provider timing and cost, model scoring quality, worker fault injection and public release |
| Browser media mocks and a simulated server WebSocket with PostgreSQL | Live speech interruption, reconnect and deadline behavior for both durations |

Build one interview that survives a page refresh and produces one private report. Then verify the same behavior across ten problems and four languages. The first five milestones cover that first complete experience.

## Dependencies

```mermaid
flowchart TD
    A[1. Voice and sandbox checks] --> B[2. Sign-in and weekly limit]
    B --> C[3. Coding workspace]
    C --> D[4. Live interviewer]
    D --> E[5. Private report and history]
    C --> F[6. Ten problems in four languages]
    E --> G[7. Public release checks]
    F --> G
```

Milestones 1 through 5 form the main path. The problem pool work in milestone 6 can start after milestone 3, once the execution format is stable. For one developer, finish the first report before expanding the pool. Public release depends on both tracks.

## 1. Check live voice and isolated execution

**Start here.** Establish a local Rust workspace, a browser test page, and a disposable PostgreSQL database. Keep external calls behind interfaces so automated tests can run against simulated responses. Configure a separate test environment for paid calls.

**Try the riskiest interactions.** Connect a browser microphone to the voice service and let Axum control the interview. Have the candidate interrupt, pause, and resume. In a separate check, run a tiny full program in each language through the hosted sandbox, using the same input and expected output.

**Acceptance.** On a real microphone, the candidate can interrupt without hearing the rest of the old answer. The server can hold a response during quiet coding and end the call. Record the time to first reply and run times for every language, including a cold Kotlin compilation. Confirm the service’s isolation, resource limits, retention terms, and account quotas.

**If a check fails.** Keep the rest of the app testable with recorded event shapes and synthetic inputs. Resolve the provider gap before relying on the affected integration. Retain all four languages as a release requirement.

## 2. Enforce one interview per week

**Requires 1.** Create the Google sign-in flow and the homepage. Show eligibility, the next reset in local time, duration and language choices, and a microphone check. Add the initial migrations and a single example problem for the first complete session.

**Start rule.** Prepare voice and check capacity before spending the weekly attempt. On reveal, assign the problem, record the attempt and set the deadline together. A second tab resumes the same interview. A new controlling tab takes over voice and editing from the old one.

**Acceptance.** Use two browser tabs and two test accounts. Denying microphone access leaves the weekly attempt available. Two simultaneous starts create one active interview. Another account cannot read it. Retry after a lost start response and test a weekly reset during an active interview. Confirm that only one call stays active.

## 3. Complete one coding problem

**Requires 2.** Put the statement, constraints, and sample input and output alongside a minimal editor. Show the time remaining, microphone state, Run, and Finish. Provide sample selection and a custom standard input box. Start with one Python problem from the 30-minute pool.

**Keep code versions separate.** Save a draft while the candidate types. Run an immutable revision in the sandbox. Show the expected and actual output for samples. For custom input, show the program output and any errors without claiming a pass.

**Acceptance.** Test a correct result, wrong answer, syntax error, crash, time limit, and unavailable runner. Edit the draft while a run is pending. The late result stays attached to its original revision. Refresh after 12 minutes and recover the latest saved draft with 18 minutes left.

## 4. Make the interview responsive

**Requires 3.** Give the AI the problem and a short hint guide. Supply fresh code at meaningful pauses, questions, runs, and check-ins. Let the server decide when to initiate speech using voice activity, editing, and run status. Keep routine typing quiet.

**Handle the ending.** Warn the candidate with five minutes left. Ask an oral follow-up after an early solution only when it adds value and fits the remaining time. End early otherwise. Stop at the deadline and preserve the candidate’s original program.

**Acceptance.** Replay a candidate thinking aloud, another coding quietly, and a third who needs help. Confirm that the AI waits for a reply between hints, accepts a valid alternate approach, and avoids giving away the solution. Run an actual call, interrupt the interviewer, drop the connection, and reconnect. Check that the problem, prior hints, and deadline survive.

## 5. Deliver one private scored report

**Requires 4.** Capture the last accepted version, close voice, and schedule grading. Run hidden tests after the interview ends. Generate a report from test outcomes and evidence of the candidate’s reasoning. Let the candidate leave the page during scoring.

**Acceptance.** Complete a real 30-minute interview, including a refresh. Make a final edit after the last sample run. The report grades the saved final program and distinguishes the candidate’s testing choices from hidden test results. Check program, language, scores, and feedback on a second device signed in to the same account.

**Recovery test.** Stop the worker after tests finish and before publishing. Restart it and retry Finish. Exactly one report appears with the same test results. The candidate consumes one attempt. Verify that a second account cannot fetch the program or report. Verify that temporary notes expire and no full transcript or audio appears in history.

## 6. Cover the full problem pool

**Requires 3.** Complete the content and automated checks while voice and reports are developed, or follow milestone 5 when working alone. Expand to five problems per duration. Validate each statement, limits, sample, hidden case, expected output, and scoring rule. Include hints and discussion prompts that fit different solutions. Keep private cases in a deployment-specific store. Publish equivalent synthetic examples for local tests.

**Acceptance.** For each of the 40 problem and language combinations, run a known correct program and an intentionally incorrect one. Confirm that the correct program meets the language limits and the incorrect one fails a relevant test. Check duplicate values, boundaries, and alternate valid answers where applicable. Verify all five problems appear before the next rotation for each duration.

**Difficulty check.** Observe trials in both durations. Check whether longer problems require deeper reasoning and still leave candidates time to test. Adjust questions and limits before the public release.

## 7. Verify the public release

**Requires 5 and 6.** Deploy the frontend, Rust service and background worker to staging with HTTPS and persistent connections. Keep the worker in the same Rust project. Use separate staging and production credentials, a migration check, and a rollback plan.

**Run the release checks.** Complete one real interview at each duration. Confirm the reminders at minutes 25 and 40, early completion, interruption, reconnect, and timeout. Test a failed scoring service, exhausted account allowance, and site capacity limits. A new start can be declined while existing interviews finish.

**Budget and privacy.** Measure provider usage per completed interview, including retries and hidden tests. Set site spending and concurrency limits before accepting public traffic. Review what providers retain, remove source and speech from logs, and tell candidates what the app saves. Check that a backup restores a report with the correct owner.

**Release decision.** Open registration when the full language matrix, both real interviews, account isolation, and recovery checks pass and a spending ceiling is configured. If a rollout fails, stop new starts, drain active sessions, preserve scoring jobs, and restore the prior compatible build.

## How to verify progress

| Test environment | Evidence to collect |
| --- | --- |
| Local development | Rust unit tests with a controllable clock, editor tests, grading examples, and simulated service failures. |
| Continuous integration | Rust formatting, lint and tests, frontend type checks, migrations on clean PostgreSQL, concurrent starts and browser journeys with simulated providers. |
| Live staging | Google callback, real audio and reconnect, all four runtimes, verified hidden tests, and report recovery after a restart. Record timing and usage without retaining candidate content. |
| Public operation | Track stalled calls, run errors, report delays, quota denials, and provider spending. Investigate a service outage separately from a failed candidate solution. |

## Documentation before launch

- Verify the [candidate guide](user-guide.md) against the actual product, including the weekly reset, microphone errors, saved drafts and final results. Add tested screenshots with synthetic data if helpful.
- Add tested contributor setup and test instructions, required tool versions, safe local fixtures, and example configuration with placeholders. Document which checks need provider accounts and which can run offline.
- Include the [GNU GPL v3 license](../LICENSE) (`GPL-3.0-only`) in release packages. Publish a private channel for security reports and the deployed data retention and deletion policy before inviting public contributions.
