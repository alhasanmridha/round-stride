CREATE SCHEMA IF NOT EXISTS prep;

CREATE TABLE prep.interviews (
    id uuid PRIMARY KEY,
    owner uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    minutes smallint NOT NULL CHECK (minutes IN (30, 45)),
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
    lease_until timestamptz,
    report jsonb,
    UNIQUE (owner, charge_week),
    CHECK ((state = 'preparing') = (problem IS NULL)),
    CHECK ((state = 'complete') = (report IS NOT NULL))
);
CREATE UNIQUE INDEX one_open ON prep.interviews(owner) WHERE state IN ('preparing','active','discussion');
CREATE INDEX history ON prep.interviews(owner, started_at DESC);
CREATE INDEX grading ON prep.interviews(lease_until) WHERE state = 'scoring';

CREATE TABLE prep.runs (
    id uuid PRIMARY KEY,
    interview_id uuid NOT NULL REFERENCES prep.interviews,
    revision integer NOT NULL,
    kind text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'pending',
    result jsonb
);
CREATE INDEX run_history ON prep.runs(interview_id,created_at DESC);
