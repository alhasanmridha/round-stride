CREATE TABLE interviews (
    id uuid PRIMARY KEY,
    owner uuid NOT NULL REFERENCES accounts(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    minutes integer NOT NULL CHECK (minutes IN (30,45)),
    language text NOT NULL CHECK (language IN ('cpp','python','java','kotlin')),
    state text NOT NULL DEFAULT 'preparing' CHECK (state IN ('preparing','active','discussion','scoring','complete')),
    problem text,
    started_at timestamptz,
    deadline timestamptz,
    ended_at timestamptz,
    charge_week date,
    controller uuid,
    source text NOT NULL DEFAULT '',
    revision integer NOT NULL DEFAULT 0,
    edited_at timestamptz NOT NULL DEFAULT now(),
    warned boolean NOT NULL DEFAULT false,
    notes text NOT NULL DEFAULT '',
    checks jsonb NOT NULL DEFAULT '[]',
    case_version text NOT NULL,
    lease_until timestamptz,
    claim uuid,
    report jsonb,
    reserved numeric(12,6) NOT NULL DEFAULT 0 CHECK (reserved >= 0),
    attempts integer NOT NULL DEFAULT 0,
    last_connect timestamptz,
    UNIQUE(owner, charge_week),
    CHECK ((state = 'preparing') = (problem IS NULL)),
    CHECK ((state = 'complete') = (report IS NOT NULL))
);
CREATE UNIQUE INDEX one_open ON interviews(owner) WHERE state IN ('preparing','active','discussion');
CREATE INDEX history ON interviews(owner, started_at DESC);
CREATE INDEX grading ON interviews(lease_until,created_at) WHERE state='scoring';
CREATE TABLE runs (
    id uuid PRIMARY KEY,
    interview_id uuid NOT NULL REFERENCES interviews(id),
    revision integer NOT NULL,
    kind text NOT NULL,
    input_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'pending',
    result jsonb
);
CREATE INDEX run_history ON runs(interview_id,created_at DESC);
-- Usage must survive the deletion of a failed setup. Do not store candidate content here.
CREATE TABLE provider_usage (
    event_id text PRIMARY KEY,
    interview_id uuid NOT NULL,
    model text NOT NULL,
    units jsonb NOT NULL,
    cost numeric(12,6) NOT NULL CHECK(cost >= 0),
    charged_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_month ON provider_usage(charged_at);
