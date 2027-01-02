# Running Roundstride

[Overview](../README.md) · [Candidate guide](user-guide.md) · [Staging](../infra/README.md)

## Local setup

Use OpenJDK 21, Node 22.20 with npm, Python 3.9+, OpenSSL, Make, Bash, curl and Docker with Compose v2. Select JDK 21 with `JAVA_HOME` and `PATH`. On macOS with JDK 21 installed, use `export JAVA_HOME=$(/usr/libexec/java_home -v 21)`. The Gradle wrapper downloads Gradle 9.3.1 on first use. The [build](../backend/build.gradle.kts) pins Kotlin and Spring Boot.

Run these commands at the repository root with Docker running.

```sh
make setup
make run
```

`setup` installs the locked web packages, pulls PostgreSQL 16 and builds [the local compiler image](../runner/Dockerfile). `run` starts PostgreSQL on loopback port 55433, builds React and the executable JAR, then starts the service. Flyway applies the [application migrations](../backend/src/main/resources/db/migration) to the database in the `roundstride-kotlin` Compose project.

Open [127.0.0.1 on port 8080](http://127.0.0.1:8080/) and choose **Open practice**. For live React edits run `npm --prefix web run dev` while Spring listens on 8080. Use the packaged app for OAuth callbacks. Stop the server with Ctrl+C. `docker compose stop db` preserves the local volume.

The default session is temporary and local to the browser. Local execution accepts only trusted exercises. Each run starts a disposable container without network or host mounts and with a read-only root. The runner uses one CPU, 768 MiB of memory, a 22-second compilation limit and four seconds for execution. Its Debian Kotlin compiler differs from the backend toolchain. Use `readLine()` or a buffered reader in exercises.

## Verification

```sh
make test
make integration
```

`test` builds the frontend, runs its tests, checks public fixtures, checks Kotlin formatting, runs backend tests and packages `backend/build/libs/roundstride.jar`. Run `cd backend && ./gradlew formatKotlin` to apply formatting. Use `make build` to just package the app.

`integration` includes `test`, exercises all four local compilers, then starts a disposable PostgreSQL container and separate loopback application processes on ports 18089–18095. It needs the images from `make setup`. It tests admission races, saved revisions, idempotency, ownership, grading recovery, CSRF, SMTP verification, simulated Google OIDC, account linking, simulated Realtime and Responses calls, reconnect and spending reservations. It supplies synthetic credentials and a temporary signing key. No real account, private cases or paid call is required. The separate Judge0 matrix runs only when explicitly enabled in [staging](../infra/README.md).

## Configuration

Spring reads **exported environment variables**. [.env.example](../.env.example) lists the supported settings. A file named `.env` alone will not configure the JAR. Keep real credentials outside Git and the frontend.

| Mode | Use | Dependencies |
| --- | --- | --- |
| `local` | Browser session for trusted practice | PostgreSQL and local Docker |
| `accounts` | Exercise the allowlist and server-issued sessions on loopback | Add an SMTP test inbox, default port 1025. Google is optional. |
| `hosted` | Private HTTPS beta | See [staging setup](../infra/README.md). All integrations and private grading material are required. |

For a manual accounts test, start a local SMTP capture tool on 1025, then run `PREP_MODE=accounts make run`. After startup add an invented address from a second shell.

```sh
docker compose exec -T db psql -U prep -d roundstride -c "INSERT INTO beta_allowlist VALUES ('tester@example.invalid') ON CONFLICT DO NOTHING"
```

Choose **Sign in**, then **Create account**. Use the captured email to verify the address and set a password. Check login, logout and reset. A restart generates new local signing material unless a persistent `SIGNING_KEY` and `CLIENT_SECRET` are configured.

## Paid provider checks

`LIVE_VOICE=true` plus `OPENAI_API_KEY` enables real audio and evaluation in development. Use a dedicated project and synthetic data. Grant microphone access only during a deliberate test. Hosted mode uses the official service endpoint. Model names and rates are configurable. Check model access and current pricing before turning on paid calls. The [release checklist](roadmap.md) separates local verification from live trials.
