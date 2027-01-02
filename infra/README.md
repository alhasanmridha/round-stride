# AWS private beta runbook

[Release gates](../docs/roadmap.md) · [CloudFormation](beta.yml) · [Settings](../.env.example) · [Aggregate checks](status.sql)

The template provisions infrastructure. The application and judge need reviewed machine images, operator configuration and a deployment. Start in Mumbai (`ap-south-1`) with synthetic staging users. Use a separate database, identity configuration, allowlist, signing materials and provider secrets for beta. Keep invitations closed until the [release gates](../docs/roadmap.md) pass.

## Before spending money

- Confirm an authorized AWS identity and account, one operator IPv4 address, an EC2 SSH key pair, control of the domain and DNS, an alert mailbox and a private place for deployment secrets. Use a restricted operator identity. The instances have no application IAM role. Keep the operator key off both hosts.
- Check [regional prices](https://calculator.aws/) for 730 hours each of `t3.small` and `t3.medium`, 60 GiB total gp3 EBS, one public IPv4 address, 20 GiB single-AZ `db.t4g.micro` PostgreSQL, backups, managed database secret, SES, CPU credits, network, logs, snapshots, applicable taxes and DNS. Target $80–100/month. The template defines account-wide alerts above $80 actual and $100 forecast. Alerts do not stop resources. Avoid running parallel long-lived stacks.
- Review [OpenAI pricing](https://openai.com/api/pricing/) and [model changes](https://developers.openai.com/api/docs/deprecations) for a dedicated project. Set a separate $50 monthly operating target. Include paid staging trials. Confirm access to the configured Realtime, transcription and Responses models. Tune the per-million rates, transcription rate and reservations against actual usage before opening access.
- Prepare two patched x86_64 Linux AMIs with the root device mapped as `/dev/sda1`. The application image needs OpenJDK 21, Caddy, systemd, PostgreSQL client tools, a current RDS CA bundle and a dedicated `roundstride` service user without Docker privileges. The execution image needs a compatible kernel, Docker, Compose and reviewed Judge0 CE, database and open-source queue images loaded by digest. Do not bake credentials, grading cases, database snapshots or user data into either AMI. The judge subnet has no direct internet route.

## Create restricted staging

Lint the template first. Set the shell variables below to reviewed nonsecret values. This deployment incurs AWS charges and requires an authorized operator.

```sh
cfn-lint -t infra/beta.yml -r ap-south-1
aws sts get-caller-identity
aws cloudformation deploy --region ap-south-1 --stack-name roundstride \
  --template-file infra/beta.yml --no-execute-changeset \
  --parameter-overrides "OperatorCidr=$OPERATOR_CIDR" "OperatorKey=$OPERATOR_KEY" \
  "AppImage=$APP_AMI" "JudgeImage=$JUDGE_AMI" "AlertEmail=$ALERT_EMAIL" "EmailDomain=$MAIL_DOMAIN"
```

Inspect the change set, replacements, costs and permissions. Execute the reviewed change set only in the intended account. Check stack events and outputs. The application accepts HTTPS on 443 and SSH from the operator /32. Reach the judge through the application as an SSH jump host. Only the application security group can reach the judge API or the private RDS endpoint. Verify this in AWS. The RDS instance uses encrypted storage, a seven-day backup window and snapshot policies.

Point the application hostname at `ApplicationIPv4`. Publish the three DKIM records in the stack outputs. Verify SES sending status, regional SMTP credentials and staging recipients. Obtain [SES production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) before mailing unverified recipients. Keep credentials outside the stack parameters.

## Isolated runner

1. Install [judge.compose.yaml](judge.compose.yaml) on the judge host. Set `JUDGE_IMAGE`, `PG_IMAGE` and `CACHE_IMAGE` in an operator-only `.env` there. Use digest-pinned images already on the host. The queue image must support `redis-server`, `redis-cli` and `docker-entrypoint.sh`. Set strong unique `POSTGRES_PASSWORD` and `REDIS_PASSWORD` values.
2. Copy [judge0.conf.example](judge0.conf.example) to `judge0.conf`. Match the database and queue secrets. Set distinct random `AUTHN_TOKEN` and `AUTHZ_TOKEN`. Restrict both files. Check supported keys and compiler versions against the exact reviewed [Judge0 CE release](https://github.com/judge0/judge0). Its execution containers run privileged. Use only the separate judge host. Disable metadata access for submissions and verify network isolation, including host and VPC services.
3. On that host run `docker compose -f judge.compose.yaml config --quiet` and `docker compose -f judge.compose.yaml up -d`. Inspect health without dumping environment variables. Confirm API authentication, submission deletion, execution limits and no internet access from programs. The server's database and queue stay local to this host.
4. Match the private installation's `/languages` identifiers to `JUDGE0_CPP`, `JUDGE0_PYTHON`, `JUDGE0_KOTLIN` and `JUDGE0_JAVA`. Configure `JUDGE0_URL=http://<JudgeHost>:2358` on the application host. Use the two tokens above for `JUDGE0_TOKEN` and `JUDGE0_DELETE_TOKEN`. This path is private VPC HTTP. Use a private TLS proxy if encrypted application-to-judge transit is required. Never expose this endpoint publicly. Verify runner logs omit request and response bodies and check deletion failures and orphaned tasks before release.

## Application

1. From the application host, use the RDS operator secret through an approved secure channel to provision a dedicated login and fresh staging database. Grant ownership of its application schema for Flyway and deny access to other environments. Keep the master password out of the service. Set `JDBC_URL` to `jdbc:postgresql://<DatabaseHost>:5432/<database>?sslmode=verify-full&sslrootcert=/etc/roundstride/rds-ca.pem` and supply `DB_USER` and `DB_PASSWORD` separately.
2. Build the tested release with `make integration`. Copy `backend/build/libs/roundstride.jar` to a versioned path in `/opt/roundstride/`, verify its checksum and point `current.jar` at it. Store the exact private `cases.json` at a versioned path readable only by the application and operator. Do not deploy reference programs or the generator. Keep the matching version available until all jobs finish.
3. From [the environment example](../.env.example), create `/etc/roundstride/app.env` readable only by root. Use `PREP_MODE=hosted`, `PORT=8080`, `PUBLIC_ORIGIN=https://<hostname>`, `SECURE_COOKIES=true`, `PAUSE_FILE=/etc/roundstride/paused`, `MAX_INTERVIEWS=3` and the actual `GRADING_CASES` path. Create the pause file before starting. Supply the database, Judge0 and OpenAI settings above. Keep secrets out of command lines, public directories, shell history and application logs.
4. Use a persistent RSA PKCS#8 PEM for `SIGNING_KEY` and an independent random `CLIENT_SECRET` of at least 32 characters. Generate signing material on a protected system with `umask 077` and `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out signing.pem`. Restrict service read access and back up the key securely. Configure Google web OAuth with `https://<hostname>/login/oauth2/code/google` and provide both Google client settings. The local issuer and its `/login/oauth2/code/roundstride` callback must resolve through the same public HTTPS origin from both the browser and app host.
5. Supply `SMTP_HOST` for the SES region, `SMTP_PORT=587`, `SMTP_TLS=true`, SMTP credentials and a verified `MAIL_FROM`. Set `ROUNDSTRIDE_DOMAIN` in Caddy's environment to the bare hostname. Install [Caddyfile](Caddyfile) and [roundstride.service](roundstride.service), reload systemd and enable both services. Ensure the HTTPS certificate can be issued on 443. Only Caddy should accept browser traffic.
6. Check `curl -fsS http://127.0.0.1:8080/actuator/health` locally. Check the public issuer discovery document, cookie flags, HTTPS-only access and that `/actuator/` is blocked externally. Verify `/api/v1/config` reports local mode disabled and both voice and Google enabled. Test SMTP delivery and the judge independently.

## Allowlist and controls

Configure `psql` on the trusted operator host for the intended database using verified TLS and protected credentials. Confirm `current_database()` and `current_user` before running [allowlist](allowlist). Start with a controlled staging address only.

```sh
infra/allowlist add tester@example.invalid
infra/allowlist remove tester@example.invalid
psql -X -v ON_ERROR_STOP=1 -f infra/status.sql
```

Replace the example address with a controlled, verified recipient. Removal revokes access, invalidates sessions and deletes outstanding email links. Reports remain with the original account.

Keep the pause file in a directory readable by the service and writable only by operators. To pause new preparations, create `/etc/roundstride/paused`. To resume, rename it out of the configured path after checks pass. Active users can still resume and finish. Existing preparations may still start. `PAUSE_STARTS=true` overrides the file and needs a restart to change.

Inspect [status.sql](status.sql), service health, memory, disk, CPU credits, queue delays and Judge0 cleanup failures. Compare usage events with actual provider billing. The default planning holds are $1.50 or $2.25 plus $0.10 for evaluation. Failed voice setup records a provisional $0.02. These are adjustable estimates. Missing events and calls already in progress can exceed the target. Reduce admissions if measurements indicate risk.

## Private staging matrix

Use an authenticated SSH tunnel from a trusted workstation to the private staging judge. Bind the local tunnel to loopback only, for example `ssh -N -L 127.0.0.1:12358:<JudgeHost>:2358 <operator>@<app-host>`. Supply the judge tokens and four language IDs through protected environment variables. Keep private files outside the tracked tree. Set absolute paths for `GRADING_CASES` and `JUDGE_SOLUTIONS`, the directory holding `solve.py`, `solve.cpp`, `Main.java` and `Main.kt`. Use only the intended staging runner.

```sh
cd backend
RUN_JUDGE_MATRIX=true JUDGE0_URL=http://127.0.0.1:12358 \
  ./gradlew test --tests roundstride.JudgeMatrixTest
```

The matrix submits each reference program for every private case and checks one deliberately incorrect sample-only implementation per language and problem. With 75 cases it makes 340 submissions. Require all verdicts and confirm remote cleanup independently. Record the versions and timings in a private copy of [trials.csv](trials.csv). Complete the real provider, regional latency and concurrent interview checks in [the release checklist](../docs/roadmap.md).

## Rollback

Pause starts. Wait for active interviews, discussions and unexpired preparations to drain. Check the report backlog and retain the matching case files. Record the current JAR checksum, migration level and case version. Snapshot the database before changes. Restore the last compatible Kotlin JAR and case set, restart the service and verify sign-in, drafts, ownership, grading recovery and cost accounting. Avoid downgrading a live schema or repointing earlier installations at this database.

For an initial release with no compatible build, leave admission closed and recover in staging. Rehearse restoring the encrypted backup into a separate private database. Check account ownership and report counts using synthetic data. Rotate staging credentials, configure the separate fresh beta database and repeat the smoke checks before opening access.
