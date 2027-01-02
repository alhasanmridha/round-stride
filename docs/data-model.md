# Storage, privacy and recovery

[Architecture](architecture.md) · [Schema](../backend/src/main/resources/db/migration) · [Candidate data](user-guide.md#your-data)

Start with an empty PostgreSQL database. Flyway owns the application schema. Keep local, staging and beta credentials, accounts and allowlists separate. No data import from earlier installations is required.

## Records

| Table | Stored information and lifecycle |
| --- | --- |
| `beta_allowlist` | Normalized approved email addresses. Removing an address via the operator tool deletes email links and invalidates its sessions. |
| `accounts` | Stable UUID and unique lowercase email, optional password hash and unique Google subject. A matching email alone cannot link a second identity to an existing account. |
| `email_tokens` and `auth_limits` | Single-use token digests with 20-minute expiry. Login and email counters use hashed keys and 15-minute windows. Expired rows are swept hourly. |
| `spring_session` and `spring_session_attributes` | Spring Session JDBC state. The session timeout is eight hours. Logout invalidates the current session. Password reset removes sessions for the principal. |
| `oauth2_authorization` | Server-side grants and token state. The issuer uses one registered web client. Keep this database and backups private. |
| `interviews` | Owner, options, phase, assignment, case version, timestamps, tab ID, current or frozen program and revision, notes, reservation, claim, checkpoint and report. |
| `runs` | Client request UUID, interview, revision, sample or custom kind, input digest, status and temporary visible output. |
| `provider_usage` | Provider event ID, interview UUID, model, usage or estimate, cost in USD and UTC timestamp. Entries survive failed preparations. |

## Interview lifecycle

```mermaid
stateDiagram-v2
    [*] --> preparing: reserve capacity and estimated cost
    preparing --> [*]: failed setup or five minute expiry
    preparing --> active: reveal and charge weekly attempt
    active --> discussion: early finish with over 90 seconds left
    active --> scoring: finish or deadline
    discussion --> scoring: finish or deadline
    scoring --> complete: publish report
```

A partial unique index limits each owner to one open preparation, active interview or discussion. A unique owner and charge-week pair allows one reveal per week, starting Monday at 00:00 UTC. Preparations have no charge week. The server locks the row for concurrent ownership, reveal, save and finish requests. The client can recover a lost response by resubmitting unchanged source.

The admission transaction takes a PostgreSQL advisory lock and checks open sessions, month-to-date usage and outstanding reservations, including reports carried across month boundaries. Usage events reduce the remaining reserve with a floor for evaluation. Overruns and missing usage are possible. Reconcile estimates with provider records. Scoring frees the live slot and keeps the report reserve until publication.

## Recovery and retention

- Runs pending for two minutes become unavailable. Late results can only update pending rows. A visible run may finish after the source changes. Its revision remains unchanged.
- Preparation expires after five minutes. A failed setup can release the reservation immediately. Timeouts freeze the last accepted draft. Discussion freezes the original answer at entry.
- Each grading claim has a three-minute lease. The worker renews it on checkpoints and requires the claim and an unexpired lease for publication. After interruption another worker can resume unfinished checks. A crash during a provider request can incur a second charge.
- The grading fingerprint covers both public definitions and the exact grading file. Drain jobs before changing either. A mismatch leaves pending reports for a compatible build. Preserve earlier problem IDs for history reads.
- No audio recordings are stored by the application. Recent voice excerpts are limited to 4,000 characters. Excerpts are cleared on publication or swept one day after the interview ends. Visible run output is erased at publication. Hidden raw outputs never enter the report database. The runner requests deletion of each Judge0 submission. Verify failed cleanup and retention independently in staging.
- Accounts, final source, program history summaries, ratings and usage remain until operator action. Set a retention and deletion policy before invitations. Database backups and provider copies have separate retention periods. Keep logs free of source, raw input, output, speech, tokens and candidate identifiers.
