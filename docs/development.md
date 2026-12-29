# Running Roundstride

[Overview](../README.md) · [Candidate guide](user-guide.md) · [Release checks](roadmap.md)

## Local setup

Use Rust 1.93.1 with rustfmt and Clippy, Node 22.20 with npm 10, Python 3.9 or later for fixture tests, and Docker with Compose v2. Run commands from the repository root. The [toolchain file](../rust-toolchain.toml) selects Rust for this directory. Docker must be running.

**First setup downloads dependencies and images.** Skip this block when the tools, images and dependencies are already available. The local compiler image uses Debian Bookworm packages, including Kotlin 1.3.31. Write Kotlin programs with `readLine()` or a buffered reader.

```sh
cargo fetch --locked
npm ci --prefix web
docker compose pull db
docker build -t better-prep-runner:dev runner
```

**Start with existing dependencies.** Copy [.env.example](../.env.example) to `.env` only if you have no existing configuration. Keep the default local settings for the first run.

```sh
docker compose up -d --pull never --wait db
npm --offline --prefix web run build
cargo run --locked --offline
```

Visit [127.0.0.1 on port 8080](http://127.0.0.1:8080/). Axum applies migrations and serves `web/dist`. For live frontend edits, keep the API running and use `npm --offline --prefix web run dev` in another terminal. Its proxy expects port 8080. Stop each process with Ctrl+C. Use `docker compose stop db` to stop PostgreSQL while keeping its data volume.

**Local identity.** Each browser profile and origin uses a random demo identity in local storage. Reopen the same origin to return to history. A separate temporary browser profile provides an independent test account. Never expose local mode to other users. Anyone with access to the local identity can act as that account. Never connect local mode to a production database.

**Local execution.** Each run uses the prebuilt image with pulling disabled, no host mounts, no external network, a read-only root and a writable temporary filesystem. A non-root process gets one CPU, 768 MiB, 96 processes, up to 22 seconds to compile and four seconds to run. The local Docker path is for trusted development exercises. It has no production security certification. Limit the API to loopback and keep access to Docker private.

## Connect ChatGPT locally

Use [127.0.0.1](http://127.0.0.1:8080/) in the same browser profile each time. Keep the service on loopback. Choose **Start practicing → ChatGPT text → Continue with ChatGPT**. Sign in to the intended account and workspace, then grant permission to use the plan. Identity-only consent leaves the mode disconnected from plan usage. Choose **Continue with ChatGPT** again to grant it. Choose **Add account** to register another account or workspace.

The server follows OpenAI’s [open-source OAuth guide](https://developers.openai.com/siwc/token-sharing-open-source/sign-in). It registers Roundstride dynamically with a stable `urn:uuid:` host identifier, a loopback callback on the API port and no client secret. Keep the API running until sign-in finishes. Use the numeric loopback host in the Vite dev server too. The browser profile and port identify local history separately from ChatGPT.

The Rust process stores the host ID and per-profile credential files under `~/.roundstride` outside the repository. On Unix the directory is owner-only (0700) and new files are 0600. These are sensitive files, not encrypted by the app. Do not share, sync, mount in containers or commit them. Disconnect from the account picker to clear local tokens and request revocation. If revocation fails, check ChatGPT Settings → Security and login → Login connections. The registration and history remain available for reconnection.

**Live verification consumes plan usage.** With no API key, send a synthetic explanation and verify a relevant response. Edit a draft, run a sample, wait through a quiet pause and check that the interviewer asks once. Reload and resume. Finish and check all five report categories. Start another interview in the same week. Inspect [ChatGPT usage](https://chatgpt.com/settings/usage) and disconnect. Verify independent practice remains available. No automated test requires personal credentials.

## Verification

Run these checks with the default local settings. Start the service first so the database has its migrations. The API journey creates an independent synthetic account and keeps its completed report in the development database.

```sh
cargo fmt --check
cargo clippy --offline --locked --all-targets -- -D warnings
cargo test --offline --locked
npm --offline --prefix web test
npm --offline --prefix web run build
python3 tests/fixtures.py
python3 tests/journey.py
TEST_DATABASE_URL=postgres://prep:prep@127.0.0.1:55432/prep cargo test --offline --locked -- --include-ignored --nocapture
```

- The regular Rust tests cover rotation, week boundaries, turn timing, result comparison and rating validation. The last command also runs the four compiler checks, a simulated WebSocket conversation and a loopback OAuth / Responses test with signed synthetic tokens, hosted quota checks and report retries. Only use a disposable test database.
- Browser logic tests simulate media setup, mute, cleanup and a rejected offer. The timer test checks server time after refresh. No test sends audio to an external provider.
- The fixture test independently checks expected answers for 20 public samples and 30 synthetic grading cases. It does not certify the entire language matrix.
- The API journey covers concurrent preparation and reveal, takeover, stale writes, status codes, revision-specific runs, custom input, compile failure, crash, timeout, final edits, a frozen discussion, post-session checks, owner isolation and starting a second local interview that week.
- For browser verification, start a session, edit a program, wait for **Saved**, refresh, resume and check the same program and deadline. Run a sample and custom input. Select **Finish**, discuss a follow-up, then finish and reopen the report from **History**. Restart the service and reopen it again.

## Test live audio separately

**Microphone check** measures input locally for about four seconds. Close the check or wait for it to finish. It releases the device without starting a session. This is available without provider credentials.

For an explicit live test on a trusted development machine, set `LIVE_VOICE=true` and `OPENAI_API_KEY` in the ignored `.env`, keep `PREP_MODE=local`, and restart. This enables billable Realtime and report requests. It still uses the local identity, Docker and synthetic grading cases. Use only synthetic code and speech. Without this opt-in, choose independent practice or connect a ChatGPT plan for text interviews. Plan usage does not cover Realtime voice.

1. Check microphone input. Deny access once and verify the allowance remains available. Retry with headphones and microphone access.
2. Wait for the greeting. Interrupt it and check that the remaining audio stops. Pause, edit, run a sample, then ask the interviewer about the result. Confirm it distinguishes the revision that ran from the latest draft.
3. Mute, unmute, briefly disconnect, resume, and check the same problem and deadline. Use a second tab to verify handoff. Leave time for the warning at five minutes remaining.
4. Finish and check that audio ends, the microphone is released and the report says whether AI ratings were available. Record only timings, error categories and cost. Repeat for the other duration.

The [Realtime call endpoint](https://developers.openai.com/api/reference/resources/realtime/subresources/calls/methods/create/) receives the browser offer and a server-defined session. The server uses [voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad) with automatic replies disabled. The server sets the turn context and uses the [hangup endpoint](https://developers.openai.com/api/reference/resources/realtime/subresources/calls/methods/hangup/) when control ends. The models are configurable. Validate them against your project before testing.

## Hosted configuration

Set `PREP_MODE=hosted` only in a private staging environment. It requires the key above, a server-only PostgreSQL connection, [Google-only Supabase Auth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), a trusted Judge0 endpoint and a private grading file. Use the example variable names. Allow the app origin for OAuth redirects. Use only the public Supabase publishable key in the public configuration. Keep the database schema private and use a dedicated database role. Terminate HTTPS at a reverse proxy in front of the loopback listener.

Set the Judge0 base URL without a trailing slash. This adapter sends an `X-Auth-Token` header. Match the four configured IDs against the deployment’s language list. The [public language catalog](https://ce.judge0.com/languages) is only an example. Verify isolation, runtime limits and provider retention before accepting external submissions.

Set `GRADING_CASES` to a server-only JSON file shaped like [the synthetic cases](../content/development-cases.json). Provide at least one case for every stable problem ID. Keep existing cases and their order immutable for jobs in progress. A provider outage produces an unavailable check or limited report. Never put server keys or grading inputs in frontend environment variables.

**Release blockers.** Live Google, Realtime, AI grading and hosted Judge0 still need staging tests. Also validate all problem and language combinations, spending and admission caps, simulated worker crashes, retention and deletion policy, backups and service-failure credits. See the [roadmap](roadmap.md).
