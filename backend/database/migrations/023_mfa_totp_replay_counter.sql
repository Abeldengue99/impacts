BEGIN;

CREATE TABLE impacta.user_two_factor_replay_counters (
    user_id             UUID PRIMARY KEY REFERENCES impacta.users(id) ON DELETE CASCADE,
    last_totp_counter   BIGINT NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE impacta.user_two_factor_replay_counters ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_two_factor_replay_owner ON impacta.user_two_factor_replay_counters
    FOR ALL TO impacta_app
    USING (user_id = impacta.current_request_user_id())
    WITH CHECK (user_id = impacta.current_request_user_id());
CREATE POLICY user_two_factor_replay_auth_service ON impacta.user_two_factor_replay_counters
    FOR ALL TO impacta_auth USING (TRUE) WITH CHECK (TRUE);

GRANT SELECT, INSERT, UPDATE, DELETE ON impacta.user_two_factor_replay_counters
    TO impacta_app, impacta_auth;

COMMIT;
