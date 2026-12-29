-- An absent mode identifies a pre-upgrade interview. Resolve it using the
-- installation's original voice setting when the candidate reconnects.
ALTER TABLE prep.interviews
    ADD COLUMN mode text CHECK (mode IN ('practice', 'voice', 'chatgpt')),
    ADD COLUMN plan_account uuid,
    ADD CONSTRAINT interview_account CHECK ((mode IS NOT DISTINCT FROM 'chatgpt') = (plan_account IS NOT NULL)),
    ADD COLUMN turns jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN turn_ids uuid[] NOT NULL DEFAULT '{}',
    ADD COLUMN turn_until timestamptz,
    ADD COLUMN last_reply timestamptz,
    ADD COLUMN checked_in boolean NOT NULL DEFAULT false,
    ADD COLUMN plan_limited boolean NOT NULL DEFAULT false,
    ADD COLUMN retry_until timestamptz;
-- The scoring worker only leases 'scoring' rows. A manual retry can reuse
-- lease_until while the row remains 'complete' and the report stays visible.
CREATE INDEX retryable_reports ON prep.interviews (retry_until) WHERE retry_until IS NOT NULL;
