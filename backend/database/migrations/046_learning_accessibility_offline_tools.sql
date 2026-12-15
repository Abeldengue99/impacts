BEGIN;

ALTER TABLE impacta.user_preferences
    ADD COLUMN IF NOT EXISTS learning_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS accessibility_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

GRANT SELECT (learning_preferences, accessibility_preferences)
    ON impacta.user_preferences TO impacta_app;
GRANT INSERT (learning_preferences, accessibility_preferences)
    ON impacta.user_preferences TO impacta_app;
GRANT UPDATE (learning_preferences, accessibility_preferences)
    ON impacta.user_preferences TO impacta_app;

ALTER TABLE impacta.posts ADD COLUMN IF NOT EXISTS client_action_id UUID;
ALTER TABLE impacta.comments ADD COLUMN IF NOT EXISTS client_action_id UUID;
ALTER TABLE impacta.messages ADD COLUMN IF NOT EXISTS client_action_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS posts_author_client_action_uq
    ON impacta.posts (author_id, client_action_id) WHERE client_action_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS comments_author_client_action_uq
    ON impacta.comments (author_id, client_action_id) WHERE client_action_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS messages_sender_client_action_uq
    ON impacta.messages (sender_id, client_action_id) WHERE client_action_id IS NOT NULL;

GRANT SELECT (client_action_id) ON impacta.posts, impacta.comments, impacta.messages TO impacta_app;
GRANT INSERT (client_action_id) ON impacta.posts, impacta.comments, impacta.messages TO impacta_app;

CREATE TABLE IF NOT EXISTS impacta.user_learning_progress (
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    content_type VARCHAR(16) NOT NULL CHECK (content_type IN ('reel', 'material')),
    content_id UUID NOT NULL,
    position_seconds NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
    duration_seconds NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
    notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 3000),
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, content_type, content_id)
);

CREATE INDEX IF NOT EXISTS user_learning_progress_updated_idx
    ON impacta.user_learning_progress (user_id, updated_at DESC);

ALTER TABLE impacta.user_learning_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE impacta.user_learning_progress FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_learning_progress_owner ON impacta.user_learning_progress;
CREATE POLICY user_learning_progress_owner ON impacta.user_learning_progress
    FOR ALL TO impacta_app
    USING (user_id = impacta.current_request_user_id())
    WITH CHECK (user_id = impacta.current_request_user_id());

REVOKE ALL ON TABLE impacta.user_learning_progress FROM PUBLIC, impacta_auth, impacta_media;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE impacta.user_learning_progress TO impacta_app;

COMMENT ON TABLE impacta.user_learning_progress IS
    'Guarda o ponto de leitura, notas e versão de progresso de cada utilizador por conteúdo.';

COMMIT;
