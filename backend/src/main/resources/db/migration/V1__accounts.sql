CREATE TABLE beta_allowlist(email text PRIMARY KEY CHECK (email = lower(email)));
CREATE TABLE accounts (
    id uuid PRIMARY KEY,
    email text UNIQUE NOT NULL,
    password_hash text,
    google_sub text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE email_tokens (
    digest text PRIMARY KEY,
    email text NOT NULL REFERENCES beta_allowlist(email) ON DELETE CASCADE,
    purpose text NOT NULL CHECK (purpose IN ('register','reset','link')),
    expires_at timestamptz NOT NULL
);
CREATE TABLE auth_limits (
    bucket text PRIMARY KEY,
    attempts int NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE TABLE spring_session (
    primary_id char(36) PRIMARY KEY, session_id char(36) NOT NULL UNIQUE,
    creation_time bigint NOT NULL, last_access_time bigint NOT NULL,
    max_inactive_interval int NOT NULL, expiry_time bigint NOT NULL, principal_name varchar(100)
);
CREATE INDEX spring_session_expiry ON spring_session(expiry_time);
CREATE INDEX spring_session_principal ON spring_session(principal_name);
CREATE TABLE spring_session_attributes (
    session_primary_id char(36) NOT NULL REFERENCES spring_session(primary_id) ON DELETE CASCADE,
    attribute_name varchar(200) NOT NULL, attribute_bytes bytea NOT NULL,
    PRIMARY KEY(session_primary_id,attribute_name)
);
