# Kotlin implementation and release checklist

[Setup](development.md) · [Architecture](architecture.md) · [AWS runbook](../infra/README.md)

Roundstride targets an email-allowlisted beta in South Asia. Use a fresh database and the same infrastructure sequentially for staging and beta. Plan for three concurrent interviews, $80–100 per month on AWS and $50 per month on OpenAI. Verify costs and performance before inviting testers.

## Implementation milestones

| Milestone | Result | Evidence to review |
| --- | --- | --- |
| 1. Foundation | Spring Boot and React run from one JAR with PostgreSQL and Flyway. | `make integration` starts from an empty schema. The distribution test checks the JAR boundary. |
| 2. Accounts | Spring Authorization Server, cookie sessions, Google and password login, allowlist and account linking. | [Account journey](../tests/accounts.py) uses local OIDC and SMTP services. Repeat against Google and SES. |
| 3. Interviews | Both durations, ten problems, four languages, single weekly attempt, admission, takeover and drafts. | [API journey](../tests/journey.py), [admission races](../tests/capacity.py) and [budget checks](../tests/budget.py). |
| 4. Execution | Trusted Docker runner for development and authenticated Judge0 CE adapter for hosted submissions. | All four compilers and a simulated judge in [Kotlin tests](../backend/src/test/kotlin/roundstride/RulesTest.kt). Private material is maintained separately. |
| 5. Voice | Live WebRTC with server control, turn handling and reconnection during editing. | [Browser media tests](../web/tests/audio.test.ts) and [simulated provider](../tests/voice.py). Confirm real audio across networks. |
| 6. Grading | Leased worker, verdict checkpoints, frozen source, validated ratings and limited fallback. | [Restart test](../tests/integration.sh), repeated Finish, owner isolation, output cleanup and simulated evaluation. |
| 7. AWS staging | Infrastructure and operating instructions prepared. Deployment pending. | [Staging steps](../infra/README.md) and real sign-in, voice, grading and restore evidence. |
| 8. Beta checks | Live trials pending. | Use the staging matrix and trial checklist below. |
| 9. Cutover | Blocked until staging passes. | Repeat a clean build and smoke test, rehearse rollback and start with an empty beta allowlist. |

## Staging acceptance

1. Check a fresh database, external HTTPS issuer, secure sessions, expiry, email verification, reset, linked Google login, logout, allowlist revocation and cross-account isolation. Verify network boundaries and runner deletion. Confirm retention with each provider.
2. Run [JudgeMatrixTest](../backend/src/test/kotlin/roundstride/JudgeMatrixTest.kt) against the actual judge. Require a correct and a flawed submission for every problem and language. Confirm maximum Target ranges input and Warmer days output. Check that hidden material stays out of logs, reports, browser payloads and evaluation requests.
3. Complete a live 30-minute and 45-minute interview. During the longer trial, interrupt audio around minute 20. Save and run during the outage. Check mute, automatic reconnect, refresh, takeover and unchanged deadline. Cover an early oral follow-up, a final edit and a timeout across the trials.
4. Repeat with three overlapping sessions. Start simultaneous compiles, reconnect and finish together. A fourth user must keep their allowance. Verify the same for insufficient funds. Interrupt a worker, let its lease expire and check for one report per owner. Check backup restoration separately.
5. Measure save latency, run latency and audio quality separately from Bangladesh, India and Pakistan. Review memory, CPU credits, error rates and oldest report age. Reconcile provider totals, including unsuccessful calls, transcription, retries, queued reports and trials. Limit invitations to measured capacity and cost.

Record synthetic identifiers only. Use [the trial log template](../infra/trials.csv) in a private working directory. Keep actual data and operational evidence out of version control.

## Cutover and rollback

After the live gates pass, remove the six legacy Rust sources, Cargo manifests and toolchain pin, and retire the old SQLx migration path. Keep old databases untouched. Verify the clean release without those files or any paid credentials. Rebuild the JAR, repeat staging smoke tests and confirm a separate, empty beta database, new secrets and no approved testers.

Follow the [rollback procedure](../infra/README.md#rollback) before opening access. Invite approved addresses gradually. Pause admission if the budget, save reliability, isolation or grading recovery is in doubt.
