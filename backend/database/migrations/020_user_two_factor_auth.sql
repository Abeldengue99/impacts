BEGIN;

CREATE TABLE impacta.user_two_factor_auth (
    user_id                     UUID PRIMARY KEY REFERENCES impacta.users(id) ON DELETE CASCADE,
    secret_ciphertext           BYTEA,
    secret_iv                   BYTEA,
    secret_auth_tag             BYTEA,
    pending_secret_ciphertext   BYTEA,
    pending_secret_iv           BYTEA,
    pending_secret_auth_tag     BYTEA,
    pending_expires_at          TIMESTAMPTZ,
    recovery_code_hashes        TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    enabled_at                  TIMESTAMPTZ,
    last_totp_counter           BIGINT,
    failed_attempts             SMALLINT NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 10),
    locked_until                TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_mfa_secret_cipher_parts CHECK (
        (secret_ciphertext IS NULL AND secret_iv IS NULL AND secret_auth_tag IS NULL)
        OR (secret_ciphertext IS NOT NULL AND secret_iv IS NOT NULL AND secret_auth_tag IS NOT NULL)
    ),
    CONSTRAINT ck_mfa_pending_cipher_parts CHECK (
        (pending_secret_ciphertext IS NULL AND pending_secret_iv IS NULL
         AND pending_secret_auth_tag IS NULL AND pending_expires_at IS NULL)
        OR (pending_secret_ciphertext IS NOT NULL AND pending_secret_iv IS NOT NULL
            AND pending_secret_auth_tag IS NOT NULL AND pending_expires_at IS NOT NULL)
    ),
    CONSTRAINT ck_mfa_enabled_has_secret CHECK (enabled_at IS NULL OR secret_ciphertext IS NOT NULL)
);

CREATE TABLE impacta.user_two_factor_challenges (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    challenge_hash  BYTEA NOT NULL UNIQUE,
    remember        BOOLEAN NOT NULL DEFAULT FALSE,
    request_ip      TEXT,
    user_agent      TEXT,
    expires_at      TIMESTAMPTZ NOT NULL,
    consumed_at     TIMESTAMPTZ,
    attempts        SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX user_two_factor_challenge_expiry_idx
    ON impacta.user_two_factor_challenges(expires_at);

ALTER TABLE impacta.user_two_factor_auth ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_two_factor_owner_read ON impacta.user_two_factor_auth
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id());
CREATE POLICY user_two_factor_owner_insert ON impacta.user_two_factor_auth
    FOR INSERT TO impacta_app
    WITH CHECK (user_id = impacta.current_request_user_id());
CREATE POLICY user_two_factor_owner_update ON impacta.user_two_factor_auth
    FOR UPDATE TO impacta_app
    USING (user_id = impacta.current_request_user_id())
    WITH CHECK (user_id = impacta.current_request_user_id());
CREATE POLICY user_two_factor_auth_service ON impacta.user_two_factor_auth
    FOR ALL TO impacta_auth USING (TRUE) WITH CHECK (TRUE);

ALTER TABLE impacta.user_two_factor_challenges ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_two_factor_challenges_auth_service ON impacta.user_two_factor_challenges
    FOR ALL TO impacta_auth USING (TRUE) WITH CHECK (TRUE);

GRANT SELECT ON impacta.user_two_factor_auth TO impacta_app;
GRANT INSERT (user_id, pending_secret_ciphertext, pending_secret_iv,
              pending_secret_auth_tag, pending_expires_at)
    ON impacta.user_two_factor_auth TO impacta_app;
GRANT UPDATE (pending_secret_ciphertext, pending_secret_iv, pending_secret_auth_tag,
              pending_expires_at, secret_ciphertext, secret_iv, secret_auth_tag,
              recovery_code_hashes, enabled_at, failed_attempts, locked_until, updated_at)
    ON impacta.user_two_factor_auth TO impacta_app;

GRANT SELECT, INSERT, UPDATE ON impacta.user_two_factor_auth TO impacta_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON impacta.user_two_factor_challenges TO impacta_auth;

COMMIT;
