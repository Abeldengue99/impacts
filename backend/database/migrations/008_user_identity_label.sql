ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS identity_label VARCHAR(80);

COMMENT ON COLUMN impacta.users.identity_label IS
    'Short self-selected role or identity displayed on the public profile.';

GRANT SELECT (identity_label) ON impacta.users TO impacta_app;
GRANT UPDATE (identity_label) ON impacta.users TO impacta_app;
