#!/usr/bin/env bash
# All traffic stays on loopback. The test database is fresh and has no persistent volume.
set -euo pipefail
cd "$(dirname "$0")/.."
export ROUNDSTRIDE_TEST_CONTAINER="roundstride-kotlin-check-$$"
db="$ROUNDSTRIDE_TEST_CONTAINER"
logs=$(mktemp -d)
jar=backend/build/libs/roundstride.jar
pid=''
stop_app() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=''
  fi
}
trap 'stop_app; docker stop "$db" >/dev/null 2>&1 || true' EXIT
docker run --rm --pull=never -d --name "$db" -e POSTGRES_USER=prep -e POSTGRES_PASSWORD=prep \
  -e POSTGRES_DB=roundstride -p 127.0.0.1::5432 postgres:16-alpine >/dev/null
port=$(docker port "$db" 5432/tcp | head -1 | cut -d: -f2)
for i in {1..60}; do
  if docker exec "$db" pg_isready -h localhost -U prep -d roundstride >/dev/null; then break; fi
  sleep 1
done
for name in accounts voice budget; do docker exec "$db" createdb -U prep "$name"; done
psql_test() { docker exec "$db" psql -XAt -v ON_ERROR_STOP=1 -U prep -d "$1" -c "$2"; }
start_app() {
  local name=$1 mode=$2
  export PORT=$3
  shift 3
  stop_app
  env -i PATH="$PATH" HOME="$HOME" JAVA_HOME="${JAVA_HOME:-}" PREP_MODE="$mode" PORT="$PORT" \
    JDBC_URL="jdbc:postgresql://127.0.0.1:$port/$name" "$@" java -jar "$jar" >"$logs/$name.log" 2>&1 &
  pid=$!
  for i in {1..60}; do
    if ! kill -0 "$pid" 2>/dev/null; then tail -40 "$logs/$name.log"; exit 1; fi
    if curl --silent --fail "http://127.0.0.1:$PORT/actuator/health" | grep -q UP; then return; fi
    sleep 1
  done
  echo "Startup timed out. Check $logs/$name.log." >&2; tail -30 "$logs/$name.log"; exit 1
}
start_app roundstride local 18089
python3 tests/journey.py
python3 tests/capacity.py
stop_app
# Simulate a crash after a checkpoint with an expired worker claim.
psql_test roundstride "update interviews set state='scoring', report=null, checks='[\"passed\"]', claim=gen_random_uuid(),
  lease_until=now()-interval '1 minute' where id=(select id from interviews where state='complete' limit 1)"
start_app roundstride local 18089
for i in {1..45}; do
  if [[ $(psql_test roundstride "select count(*) from interviews where state='complete' and checks->>0='passed' and claim is null") == 1 ]]; then break; fi
  sleep 1
done
[[ $(psql_test roundstride "select count(*) from interviews where report is not null and checks->>0='passed' and claim is null") == 1 ]]
echo "Passed restart with a partially graded submission."
start_app accounts accounts 18090 SMTP_PORT=18091 GOOGLE_CLIENT_ID=mock GOOGLE_CLIENT_SECRET=mock MOCK_GOOGLE_PORT=18095
psql_test accounts "insert into beta_allowlist values ('tester@example.invalid')"
SMTP_PORT=18091 python3 tests/accounts.py
[[ $(psql_test accounts "select count(*) from accounts where google_sub is not null and password_hash is not null") == 1 ]]
fake=(LIVE_VOICE=true OPENAI_API_KEY=local-simulation OPENAI_BASE=http://127.0.0.1:18093/v1)
start_app voice local 18092 "${fake[@]}"
python3 tests/voice.py
[[ $(psql_test voice "select count(*) from provider_usage where model like 'gpt-realtime%'") == 2 ]]
start_app budget local 18094 "${fake[@]}" OPENAI_MONTHLY_USD=1.60 PAUSE_FILE="$logs/paused"
PAUSE_FILE="$logs/paused" python3 tests/budget.py
echo "Verified all local journeys. Logs are in $logs."
