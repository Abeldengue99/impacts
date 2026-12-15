-- Impacta: instalador para pgAdmin, gerado das migrations versionadas.
-- Executar numa base nova, ligado como impacta_migrator. Antes, criar os papéis
-- com provision-roles-pgadmin.sql e preparar esta base com secure-database.sql.
-- Para uma base existente, usar npm run migrate; não voltar a executar este ficheiro.
BEGIN;
DO $pgadmin_preflight$
DECLARE
    has_applied_migrations BOOLEAN := FALSE;
BEGIN
    IF current_user <> 'impacta_migrator' THEN
        RAISE EXCEPTION 'Ligado como "%". Ligue novamente o Query Tool como impacta_migrator antes de executar schema.sql.', current_user;
    END IF;
    IF to_regclass('impacta.users') IS NOT NULL THEN
        RAISE EXCEPTION 'Já existe impacta.users. Não execute o instalador numa base com esquema ou dados.';
    END IF;
    IF to_regnamespace('impacta') IS NOT NULL THEN
        RAISE EXCEPTION 'Já existe o schema impacta. Verifique se uma execução anterior deixou objectos parciais.';
    END IF;
    IF to_regclass('public.impacta_schema_migrations') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.impacta_schema_migrations)'
            INTO has_applied_migrations;
        IF has_applied_migrations THEN
            RAISE EXCEPTION 'Esta base já tem migrations. Continue com npm run migrate.';
        END IF;
    END IF;
END;
$pgadmin_preflight$;
CREATE TABLE IF NOT EXISTS public.impacta_schema_migrations (
    version VARCHAR(120) PRIMARY KEY,
    checksum CHAR(64) NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON TABLE public.impacta_schema_migrations FROM PUBLIC;

-- Migration: 001_initial.sql
-- IMPACTA: esquema inicial versionado.
-- Requer PostgreSQL 14 ou superior.

CREATE SCHEMA impacta AUTHORIZATION CURRENT_USER;
REVOKE ALL ON SCHEMA impacta FROM PUBLIC;

CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA impacta;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA impacta;

SET search_path = impacta, public;

CREATE FUNCTION touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- Instituições. Código ISO 3166-1 alfa-2 permite expansão fora de Angola.
CREATE TABLE institutions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    country_code    CHAR(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
    name            VARCHAR(255) NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 255),
    slug            CITEXT NOT NULL CHECK (length(btrim(slug::TEXT)) BETWEEN 2 AND 120),
    acronym         CITEXT NOT NULL CHECK (length(btrim(acronym::TEXT)) BETWEEN 1 AND 30),
    city            VARCHAR(120),
    region          VARCHAR(120),
    category        VARCHAR(30) NOT NULL DEFAULT 'university'
                    CHECK (category IN ('university','polytechnic','institute','high_school','other')),
    website_url     TEXT,
    logo_media_id   UUID,
    is_verified     BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_institutions_country_slug UNIQUE (country_code, slug),
    CONSTRAINT uq_institutions_country_acronym UNIQUE (country_code, acronym)
);

CREATE TRIGGER institutions_touch_updated_at
BEFORE UPDATE ON institutions
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE INDEX institutions_active_country_idx ON institutions(country_code, name) WHERE is_active;
CREATE INDEX institutions_name_trgm_idx ON institutions USING GIN (name gin_trgm_ops);

-- Contas. O perfil académico não dá privilégios administrativos.
CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    handle              CITEXT NOT NULL UNIQUE,
    display_name        VARCHAR(150) NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 150),
    account_type        VARCHAR(20) NOT NULL DEFAULT 'student'
                        CHECK (account_type IN ('student','professor','creator')),
    institution_id      UUID REFERENCES institutions(id) ON DELETE SET NULL,
    academic_major      VARCHAR(200),
    academic_year       VARCHAR(60),
    graduation_year     SMALLINT CHECK (graduation_year BETWEEN 1950 AND 2150),
    country_code        CHAR(2) CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
    city                VARCHAR(120),
    bio                 VARCHAR(500),
    website_url         TEXT,
    preferred_language  VARCHAR(10) NOT NULL DEFAULT 'pt-AO'
                        CHECK (preferred_language IN ('pt-AO','en','fr','zh','es')),
    profile_visibility  VARCHAR(10) NOT NULL DEFAULT 'public'
                        CHECK (profile_visibility IN ('public','private')),
    status              VARCHAR(24) NOT NULL DEFAULT 'pending_verification'
                        CHECK (status IN ('pending_verification','active','suspended','disabled','deleted')),
    suspended_until     TIMESTAMPTZ,
    deleted_at          TIMESTAMPTZ,
    last_seen_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_users_handle_format CHECK (handle ~ '^[a-z0-9._]{3,30}$'),
    CONSTRAINT ck_users_deleted_timestamp CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

CREATE TRIGGER users_touch_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE INDEX users_institution_idx ON users(institution_id);
CREATE INDEX users_active_created_idx ON users(created_at DESC, id DESC)
    WHERE status = 'active' AND deleted_at IS NULL;
CREATE INDEX users_display_name_trgm_idx ON users USING GIN (display_name gin_trgm_ops);

-- Credenciais são isoladas do perfil e não são legíveis pelo papel normal da API.
CREATE TABLE user_credentials (
    user_id                 UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email                   CITEXT NOT NULL UNIQUE,
    password_hash           TEXT NOT NULL CHECK (
                                length(password_hash) BETWEEN 20 AND 512
                                AND password_hash LIKE '$argon2id$%'
                            ),
    email_verified_at       TIMESTAMPTZ,
    password_changed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER user_credentials_touch_updated_at
BEFORE UPDATE ON user_credentials
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE INDEX user_credentials_verified_idx ON user_credentials(user_id)
    WHERE email_verified_at IS NOT NULL;

CREATE FUNCTION enforce_verified_email_activation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NEW.status = 'active' AND OLD.status <> 'active'
       AND NOT EXISTS (
           SELECT 1 FROM impacta.user_credentials c
           WHERE c.user_id = NEW.id
             AND c.email_verified_at IS NOT NULL
       ) THEN
        RAISE EXCEPTION 'An active account requires a verified email' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION enforce_verified_email_activation() FROM PUBLIC;
CREATE TRIGGER users_require_verified_email
BEFORE UPDATE OF status ON users
FOR EACH ROW EXECUTE FUNCTION enforce_verified_email_activation();

-- Apenas os papéis privilegiados são atribuídos nesta tabela.
-- A ausência de registo significa utilizador comum.
CREATE TABLE privileged_role_assignments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    role            VARCHAR(20) NOT NULL CHECK (role IN ('moderator','admin')),
    granted_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    granted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    revoked_at      TIMESTAMPTZ,
    reason          VARCHAR(500),
    CONSTRAINT ck_role_revocation CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE UNIQUE INDEX privileged_role_one_active_idx
    ON privileged_role_assignments(user_id, role) WHERE revoked_at IS NULL;
CREATE INDEX privileged_role_granted_by_idx ON privileged_role_assignments(granted_by);

-- Tokens de utilização única; guardar apenas o SHA-256, nunca o token original.
CREATE TABLE auth_tokens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose         VARCHAR(30) NOT NULL
                    CHECK (purpose IN ('email_verification','password_reset','login_challenge')),
    token_hash      BYTEA NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    expires_at      TIMESTAMPTZ NOT NULL,
    used_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    request_ip      INET,
    CONSTRAINT ck_auth_token_expiry CHECK (expires_at > created_at)
);

CREATE INDEX auth_tokens_user_purpose_idx ON auth_tokens(user_id, purpose, expires_at);
CREATE INDEX auth_tokens_expiry_idx ON auth_tokens(expires_at);

-- Sessões por dispositivo. O token de renovação é guardado como hash.
CREATE TABLE user_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash  BYTEA NOT NULL UNIQUE CHECK (octet_length(refresh_token_hash) = 32),
    rotated_from_id     UUID REFERENCES user_sessions(id) ON DELETE SET NULL,
    ip_address          INET,
    user_agent          VARCHAR(1000),
    device_name         VARCHAR(120),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at        TIMESTAMPTZ,
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ,
    CONSTRAINT ck_session_expiry CHECK (expires_at > created_at)
);

CREATE INDEX user_sessions_user_active_idx ON user_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX user_sessions_expiry_idx ON user_sessions(expires_at);

-- Os ficheiros ficam em armazenamento privado. A base de dados guarda a chave, nunca um endereço público.
CREATE TABLE media_assets (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    uploaded_by         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    storage_provider    VARCHAR(20) NOT NULL DEFAULT 'local'
                        CHECK (storage_provider IN ('local','s3','r2')),
    storage_key         TEXT NOT NULL UNIQUE CHECK (length(storage_key) BETWEEN 1 AND 1024),
    original_filename   VARCHAR(255),
    mime_type           VARCHAR(120) NOT NULL,
    size_bytes          BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 1073741824),
    sha256              BYTEA CHECK (sha256 IS NULL OR octet_length(sha256) = 32),
    status              VARCHAR(16) NOT NULL DEFAULT 'quarantined'
                        CHECK (status IN ('quarantined','ready','rejected','deleted')),
    requested_scope     VARCHAR(12) NOT NULL DEFAULT 'private'
                        CHECK (requested_scope IN ('private','public','conversation','post','community')),
    access_scope        VARCHAR(12) NOT NULL DEFAULT 'private'
                        CHECK (access_scope IN ('private','public','conversation','post','community')),
    scanned_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ,
    CONSTRAINT ck_media_deleted_timestamp CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

CREATE INDEX media_assets_owner_idx ON media_assets(uploaded_by, created_at DESC);
CREATE INDEX media_assets_scan_idx ON media_assets(status, created_at) WHERE status = 'quarantined';
CREATE INDEX media_assets_public_idx ON media_assets(id) WHERE status = 'ready' AND access_scope = 'public';

ALTER TABLE users
    ADD COLUMN avatar_media_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
    ADD COLUMN cover_media_id UUID REFERENCES media_assets(id) ON DELETE SET NULL;

ALTER TABLE institutions
    ADD CONSTRAINT fk_institutions_logo_media
    FOREIGN KEY (logo_media_id) REFERENCES media_assets(id) ON DELETE SET NULL;

-- Preferências privadas separadas dos dados públicos do perfil.
CREATE TABLE user_preferences (
    user_id                 UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email_notifications     BOOLEAN NOT NULL DEFAULT TRUE,
    push_notifications      BOOLEAN NOT NULL DEFAULT TRUE,
    show_social_links       BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER user_preferences_touch_updated_at
BEFORE UPDATE ON user_preferences
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE user_social_links (
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform    VARCHAR(20) NOT NULL CHECK (platform IN ('linkedin','github','instagram','website')),
    url         TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 2048),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, platform)
);

CREATE TRIGGER user_social_links_touch_updated_at
BEFORE UPDATE ON user_social_links
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE user_blocks (
    blocker_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id),
    CONSTRAINT ck_users_cannot_block_self CHECK (blocker_id <> blocked_id)
);

CREATE INDEX user_blocks_blocked_idx ON user_blocks(blocked_id);

-- Verificação académica é privada e separada do perfil público.
CREATE TABLE institution_verification_requests (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    institution_id      UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
    account_type        VARCHAR(20) NOT NULL CHECK (account_type IN ('student','professor')),
    evidence_media_id   UUID REFERENCES media_assets(id) ON DELETE RESTRICT,
    status              VARCHAR(16) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','approved','rejected','withdrawn')),
    submitted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by         UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at         TIMESTAMPTZ,
    review_note         VARCHAR(1000),
    CONSTRAINT ck_verification_review CHECK (
        (status IN ('approved','rejected') AND reviewed_at IS NOT NULL)
        OR (status IN ('pending','withdrawn') AND reviewed_at IS NULL)
    )
);

CREATE UNIQUE INDEX verification_one_pending_per_user_idx
    ON institution_verification_requests(user_id) WHERE status = 'pending';
CREATE INDEX verification_queue_idx
    ON institution_verification_requests(submitted_at, id) WHERE status = 'pending';
CREATE INDEX verification_institution_idx ON institution_verification_requests(institution_id);

-- Comunidades académicas.
CREATE TABLE communities (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(180) NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 180),
    slug            CITEXT NOT NULL UNIQUE CHECK (length(btrim(slug::TEXT)) BETWEEN 2 AND 120),
    description     VARCHAR(2000),
    institution_id  UUID REFERENCES institutions(id) ON DELETE SET NULL,
    created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    category        VARCHAR(30) NOT NULL DEFAULT 'academic'
                    CHECK (category IN ('academic','faculty','subject','study_group','social','other')),
    visibility      VARCHAR(10) NOT NULL DEFAULT 'public'
                    CHECK (visibility IN ('public','private')),
    status          VARCHAR(16) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('pending','active','suspended','deleted')),
    is_official     BOOLEAN NOT NULL DEFAULT FALSE,
    icon_emoji      VARCHAR(16),
    banner_media_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ,
    CONSTRAINT ck_community_deleted_timestamp CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

CREATE TRIGGER communities_touch_updated_at
BEFORE UPDATE ON communities
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE INDEX communities_active_category_idx ON communities(category, created_at DESC)
    WHERE status = 'active';
CREATE INDEX communities_institution_idx ON communities(institution_id) WHERE status = 'active';
CREATE INDEX communities_name_trgm_idx ON communities USING GIN (name gin_trgm_ops);

CREATE TABLE community_memberships (
    community_id    UUID NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    role            VARCHAR(16) NOT NULL DEFAULT 'member'
                    CHECK (role IN ('owner','moderator','member')),
    status          VARCHAR(12) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('pending','active','left','banned')),
    invited_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    joined_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    left_at         TIMESTAMPTZ,
    notifications   BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (community_id, user_id),
    CONSTRAINT ck_membership_left_timestamp CHECK (
        (status = 'left' AND left_at IS NOT NULL) OR (status <> 'left' AND left_at IS NULL)
    )
);

CREATE INDEX community_memberships_user_idx ON community_memberships(user_id, status);
CREATE INDEX community_memberships_active_idx ON community_memberships(community_id, joined_at)
    WHERE status = 'active';

-- Publicações. Métricas são calculadas a partir das tabelas de relações;
-- não se guardam contadores redundantes sujeitos a divergência.
CREATE TABLE posts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id       UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    community_id    UUID REFERENCES communities(id) ON DELETE SET NULL,
    post_type       VARCHAR(20) NOT NULL DEFAULT 'standard'
                    CHECK (post_type IN ('standard','question','reel','resource','audio_note','poll')),
    content         TEXT,
    subject_area    VARCHAR(100),
    language        VARCHAR(10) NOT NULL DEFAULT 'pt-AO'
                    CHECK (language IN ('pt-AO','en','fr','zh','es')),
    visibility      VARCHAR(12) NOT NULL DEFAULT 'public'
                    CHECK (visibility IN ('public','community','followers','private')),
    status          VARCHAR(12) NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','published','hidden','deleted')),
    is_pinned       BOOLEAN NOT NULL DEFAULT FALSE,
    search_vector   TSVECTOR,
    published_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at      TIMESTAMPTZ,
    CONSTRAINT ck_post_content_nonempty CHECK (content IS NULL OR length(btrim(content)) BETWEEN 1 AND 10000),
    CONSTRAINT ck_community_visibility CHECK (visibility <> 'community' OR community_id IS NOT NULL),
    CONSTRAINT ck_published_post_timestamp CHECK (status <> 'published' OR published_at IS NOT NULL),
    CONSTRAINT ck_post_deleted_timestamp CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

CREATE TRIGGER posts_touch_updated_at
BEFORE UPDATE ON posts
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE FUNCTION maintain_post_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.published_at := NULL;
        NEW.deleted_at := NULL;
    ELSE
        IF NEW.status = 'published' AND OLD.status <> 'published' THEN
            NEW.published_at := CURRENT_TIMESTAMP;
        END IF;
        IF NEW.status = 'deleted' AND OLD.status <> 'deleted' THEN
            NEW.deleted_at := CURRENT_TIMESTAMP;
        ELSIF NEW.status <> 'deleted' THEN
            NEW.deleted_at := NULL;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER posts_lifecycle_timestamps
BEFORE INSERT OR UPDATE OF status ON posts
FOR EACH ROW EXECUTE FUNCTION maintain_post_timestamps();

CREATE FUNCTION update_post_search_vector()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.search_vector := to_tsvector(
        'simple'::regconfig,
        concat_ws(' ', COALESCE(NEW.content, ''), COALESCE(NEW.subject_area, ''))
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER posts_search_vector
BEFORE INSERT OR UPDATE OF content, subject_area ON posts
FOR EACH ROW EXECUTE FUNCTION update_post_search_vector();

CREATE INDEX posts_public_feed_idx ON posts(published_at DESC, id DESC)
    WHERE status = 'published' AND visibility = 'public' AND deleted_at IS NULL;
CREATE INDEX posts_author_feed_idx ON posts(author_id, published_at DESC, id DESC)
    WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX posts_community_feed_idx ON posts(community_id, published_at DESC, id DESC)
    WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX posts_subject_feed_idx ON posts(subject_area, published_at DESC, id DESC)
    WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX posts_search_vector_idx ON posts USING GIN (search_vector);
CREATE INDEX posts_content_trgm_idx ON posts USING GIN (content gin_trgm_ops);

CREATE TABLE post_media (
    post_id         UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    media_asset_id  UUID NOT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
    sort_order      SMALLINT NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100),
    alt_text        VARCHAR(500),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, media_asset_id),
    CONSTRAINT uq_post_media_order UNIQUE (post_id, sort_order)
);

CREATE INDEX post_media_asset_idx ON post_media(media_asset_id);

CREATE TABLE hashtags (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tag         CITEXT NOT NULL UNIQUE CHECK (
                    length(tag::TEXT) BETWEEN 1 AND 64
                    AND tag::TEXT !~ '[[:space:]#]'
                ),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX hashtags_tag_trgm_idx ON hashtags USING GIN ((tag::TEXT) gin_trgm_ops);

CREATE TABLE post_hashtags (
    post_id     UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    hashtag_id  UUID NOT NULL REFERENCES hashtags(id) ON DELETE RESTRICT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, hashtag_id)
);

CREATE INDEX post_hashtags_hashtag_idx ON post_hashtags(hashtag_id, post_id);

CREATE TABLE post_likes (
    post_id     UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
);

CREATE INDEX post_likes_user_idx ON post_likes(user_id, created_at DESC);

CREATE TABLE comments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id             UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_id           UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    parent_comment_id   UUID,
    content             VARCHAR(3000) NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 3000),
    status              VARCHAR(12) NOT NULL DEFAULT 'published'
                        CHECK (status IN ('published','hidden','deleted')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ,
    CONSTRAINT uq_comments_post_id_id UNIQUE (post_id, id),
    CONSTRAINT fk_comments_parent_same_post
        FOREIGN KEY (post_id, parent_comment_id)
        REFERENCES comments(post_id, id) ON DELETE CASCADE,
    CONSTRAINT ck_comment_deleted_timestamp CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

CREATE TRIGGER comments_touch_updated_at
BEFORE UPDATE ON comments
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE FUNCTION maintain_comment_deleted_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'deleted' THEN
            NEW.deleted_at := CURRENT_TIMESTAMP;
        END IF;
    ELSIF NEW.status = 'deleted' AND OLD.status <> 'deleted' THEN
        NEW.deleted_at := CURRENT_TIMESTAMP;
    ELSIF NEW.status <> 'deleted' THEN
        NEW.deleted_at := NULL;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER comments_lifecycle_timestamp
BEFORE INSERT OR UPDATE OF status ON comments
FOR EACH ROW EXECUTE FUNCTION maintain_comment_deleted_at();

CREATE INDEX comments_post_order_idx ON comments(post_id, created_at, id)
    WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX comments_author_idx ON comments(author_id, created_at DESC);
CREATE INDEX comments_parent_idx ON comments(parent_comment_id) WHERE parent_comment_id IS NOT NULL;

CREATE TABLE comment_likes (
    comment_id  UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (comment_id, user_id)
);

CREATE INDEX comment_likes_user_idx ON comment_likes(user_id, created_at DESC);

CREATE TABLE bookmarks (
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id     UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    folder_name VARCHAR(100) NOT NULL DEFAULT 'Geral'
                CHECK (length(btrim(folder_name)) BETWEEN 1 AND 100),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, post_id)
);

CREATE INDEX bookmarks_folder_idx ON bookmarks(user_id, folder_name, created_at DESC);

CREATE TABLE follows (
    follower_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followed_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (follower_id, followed_id),
    CONSTRAINT ck_follows_no_self CHECK (follower_id <> followed_id)
);

CREATE INDEX follows_followed_idx ON follows(followed_id, created_at DESC);

-- Conversas e mensagens. A leitura é mantida por participante, não por mensagem,
-- para que grupos tenham estados de leitura coerentes.
CREATE TABLE conversations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind        VARCHAR(10) NOT NULL DEFAULT 'direct' CHECK (kind IN ('direct','group')),
    title       VARCHAR(150),
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at  TIMESTAMPTZ
);

CREATE TRIGGER conversations_touch_updated_at
BEFORE UPDATE ON conversations
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE FUNCTION maintain_conversation_deleted_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at AND NEW.deleted_at IS NOT NULL THEN
        NEW.deleted_at := CURRENT_TIMESTAMP;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER conversations_lifecycle_timestamp
BEFORE UPDATE OF deleted_at ON conversations
FOR EACH ROW EXECUTE FUNCTION maintain_conversation_deleted_at();

CREATE TABLE conversation_participants (
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    role            VARCHAR(10) NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
    joined_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    left_at         TIMESTAMPTZ,
    last_read_at    TIMESTAMPTZ,
    PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX conversation_participants_user_idx
    ON conversation_participants(user_id, conversation_id) WHERE left_at IS NULL;

CREATE TABLE messages (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id     UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id           UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    body                VARCHAR(10000),
    attachment_asset_id UUID REFERENCES media_assets(id) ON DELETE RESTRICT,
    reply_to_message_id UUID,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    edited_at           TIMESTAMPTZ,
    deleted_at          TIMESTAMPTZ,
    CONSTRAINT uq_messages_conversation_id_id UNIQUE (conversation_id, id),
    CONSTRAINT fk_message_reply_same_conversation
        FOREIGN KEY (conversation_id, reply_to_message_id)
        REFERENCES messages(conversation_id, id),
    CONSTRAINT ck_message_content CHECK (
        (body IS NOT NULL AND length(btrim(body)) BETWEEN 1 AND 10000)
        OR attachment_asset_id IS NOT NULL
    )
);

CREATE INDEX messages_conversation_order_idx ON messages(conversation_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX messages_sender_idx ON messages(sender_id, created_at DESC);

CREATE FUNCTION maintain_message_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.body IS DISTINCT FROM OLD.body THEN
        NEW.edited_at := CURRENT_TIMESTAMP;
    END IF;
    IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at AND NEW.deleted_at IS NOT NULL THEN
        NEW.deleted_at := CURRENT_TIMESTAMP;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER messages_lifecycle_timestamps
BEFORE UPDATE OF body, deleted_at ON messages
FOR EACH ROW EXECUTE FUNCTION maintain_message_timestamps();

-- As notificações guardam dados, não código HTML para apresentação directa.
CREATE TABLE notifications (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_id        UUID REFERENCES users(id) ON DELETE SET NULL,
    type            VARCHAR(30) NOT NULL CHECK (
                        type IN ('like','comment','follow','mention','community_invite',
                                 'post_shared','new_message','system','achievement','report_update')
                    ),
    entity_type     VARCHAR(20) CHECK (entity_type IN ('post','comment','user','community','message')),
    entity_id       UUID,
    payload         JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(payload) = 'object'),
    read_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX notifications_user_feed_idx ON notifications(user_id, created_at DESC, id DESC);
CREATE INDEX notifications_user_unread_idx ON notifications(user_id, created_at DESC)
    WHERE read_at IS NULL;

-- As denúncias usam chaves estrangeiras tipadas em vez de um identificador genérico sem integridade.
CREATE TABLE reports (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    post_id             UUID REFERENCES posts(id) ON DELETE RESTRICT,
    comment_id          UUID REFERENCES comments(id) ON DELETE RESTRICT,
    reported_user_id    UUID REFERENCES users(id) ON DELETE RESTRICT,
    community_id        UUID REFERENCES communities(id) ON DELETE RESTRICT,
    reason              VARCHAR(30) NOT NULL CHECK (
                            reason IN ('spam','harassment','misinformation','inappropriate',
                                       'copyright','hate_speech','impersonation','other')
                        ),
    description         VARCHAR(2000),
    status              VARCHAR(16) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','in_review','resolved','dismissed')),
    assigned_to         UUID REFERENCES users(id) ON DELETE SET NULL,
    resolution_note     VARCHAR(2000),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at         TIMESTAMPTZ,
    CONSTRAINT ck_report_exactly_one_target CHECK (
        num_nonnulls(post_id, comment_id, reported_user_id, community_id) = 1
    ),
    CONSTRAINT ck_report_not_self CHECK (reported_user_id IS NULL OR reporter_id IS NULL OR reported_user_id <> reporter_id),
    CONSTRAINT ck_report_reviewed_timestamp CHECK (
        (status IN ('resolved','dismissed') AND reviewed_at IS NOT NULL)
        OR (status IN ('pending','in_review') AND reviewed_at IS NULL)
    )
);

CREATE INDEX reports_queue_idx ON reports(status, created_at, id)
    WHERE status IN ('pending','in_review');
CREATE INDEX reports_reporter_idx ON reports(reporter_id, created_at DESC);
CREATE INDEX reports_assignee_idx ON reports(assigned_to, status) WHERE assigned_to IS NOT NULL;
CREATE UNIQUE INDEX reports_pending_post_once_idx
    ON reports(reporter_id, post_id) WHERE post_id IS NOT NULL AND status IN ('pending','in_review');
CREATE UNIQUE INDEX reports_pending_comment_once_idx
    ON reports(reporter_id, comment_id) WHERE comment_id IS NOT NULL AND status IN ('pending','in_review');
CREATE UNIQUE INDEX reports_pending_user_once_idx
    ON reports(reporter_id, reported_user_id) WHERE reported_user_id IS NOT NULL AND status IN ('pending','in_review');
CREATE UNIQUE INDEX reports_pending_community_once_idx
    ON reports(reporter_id, community_id) WHERE community_id IS NOT NULL AND status IN ('pending','in_review');

-- Registo de auditoria da moderação e administração. A aplicação só pode acrescentar registos.
CREATE TABLE administrative_audit_log (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    action          VARCHAR(60) NOT NULL CHECK (length(btrim(action)) BETWEEN 1 AND 60),
    target_type     VARCHAR(24) NOT NULL CHECK (
                        target_type IN ('user','post','comment','community','report','institution','role')
                    ),
    target_id       UUID,
    reason          VARCHAR(1000),
    before_state    JSONB CHECK (before_state IS NULL OR jsonb_typeof(before_state) = 'object'),
    after_state     JSONB CHECK (after_state IS NULL OR jsonb_typeof(after_state) = 'object'),
    request_id      VARCHAR(100),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX admin_audit_actor_idx ON administrative_audit_log(actor_user_id, created_at DESC);
CREATE INDEX admin_audit_target_idx ON administrative_audit_log(target_type, target_id, created_at DESC);

-- Sondagens associadas a publicações do tipo sondagem.
CREATE TABLE polls (
    post_id             UUID PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
    question            VARCHAR(500) NOT NULL CHECK (length(btrim(question)) BETWEEN 1 AND 500),
    allow_multiple      BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE poll_options (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    poll_id     UUID NOT NULL REFERENCES polls(post_id) ON DELETE CASCADE,
    label       VARCHAR(200) NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 200),
    sort_order  SMALLINT NOT NULL CHECK (sort_order BETWEEN 0 AND 20),
    UNIQUE (poll_id, id),
    UNIQUE (poll_id, sort_order)
);

CREATE TABLE poll_votes (
    poll_id     UUID NOT NULL REFERENCES polls(post_id) ON DELETE CASCADE,
    option_id   UUID NOT NULL,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (poll_id, user_id, option_id),
    FOREIGN KEY (poll_id, option_id) REFERENCES poll_options(poll_id, id) ON DELETE CASCADE
);

CREATE INDEX poll_votes_option_idx ON poll_votes(poll_id, option_id);
CREATE INDEX poll_votes_user_idx ON poll_votes(user_id, created_at DESC);

CREATE FUNCTION validate_poll_vote()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    multiple_allowed BOOLEAN;
    poll_expiry TIMESTAMPTZ;
    post_status VARCHAR(12);
BEGIN
    PERFORM pg_advisory_xact_lock(
        hashtextextended(NEW.poll_id::TEXT || ':' || NEW.user_id::TEXT, 0)
    );

    SELECT p.allow_multiple, p.expires_at, po.status
    INTO multiple_allowed, poll_expiry, post_status
    FROM impacta.polls p
    JOIN impacta.posts po ON po.id = p.post_id
    WHERE p.post_id = NEW.poll_id;

    IF NOT FOUND OR post_status <> 'published' THEN
        RAISE EXCEPTION 'Poll does not accept votes' USING ERRCODE = '23514';
    END IF;
    IF poll_expiry IS NOT NULL AND poll_expiry <= CURRENT_TIMESTAMP THEN
        RAISE EXCEPTION 'Poll has expired' USING ERRCODE = '23514';
    END IF;
    IF NOT multiple_allowed AND EXISTS (
        SELECT 1
        FROM impacta.poll_votes v
        WHERE v.poll_id = NEW.poll_id
          AND v.user_id = NEW.user_id
          AND v.option_id <> NEW.option_id
    ) THEN
        RAISE EXCEPTION 'Only one option is allowed for this poll' USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION validate_poll_vote() FROM PUBLIC;
CREATE TRIGGER poll_votes_validate
BEFORE INSERT ON poll_votes
FOR EACH ROW EXECUTE FUNCTION validate_poll_vote();

CREATE FUNCTION validate_published_poll()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    option_count BIGINT;
BEGIN
    IF NEW.status = 'published' AND NEW.post_type = 'poll' THEN
        IF NOT EXISTS (SELECT 1 FROM impacta.polls p WHERE p.post_id = NEW.id) THEN
            RAISE EXCEPTION 'A poll post requires a poll definition' USING ERRCODE = '23514';
        END IF;
        SELECT COUNT(*) INTO option_count
        FROM impacta.poll_options o
        WHERE o.poll_id = NEW.id;
        IF option_count < 2 THEN
            RAISE EXCEPTION 'A poll requires at least two options' USING ERRCODE = '23514';
        END IF;
    ELSIF NEW.post_type <> 'poll'
          AND EXISTS (SELECT 1 FROM impacta.polls p WHERE p.post_id = NEW.id) THEN
        RAISE EXCEPTION 'A post with a poll definition must keep poll type' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER posts_validate_poll
BEFORE UPDATE OF status, post_type ON impacta.posts
FOR EACH ROW EXECUTE FUNCTION validate_published_poll();

-- Contexto do utilizador autenticado, definido apenas dentro de uma transacção.
-- O papel usado pela API não é proprietário das tabelas e fica sujeito às políticas RLS.
CREATE FUNCTION current_request_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $$
    SELECT NULLIF(current_setting('impacta.user_id', TRUE), '')::UUID
$$;

CREATE FUNCTION has_privileged_role(required_role VARCHAR)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM impacta.privileged_role_assignments r
        JOIN impacta.users u ON u.id = r.user_id
        WHERE r.user_id = impacta.current_request_user_id()
          AND r.role = required_role
          AND r.revoked_at IS NULL
          AND u.status = 'active'
    )
$$;

CREATE FUNCTION is_active_conversation_participant(target_conversation_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM impacta.conversation_participants cp
        JOIN impacta.users u ON u.id = cp.user_id
        JOIN impacta.conversations c ON c.id = cp.conversation_id AND c.deleted_at IS NULL
        WHERE cp.conversation_id = target_conversation_id
          AND cp.user_id = impacta.current_request_user_id()
          AND cp.left_at IS NULL
          AND u.status = 'active'
    )
$$;

CREATE FUNCTION is_conversation_manager(target_conversation_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1 FROM impacta.users u
        WHERE u.id = impacta.current_request_user_id()
          AND u.status = 'active'
    ) AND (EXISTS (
        SELECT 1
        FROM impacta.conversations c
        WHERE c.id = target_conversation_id
          AND c.created_by = impacta.current_request_user_id()
          AND c.deleted_at IS NULL
    ) OR EXISTS (
        SELECT 1
        FROM impacta.conversation_participants cp
        JOIN impacta.users u ON u.id = cp.user_id
        JOIN impacta.conversations c ON c.id = cp.conversation_id AND c.deleted_at IS NULL
        WHERE cp.conversation_id = target_conversation_id
          AND cp.user_id = impacta.current_request_user_id()
          AND cp.role = 'admin'
          AND cp.left_at IS NULL
          AND u.status = 'active'
    ))
$$;

CREATE FUNCTION enforce_conversation_participant_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NEW.left_at IS DISTINCT FROM OLD.left_at
       AND NOT impacta.is_conversation_manager(OLD.conversation_id) THEN
        IF OLD.user_id = impacta.current_request_user_id()
           AND OLD.left_at IS NULL
           AND NEW.left_at IS NOT NULL THEN
            NEW.left_at := CURRENT_TIMESTAMP;
        ELSE
            RAISE EXCEPTION 'Only a conversation manager can change participant status' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION is_active_community_member(target_community_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM impacta.community_memberships cm
        JOIN impacta.users u ON u.id = cm.user_id
        WHERE cm.community_id = target_community_id
          AND cm.user_id = impacta.current_request_user_id()
          AND cm.status = 'active'
          AND u.status = 'active'
    )
$$;

CREATE FUNCTION is_community_manager(target_community_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1 FROM impacta.users u
        WHERE u.id = impacta.current_request_user_id()
          AND u.status = 'active'
    ) AND (EXISTS (
        SELECT 1
        FROM impacta.communities c
        WHERE c.id = target_community_id
          AND c.created_by = impacta.current_request_user_id()
    ) OR EXISTS (
        SELECT 1
        FROM impacta.community_memberships cm
        WHERE cm.community_id = target_community_id
          AND cm.user_id = impacta.current_request_user_id()
          AND cm.role IN ('owner','moderator')
          AND cm.status = 'active'
    ) OR impacta.has_privileged_role('admin'))
$$;

CREATE FUNCTION can_view_post(target_post_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM impacta.posts p
        WHERE p.id = target_post_id
          AND (
              p.author_id = impacta.current_request_user_id()
              OR (
                  p.status = 'published'
                  AND p.deleted_at IS NULL
                  AND (
                      p.visibility = 'public'
                      OR (
                          p.visibility = 'followers'
                          AND EXISTS (
                              SELECT 1 FROM impacta.follows f
                              WHERE f.follower_id = impacta.current_request_user_id()
                                AND f.followed_id = p.author_id
                          )
                      )
                      OR (
                          p.visibility = 'community'
                          AND impacta.is_active_community_member(p.community_id)
                      )
                  )
              )
              OR impacta.has_privileged_role('moderator')
              OR impacta.has_privileged_role('admin')
          )
    )
$$;

CREATE FUNCTION can_follow_user(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1 FROM impacta.users u
        WHERE u.id = target_user_id
          AND u.status = 'active'
          AND u.profile_visibility = 'public'
    )
$$;

CREATE FUNCTION can_view_community(target_community_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1 FROM impacta.communities c
        WHERE c.id = target_community_id
          AND c.status = 'active'
          AND (
              c.visibility = 'public'
              OR impacta.is_active_community_member(c.id)
              OR impacta.is_community_manager(c.id)
              OR impacta.has_privileged_role('moderator')
          )
    )
$$;

CREATE FUNCTION get_media_storage_key(target_asset_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key
    FROM impacta.media_assets m
    WHERE m.id = target_asset_id
      AND m.status = 'ready'
      AND (
          m.uploaded_by = impacta.current_request_user_id()
          OR m.access_scope = 'public'
          OR (
              m.access_scope = 'conversation'
              AND EXISTS (
                  SELECT 1 FROM impacta.messages msg
                  WHERE msg.attachment_asset_id = m.id
                    AND impacta.is_active_conversation_participant(msg.conversation_id)
              )
          )
          OR (
              m.access_scope = 'post'
              AND EXISTS (
                  SELECT 1 FROM impacta.post_media pm
                  JOIN impacta.posts p ON p.id = pm.post_id
                  WHERE pm.media_asset_id = m.id
                    AND impacta.can_view_post(p.id)
              )
          )
          OR (
              m.access_scope = 'community'
              AND EXISTS (
                  SELECT 1 FROM impacta.communities c
                  WHERE c.banner_media_id = m.id
                    AND impacta.can_view_community(c.id)
              )
          )
          OR (
              m.access_scope = 'private'
              AND (impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
              AND EXISTS (
                  SELECT 1 FROM impacta.institution_verification_requests vr
                  WHERE vr.evidence_media_id = m.id
              )
          )
      )
$$;

CREATE FUNCTION get_poll_results(target_poll_id UUID)
RETURNS TABLE(option_id UUID, label VARCHAR(200), vote_count BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT o.id, o.label, COUNT(v.user_id)
    FROM impacta.poll_options o
    JOIN impacta.polls pl ON pl.post_id = o.poll_id
    JOIN impacta.posts p ON p.id = pl.post_id
    LEFT JOIN impacta.poll_votes v
      ON v.poll_id = o.poll_id AND v.option_id = o.id
    WHERE o.poll_id = target_poll_id
      AND impacta.can_view_post(p.id)
    GROUP BY o.id, o.label, o.sort_order
    ORDER BY o.sort_order, o.id
$$;

CREATE FUNCTION enforce_community_membership_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    manager_allowed BOOLEAN;
BEGIN
    manager_allowed := impacta.is_community_manager(OLD.community_id);

    IF NEW.role IS DISTINCT FROM OLD.role AND NOT manager_allowed THEN
        RAISE EXCEPTION 'Membership roles require a manager action' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT manager_allowed
       AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'pending' AND NEW.status = 'active' AND NEW.left_at IS NULL
       ) AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'active' AND NEW.status = 'left'
       ) AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'left' AND NEW.status = 'active'
           AND NEW.role = 'member' AND NEW.left_at IS NULL
           AND EXISTS (
               SELECT 1 FROM impacta.communities c
               WHERE c.id = OLD.community_id
                 AND c.status = 'active' AND c.visibility = 'public'
           )
       ) THEN
        RAISE EXCEPTION 'Invalid membership status transition' USING ERRCODE = '42501';
    END IF;
    IF NEW.left_at IS DISTINCT FROM OLD.left_at AND NOT manager_allowed THEN
        IF OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'active' AND NEW.status = 'left'
           AND NEW.left_at IS NOT NULL THEN
            NEW.left_at := CURRENT_TIMESTAMP;
        ELSIF OLD.user_id = impacta.current_request_user_id()
              AND OLD.status = 'left' AND NEW.status = 'active'
              AND NEW.left_at IS NULL AND NEW.role = 'member' THEN
            NULL;
        ELSE
            RAISE EXCEPTION 'Only a community manager can change membership leave time' USING ERRCODE = '42501';
        END IF;
    ELSIF OLD.status = 'active' AND NEW.status = 'left' AND NOT manager_allowed THEN
        NEW.left_at := CURRENT_TIMESTAMP;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION current_request_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION has_privileged_role(VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION is_active_conversation_participant(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION is_conversation_manager(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION enforce_conversation_participant_transition() FROM PUBLIC;
REVOKE ALL ON FUNCTION is_active_community_member(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION is_community_manager(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION can_view_post(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION can_follow_user(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION can_view_community(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_media_storage_key(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_poll_results(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION enforce_community_membership_transition() FROM PUBLIC;

CREATE TRIGGER community_membership_transition_guard
BEFORE UPDATE OF role, status, left_at ON community_memberships
FOR EACH ROW EXECUTE FUNCTION enforce_community_membership_transition();
CREATE TRIGGER conversation_participant_transition_guard
BEFORE UPDATE OF left_at ON conversation_participants
FOR EACH ROW EXECUTE FUNCTION enforce_conversation_participant_transition();

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY users_read_self_public_or_admin ON users
    FOR SELECT TO impacta_app
    USING (
        id = current_request_user_id()
        OR (status = 'active' AND profile_visibility = 'public')
        OR has_privileged_role('admin')
    );
CREATE POLICY users_edit_self ON users
    FOR UPDATE TO impacta_app
    USING (id = current_request_user_id())
    WITH CHECK (
        id = current_request_user_id()
        AND (avatar_media_id IS NULL OR EXISTS (
            SELECT 1 FROM media_assets m
            WHERE m.id = avatar_media_id
              AND m.uploaded_by = current_request_user_id()
              AND m.status = 'ready'
              AND m.access_scope = 'public'
        ))
        AND (cover_media_id IS NULL OR EXISTS (
            SELECT 1 FROM media_assets m
            WHERE m.id = cover_media_id
              AND m.uploaded_by = current_request_user_id()
              AND m.status = 'ready'
              AND m.access_scope = 'public'
        ))
    );
CREATE POLICY users_auth_read_status ON users
    FOR SELECT TO impacta_auth
    USING (TRUE);
CREATE POLICY users_auth_create_pending ON users
    FOR INSERT TO impacta_auth
    WITH CHECK (status = 'pending_verification');
CREATE POLICY users_auth_update_status ON users
    FOR UPDATE TO impacta_auth
    USING (TRUE)
    WITH CHECK (TRUE);

ALTER TABLE institutions ENABLE ROW LEVEL SECURITY;
CREATE POLICY institutions_active_lookup ON institutions
    FOR SELECT TO impacta_app
    USING (is_active OR has_privileged_role('admin'));

ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY media_ready_or_authorized_read ON media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready'
            AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM messages m
                WHERE m.attachment_asset_id = media_assets.id
                  AND is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready'
            AND access_scope = 'post'
            AND EXISTS (
                SELECT 1 FROM post_media pm
                JOIN posts p ON p.id = pm.post_id
                WHERE pm.media_asset_id = media_assets.id
                  AND can_view_post(p.id)
            )
        )
        OR (
            status = 'ready'
            AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM communities c
                WHERE c.banner_media_id = media_assets.id
                  AND can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (has_privileged_role('moderator') OR has_privileged_role('admin'))
            AND EXISTS (
                SELECT 1 FROM institution_verification_requests vr
                WHERE vr.evidence_media_id = media_assets.id
            )
        )
    );
CREATE POLICY media_owner_upload_quarantine ON media_assets
    FOR INSERT TO impacta_app
    WITH CHECK (
        uploaded_by = current_request_user_id()
        AND status = 'quarantined'
        AND access_scope = 'private'
    );
CREATE POLICY media_scanner_read_quarantine ON media_assets
    FOR SELECT TO impacta_media
    USING (status = 'quarantined');
CREATE POLICY media_scanner_finish_scan ON media_assets
    FOR UPDATE TO impacta_media
    USING (status = 'quarantined')
    WITH CHECK (
        scanned_at IS NOT NULL
        AND deleted_at IS NULL
        AND (
            (status = 'ready' AND access_scope = requested_scope)
            OR (status = 'rejected' AND access_scope = 'private')
        )
    );

ALTER TABLE communities ENABLE ROW LEVEL SECURITY;
CREATE POLICY communities_visible_to_member_or_public ON communities
    FOR SELECT TO impacta_app
    USING (
        (status = 'active' AND (visibility = 'public' OR is_active_community_member(id)))
        OR created_by = current_request_user_id()
        OR is_community_manager(id)
        OR has_privileged_role('moderator')
        OR has_privileged_role('admin')
    );
CREATE POLICY communities_create_by_owner ON communities
    FOR INSERT TO impacta_app
    WITH CHECK (
        created_by = current_request_user_id()
        AND status = 'active'
        AND is_official = FALSE
        AND (banner_media_id IS NULL OR EXISTS (
            SELECT 1 FROM media_assets m
            WHERE m.id = banner_media_id
              AND m.uploaded_by = current_request_user_id()
              AND m.status = 'ready'
              AND m.access_scope = 'community'
        ))
    );
CREATE POLICY communities_update_manager ON communities
    FOR UPDATE TO impacta_app
    USING (is_community_manager(id) OR has_privileged_role('moderator'))
    WITH CHECK (
        (is_community_manager(id) OR has_privileged_role('moderator'))
        AND (banner_media_id IS NULL OR EXISTS (
            SELECT 1 FROM media_assets m
            WHERE m.id = banner_media_id
              AND m.uploaded_by = current_request_user_id()
              AND m.status = 'ready'
              AND m.access_scope = 'community'
        ))
    );
CREATE POLICY communities_delete_manager ON communities
    FOR DELETE TO impacta_app
    USING (is_community_manager(id) OR has_privileged_role('moderator'));

ALTER TABLE community_memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_memberships_read_related ON community_memberships
    FOR SELECT TO impacta_app
    USING (
        user_id = current_request_user_id()
        OR is_active_community_member(community_id)
        OR is_community_manager(community_id)
    );
CREATE POLICY community_memberships_join_public ON community_memberships
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = current_request_user_id()
        AND role = 'member'
        AND status = 'active'
        AND invited_by IS NULL
        AND EXISTS (
            SELECT 1 FROM communities c
            WHERE c.id = community_id
              AND c.status = 'active'
              AND c.visibility = 'public'
        )
    );
CREATE POLICY community_memberships_add_owner ON community_memberships
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = current_request_user_id()
        AND role = 'owner'
        AND status = 'active'
        AND invited_by IS NULL
        AND EXISTS (
            SELECT 1 FROM communities c
            WHERE c.id = community_id
              AND c.created_by = current_request_user_id()
        )
    );
CREATE POLICY community_memberships_invite_manager ON community_memberships
    FOR INSERT TO impacta_app
    WITH CHECK (
        role IN ('member','moderator')
        AND status IN ('pending','active')
        AND invited_by = current_request_user_id()
        AND is_community_manager(community_id)
    );
CREATE POLICY community_memberships_change_notifications ON community_memberships
    FOR UPDATE TO impacta_app
    USING (user_id = current_request_user_id())
    WITH CHECK (user_id = current_request_user_id());
CREATE POLICY community_memberships_remove_self_or_manager ON community_memberships
    FOR DELETE TO impacta_app
    USING (is_community_manager(community_id));

ALTER TABLE posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY posts_read_by_visibility ON posts
    FOR SELECT TO impacta_app
    USING (
        author_id = current_request_user_id()
        OR (
            status = 'published'
            AND deleted_at IS NULL
            AND (
                visibility = 'public'
                OR (
                    visibility = 'followers'
                    AND EXISTS (
                        SELECT 1 FROM follows f
                        WHERE f.follower_id = current_request_user_id()
                          AND f.followed_id = author_id
                    )
                )
                OR (visibility = 'community' AND is_active_community_member(community_id))
            )
        )
        OR has_privileged_role('moderator')
        OR has_privileged_role('admin')
    );
CREATE POLICY posts_create_as_self ON posts
    FOR INSERT TO impacta_app
    WITH CHECK (
        author_id = current_request_user_id()
        AND status = 'draft'
        AND is_pinned = FALSE
        AND (community_id IS NULL OR is_active_community_member(community_id))
    );
CREATE POLICY posts_edit_self_or_moderator ON posts
    FOR UPDATE TO impacta_app
    USING (author_id = current_request_user_id() OR has_privileged_role('moderator') OR has_privileged_role('admin'))
    WITH CHECK (author_id = current_request_user_id() OR has_privileged_role('moderator') OR has_privileged_role('admin'));
CREATE POLICY posts_delete_self_or_moderator ON posts
    FOR DELETE TO impacta_app
    USING (author_id = current_request_user_id() OR has_privileged_role('moderator') OR has_privileged_role('admin'));

ALTER TABLE post_media ENABLE ROW LEVEL SECURITY;
CREATE POLICY post_media_read_visible_post ON post_media
    FOR SELECT TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id));
CREATE POLICY post_media_add_to_own_post ON post_media
    FOR INSERT TO impacta_app
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM posts p
            WHERE p.id = post_id
              AND p.author_id = current_request_user_id()
              AND EXISTS (
                  SELECT 1 FROM media_assets m
                  WHERE m.id = media_asset_id
                    AND m.uploaded_by = current_request_user_id()
                    AND m.status = 'ready'
                    AND (
                        m.access_scope = 'post'
                        OR (m.access_scope = 'public' AND p.visibility = 'public')
                    )
              )
        )
    );
CREATE POLICY post_media_remove_from_own_post ON post_media
    FOR DELETE TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.author_id = current_request_user_id()));

ALTER TABLE post_hashtags ENABLE ROW LEVEL SECURITY;
CREATE POLICY post_hashtags_read_visible_post ON post_hashtags
    FOR SELECT TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id));
CREATE POLICY post_hashtags_edit_own_post ON post_hashtags
    FOR ALL TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.author_id = current_request_user_id()))
    WITH CHECK (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.author_id = current_request_user_id()));

ALTER TABLE post_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY post_likes_read_visible_post ON post_likes
    FOR SELECT TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id));
CREATE POLICY post_likes_create_self ON post_likes
    FOR INSERT TO impacta_app
    WITH CHECK (user_id = current_request_user_id() AND EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id));
CREATE POLICY post_likes_remove_self ON post_likes
    FOR DELETE TO impacta_app
    USING (user_id = current_request_user_id());

ALTER TABLE follows ENABLE ROW LEVEL SECURITY;
CREATE POLICY follows_read_social_graph ON follows
    FOR SELECT TO impacta_app
    USING (
        follower_id = current_request_user_id()
        OR followed_id = current_request_user_id()
        OR (can_follow_user(follower_id) AND can_follow_user(followed_id))
    );
CREATE POLICY follows_create_as_self ON follows
    FOR INSERT TO impacta_app
    WITH CHECK (
        follower_id = current_request_user_id()
        AND can_follow_user(followed_id)
    );
CREATE POLICY follows_remove_as_follower ON follows
    FOR DELETE TO impacta_app
    USING (follower_id = current_request_user_id());

ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY comments_read_visible_post ON comments
    FOR SELECT TO impacta_app
    USING (
        (status = 'published' AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id))
        OR author_id = current_request_user_id()
        OR has_privileged_role('moderator')
        OR has_privileged_role('admin')
    );
CREATE POLICY comments_create_self ON comments
    FOR INSERT TO impacta_app
    WITH CHECK (
        author_id = current_request_user_id()
        AND EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.status = 'published')
    );
CREATE POLICY comments_edit_self_or_moderator ON comments
    FOR UPDATE TO impacta_app
    USING (author_id = current_request_user_id() OR has_privileged_role('moderator') OR has_privileged_role('admin'))
    WITH CHECK (author_id = current_request_user_id() OR has_privileged_role('moderator') OR has_privileged_role('admin'));
CREATE POLICY comments_delete_self_or_moderator ON comments
    FOR DELETE TO impacta_app
    USING (author_id = current_request_user_id() OR has_privileged_role('moderator') OR has_privileged_role('admin'));

ALTER TABLE comment_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY comment_likes_read_visible_comment ON comment_likes
    FOR SELECT TO impacta_app
    USING (EXISTS (SELECT 1 FROM comments c WHERE c.id = comment_id));
CREATE POLICY comment_likes_create_self ON comment_likes
    FOR INSERT TO impacta_app
    WITH CHECK (user_id = current_request_user_id() AND EXISTS (SELECT 1 FROM comments c WHERE c.id = comment_id));
CREATE POLICY comment_likes_remove_self ON comment_likes
    FOR DELETE TO impacta_app
    USING (user_id = current_request_user_id());

ALTER TABLE hashtags ENABLE ROW LEVEL SECURITY;
CREATE POLICY hashtags_read ON hashtags
    FOR SELECT TO impacta_app
    USING (TRUE);
CREATE POLICY hashtags_create ON hashtags
    FOR INSERT TO impacta_app
    WITH CHECK (EXISTS (
        SELECT 1 FROM users u
        WHERE u.id = current_request_user_id()
          AND u.status = 'active'
    ));

ALTER TABLE polls ENABLE ROW LEVEL SECURITY;
CREATE POLICY polls_read_visible_post ON polls
    FOR SELECT TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id));
CREATE POLICY polls_create_or_edit_draft ON polls
    FOR INSERT TO impacta_app
    WITH CHECK (
        EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.author_id = current_request_user_id() AND p.status = 'draft' AND p.post_type = 'poll')
    );
CREATE POLICY polls_update_draft ON polls
    FOR UPDATE TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.author_id = current_request_user_id() AND p.status = 'draft' AND p.post_type = 'poll'))
    WITH CHECK (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.author_id = current_request_user_id() AND p.status = 'draft' AND p.post_type = 'poll'));
CREATE POLICY polls_delete_draft ON polls
    FOR DELETE TO impacta_app
    USING (EXISTS (SELECT 1 FROM posts p WHERE p.id = post_id AND p.author_id = current_request_user_id() AND p.status = 'draft' AND p.post_type = 'poll'));

ALTER TABLE poll_options ENABLE ROW LEVEL SECURITY;
CREATE POLICY poll_options_read_visible_post ON poll_options
    FOR SELECT TO impacta_app
    USING (EXISTS (SELECT 1 FROM polls p WHERE p.post_id = poll_id));
CREATE POLICY poll_options_manage_draft ON poll_options
    FOR ALL TO impacta_app
    USING (EXISTS (
        SELECT 1 FROM posts p
        WHERE p.id = poll_id AND p.author_id = current_request_user_id() AND p.status = 'draft' AND p.post_type = 'poll'
    ))
    WITH CHECK (EXISTS (
        SELECT 1 FROM posts p
        WHERE p.id = poll_id AND p.author_id = current_request_user_id() AND p.status = 'draft' AND p.post_type = 'poll'
    ));

ALTER TABLE poll_votes ENABLE ROW LEVEL SECURITY;
CREATE POLICY poll_votes_read_visible_post ON poll_votes
    FOR SELECT TO impacta_app
    USING (
        user_id = current_request_user_id()
        OR has_privileged_role('moderator')
        OR has_privileged_role('admin')
    );
CREATE POLICY poll_votes_create_self ON poll_votes
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = current_request_user_id()
        AND EXISTS (SELECT 1 FROM posts p WHERE p.id = poll_id AND p.status = 'published')
    );
CREATE POLICY poll_votes_remove_self ON poll_votes
    FOR DELETE TO impacta_app
    USING (user_id = current_request_user_id());

-- Dados privados de cada utilizador.
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_preferences_owner ON user_preferences
    FOR ALL TO impacta_app
    USING (user_id = current_request_user_id())
    WITH CHECK (user_id = current_request_user_id());

ALTER TABLE user_social_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_social_links_owner ON user_social_links
    FOR ALL TO impacta_app
    USING (user_id = current_request_user_id())
    WITH CHECK (user_id = current_request_user_id());

ALTER TABLE user_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_blocks_owner ON user_blocks
    FOR ALL TO impacta_app
    USING (blocker_id = current_request_user_id())
    WITH CHECK (blocker_id = current_request_user_id());

ALTER TABLE bookmarks ENABLE ROW LEVEL SECURITY;
CREATE POLICY bookmarks_owner ON bookmarks
    FOR ALL TO impacta_app
    USING (user_id = current_request_user_id())
    WITH CHECK (user_id = current_request_user_id());

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY notifications_owner ON notifications
    FOR ALL TO impacta_app
    USING (user_id = current_request_user_id())
    WITH CHECK (user_id = current_request_user_id());

-- Conversas, participantes e mensagens só são visíveis aos membros da conversa.
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY conversations_read_members ON conversations
    FOR SELECT TO impacta_app
    USING (
        deleted_at IS NULL
        AND (
            created_by = current_request_user_id()
            OR is_active_conversation_participant(id)
        )
    );
CREATE POLICY conversations_create_owner ON conversations
    FOR INSERT TO impacta_app
    WITH CHECK (created_by = current_request_user_id());
CREATE POLICY conversations_manage_members ON conversations
    FOR UPDATE TO impacta_app
    USING (is_conversation_manager(id))
    WITH CHECK (is_conversation_manager(id));
CREATE POLICY conversations_delete_manager ON conversations
    FOR DELETE TO impacta_app
    USING (is_conversation_manager(id));

ALTER TABLE conversation_participants ENABLE ROW LEVEL SECURITY;
CREATE POLICY conversation_participants_read_members ON conversation_participants
    FOR SELECT TO impacta_app
    USING (
        EXISTS (
            SELECT 1 FROM conversations c
            WHERE c.id = conversation_id
              AND c.deleted_at IS NULL
              AND (user_id = current_request_user_id() OR is_active_conversation_participant(conversation_id))
        )
    );
CREATE POLICY conversation_participants_add_manager ON conversation_participants
    FOR INSERT TO impacta_app
    WITH CHECK (is_conversation_manager(conversation_id) AND left_at IS NULL);
CREATE POLICY conversation_participants_update_self_or_manager ON conversation_participants
    FOR UPDATE TO impacta_app
    USING (
        user_id = current_request_user_id()
        OR is_conversation_manager(conversation_id)
    )
    WITH CHECK (
        user_id = current_request_user_id()
        OR is_conversation_manager(conversation_id)
    );
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY messages_read_members ON messages
    FOR SELECT TO impacta_app
    USING (is_active_conversation_participant(conversation_id));
CREATE POLICY messages_send_as_self ON messages
    FOR INSERT TO impacta_app
    WITH CHECK (
        sender_id = current_request_user_id()
        AND is_active_conversation_participant(conversation_id)
        AND (attachment_asset_id IS NULL OR EXISTS (
            SELECT 1 FROM media_assets m
            WHERE m.id = attachment_asset_id
              AND m.uploaded_by = current_request_user_id()
              AND m.status = 'ready'
              AND m.access_scope = 'conversation'
        ))
    );
CREATE POLICY messages_edit_own ON messages
    FOR UPDATE TO impacta_app
    USING (
        sender_id = current_request_user_id()
        AND is_active_conversation_participant(conversation_id)
    )
    WITH CHECK (
        sender_id = current_request_user_id()
        AND is_active_conversation_participant(conversation_id)
    );
CREATE POLICY messages_delete_own ON messages
    FOR DELETE TO impacta_app
    USING (
        sender_id = current_request_user_id()
        AND is_active_conversation_participant(conversation_id)
    );

-- O acesso aos dados de moderação depende sempre de um papel consultado na BD.
ALTER TABLE privileged_role_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY privileged_roles_read_self_or_admin ON privileged_role_assignments
    FOR SELECT TO impacta_app
    USING (
        user_id = current_request_user_id()
        OR has_privileged_role('admin')
    );

ALTER TABLE institution_verification_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY verification_read_owner_or_moderator ON institution_verification_requests
    FOR SELECT TO impacta_app
    USING (
        user_id = current_request_user_id()
        OR has_privileged_role('moderator')
        OR has_privileged_role('admin')
    );
CREATE POLICY verification_submit_self ON institution_verification_requests
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = current_request_user_id()
        AND status = 'pending'
        AND reviewed_by IS NULL
        AND reviewed_at IS NULL
        AND (evidence_media_id IS NULL OR EXISTS (
            SELECT 1 FROM media_assets m
            WHERE m.id = evidence_media_id
              AND m.uploaded_by = current_request_user_id()
              AND m.status = 'ready'
              AND m.access_scope = 'private'
        ))
    );
CREATE POLICY verification_review_privileged ON institution_verification_requests
    FOR UPDATE TO impacta_app
    USING (has_privileged_role('moderator') OR has_privileged_role('admin'))
    WITH CHECK (has_privileged_role('moderator') OR has_privileged_role('admin'));

ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY reports_read_reporter_or_moderator ON reports
    FOR SELECT TO impacta_app
    USING (
        reporter_id = current_request_user_id()
        OR has_privileged_role('moderator')
        OR has_privileged_role('admin')
    );
CREATE POLICY reports_create_self ON reports
    FOR INSERT TO impacta_app
    WITH CHECK (
        reporter_id = current_request_user_id()
        AND status = 'pending'
        AND assigned_to IS NULL
        AND reviewed_at IS NULL
        AND resolution_note IS NULL
    );
CREATE POLICY reports_review_privileged ON reports
    FOR UPDATE TO impacta_app
    USING (has_privileged_role('moderator') OR has_privileged_role('admin'))
    WITH CHECK (has_privileged_role('moderator') OR has_privileged_role('admin'));

ALTER TABLE administrative_audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_read_privileged ON administrative_audit_log
    FOR SELECT TO impacta_app
    USING (has_privileged_role('moderator') OR has_privileged_role('admin'));
CREATE POLICY audit_append_self ON administrative_audit_log
    FOR INSERT TO impacta_app
    WITH CHECK (actor_user_id = current_request_user_id());

COMMENT ON SCHEMA impacta IS 'Dados da plataforma Impacta. O utilizador da aplicação não deve ser proprietário deste esquema.';
COMMENT ON TABLE users IS 'Contas e perfil público. Não guardar palavra-passe em texto simples nem matrícula pública.';
COMMENT ON TABLE auth_tokens IS 'Tokens de verificação e recuperação guardados como hash SHA-256 de utilização única.';
COMMENT ON TABLE user_sessions IS 'Sessões revogáveis por dispositivo; refresh tokens guardados como hash.';
COMMENT ON TABLE media_assets IS 'Metadados e chave privada de ficheiros; validar conteúdo antes de marcar como ready.';
COMMENT ON TABLE privileged_role_assignments IS 'Atribuições históricas de moderador e administrador, nunca escolhidas no registo.';
COMMENT ON TABLE administrative_audit_log IS 'Histórico append-only de acções administrativas e de moderação.';

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('001_initial.sql', '27ae8da876c1f0368719c2b1fbe70b1a50c4b2963a0e952668239b566fe222bf');

-- Migration: 002_admin_profile_and_location.sql
-- Perfil público verificado e localização para expansão internacional.
-- Aplicada depois de 001_initial.sql; não alterar migrações já executadas.

ALTER TABLE impacta.users
    ADD COLUMN province VARCHAR(120),
    ADD COLUMN municipality VARCHAR(120),
    ADD COLUMN is_verified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX users_verified_active_idx
    ON impacta.users(created_at DESC, id DESC)
    WHERE is_verified AND status = 'active' AND deleted_at IS NULL;

COMMENT ON COLUMN impacta.users.province IS 'Província ou região indicada no perfil, sem obrigar a divulgação pública.';
COMMENT ON COLUMN impacta.users.municipality IS 'Município indicado no perfil, sem obrigar a divulgação pública.';
COMMENT ON COLUMN impacta.users.is_verified IS 'Selo de conta confirmado pela Impacta; nunca pode ser alterado pelo utilizador comum.';

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('002_admin_profile_and_location.sql', '5955583a92ce0e7736d68ae14f19a02fbf208d5b194149cbdec6b0b297baada0');

-- Migration: 003_media_processing_metadata.sql
-- Permite ao processo de validação actualizar apenas os metadados da conversão sem perdas.
GRANT UPDATE (mime_type, size_bytes, sha256)
    ON impacta.media_assets TO impacta_media;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('003_media_processing_metadata.sql', '47c938876091026c159ea022251bf66333535a7aadecd2b7e42dee572132279d');

-- Migration: 004_publish_while_media_processes.sql
-- Publica o texto imediatamente e deixa o anexo em quarentena até a validação terminar.
DROP POLICY IF EXISTS post_media_add_to_own_post ON impacta.post_media;

CREATE POLICY post_media_add_to_own_post ON impacta.post_media
    FOR INSERT TO impacta_app
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM impacta.posts p
            WHERE p.id = post_id
              AND p.author_id = impacta.current_request_user_id()
              AND EXISTS (
                  SELECT 1 FROM impacta.media_assets m
                  WHERE m.id = media_asset_id
                    AND m.uploaded_by = impacta.current_request_user_id()
                    AND (
                        (m.status = 'quarantined' AND m.access_scope = 'private' AND m.requested_scope = 'post')
                        OR (m.status = 'ready' AND (m.access_scope = 'post' OR (m.access_scope = 'public' AND p.visibility = 'public')))
                    )
              )
        )
    );

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('004_publish_while_media_processes.sql', '7686cdbab55cc0101b98f2606563304baf587721f0c4c780e5c361b0f5d18783');

-- Migration: 005_comment_media.sql
-- Associa uma imagem opcional ao comentário. A tabela comment_media pode ter
-- sido criada no pgAdmin pelo utilizador postgres; esta migração não altera
-- o proprietário nem recria essa tabela administrada manualmente.
ALTER TABLE impacta.comments
    ADD COLUMN IF NOT EXISTS media_asset_id UUID
    REFERENCES impacta.media_assets(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS comments_media_asset_idx
    ON impacta.comments(media_asset_id) WHERE media_asset_id IS NOT NULL;

GRANT SELECT (media_asset_id), INSERT (media_asset_id), UPDATE (media_asset_id)
    ON impacta.comments TO impacta_app;

DROP POLICY IF EXISTS comments_create_self ON impacta.comments;
CREATE POLICY comments_create_self ON impacta.comments
    FOR INSERT TO impacta_app
    WITH CHECK (
        author_id = impacta.current_request_user_id()
        AND EXISTS (
            SELECT 1 FROM impacta.posts p
            WHERE p.id = comments.post_id AND p.status = 'published'
        )
        AND (
            media_asset_id IS NULL
            OR EXISTS (
                SELECT 1 FROM impacta.media_assets m
                WHERE m.id = media_asset_id
                  AND m.uploaded_by = impacta.current_request_user_id()
                  AND m.mime_type LIKE 'image/%'
                  AND (
                      (m.status = 'quarantined' AND m.access_scope = 'private' AND m.requested_scope = 'post')
                      OR (m.status = 'ready' AND m.access_scope IN ('post', 'public'))
                  )
            )
        )
    );

DROP POLICY IF EXISTS media_ready_or_authorized_read ON impacta.media_assets;
CREATE POLICY media_ready_or_authorized_read ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = impacta.current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready'
            AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM impacta.messages m
                WHERE m.attachment_asset_id = media_assets.id
                  AND impacta.is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready'
            AND access_scope = 'post'
            AND (
                EXISTS (
                    SELECT 1 FROM impacta.post_media pm
                    JOIN impacta.posts p ON p.id = pm.post_id
                    WHERE pm.media_asset_id = media_assets.id
                      AND impacta.can_view_post(p.id)
                )
                OR EXISTS (
                    SELECT 1 FROM impacta.comments c
                    JOIN impacta.posts p ON p.id = c.post_id
                    WHERE c.media_asset_id = media_assets.id
                      AND c.status = 'published'
                      AND c.deleted_at IS NULL
                      AND impacta.can_view_post(p.id)
                )
            )
        )
        OR (
            status = 'ready'
            AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM impacta.communities c
                WHERE c.banner_media_id = media_assets.id
                  AND impacta.can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
            AND EXISTS (
                SELECT 1 FROM impacta.institution_verification_requests vr
                WHERE vr.evidence_media_id = media_assets.id
            )
        )
    );

CREATE OR REPLACE FUNCTION impacta.get_media_storage_key(target_asset_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key
    FROM impacta.media_assets m
    WHERE m.id = target_asset_id
      AND m.status = 'ready'
      AND (
          m.uploaded_by = impacta.current_request_user_id()
          OR m.access_scope = 'public'
          OR (
              m.access_scope = 'conversation'
              AND EXISTS (
                  SELECT 1 FROM impacta.messages msg
                  WHERE msg.attachment_asset_id = m.id
                    AND impacta.is_active_conversation_participant(msg.conversation_id)
              )
          )
          OR (
              m.access_scope = 'post'
              AND (
                  EXISTS (
                      SELECT 1 FROM impacta.post_media pm
                      JOIN impacta.posts p ON p.id = pm.post_id
                      WHERE pm.media_asset_id = m.id
                        AND impacta.can_view_post(p.id)
                  )
                  OR EXISTS (
                      SELECT 1 FROM impacta.comments c
                      JOIN impacta.posts p ON p.id = c.post_id
                      WHERE c.media_asset_id = m.id
                        AND c.status = 'published'
                        AND c.deleted_at IS NULL
                        AND impacta.can_view_post(p.id)
                  )
              )
          )
          OR (
              m.access_scope = 'community'
              AND EXISTS (
                  SELECT 1 FROM impacta.communities c
                  WHERE c.banner_media_id = m.id
                    AND impacta.can_view_community(c.id)
              )
          )
          OR (
              m.access_scope = 'private'
              AND (impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
              AND EXISTS (
                  SELECT 1 FROM impacta.institution_verification_requests vr
                  WHERE vr.evidence_media_id = m.id
              )
          )
      )
$$;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('005_comment_media.sql', 'dbf585419657957156d44efa6b00ad95786e39738cbd5138a7e3ccef4155792a');

-- Migration: 006_post_shares_and_image_only_comments.sql
-- Regista partilhas concluídas sem alterar uma tabela criada pelo pgAdmin.
ALTER TABLE impacta.posts
    ADD COLUMN IF NOT EXISTS shared_post_id UUID REFERENCES impacta.posts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS posts_shared_post_idx
    ON impacta.posts(shared_post_id) WHERE shared_post_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS impacta.post_share_events (
    id              BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    post_id         UUID NOT NULL REFERENCES impacta.posts(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    target          VARCHAR(16) NOT NULL
                    CHECK (target IN ('profile','copy_link','whatsapp','facebook','linkedin','x','telegram')),
    shared_post_id  UUID REFERENCES impacta.posts(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_post_share_event_profile_post CHECK ((target = 'profile') = (shared_post_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS post_share_events_post_idx ON impacta.post_share_events(post_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS post_share_events_profile_once_idx
    ON impacta.post_share_events(post_id, user_id) WHERE target = 'profile';

ALTER TABLE impacta.comments ALTER COLUMN content DROP NOT NULL;
ALTER TABLE impacta.comments DROP CONSTRAINT IF EXISTS comments_content_check;
ALTER TABLE impacta.comments DROP CONSTRAINT IF EXISTS ck_comment_content_length;
ALTER TABLE impacta.comments ADD CONSTRAINT ck_comment_content_length
    CHECK (content IS NULL OR length(btrim(content)) BETWEEN 1 AND 3000);

ALTER TABLE impacta.post_share_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY post_share_events_read_visible_post ON impacta.post_share_events
    FOR SELECT TO impacta_app USING (impacta.can_view_post(post_id));
CREATE POLICY post_share_events_create_visible_post ON impacta.post_share_events
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND impacta.can_view_post(post_id)
        AND (
            (target <> 'profile' AND shared_post_id IS NULL)
            OR (target = 'profile' AND EXISTS (
                SELECT 1 FROM impacta.posts shared
                WHERE shared.id = shared_post_id
                  AND shared.author_id = impacta.current_request_user_id()
                  AND shared.shared_post_id = post_id
            ))
        )
    );

GRANT INSERT (shared_post_id) ON impacta.posts TO impacta_app;
GRANT SELECT, INSERT ON impacta.post_share_events TO impacta_app;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('006_post_shares_and_image_only_comments.sql', '2503782b4c1da2a6fb196a0efaa16d06e2e95bcb08e0e7e6a68b220e858d4c57');

-- Migration: 007_fix_media_rls_recursion.sql
-- Evita a recursão das políticas RLS ao confirmar se um ficheiro pertence a
-- uma publicação ou comentário visível. A função pertence a impacta_migrator,
-- proprietário das tabelas, e consulta as relações sem reactivar as políticas.
CREATE OR REPLACE FUNCTION impacta.media_asset_has_visible_post(target_asset_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM impacta.post_media pm
          JOIN impacta.posts p ON p.id = pm.post_id
         WHERE pm.media_asset_id = target_asset_id
           AND impacta.can_view_post(p.id)
    ) OR EXISTS (
        SELECT 1
          FROM impacta.comments c
          JOIN impacta.posts p ON p.id = c.post_id
         WHERE c.media_asset_id = target_asset_id
           AND c.status = 'published'
           AND c.deleted_at IS NULL
           AND impacta.can_view_post(p.id)
    )
$$;

REVOKE ALL ON FUNCTION impacta.media_asset_has_visible_post(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.media_asset_has_visible_post(UUID) TO impacta_app;

DROP POLICY IF EXISTS media_ready_or_authorized_read ON impacta.media_assets;
CREATE POLICY media_ready_or_authorized_read ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = impacta.current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready'
            AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM impacta.messages m
                WHERE m.attachment_asset_id = media_assets.id
                  AND impacta.is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready'
            AND access_scope = 'post'
            AND impacta.media_asset_has_visible_post(media_assets.id)
        )
        OR (
            status = 'ready'
            AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM impacta.communities c
                WHERE c.banner_media_id = media_assets.id
                  AND impacta.can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
            AND EXISTS (
                SELECT 1 FROM impacta.institution_verification_requests vr
                WHERE vr.evidence_media_id = media_assets.id
            )
        )
    );

-- Confirma a propriedade dos dois registos fora do contexto RLS do pedido.
-- A política INSERT de post_media não deve consultar posts ou media_assets
-- directamente, pois isso pode reactivar as políticas e causar recursão.
CREATE OR REPLACE FUNCTION impacta.can_attach_media_to_own_post(
    target_post_id UUID,
    target_asset_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM impacta.posts p
          JOIN impacta.media_assets m ON m.id = target_asset_id
         WHERE p.id = target_post_id
           AND p.author_id = impacta.current_request_user_id()
           AND m.uploaded_by = impacta.current_request_user_id()
           AND (
               (m.status = 'quarantined' AND m.access_scope = 'private' AND m.requested_scope = 'post')
               OR (m.status = 'ready' AND (
                   m.access_scope = 'post'
                   OR (m.access_scope = 'public' AND p.visibility = 'public')
               ))
           )
    )
$$;

REVOKE ALL ON FUNCTION impacta.can_attach_media_to_own_post(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.can_attach_media_to_own_post(UUID, UUID) TO impacta_app;

DROP POLICY IF EXISTS post_media_add_to_own_post ON impacta.post_media;
CREATE POLICY post_media_add_to_own_post ON impacta.post_media
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.can_attach_media_to_own_post(post_id, media_asset_id));

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('007_fix_media_rls_recursion.sql', '9a9102a7a25d9f9b917ff198e4aabda1d4560f9cafe017d9f3a352dcee1bed53');

-- Migration: 008_user_identity_label.sql
ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS identity_label VARCHAR(80);

COMMENT ON COLUMN impacta.users.identity_label IS
    'Short self-selected role or identity displayed on the public profile.';

GRANT SELECT (identity_label) ON impacta.users TO impacta_app;
GRANT UPDATE (identity_label) ON impacta.users TO impacta_app;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('008_user_identity_label.sql', 'ceae76a2dc311d19344cedff95bc0a8ea77112f264a17fbe548a9dc3221ead75');

-- Migration: 009_community_member_counts.sql
-- Disponibiliza o total agregado das comunidades visíveis sem expor ao cliente
-- da aplicação a identidade ou os registos de adesão de outros utilizadores.
CREATE FUNCTION impacta.community_active_member_count(target_community_id UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COUNT(*)::BIGINT
      FROM impacta.communities c
      JOIN impacta.community_memberships cm ON cm.community_id = c.id
      JOIN impacta.users u ON u.id = cm.user_id
     WHERE c.id = target_community_id
       AND c.status = 'active'
       AND c.deleted_at IS NULL
       AND impacta.can_view_community(c.id)
       AND cm.status = 'active'
       AND cm.left_at IS NULL
       AND u.status = 'active'
       AND u.deleted_at IS NULL
$$;

COMMENT ON FUNCTION impacta.community_active_member_count(UUID) IS
    'Returns only the active member count for a community visible to the current request user.';

REVOKE ALL ON FUNCTION impacta.community_active_member_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.community_active_member_count(UUID) TO impacta_app;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('009_community_member_counts.sql', '5cd60ec77ea2ca9893d626d938de7dfb4f1b09236421d80b2fde61ff4e1618b0');

-- Migration: 010_community_chat.sql
BEGIN;

-- O chat da comunidade fica separado das conversas directas e dos grupos privados.
CREATE TABLE impacta.community_chat_settings (
    community_id UUID PRIMARY KEY REFERENCES impacta.communities(id) ON DELETE CASCADE,
    created_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    chat_open BOOLEAN NOT NULL DEFAULT TRUE,
    closed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE impacta.community_chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id UUID NOT NULL REFERENCES impacta.community_chat_settings(community_id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    body VARCHAR(10000),
    attachment_asset_id UUID REFERENCES impacta.media_assets(id) ON DELETE RESTRICT,
    reply_to_message_id UUID,
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    CONSTRAINT uq_community_chat_message_community_id UNIQUE (community_id, id),
    CONSTRAINT fk_community_chat_reply_same_chat
        FOREIGN KEY (community_id, reply_to_message_id)
        REFERENCES impacta.community_chat_messages(community_id, id),
    CONSTRAINT ck_community_chat_message_content CHECK (
        (body IS NOT NULL AND length(btrim(body)) BETWEEN 1 AND 10000)
        OR attachment_asset_id IS NOT NULL
    )
);

CREATE INDEX community_chat_messages_order_idx
    ON impacta.community_chat_messages(community_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX community_chat_one_pin_idx
    ON impacta.community_chat_messages(community_id)
    WHERE is_pinned AND deleted_at IS NULL;

CREATE TABLE impacta.community_chat_preferences (
    community_id UUID NOT NULL REFERENCES impacta.community_chat_settings(community_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    muted BOOLEAN NOT NULL DEFAULT FALSE,
    last_read_at TIMESTAMPTZ,
    PRIMARY KEY (community_id, user_id)
);

CREATE TABLE impacta.community_chat_reactions (
    community_id UUID NOT NULL,
    message_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    emoji VARCHAR(8) NOT NULL CHECK (emoji IN ('👍','❤️','😂','👏','💡')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (message_id, user_id, emoji),
    FOREIGN KEY (community_id, message_id)
        REFERENCES impacta.community_chat_messages(community_id, id) ON DELETE CASCADE
);
CREATE INDEX community_chat_reactions_message_idx
    ON impacta.community_chat_reactions(community_id, message_id);

CREATE FUNCTION impacta.enforce_community_chat_pin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NEW.is_pinned IS DISTINCT FROM OLD.is_pinned
       AND NOT impacta.is_community_manager(OLD.community_id) THEN
        RAISE EXCEPTION 'Only a community manager can pin chat messages' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION impacta.enforce_community_chat_pin() FROM PUBLIC;
CREATE TRIGGER community_chat_pin_guard
BEFORE UPDATE OF is_pinned ON impacta.community_chat_messages
FOR EACH ROW EXECUTE FUNCTION impacta.enforce_community_chat_pin();

CREATE FUNCTION impacta.get_community_chat_media_file(target_community_id UUID, target_asset_id UUID)
RETURNS TABLE(storage_key TEXT, mime_type VARCHAR(120), original_filename VARCHAR(255), size_bytes BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT media.storage_key, media.mime_type, media.original_filename, media.size_bytes
      FROM impacta.media_assets media
     WHERE media.id = target_asset_id
       AND media.status = 'ready'
       AND media.deleted_at IS NULL
       AND media.requested_scope = 'post'
       AND media.access_scope = 'post'
       AND EXISTS (
           SELECT 1
             FROM impacta.community_chat_messages message
            WHERE message.community_id = target_community_id
              AND message.attachment_asset_id = media.id
              AND message.deleted_at IS NULL
       )
       AND (
           impacta.is_active_community_member(target_community_id)
           OR impacta.is_community_manager(target_community_id)
       )
$$;
REVOKE ALL ON FUNCTION impacta.get_community_chat_media_file(UUID, UUID) FROM PUBLIC;

ALTER TABLE impacta.community_chat_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_settings_read_members ON impacta.community_chat_settings
    FOR SELECT TO impacta_app
    USING (
        impacta.is_active_community_member(community_id)
        OR impacta.is_community_manager(community_id)
    );
CREATE POLICY community_chat_settings_create_members ON impacta.community_chat_settings
    FOR INSERT TO impacta_app
    WITH CHECK (
        created_by = impacta.current_request_user_id()
        AND (
            impacta.is_active_community_member(community_id)
            OR impacta.is_community_manager(community_id)
        )
    );
CREATE POLICY community_chat_settings_manage ON impacta.community_chat_settings
    FOR UPDATE TO impacta_app
    USING (impacta.is_community_manager(community_id))
    WITH CHECK (impacta.is_community_manager(community_id));

ALTER TABLE impacta.community_chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_messages_read_members ON impacta.community_chat_messages
    FOR SELECT TO impacta_app
    USING (
        impacta.is_active_community_member(community_id)
        OR impacta.is_community_manager(community_id)
    );
CREATE POLICY community_chat_messages_send_members ON impacta.community_chat_messages
    FOR INSERT TO impacta_app
    WITH CHECK (
        sender_id = impacta.current_request_user_id()
        AND (
            impacta.is_active_community_member(community_id)
            OR impacta.is_community_manager(community_id)
        )
        AND EXISTS (
            SELECT 1 FROM impacta.community_chat_settings settings
             WHERE settings.community_id = community_chat_messages.community_id
               AND (settings.chat_open OR impacta.is_community_manager(community_id))
        )
        AND (
            attachment_asset_id IS NULL
            OR EXISTS (
                SELECT 1 FROM impacta.media_assets media
                 WHERE media.id = attachment_asset_id
                   AND media.uploaded_by = impacta.current_request_user_id()
                   AND media.status = 'ready'
                   AND media.requested_scope = 'post'
                   AND media.access_scope = 'post'
            )
        )
    );
CREATE POLICY community_chat_messages_edit_own ON impacta.community_chat_messages
    FOR UPDATE TO impacta_app
    USING (
        sender_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    )
    WITH CHECK (
        sender_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    );
CREATE POLICY community_chat_messages_moderate ON impacta.community_chat_messages
    FOR UPDATE TO impacta_app
    USING (impacta.is_community_manager(community_id))
    WITH CHECK (impacta.is_community_manager(community_id));

ALTER TABLE impacta.community_chat_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_preferences_owner ON impacta.community_chat_preferences
    FOR ALL TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    )
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND impacta.is_active_community_member(community_id)
    );

ALTER TABLE impacta.community_chat_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY community_chat_reactions_read_members ON impacta.community_chat_reactions
    FOR SELECT TO impacta_app
    USING (
        impacta.is_active_community_member(community_id)
        OR impacta.is_community_manager(community_id)
    );
CREATE POLICY community_chat_reactions_create_self ON impacta.community_chat_reactions
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND (
            impacta.is_active_community_member(community_id)
            OR impacta.is_community_manager(community_id)
        )
        AND EXISTS (
            SELECT 1 FROM impacta.community_chat_messages message
             WHERE message.community_id = community_chat_reactions.community_id
               AND message.id = community_chat_reactions.message_id
               AND message.deleted_at IS NULL
        )
    );
CREATE POLICY community_chat_reactions_remove_self_or_manager ON impacta.community_chat_reactions
    FOR DELETE TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        OR impacta.is_community_manager(community_id)
    );

-- Esta regra adicional mostra aos membros da comunidade apenas os anexos
-- validados que já foram enviados para o chat dessa comunidade.
CREATE POLICY media_ready_community_chat_attachments ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        status = 'ready'
        AND access_scope = 'post'
        AND EXISTS (
            SELECT 1 FROM impacta.community_chat_messages message
             WHERE message.attachment_asset_id = media_assets.id
               AND message.deleted_at IS NULL
               AND (
                   impacta.is_active_community_member(message.community_id)
                   OR impacta.is_community_manager(message.community_id)
               )
        )
    );

GRANT SELECT ON impacta.community_chat_settings,
    impacta.community_chat_messages,
    impacta.community_chat_preferences,
    impacta.community_chat_reactions TO impacta_app;
GRANT INSERT (community_id, created_by)
    ON impacta.community_chat_settings TO impacta_app;
GRANT UPDATE (chat_open, closed_by, closed_at)
    ON impacta.community_chat_settings TO impacta_app;
GRANT INSERT (community_id, sender_id, body, attachment_asset_id, reply_to_message_id)
    ON impacta.community_chat_messages TO impacta_app;
GRANT UPDATE (body, deleted_at, is_pinned)
    ON impacta.community_chat_messages TO impacta_app;
GRANT INSERT (community_id, user_id)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT UPDATE (muted, last_read_at)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT INSERT (community_id, message_id, user_id, emoji)
    ON impacta.community_chat_reactions TO impacta_app;
GRANT DELETE ON impacta.community_chat_reactions TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_community_chat_media_file(UUID, UUID) TO impacta_app;

COMMENT ON TABLE impacta.community_chat_messages IS
    'Community-scoped group chat messages; direct and private conversations use the separate conversations table.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('010_community_chat.sql', '0ce4479585453bc402dd3e9c5521364dfe8b7957d470f62daac191802a1eeba5');

-- Migration: 011_media_worker_queue_permission.sql
BEGIN;

-- O processo de validação ordena a fila de ficheiros em quarentena por created_at.
GRANT SELECT (created_at) ON impacta.media_assets TO impacta_media;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('011_media_worker_queue_permission.sql', 'b147f3fe614efffc177ca68fff13928cc8ade946251bd51054fd60e45bd9474e');

-- Migration: 012_secure_media_scan_completion.sql
BEGIN;

CREATE FUNCTION impacta.finish_media_scan(
    target_asset_id UUID,
    final_status VARCHAR(16),
    final_size_bytes BIGINT DEFAULT NULL,
    final_sha256 BYTEA DEFAULT NULL,
    final_mime_type VARCHAR(120) DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    changed_rows INTEGER;
BEGIN
    IF SESSION_USER <> 'impacta_media' THEN
        RAISE EXCEPTION 'Only the media scanner can finish a media scan' USING ERRCODE = '42501';
    END IF;
    IF final_status NOT IN ('ready', 'rejected') THEN
        RAISE EXCEPTION 'Invalid final media status' USING ERRCODE = '22023';
    END IF;

    UPDATE impacta.media_assets
       SET status = final_status,
           access_scope = CASE WHEN final_status = 'ready' THEN requested_scope ELSE 'private' END,
           scanned_at = NOW(),
           size_bytes = COALESCE(final_size_bytes, size_bytes),
           sha256 = COALESCE(final_sha256, sha256),
           mime_type = COALESCE(final_mime_type, mime_type)
     WHERE id = target_asset_id
       AND status = 'quarantined'
       AND (final_status = 'rejected' OR deleted_at IS NULL);

    GET DIAGNOSTICS changed_rows = ROW_COUNT;
    RETURN changed_rows = 1;
END;
$$;
REVOKE ALL ON FUNCTION impacta.finish_media_scan(UUID, VARCHAR, BIGINT, BYTEA, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.finish_media_scan(UUID, VARCHAR, BIGINT, BYTEA, VARCHAR) TO impacta_media;

-- O processo de validação só pode concluir a análise dos ficheiros através da função protegida acima.
REVOKE UPDATE (status, access_scope, scanned_at, mime_type, size_bytes, sha256)
    ON impacta.media_assets FROM impacta_media;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('012_secure_media_scan_completion.sql', '40502d1c68cef5057cbcbed2f5748b9bd36ae777ce3452850a02fbaa3c1c3db6');

-- Migration: 013_restore_orphaned_profile_avatars.sql
BEGIN;

WITH ranked_avatars AS (
    SELECT media.uploaded_by,
           media.id AS media_id,
           ROW_NUMBER() OVER (
               PARTITION BY media.uploaded_by
               ORDER BY media.created_at DESC, media.id DESC
           ) AS position
      FROM impacta.media_assets media
     WHERE media.status = 'ready'
       AND media.requested_scope = 'public'
       AND media.access_scope = 'public'
       AND media.deleted_at IS NULL
       AND media.mime_type LIKE 'image/%'
)
UPDATE impacta.users AS profile
   SET avatar_media_id = avatar.media_id
  FROM ranked_avatars AS avatar
 WHERE profile.id = avatar.uploaded_by
   AND profile.status = 'active'
   AND profile.avatar_media_id IS NULL
   AND avatar.position = 1;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('013_restore_orphaned_profile_avatars.sql', 'b0e7075b2109197ce85f6af5b3cac8042245f5b4e3cb001d3094b13b634505c5');

-- Migration: 014_community_chat_message_edit_grant.sql
BEGIN;

GRANT UPDATE (body, edited_at)
    ON impacta.community_chat_messages TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('014_community_chat_message_edit_grant.sql', '9a6753afb10b7e9b27523dacd39c8f72af70fd850d48f87d2b714c28c09c7627');

-- Migration: 015_material_reader_events.sql
BEGIN;

DO $material_events$
BEGIN
    IF to_regclass('impacta.post_material_events') IS NULL THEN
        CREATE TABLE impacta.post_material_events (
            id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            post_id UUID NOT NULL REFERENCES impacta.posts(id) ON DELETE CASCADE,
            media_asset_id UUID NOT NULL REFERENCES impacta.media_assets(id) ON DELETE RESTRICT,
            user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
            event_type VARCHAR(12) NOT NULL CHECK (event_type IN ('read', 'download', 'offline')),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX post_material_events_count_idx
            ON impacta.post_material_events(post_id, event_type, created_at DESC);
        CREATE UNIQUE INDEX post_material_events_unique_reader_idx
            ON impacta.post_material_events(post_id, media_asset_id, user_id, event_type)
            WHERE event_type IN ('read', 'offline');

        ALTER TABLE impacta.post_material_events ENABLE ROW LEVEL SECURITY;
        CREATE POLICY post_material_events_read_visible
            ON impacta.post_material_events
            FOR SELECT TO impacta_app
            USING (impacta.can_view_post(post_id));
        CREATE POLICY post_material_events_insert_visible
            ON impacta.post_material_events
            FOR INSERT TO impacta_app
            WITH CHECK (
                user_id = impacta.current_request_user_id()
                AND impacta.can_view_post(post_id)
                AND EXISTS (
                    SELECT 1
                      FROM impacta.post_media pm
                      JOIN impacta.media_assets media ON media.id = pm.media_asset_id
                     WHERE pm.post_id = post_material_events.post_id
                       AND pm.media_asset_id = post_material_events.media_asset_id
                       AND media.status = 'ready'
                       AND media.mime_type IN ('application/pdf', 'application/epub+zip')
                )
            );

        GRANT SELECT, INSERT ON impacta.post_material_events TO impacta_app;
        GRANT USAGE, SELECT ON SEQUENCE impacta.post_material_events_id_seq TO impacta_app;
    ELSE
        IF NOT EXISTS (
            SELECT 1 FROM pg_attribute
             WHERE attrelid = to_regclass('impacta.post_material_events')
               AND attname = 'media_asset_id' AND attnum > 0 AND NOT attisdropped
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_attribute
             WHERE attrelid = to_regclass('impacta.post_material_events')
               AND attname = 'event_type' AND attnum > 0 AND NOT attisdropped
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = to_regclass('impacta.post_material_events_count_idx')
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = to_regclass('impacta.post_material_events_unique_reader_idx')
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_policies
             WHERE schemaname = 'impacta' AND tablename = 'post_material_events'
               AND policyname = 'post_material_events_read_visible'
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_policies
             WHERE schemaname = 'impacta' AND tablename = 'post_material_events'
               AND policyname = 'post_material_events_insert_visible'
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = to_regclass('impacta.post_material_events') AND relrowsecurity
        ) OR NOT has_table_privilege('impacta_app', 'impacta.post_material_events', 'SELECT')
          OR NOT has_table_privilege('impacta_app', 'impacta.post_material_events', 'INSERT')
          OR NOT has_sequence_privilege('impacta_app', 'impacta.post_material_events_id_seq', 'USAGE')
        THEN
            RAISE EXCEPTION 'A tabela de eventos de materiais já existe, mas não corresponde à estrutura esperada. Revise-a como proprietario antes de aplicar a migration.';
        END IF;
    END IF;
END;
$material_events$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('015_material_reader_events.sql', 'c004a47053c737b20dc430aed1f13cf6caa14c62310d47b1fa61a6960fedbc41');

-- Migration: 016_comment_media_runtime_insert_grant.sql
-- A API de comentários inclui sempre media_asset_id no INSERT, mesmo nos comentários só com texto.
GRANT INSERT (media_asset_id) ON impacta.comments TO impacta_app;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('016_comment_media_runtime_insert_grant.sql', '2965fef658698cb47d2d5ffaf8beaf51a14a67681a74e9223c7662325c135a8b');

-- Migration: 017_admin_console_management.sql
BEGIN;

-- O painel administrativo pode gerir o estado das contas sem expor credenciais.
DROP POLICY IF EXISTS users_admin_manage_status ON impacta.users;
CREATE POLICY users_admin_manage_status
    ON impacta.users
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS communities_admin_manage_status ON impacta.communities;
CREATE POLICY communities_admin_manage_status
    ON impacta.communities
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS community_memberships_admin_read ON impacta.community_memberships;
CREATE POLICY community_memberships_admin_read
    ON impacta.community_memberships
    FOR SELECT TO impacta_app
    USING (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS institutions_admin_manage ON impacta.institutions;
CREATE POLICY institutions_admin_manage
    ON impacta.institutions
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

GRANT UPDATE (status, suspended_until) ON impacta.users TO impacta_app;
GRANT UPDATE (status) ON impacta.communities TO impacta_app;
GRANT UPDATE (is_active, is_verified) ON impacta.institutions TO impacta_app;

-- Os administradores só podem consultar a data de confirmação do correio
-- electrónico, nunca o endereço, o hash da palavra-passe ou os tokens de recuperação.
DROP POLICY IF EXISTS user_credentials_admin_verification_read ON impacta.user_credentials;
CREATE POLICY user_credentials_admin_verification_read
    ON impacta.user_credentials
    FOR SELECT TO impacta_app
    USING (impacta.has_privileged_role('admin'));
GRANT SELECT (user_id, email_verified_at) ON impacta.user_credentials TO impacta_app;

-- Atribui acesso administrativo ao proprietário designado da plataforma apenas
-- depois de a conta existir, estar activa e ter o correio electrónico confirmado.
DO $owner_admin$
DECLARE
    owner_id UUID;
BEGIN
    SELECT u.id INTO owner_id
      FROM impacta.users u
     WHERE u.handle = 'abel.dengue'
       AND u.status = 'active'
       AND u.deleted_at IS NULL
       AND EXISTS (
           SELECT 1 FROM impacta.user_credentials c
            WHERE c.user_id = u.id AND c.email_verified_at IS NOT NULL
       )
     LIMIT 1;

    IF owner_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM impacta.privileged_role_assignments r
         WHERE r.user_id = owner_id AND r.role = 'admin' AND r.revoked_at IS NULL
    ) THEN
        INSERT INTO impacta.privileged_role_assignments (user_id, role, granted_by)
        VALUES (owner_id, 'admin', owner_id);
    END IF;
END;
$owner_admin$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('017_admin_console_management.sql', 'd5903075d681818dc8201af99d19fb7efc7eadffc7d8e0a3f321ca24ba177326');

-- Migration: 018_message_notifications.sql
CREATE FUNCTION impacta.notify_conversation_message_participants()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT cp.user_id, NEW.sender_id, 'new_message', 'message', NEW.id,
           jsonb_build_object('conversationId', NEW.conversation_id, 'messageId', NEW.id)
      FROM impacta.conversation_participants cp
     WHERE cp.conversation_id = NEW.conversation_id
       AND cp.user_id <> NEW.sender_id
       AND cp.left_at IS NULL;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_conversation_message_participants()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

CREATE TRIGGER messages_notify_participants
AFTER INSERT ON impacta.messages
FOR EACH ROW EXECUTE FUNCTION impacta.notify_conversation_message_participants();

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('018_message_notifications.sql', '7853ddee2085e4f9b1034fe4d21b3cb9c208e3173e3a9923ea28c478f98062b0');

-- Migration: 019_user_verification_seals.sql
BEGIN;

CREATE TABLE impacta.user_verification_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    status          VARCHAR(16) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','rejected','withdrawn')),
    professional_url VARCHAR(500),
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by     UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    reviewed_at     TIMESTAMPTZ,
    review_note     VARCHAR(1000),
    CONSTRAINT ck_user_verification_review CHECK (
        (status IN ('approved','rejected') AND reviewed_at IS NOT NULL)
        OR (status IN ('pending','withdrawn') AND reviewed_at IS NULL)
    ),
    CONSTRAINT ck_user_verification_url CHECK (
        professional_url IS NULL OR professional_url ~* '^https?://'
    )
);

CREATE UNIQUE INDEX user_verification_one_pending_idx
    ON impacta.user_verification_requests(user_id) WHERE status = 'pending';
CREATE INDEX user_verification_queue_idx
    ON impacta.user_verification_requests(submitted_at, id) WHERE status = 'pending';
CREATE INDEX user_verification_owner_idx
    ON impacta.user_verification_requests(user_id, submitted_at DESC, id DESC);

CREATE TABLE impacta.user_verification_documents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id      UUID NOT NULL REFERENCES impacta.user_verification_requests(id) ON DELETE CASCADE,
    media_asset_id  UUID NOT NULL REFERENCES impacta.media_assets(id) ON DELETE RESTRICT,
    document_type   VARCHAR(20) NOT NULL
                    CHECK (document_type IN ('identity','cv','certificate')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (request_id, media_asset_id)
);
CREATE INDEX user_verification_documents_request_idx
    ON impacta.user_verification_documents(request_id, document_type);

ALTER TABLE impacta.user_verification_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_verification_request_read_owner_admin
    ON impacta.user_verification_requests FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY user_verification_request_submit_self
    ON impacta.user_verification_requests FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL
        AND NOT EXISTS (
            SELECT 1 FROM impacta.users u WHERE u.id = user_id AND u.is_verified
        )
    );
CREATE POLICY user_verification_request_review_admin
    ON impacta.user_verification_requests FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.user_verification_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_verification_documents_read_owner_admin
    ON impacta.user_verification_documents FOR SELECT TO impacta_app
    USING (
        EXISTS (
            SELECT 1 FROM impacta.user_verification_requests r
             WHERE r.id = request_id
               AND (r.user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'))
        )
    );
CREATE POLICY user_verification_documents_submit_self
    ON impacta.user_verification_documents FOR INSERT TO impacta_app
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM impacta.user_verification_requests r
             WHERE r.id = request_id AND r.user_id = impacta.current_request_user_id()
               AND r.status = 'pending'
        )
        AND EXISTS (
            SELECT 1 FROM impacta.media_assets m
             WHERE m.id = media_asset_id AND m.uploaded_by = impacta.current_request_user_id()
               AND m.status = 'ready' AND m.access_scope = 'private'
        )
    );

-- Os anexos ficam privados; a equipa administrativa só os pode abrir depois de estarem ligados a uma candidatura.
DROP POLICY IF EXISTS media_ready_or_authorized_read ON impacta.media_assets;
CREATE POLICY media_ready_or_authorized_read ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = impacta.current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready' AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM impacta.messages m
                 WHERE m.attachment_asset_id = media_assets.id
                   AND impacta.is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'post'
            AND EXISTS (
                SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                 WHERE pm.media_asset_id = media_assets.id AND impacta.can_view_post(p.id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM impacta.communities c
                 WHERE c.banner_media_id = media_assets.id AND impacta.can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (
                ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                 AND EXISTS (SELECT 1 FROM impacta.institution_verification_requests vr WHERE vr.evidence_media_id = media_assets.id))
                OR (impacta.has_privileged_role('admin')
                    AND EXISTS (SELECT 1 FROM impacta.user_verification_documents vd WHERE vd.media_asset_id = media_assets.id))
            )
        )
    );

CREATE OR REPLACE FUNCTION impacta.get_media_storage_key(target_asset_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key
      FROM impacta.media_assets m
     WHERE m.id = target_asset_id AND m.status = 'ready'
       AND (
           m.uploaded_by = impacta.current_request_user_id()
           OR m.access_scope = 'public'
           OR (m.access_scope = 'conversation' AND EXISTS (
               SELECT 1 FROM impacta.messages msg
                WHERE msg.attachment_asset_id = m.id
                  AND impacta.is_active_conversation_participant(msg.conversation_id)
           ))
           OR (m.access_scope = 'post' AND EXISTS (
               SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                WHERE pm.media_asset_id = m.id AND impacta.can_view_post(p.id)
           ))
           OR (m.access_scope = 'community' AND EXISTS (
               SELECT 1 FROM impacta.communities c
                WHERE c.banner_media_id = m.id AND impacta.can_view_community(c.id)
           ))
           OR (m.access_scope = 'private' AND (
               ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                AND EXISTS (SELECT 1 FROM impacta.institution_verification_requests vr WHERE vr.evidence_media_id = m.id))
               OR (impacta.has_privileged_role('admin')
                   AND EXISTS (SELECT 1 FROM impacta.user_verification_documents vd WHERE vd.media_asset_id = m.id))
           ))
       )
$$;

ALTER TABLE impacta.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE impacta.notifications ADD CONSTRAINT notifications_type_check CHECK (
    type IN ('like','comment','follow','mention','community_invite','post_shared','new_message',
             'system','achievement','report_update','verification_update')
);

CREATE FUNCTION impacta.notify_user_verification_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    VALUES (
        NEW.id,
        impacta.current_request_user_id(),
        'verification_update', 'user', NEW.id,
        jsonb_build_object('status', CASE WHEN NEW.is_verified THEN 'approved' ELSE 'revoked' END)
    );
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION impacta.notify_user_verification_change() FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
CREATE TRIGGER users_notify_verification_change
AFTER UPDATE OF is_verified ON impacta.users
FOR EACH ROW WHEN (OLD.is_verified IS DISTINCT FROM NEW.is_verified)
EXECUTE FUNCTION impacta.notify_user_verification_change();

CREATE FUNCTION impacta.notify_user_verification_rejection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NEW.status = 'rejected' AND OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
        VALUES (NEW.user_id, NEW.reviewed_by, 'verification_update', 'user', NEW.user_id,
                jsonb_build_object('status', 'rejected', 'note', COALESCE(NEW.review_note, '')));
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION impacta.notify_user_verification_rejection() FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
CREATE TRIGGER user_verification_requests_notify_rejection
AFTER UPDATE OF status ON impacta.user_verification_requests
FOR EACH ROW EXECUTE FUNCTION impacta.notify_user_verification_rejection();

GRANT SELECT, INSERT ON impacta.user_verification_requests TO impacta_app;
GRANT UPDATE (status, reviewed_by, reviewed_at, review_note) ON impacta.user_verification_requests TO impacta_app;
GRANT SELECT, INSERT ON impacta.user_verification_documents TO impacta_app;
GRANT UPDATE (is_verified) ON impacta.users TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.notify_user_verification_change() TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.notify_user_verification_rejection() TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('019_user_verification_seals.sql', 'fe37a02d6196de211d6d28a500aae06ea5291f4a878a784c67e77bb41d57b692');

-- Migration: 020_user_two_factor_auth.sql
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

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('020_user_two_factor_auth.sql', 'f11a5c03e9d499a488b1be659ef72168cec66477cbd1914c41672a3d0381db84');

-- Migration: 021_admin_only_user_verification.sql
BEGIN;

CREATE FUNCTION impacta.set_user_verification_status(target_user_id UUID, target_verified BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    changed BOOLEAN := FALSE;
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can change user verification status'
            USING ERRCODE = '42501';
    END IF;

    UPDATE impacta.users
       SET is_verified = target_verified
     WHERE id = target_user_id
     RETURNING TRUE INTO changed;

    RETURN COALESCE(changed, FALSE);
END;
$$;
REVOKE ALL ON FUNCTION impacta.set_user_verification_status(UUID, BOOLEAN)
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.set_user_verification_status(UUID, BOOLEAN)
    TO impacta_app;

-- A API pode consultar o estado público do selo, mas só a função protegida o pode alterar.
REVOKE UPDATE (is_verified) ON impacta.users FROM impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('021_admin_only_user_verification.sql', '64661a4a0f12617131963b2c52c449778a07fd71a16efb08ddd0f4cc1849e84a');

-- Migration: 022_preserve_verification_media_access.sql
BEGIN;

-- Mantém o acesso às provas de comentários e instituições e permite à equipa
-- administrativa abrir documentos privados anexados a candidaturas ao selo.
-- Algumas bases geridas manualmente não executaram 005_comment_media.sql. Cria
-- também aqui a coluna opcional necessária para manter a compatibilidade.
ALTER TABLE impacta.comments
    ADD COLUMN IF NOT EXISTS media_asset_id UUID
    REFERENCES impacta.media_assets(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS comments_media_asset_idx
    ON impacta.comments(media_asset_id) WHERE media_asset_id IS NOT NULL;

GRANT SELECT (media_asset_id), INSERT (media_asset_id), UPDATE (media_asset_id)
    ON impacta.comments TO impacta_app;

CREATE OR REPLACE FUNCTION impacta.get_media_storage_key(target_asset_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key
      FROM impacta.media_assets m
     WHERE m.id = target_asset_id
       AND m.status = 'ready'
       AND (
           m.uploaded_by = impacta.current_request_user_id()
           OR m.access_scope = 'public'
           OR (m.access_scope = 'conversation' AND EXISTS (
               SELECT 1 FROM impacta.messages msg
                WHERE msg.attachment_asset_id = m.id
                  AND impacta.is_active_conversation_participant(msg.conversation_id)
           ))
           OR (m.access_scope = 'post' AND (
               EXISTS (
                   SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                    WHERE pm.media_asset_id = m.id AND impacta.can_view_post(p.id)
               )
               OR EXISTS (
                   SELECT 1 FROM impacta.comments c JOIN impacta.posts p ON p.id = c.post_id
                    WHERE c.media_asset_id = m.id AND c.status = 'published'
                      AND c.deleted_at IS NULL AND impacta.can_view_post(p.id)
               )
           ))
           OR (m.access_scope = 'community' AND EXISTS (
               SELECT 1 FROM impacta.communities c
                WHERE c.banner_media_id = m.id AND impacta.can_view_community(c.id)
           ))
           OR (m.access_scope = 'private' AND (
               ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                AND EXISTS (
                    SELECT 1 FROM impacta.institution_verification_requests vr
                     WHERE vr.evidence_media_id = m.id
                ))
               OR (impacta.has_privileged_role('admin') AND EXISTS (
                    SELECT 1 FROM impacta.user_verification_documents vd
                     WHERE vd.media_asset_id = m.id
               ))
           ))
       )
$$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('022_preserve_verification_media_access.sql', 'c1f3e58011911a27cafaa9cdcdeaa00b7eff46d2978ee79e61a73ef86159d8c5');

-- Migration: 023_mfa_totp_replay_counter.sql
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

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('023_mfa_totp_replay_counter.sql', '2f8e2f58a8aa6378833662fa6f31453d8e91f287105a2978ebadd0df6240f4be');

-- Migration: 024_protect_user_account_status.sql
BEGIN;

-- Mantém o selo público separado da confirmação do correio electrónico.
-- O servidor controla este indicador; as permissões da API ficam limitadas abaixo.
ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION impacta.can_view_active_profile(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COALESCE((
        SELECT u.status = 'active' AND u.deleted_at IS NULL
               AND (u.profile_visibility = 'public'
                    OR u.id = impacta.current_request_user_id())
          FROM impacta.users u
         WHERE u.id = target_user_id
    ), FALSE)
$$;

CREATE OR REPLACE FUNCTION impacta.get_admin_user_status(target_user_id UUID)
RETURNS VARCHAR(32)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can read account status'
            USING ERRCODE = '42501';
    END IF;

    RETURN (SELECT u.status::VARCHAR(32) FROM impacta.users u WHERE u.id = target_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION impacta.get_admin_user_status_counts()
RETURNS TABLE(active_users INTEGER, pending_users INTEGER, restricted_users INTEGER)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can read account status counts'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT COUNT(*) FILTER (WHERE u.status = 'active' AND u.deleted_at IS NULL)::INTEGER,
           COUNT(*) FILTER (WHERE u.status = 'pending_verification' AND u.deleted_at IS NULL)::INTEGER,
           COUNT(*) FILTER (WHERE u.status IN ('suspended','disabled') AND u.deleted_at IS NULL)::INTEGER
      FROM impacta.users u;
END;
$$;

CREATE OR REPLACE FUNCTION impacta.set_admin_user_status(target_user_id UUID, target_status VARCHAR(16))
RETURNS VARCHAR(16)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    current_status VARCHAR(16);
BEGIN
    IF NOT impacta.has_privileged_role('admin') THEN
        RAISE EXCEPTION 'Only administrators can change account status'
            USING ERRCODE = '42501';
    END IF;
    IF target_status NOT IN ('active','suspended','disabled') THEN
        RAISE EXCEPTION 'Unsupported account status' USING ERRCODE = '22023';
    END IF;
    IF target_user_id = impacta.current_request_user_id() THEN
        RAISE EXCEPTION 'Administrators cannot change their own account status'
            USING ERRCODE = '42501';
    END IF;

    SELECT u.status INTO current_status
      FROM impacta.users u
     WHERE u.id = target_user_id AND u.deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF current_status IN ('deleted','pending_verification') THEN
        RAISE EXCEPTION 'This account cannot change to the selected status'
            USING ERRCODE = '23514';
    END IF;
    IF target_status = 'active' AND NOT EXISTS (
        SELECT 1 FROM impacta.user_credentials c
         WHERE c.user_id = target_user_id AND c.email_verified_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Email verification is required before reactivation'
            USING ERRCODE = '23514';
    END IF;

    UPDATE impacta.users
       SET status = target_status, suspended_until = NULL
     WHERE id = target_user_id;
    RETURN target_status;
END;
$$;

REVOKE ALL ON FUNCTION impacta.can_view_active_profile(UUID),
    impacta.get_admin_user_status(UUID),
    impacta.get_admin_user_status_counts(),
    impacta.set_admin_user_status(UUID, VARCHAR)
FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.can_view_active_profile(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_admin_user_status(UUID),
    impacta.get_admin_user_status_counts(),
    impacta.set_admin_user_status(UUID, VARCHAR)
TO impacta_app;

REVOKE SELECT (status) ON impacta.users FROM impacta_app;
REVOKE UPDATE (status, suspended_until) ON impacta.users FROM impacta_app;
GRANT SELECT (is_verified) ON impacta.users TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('024_protect_user_account_status.sql', '0cf738170d193bd6ee4ee4af4c7421eb1c3e04ae44e3afb6873c4d42c2c663e5');

-- Migration: 025_media_storage_function_document_access.sql
BEGIN;

-- A função SECURITY DEFINER que resolve ficheiros também verifica se os
-- documentos privados pertencem a uma candidatura. Concede ao proprietário
-- apenas acesso à coluna necessária e só devolve registos a pedidos administrativos.
DO $media_function_access$
DECLARE
    media_function_owner NAME;
    documents_table_owner NAME;
    current_is_superuser BOOLEAN;
BEGIN
    SELECT pg_get_userbyid(p.proowner)::NAME
      INTO media_function_owner
      FROM pg_proc p
     WHERE p.oid = 'impacta.get_media_storage_key(uuid)'::regprocedure;

    SELECT pg_get_userbyid(c.relowner)::NAME
      INTO documents_table_owner
      FROM pg_class c
     WHERE c.oid = 'impacta.user_verification_documents'::regclass;

    SELECT rolsuper INTO current_is_superuser
      FROM pg_roles WHERE rolname = current_user;

    IF media_function_owner IS NULL OR documents_table_owner IS NULL THEN
        RAISE EXCEPTION 'Could not determine media function or verification documents table owner';
    END IF;

    IF has_column_privilege(
           media_function_owner,
           'impacta.user_verification_documents',
           'media_asset_id', 'SELECT'
       )
       AND EXISTS (
           SELECT 1 FROM pg_policies
            WHERE schemaname = 'impacta'
              AND tablename = 'user_verification_documents'
              AND policyname = 'media_storage_key_admin_verification_documents'
              AND roles @> ARRAY[media_function_owner]
       ) THEN
        RETURN;
    END IF;

    IF current_user <> documents_table_owner AND NOT COALESCE(current_is_superuser, FALSE) THEN
        RAISE EXCEPTION
            'Run backend/database/fix-media-storage-document-access.sql as the owner of impacta.user_verification_documents or a superuser, then rerun npm run migrate';
    END IF;

    EXECUTE format(
        'GRANT SELECT (media_asset_id) ON TABLE impacta.user_verification_documents TO %I',
        media_function_owner
    );

    DROP POLICY IF EXISTS media_storage_key_admin_verification_documents
        ON impacta.user_verification_documents;
    EXECUTE format(
        'CREATE POLICY media_storage_key_admin_verification_documents '
        'ON impacta.user_verification_documents FOR SELECT TO %I '
        'USING (impacta.has_privileged_role(''admin''))',
        media_function_owner
    );
END;
$media_function_access$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('025_media_storage_function_document_access.sql', 'a45bd6a3d8294d344845d7affb51f296f9f046a263250ee20e1c497dcdfe7159');

-- Migration: 025_top_student_institutions.sql
BEGIN;

CREATE OR REPLACE FUNCTION impacta.get_top_student_institutions()
RETURNS TABLE (
    institution_id UUID,
    name VARCHAR(255),
    acronym TEXT,
    student_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT i.id,
           i.name,
           i.acronym::TEXT,
           COUNT(u.id)::BIGINT
      FROM impacta.institutions AS i
      JOIN impacta.users AS u ON u.institution_id = i.id
     WHERE i.is_active
       AND u.account_type = 'student'
       AND u.status = 'active'
       AND u.deleted_at IS NULL
     GROUP BY i.id, i.name, i.acronym
     ORDER BY COUNT(u.id) DESC, i.name ASC, i.id ASC
     LIMIT 5
$$;

REVOKE ALL ON FUNCTION impacta.get_top_student_institutions()
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_top_student_institutions()
    TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('025_top_student_institutions.sql', '08cdc82199ed7640ce25d7939c0270b97090d2fade739945a83290977a5d7b91');

-- Migration: 026_retire_bootstrap_fiction.sql
BEGIN;

-- Bases locais antigas podem não ter o indicador público de verificação. Mantém-no
-- separado de email_verified_at e cria-o antes de remover os dados de demonstração.
ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Remove apenas publicações criadas pela antiga rotina de dados de demonstração.
-- A data e os assuntos fixos identificam esses registos; gostos e comentários ficam intactos.
WITH bootstrap_account AS (
    SELECT u.id, a.created_at AS bootstrap_at
      FROM impacta.users u
      JOIN impacta.administrative_audit_log a
        ON a.target_id = u.id
       AND a.target_type = 'user'
       AND a.action = 'bootstrap_admin'
       AND a.after_state ->> 'is_verified' = 'true'
     WHERE u.handle = 'abel.dengue'
), generated_posts AS (
    SELECT p.id
      FROM impacta.posts p
      JOIN bootstrap_account b
        ON b.id = p.author_id
       AND b.bootstrap_at = p.created_at
     WHERE p.subject_area IN (
         'Boas-vindas', 'Dúvidas', 'Materiais de estudo', 'Grupos de estudo', 'Apresenta-te'
     )
       AND p.status <> 'deleted'
), retired_posts AS (
    UPDATE impacta.posts p
       SET status = 'deleted', deleted_at = COALESCE(p.deleted_at, NOW())
      FROM generated_posts g
     WHERE p.id = g.id
    RETURNING p.id
)
INSERT INTO impacta.administrative_audit_log
    (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
SELECT NULL, 'bootstrap_content_retired', 'post', retired.id,
       'Retired template content created by the legacy administrator bootstrap.',
       jsonb_build_object('status', 'published'), jsonb_build_object('status', 'deleted')
  FROM retired_posts retired
 WHERE NOT EXISTS (
       SELECT 1 FROM impacta.administrative_audit_log a
        WHERE a.action = 'bootstrap_content_retired'
          AND a.target_type = 'post' AND a.target_id = retired.id
 );

-- A antiga rotina também atribuía o selo público sem análise. Remove apenas esse
-- selo automático quando não existir um registo de concessão legítima.
WITH bootstrap_account AS (
    SELECT u.id
      FROM impacta.users u
     WHERE u.handle = 'abel.dengue'
       AND EXISTS (
           SELECT 1 FROM impacta.administrative_audit_log a
            WHERE a.target_id = u.id
              AND a.target_type = 'user'
              AND a.action = 'bootstrap_admin'
              AND a.after_state ->> 'is_verified' = 'true'
       )
), unreviewed_badge AS (
    UPDATE impacta.users u
       SET is_verified = FALSE
      FROM bootstrap_account b
     WHERE u.id = b.id
       AND u.is_verified = TRUE
       AND NOT EXISTS (
           SELECT 1 FROM impacta.administrative_audit_log a
            WHERE a.target_id = u.id
              AND a.target_type = 'user'
              AND (
                  a.action = 'user_verification_approved'
                  OR a.action LIKE '%seal_granted'
                  OR a.action = 'user_verified'
              )
       )
    RETURNING u.id
)
INSERT INTO impacta.administrative_audit_log
    (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
SELECT NULL, 'bootstrap_badge_retired', 'user', unreviewed.id,
       'Removed the unreviewed verification badge set by the legacy bootstrap.',
       jsonb_build_object('is_verified', TRUE), jsonb_build_object('is_verified', FALSE)
  FROM unreviewed_badge unreviewed
 WHERE NOT EXISTS (
       SELECT 1 FROM impacta.administrative_audit_log a
        WHERE a.action = 'bootstrap_badge_retired'
          AND a.target_type = 'user' AND a.target_id = unreviewed.id
 );

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('026_retire_bootstrap_fiction.sql', 'a683ee031e9e4712e5ba34273d507e5dbecb4a4f21ef93fda401096e5b02d449');

-- Migration: 027_custom_institution_profile.sql
BEGIN;

ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS custom_institution_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS custom_institution_province VARCHAR(120);

DO $custom_institution_constraints$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.users'::regclass
           AND conname = 'ck_users_custom_institution_name'
    ) THEN
        ALTER TABLE impacta.users
            ADD CONSTRAINT ck_users_custom_institution_name
            CHECK (custom_institution_name IS NULL OR
                   length(btrim(custom_institution_name)) BETWEEN 2 AND 255);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.users'::regclass
           AND conname = 'ck_users_custom_institution_province'
    ) THEN
        ALTER TABLE impacta.users
            ADD CONSTRAINT ck_users_custom_institution_province
            CHECK (custom_institution_province IS NULL OR
                   (custom_institution_name IS NOT NULL AND
                    length(btrim(custom_institution_province)) BETWEEN 2 AND 120));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.users'::regclass
           AND conname = 'ck_users_single_institution_source'
    ) THEN
        ALTER TABLE impacta.users
            ADD CONSTRAINT ck_users_single_institution_source
            CHECK (custom_institution_name IS NULL OR institution_id IS NULL);
    END IF;
END;
$custom_institution_constraints$;

GRANT SELECT (custom_institution_name, custom_institution_province)
    ON impacta.users TO impacta_app;
GRANT UPDATE (custom_institution_name, custom_institution_province)
    ON impacta.users TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('027_custom_institution_profile.sql', '466159550b25a0f51c20f62a03e5adb01ec67f9c311d5fe557282b70ab3b857b');

-- Migration: 028_reconcile_designated_owner_admin.sql
BEGIN;

-- A migração 017 atribui o papel de administrador ao proprietário da plataforma
-- quando a conta já está activa e o correio electrónico foi confirmado. Actualiza
-- aqui a atribuição para bases em que essas condições só se cumpriram depois.
DO $owner_admin_reconcile$
DECLARE
    owner_id UUID;
BEGIN
    SELECT u.id INTO owner_id
      FROM impacta.users u
     WHERE u.handle = 'abel.dengue'
       AND u.status = 'active'
       AND u.deleted_at IS NULL
       AND EXISTS (
           SELECT 1 FROM impacta.user_credentials c
            WHERE c.user_id = u.id AND c.email_verified_at IS NOT NULL
       )
     LIMIT 1;

    IF owner_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM impacta.privileged_role_assignments r
         WHERE r.user_id = owner_id AND r.role = 'admin' AND r.revoked_at IS NULL
    ) THEN
        INSERT INTO impacta.privileged_role_assignments (user_id, role, granted_by)
        VALUES (owner_id, 'admin', owner_id);
    END IF;
END;
$owner_admin_reconcile$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('028_reconcile_designated_owner_admin.sql', 'e769f657f6201606f1438a675c0ad662c1fc6be81cb472071edaa15db1d3a1d7');

-- Migration: 029_top_active_institutions.sql
BEGIN;

-- Ordena as instituições dos perfis activos, incluindo nomes personalizados e
-- tipos de conta que não sejam de estudante. Assim, o feed continua útil antes
-- de os estudantes aderirem à comunidade.
CREATE OR REPLACE FUNCTION impacta.get_top_active_institutions()
RETURNS TABLE (
    institution_id UUID,
    name VARCHAR(255),
    acronym TEXT,
    member_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    WITH active_members AS (
        SELECT u.institution_id,
               i.name AS institution_name,
               i.acronym::TEXT AS institution_acronym,
               NULLIF(BTRIM(u.custom_institution_name), '') AS custom_name,
               LOWER(BTRIM(COALESCE(i.name, NULLIF(BTRIM(u.custom_institution_name), '')))) AS normalized_name
          FROM impacta.users u
          LEFT JOIN impacta.institutions i ON i.id = u.institution_id AND i.is_active
         WHERE u.status = 'active'
           AND u.deleted_at IS NULL
    ), grouped_institutions AS (
        SELECT (ARRAY_AGG(institution_id ORDER BY institution_id)
                    FILTER (WHERE institution_id IS NOT NULL))[1] AS institution_id,
               COALESCE(MIN(institution_name), MIN(custom_name))::VARCHAR(255) AS name,
               COALESCE(MIN(institution_acronym), '') AS acronym,
               COUNT(*)::BIGINT AS member_count
          FROM active_members
         WHERE normalized_name IS NOT NULL
           AND normalized_name <> ''
         GROUP BY normalized_name
    )
    SELECT institution_id, name, acronym, member_count
      FROM grouped_institutions
     ORDER BY member_count DESC, name ASC
     LIMIT 5
$$;

REVOKE ALL ON FUNCTION impacta.get_top_active_institutions()
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_top_active_institutions()
    TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('029_top_active_institutions.sql', '7e082afb080331841dd34c27c52533d0ef357d32e6cd274698e53dfd06bd24e0');

-- Migration: 030_hashtag_create_policy_active_profile.sql
BEGIN;

-- O papel usado pela API não pode ler users.status directamente. Reutiliza a
-- função protegida que verifica perfis activos ao validar a inclusão de uma
-- hashtag, permitindo criar publicações com hashtags sob as políticas RLS.
GRANT EXECUTE ON FUNCTION impacta.can_view_active_profile(UUID) TO impacta_app;

DROP POLICY IF EXISTS hashtags_create ON impacta.hashtags;
CREATE POLICY hashtags_create ON impacta.hashtags
    FOR INSERT TO impacta_app
    WITH CHECK (
        impacta.can_view_active_profile(impacta.current_request_user_id())
    );

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('030_hashtag_create_policy_active_profile.sql', '07d0e88f20f6b497c8a12a4dab2e838603c47f194242fb7276705df7ac3bc0a9');

-- Migration: 031_private_communities_discovery_and_join_requests.sql
BEGIN;

-- As comunidades privadas aparecem na descoberta, mas as publicações e o chat
-- continuam protegidos pela verificação de adesão activa.
DROP POLICY IF EXISTS communities_visible_to_member_or_public ON impacta.communities;
CREATE POLICY communities_visible_to_member_or_public ON impacta.communities
    FOR SELECT TO impacta_app
    USING (
        (status = 'active' AND deleted_at IS NULL)
        OR created_by = impacta.current_request_user_id()
        OR impacta.is_community_manager(id)
        OR impacta.has_privileged_role('moderator')
        OR impacta.has_privileged_role('admin')
    );

-- O total de membros activos é um dado agregado da descoberta; mostra o número
-- sem revelar a identidade dos membros.
CREATE OR REPLACE FUNCTION impacta.community_active_member_count(target_community_id UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COUNT(*)::BIGINT
      FROM impacta.communities c
      JOIN impacta.community_memberships cm ON cm.community_id = c.id
      JOIN impacta.users u ON u.id = cm.user_id
     WHERE c.id = target_community_id
       AND c.status = 'active'
       AND c.deleted_at IS NULL
       AND cm.status = 'active'
       AND cm.left_at IS NULL
       AND u.status = 'active'
       AND u.deleted_at IS NULL
$$;

COMMENT ON FUNCTION impacta.community_active_member_count(UUID) IS
    'Returns only an aggregate active member count for an active community.';

-- Um utilizador sem adesão pode pedir entrada numa comunidade privada, mas não
-- pode criar directamente uma adesão activa.
CREATE POLICY community_memberships_request_private ON impacta.community_memberships
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND role = 'member'
        AND status = 'pending'
        AND invited_by IS NULL
        AND EXISTS (
            SELECT 1 FROM impacta.communities c
            WHERE c.id = community_id
              AND c.status = 'active'
              AND c.deleted_at IS NULL
              AND c.visibility = 'private'
        )
    );

-- Os gestores da comunidade podem aprovar ou rejeitar pedidos. Cada candidato
-- pode gerir o próprio pedido; as transições permitidas são verificadas abaixo.
DROP POLICY IF EXISTS community_memberships_change_notifications ON impacta.community_memberships;
CREATE POLICY community_memberships_change_notifications ON impacta.community_memberships
    FOR UPDATE TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        OR impacta.is_community_manager(community_id)
    )
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        OR impacta.is_community_manager(community_id)
    );

CREATE OR REPLACE FUNCTION impacta.enforce_community_membership_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    manager_allowed BOOLEAN;
BEGIN
    manager_allowed := impacta.is_community_manager(OLD.community_id);

    IF NEW.role IS DISTINCT FROM OLD.role AND NOT manager_allowed THEN
        RAISE EXCEPTION 'Membership roles require a manager action' USING ERRCODE = '42501';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NOT manager_allowed
       AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status IN ('pending','active') AND NEW.status = 'left'
       ) AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'left' AND NEW.status IN ('pending','active')
           AND NEW.role = 'member' AND NEW.left_at IS NULL
           AND EXISTS (
               SELECT 1 FROM impacta.communities c
               WHERE c.id = OLD.community_id
                 AND c.status = 'active' AND c.deleted_at IS NULL
                 AND (
                     (NEW.status = 'pending' AND c.visibility = 'private')
                     OR (NEW.status = 'active' AND c.visibility = 'public')
                 )
           )
       ) AND NOT (
           OLD.user_id = impacta.current_request_user_id()
           AND OLD.status = 'pending' AND NEW.status = 'active'
           AND NEW.left_at IS NULL
           AND EXISTS (
               SELECT 1 FROM impacta.communities c
               WHERE c.id = OLD.community_id
                 AND c.status = 'active' AND c.deleted_at IS NULL
                 AND c.visibility = 'public'
           )
       ) THEN
        RAISE EXCEPTION 'Invalid membership status transition' USING ERRCODE = '42501';
    END IF;

    IF NEW.left_at IS DISTINCT FROM OLD.left_at AND NOT manager_allowed THEN
        IF OLD.user_id = impacta.current_request_user_id()
           AND OLD.status IN ('pending','active') AND NEW.status = 'left'
           AND NEW.left_at IS NOT NULL THEN
            NEW.left_at := CURRENT_TIMESTAMP;
        ELSIF OLD.user_id = impacta.current_request_user_id()
              AND OLD.status = 'left' AND NEW.status IN ('pending','active')
              AND NEW.left_at IS NULL AND NEW.role = 'member'
              AND EXISTS (
                  SELECT 1 FROM impacta.communities c
                  WHERE c.id = OLD.community_id
                    AND c.status = 'active' AND c.deleted_at IS NULL
                    AND ((NEW.status = 'pending' AND c.visibility = 'private')
                         OR (NEW.status = 'active' AND c.visibility = 'public'))
              ) THEN
            NULL;
        ELSE
            RAISE EXCEPTION 'Only a community manager can change membership leave time' USING ERRCODE = '42501';
        END IF;
    ELSIF OLD.status IN ('pending','active') AND NEW.status = 'left' AND NOT manager_allowed THEN
        NEW.left_at := CURRENT_TIMESTAMP;
    END IF;

    RETURN NEW;
END;
$$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('031_private_communities_discovery_and_join_requests.sql', '5ee2c29798f52b375ed3fb11c0bd35deffa75eb51d83d8fcd1706599ab831e76');

-- Migration: 032_break_verification_document_rls_recursion.sql
BEGIN;

-- Uma política SELECT de media_assets consultava directamente a tabela
-- user_verification_documents. A política INSERT dessa tabela verifica
-- media_assets, criando um ciclo RLS nas candidaturas ao selo. Esta função
-- consulta a relação como proprietária da tabela e só devolve resultado a administradores.
CREATE OR REPLACE FUNCTION impacta.is_admin_user_verification_document_asset(target_asset_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT impacta.has_privileged_role('admin')
       AND EXISTS (
           SELECT 1
             FROM impacta.user_verification_documents vd
            WHERE vd.media_asset_id = target_asset_id
       )
$$;

REVOKE ALL ON FUNCTION impacta.is_admin_user_verification_document_asset(UUID)
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.is_admin_user_verification_document_asset(UUID)
    TO impacta_app;

DROP POLICY IF EXISTS media_ready_or_authorized_read ON impacta.media_assets;
CREATE POLICY media_ready_or_authorized_read ON impacta.media_assets
    FOR SELECT TO impacta_app
    USING (
        uploaded_by = impacta.current_request_user_id()
        OR (status = 'ready' AND access_scope = 'public')
        OR (
            status = 'ready' AND access_scope = 'conversation'
            AND EXISTS (
                SELECT 1 FROM impacta.messages m
                 WHERE m.attachment_asset_id = media_assets.id
                   AND impacta.is_active_conversation_participant(m.conversation_id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'post'
            AND EXISTS (
                SELECT 1 FROM impacta.post_media pm JOIN impacta.posts p ON p.id = pm.post_id
                 WHERE pm.media_asset_id = media_assets.id AND impacta.can_view_post(p.id)
            )
        )
        OR (
            status = 'ready' AND access_scope = 'community'
            AND EXISTS (
                SELECT 1 FROM impacta.communities c
                 WHERE c.banner_media_id = media_assets.id AND impacta.can_view_community(c.id)
            )
        )
        OR (
            access_scope = 'private'
            AND (
                ((impacta.has_privileged_role('moderator') OR impacta.has_privileged_role('admin'))
                 AND EXISTS (
                     SELECT 1 FROM impacta.institution_verification_requests vr
                      WHERE vr.evidence_media_id = media_assets.id
                 ))
                OR impacta.is_admin_user_verification_document_asset(media_assets.id)
            )
        )
    );

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('032_break_verification_document_rls_recursion.sql', '81dff07beadf3d60617a04dcd50b3f01783adc5ec5987de3342f1eb36aa24375');

-- Migration: 033_social_notifications_and_mentions.sql
BEGIN;

CREATE OR REPLACE FUNCTION impacta.notify_new_follower()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    VALUES (
        NEW.followed_id,
        NEW.follower_id,
        'follow',
        'user',
        NEW.follower_id,
        jsonb_build_object('followedUserId', NEW.followed_id)
    );
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_new_follower()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS follows_notify_new_follower ON impacta.follows;
CREATE TRIGGER follows_notify_new_follower
AFTER INSERT ON impacta.follows
FOR EACH ROW EXECUTE FUNCTION impacta.notify_new_follower();

CREATE OR REPLACE FUNCTION impacta.notify_comment_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    WITH recipients AS (
        SELECT p.author_id AS user_id, FALSE AS is_reply
          FROM impacta.posts p
         WHERE p.id = NEW.post_id
        UNION ALL
        SELECT parent.author_id, TRUE
          FROM impacta.comments parent
         WHERE parent.id = NEW.parent_comment_id
    ), unique_recipients AS (
        SELECT user_id, bool_or(is_reply) AS is_reply
          FROM recipients
         WHERE user_id IS NOT NULL
           AND user_id <> NEW.author_id
         GROUP BY user_id
    )
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT user_id,
           NEW.author_id,
           'comment',
           'comment',
           NEW.id,
           jsonb_build_object(
               'postId', NEW.post_id,
               'commentId', NEW.id,
               'isReply', is_reply
           )
      FROM unique_recipients;

    WITH mentioned_handles AS (
        SELECT DISTINCT lower(captures[2]) AS handle
          FROM regexp_matches(
                   COALESCE(NEW.content, ''),
                   '(^|[^[:alnum:]_.])@([[:alnum:]_.]{3,30})',
                   'g'
               ) AS mention_matches(captures)
    )
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT mentioned.id,
           NEW.author_id,
           'mention',
           'comment',
           NEW.id,
           jsonb_build_object(
               'postId', NEW.post_id,
               'commentId', NEW.id
           )
      FROM mentioned_handles
      JOIN impacta.users mentioned ON lower(mentioned.handle) = mentioned_handles.handle
     WHERE mentioned.id <> NEW.author_id
       AND mentioned.status = 'active';

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_comment_activity()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS comments_notify_social_activity ON impacta.comments;
CREATE TRIGGER comments_notify_social_activity
AFTER INSERT ON impacta.comments
FOR EACH ROW
WHEN (NEW.status = 'published' AND NEW.deleted_at IS NULL)
EXECUTE FUNCTION impacta.notify_comment_activity();

CREATE OR REPLACE FUNCTION impacta.notify_post_like()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT p.author_id,
           NEW.user_id,
           'like',
           'post',
           NEW.post_id,
           jsonb_build_object('postId', NEW.post_id)
      FROM impacta.posts p
     WHERE p.id = NEW.post_id
       AND p.author_id <> NEW.user_id;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_post_like()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS post_likes_notify_author ON impacta.post_likes;
CREATE TRIGGER post_likes_notify_author
AFTER INSERT ON impacta.post_likes
FOR EACH ROW EXECUTE FUNCTION impacta.notify_post_like();

CREATE OR REPLACE FUNCTION impacta.notify_comment_like()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
BEGIN
    INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
    SELECT comment.author_id,
           NEW.user_id,
           'like',
           'comment',
           NEW.comment_id,
           jsonb_build_object('commentId', NEW.comment_id, 'postId', comment.post_id)
      FROM impacta.comments comment
     WHERE comment.id = NEW.comment_id
       AND comment.author_id <> NEW.user_id
       AND comment.status = 'published'
       AND comment.deleted_at IS NULL;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION impacta.notify_comment_like()
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

DROP TRIGGER IF EXISTS comment_likes_notify_author ON impacta.comment_likes;
CREATE TRIGGER comment_likes_notify_author
AFTER INSERT ON impacta.comment_likes
FOR EACH ROW EXECUTE FUNCTION impacta.notify_comment_like();

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('033_social_notifications_and_mentions.sql', 'b11d7ab33c675e2b5c4088981b82c4ef655ec2bad46bd83a4fcad4ad7e9cd023');

-- Migration: 034_complete_profile_settings_and_account_lifecycle.sql
BEGIN;

ALTER TABLE impacta.users
    ADD COLUMN IF NOT EXISTS profile_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS account_paused_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deletion_scheduled_for TIMESTAMPTZ;

DO $profile_lifecycle_constraints$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.users'::regclass
           AND conname = 'ck_users_profile_details_object'
    ) THEN
        ALTER TABLE impacta.users
            ADD CONSTRAINT ck_users_profile_details_object
            CHECK (jsonb_typeof(profile_details) = 'object');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.users'::regclass
           AND conname = 'ck_users_deletion_schedule'
    ) THEN
        ALTER TABLE impacta.users
            ADD CONSTRAINT ck_users_deletion_schedule
            CHECK ((deletion_requested_at IS NULL) = (deletion_scheduled_for IS NULL)
                   AND (deletion_scheduled_for IS NULL OR deletion_scheduled_for >= deletion_requested_at));
    END IF;
END;
$profile_lifecycle_constraints$;

ALTER TABLE impacta.user_social_links
    DROP CONSTRAINT IF EXISTS user_social_links_platform_check;
ALTER TABLE impacta.user_social_links
    ADD CONSTRAINT user_social_links_platform_check
    CHECK (platform IN ('linkedin','github','instagram','website','whatsapp'));

CREATE OR REPLACE FUNCTION impacta.can_view_active_profile(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COALESCE((
        SELECT u.status = 'active' AND u.deleted_at IS NULL
               AND (u.profile_visibility = 'public'
                    OR u.id = impacta.current_request_user_id())
               AND (u.id = impacta.current_request_user_id()
                    OR (u.account_paused_at IS NULL AND u.deletion_requested_at IS NULL))
          FROM impacta.users u
         WHERE u.id = target_user_id
    ), FALSE)
$$;

CREATE OR REPLACE FUNCTION impacta.can_view_profile_social_links_v2(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT COALESCE((
        SELECT u.id = impacta.current_request_user_id()
               OR (u.status = 'active' AND u.deleted_at IS NULL
                   AND u.profile_visibility = 'public'
                   AND u.account_paused_at IS NULL
                   AND u.deletion_requested_at IS NULL
                   AND COALESCE(p.show_social_links, FALSE))
          FROM impacta.users u
          LEFT JOIN impacta.user_preferences p ON p.user_id = u.id
         WHERE u.id = target_user_id
    ), FALSE)
$$;

DROP POLICY IF EXISTS user_social_links_owner ON impacta.user_social_links;
CREATE POLICY user_social_links_owner ON impacta.user_social_links
    USING (impacta.can_view_profile_social_links_v2(user_id))
    WITH CHECK (user_id = impacta.current_request_user_id());

CREATE OR REPLACE FUNCTION impacta.finalize_due_account_deletions_v2()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
DECLARE
    account_row RECORD;
    finalized_count INTEGER := 0;
BEGIN
    FOR account_row IN
        SELECT u.id
          FROM impacta.users u
         WHERE u.status = 'active'
           AND u.deletion_scheduled_for IS NOT NULL
           AND u.deletion_scheduled_for <= NOW()
         FOR UPDATE SKIP LOCKED
    LOOP
        DELETE FROM impacta.user_social_links WHERE user_id = account_row.id;
        DELETE FROM impacta.user_preferences WHERE user_id = account_row.id;
        DELETE FROM impacta.user_two_factor_auth WHERE user_id = account_row.id;
        DELETE FROM impacta.user_credentials WHERE user_id = account_row.id;
        UPDATE impacta.user_sessions
           SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE user_id = account_row.id;

        UPDATE impacta.users
           SET status = 'deleted',
               deleted_at = NOW(),
               handle = 'removido.' || SUBSTRING(REPLACE(id::TEXT, '-', '') FROM 1 FOR 20),
               display_name = 'Conta eliminada',
               account_type = 'creator',
               institution_id = NULL,
               custom_institution_name = NULL,
               custom_institution_province = NULL,
               academic_major = NULL,
               academic_year = NULL,
               graduation_year = NULL,
               country_code = NULL,
               province = NULL,
               city = NULL,
               bio = NULL,
               website_url = NULL,
               profile_details = '{}'::jsonb,
               identity_label = NULL,
               avatar_media_id = NULL,
               cover_media_id = NULL,
               profile_visibility = 'private',
               account_paused_at = NULL,
               deletion_requested_at = NULL,
               deletion_scheduled_for = NULL
         WHERE id = account_row.id;

        finalized_count := finalized_count + 1;
    END LOOP;
    RETURN finalized_count;
END;
$$;

REVOKE ALL ON FUNCTION impacta.can_view_profile_social_links_v2(UUID),
    impacta.finalize_due_account_deletions_v2()
FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.can_view_profile_social_links_v2(UUID)
    TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.finalize_due_account_deletions_v2()
    TO impacta_app;

GRANT SELECT (profile_details, account_paused_at, deletion_requested_at,
              deletion_scheduled_for)
    ON impacta.users TO impacta_app;
GRANT UPDATE (profile_details, account_paused_at, deletion_requested_at,
              deletion_scheduled_for)
    ON impacta.users TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('034_complete_profile_settings_and_account_lifecycle.sql', 'c457357173b1514e97e9effac95962a4fdae4599959d1eb6932c49bd7899e7ea');

-- Migration: 035_hidden_feed_users.sql
BEGIN;

-- Preferências duradouras para deixar de mostrar publicações de determinados perfis.
CREATE TABLE IF NOT EXISTS impacta.hidden_feed_users (
    user_id         UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    hidden_user_id  UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, hidden_user_id),
    CONSTRAINT ck_hidden_feed_users_not_self CHECK (user_id <> hidden_user_id)
);

-- Se a tabela já existir fora do histórico, só a adopta quando a estrutura
-- corresponde exactamente ao armazenamento esperado para esta preferência.
DO $validate_hidden_feed_users$
DECLARE
    column_count INTEGER;
    table_owner_oid OID;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_class c
         WHERE c.oid = 'impacta.hidden_feed_users'::regclass AND c.relkind = 'r'
    ) THEN
        RAISE EXCEPTION 'impacta.hidden_feed_users existe, mas não é uma tabela normal.';
    END IF;

    SELECT COUNT(*) INTO column_count
      FROM pg_attribute a
     WHERE a.attrelid = 'impacta.hidden_feed_users'::regclass
       AND a.attnum > 0 AND NOT a.attisdropped
       AND ((a.attname = 'user_id' AND a.atttypid = 'uuid'::regtype AND a.attnotnull)
         OR (a.attname = 'hidden_user_id' AND a.atttypid = 'uuid'::regtype AND a.attnotnull)
         OR (a.attname = 'created_at' AND a.atttypid = 'timestamptz'::regtype AND a.attnotnull));
    IF column_count <> 3 OR (
        SELECT COUNT(*) FROM pg_attribute a
         WHERE a.attrelid = 'impacta.hidden_feed_users'::regclass
           AND a.attnum > 0 AND NOT a.attisdropped
    ) <> 3 THEN
        RAISE EXCEPTION 'A estrutura existente de impacta.hidden_feed_users não corresponde à migração 035.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'hidden_feed_users_pkey' AND contype = 'p'
           AND conkey = ARRAY[
               (SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'user_id'),
               (SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'hidden_user_id')
           ]::SMALLINT[]
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'ck_hidden_feed_users_not_self' AND contype = 'c'
           AND pg_get_constraintdef(oid) LIKE '%user_id%hidden_user_id%'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'hidden_feed_users_user_id_fkey' AND contype = 'f'
           AND confrelid = 'impacta.users'::regclass AND confdeltype = 'c'
           AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'user_id')]::SMALLINT[]
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.hidden_feed_users'::regclass
           AND conname = 'hidden_feed_users_hidden_user_id_fkey' AND contype = 'f'
           AND confrelid = 'impacta.users'::regclass AND confdeltype = 'c'
           AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                 WHERE attrelid = 'impacta.hidden_feed_users'::regclass AND attname = 'hidden_user_id')]::SMALLINT[]
    ) THEN
        RAISE EXCEPTION 'As chaves e restrições de impacta.hidden_feed_users não correspondem à migração 035.';
    END IF;

    SELECT relowner INTO table_owner_oid
      FROM pg_class
     WHERE oid = 'impacta.hidden_feed_users'::regclass;

    IF table_owner_oid = (SELECT oid FROM pg_roles WHERE rolname = current_user) THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS hidden_feed_users_target_idx ON impacta.hidden_feed_users(hidden_user_id, user_id)';
        EXECUTE 'ALTER TABLE impacta.hidden_feed_users ENABLE ROW LEVEL SECURITY';
        EXECUTE 'DROP POLICY IF EXISTS hidden_feed_users_owner ON impacta.hidden_feed_users';
        EXECUTE $policy$
            CREATE POLICY hidden_feed_users_owner ON impacta.hidden_feed_users
                FOR ALL TO impacta_app
                USING (user_id = impacta.current_request_user_id())
                WITH CHECK (user_id = impacta.current_request_user_id())
        $policy$;
        EXECUTE 'REVOKE ALL ON TABLE impacta.hidden_feed_users FROM PUBLIC, impacta_auth, impacta_media';
        EXECUTE 'GRANT SELECT, INSERT, DELETE ON TABLE impacta.hidden_feed_users TO impacta_app';
        EXECUTE $comment$
            COMMENT ON TABLE impacta.hidden_feed_users IS
                'Perfis que o utilizador escolheu ocultar do próprio feed; a preferência permanece entre sessões.'
        $comment$;
    ELSE
        -- Uma tabela preexistente de outro proprietário só é reutilizada se
        -- já tiver exactamente os controlos de acesso desta migração.
        IF NOT EXISTS (
            SELECT 1 FROM pg_class
             WHERE oid = 'impacta.hidden_feed_users'::regclass AND relrowsecurity
        ) OR NOT EXISTS (
            SELECT 1 FROM pg_policies
             WHERE schemaname = 'impacta' AND tablename = 'hidden_feed_users'
               AND policyname = 'hidden_feed_users_owner' AND cmd = 'ALL'
               AND roles @> ARRAY['impacta_app']::NAME[]
               AND regexp_replace(qual, '\s+', '', 'g') = '(user_id=current_request_user_id())'
               AND regexp_replace(with_check, '\s+', '', 'g') = '(user_id=current_request_user_id())'
        ) OR to_regclass('impacta.hidden_feed_users_target_idx') IS NULL
          OR NOT has_table_privilege('impacta_app', 'impacta.hidden_feed_users', 'SELECT')
          OR NOT has_table_privilege('impacta_app', 'impacta.hidden_feed_users', 'INSERT')
          OR NOT has_table_privilege('impacta_app', 'impacta.hidden_feed_users', 'DELETE')
          OR obj_description('impacta.hidden_feed_users'::regclass, 'pg_class') IS DISTINCT FROM
             'Perfis que o utilizador escolheu ocultar do próprio feed; a preferência permanece entre sessões.' THEN
            RAISE EXCEPTION 'A tabela preexistente impacta.hidden_feed_users não pertence ao migrador e não passou a validação de segurança; nenhum acesso foi alterado.';
        END IF;
    END IF;
END;
$validate_hidden_feed_users$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('035_hidden_feed_users.sql', 'd11679fd30d039d5d8c47b5313e4717181b1f20344c794380e28240339f6fbb4');

-- Migration: 036_post_share_insert_privileges.sql
BEGIN;

-- Autoriza a API a criar o registo completo de um repost no perfil.
-- As políticas RLS continuam a validar a autoria e o acesso à comunidade.
GRANT INSERT (
    author_id,
    shared_post_id,
    community_id,
    post_type,
    content,
    subject_area,
    language,
    visibility,
    status
) ON impacta.posts TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('036_post_share_insert_privileges.sql', '61317f155591b775b9620f935a6e6f6af6026a49bd423aa9402f65aad1c61f87');

-- Migration: 037_qualify_post_share_rls_columns.sql
BEGIN;

-- Corrige uma referência ambígua: na política antiga, shared_post_id era
-- associado à tabela interna "shared", impedindo a validação do repost.
DROP POLICY IF EXISTS post_share_events_create_visible_post
    ON impacta.post_share_events;

CREATE POLICY post_share_events_create_visible_post
    ON impacta.post_share_events
    FOR INSERT TO impacta_app
    WITH CHECK (
        post_share_events.user_id = impacta.current_request_user_id()
        AND impacta.can_view_post(post_share_events.post_id)
        AND (
            (
                post_share_events.target <> 'profile'
                AND post_share_events.shared_post_id IS NULL
            )
            OR (
                post_share_events.target = 'profile'
                AND EXISTS (
                    SELECT 1
                      FROM impacta.posts AS shared
                     WHERE shared.id = post_share_events.shared_post_id
                       AND shared.author_id = impacta.current_request_user_id()
                       AND shared.shared_post_id = post_share_events.post_id
                )
            )
        )
    );

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('037_qualify_post_share_rls_columns.sql', 'f38aa8e75457b866c0957350ba4875862ebf5acf5562e5db481a0f12927e888a');

-- Migration: 038_platform_announcements.sql
BEGIN;

CREATE TABLE IF NOT EXISTS impacta.platform_announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(160) NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
    body VARCHAR(3000) NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 3000),
    details TEXT NOT NULL DEFAULT '' CHECK (length(details) <= 12000),
    image_url TEXT NOT NULL DEFAULT '' CHECK (length(image_url) <= 2048),
    cta_label VARCHAR(80) NOT NULL DEFAULT '' CHECK (length(cta_label) <= 80),
    cta_url TEXT NOT NULL DEFAULT '' CHECK (length(cta_url) <= 2048),
    status VARCHAR(16) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published', 'archived')),
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ,
    sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN -10000 AND 10000),
    created_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT platform_announcements_schedule_check
        CHECK (ends_at IS NULL OR ends_at > starts_at),
    CONSTRAINT platform_announcements_cta_pair_check
        CHECK ((cta_label = '') = (cta_url = ''))
);

CREATE INDEX IF NOT EXISTS platform_announcements_live_idx
    ON impacta.platform_announcements (sort_order, starts_at, created_at DESC)
    WHERE status = 'published';

ALTER TABLE impacta.platform_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE impacta.platform_announcements FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_announcements_read_live ON impacta.platform_announcements;
CREATE POLICY platform_announcements_read_live
    ON impacta.platform_announcements
    FOR SELECT TO impacta_app
    USING (
        (status = 'published' AND starts_at <= NOW() AND (ends_at IS NULL OR ends_at > NOW()))
        OR impacta.has_privileged_role('admin')
    );

DROP POLICY IF EXISTS platform_announcements_admin_insert ON impacta.platform_announcements;
CREATE POLICY platform_announcements_admin_insert
    ON impacta.platform_announcements
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS platform_announcements_admin_update ON impacta.platform_announcements;
CREATE POLICY platform_announcements_admin_update
    ON impacta.platform_announcements
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS platform_announcements_admin_delete ON impacta.platform_announcements;
CREATE POLICY platform_announcements_admin_delete
    ON impacta.platform_announcements
    FOR DELETE TO impacta_app
    USING (impacta.has_privileged_role('admin'));

GRANT SELECT (
    id, title, body, details, image_url, cta_label, cta_url, status,
    starts_at, ends_at, sort_order, created_by, updated_by, created_at, updated_at
) ON impacta.platform_announcements TO impacta_app;
GRANT INSERT (
    title, body, details, image_url, cta_label, cta_url, status,
    starts_at, ends_at, sort_order, created_by, updated_by
) ON impacta.platform_announcements TO impacta_app;
GRANT UPDATE (
    title, body, details, image_url, cta_label, cta_url, status,
    starts_at, ends_at, sort_order, updated_by, updated_at
) ON impacta.platform_announcements TO impacta_app;
GRANT DELETE ON impacta.platform_announcements TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('038_platform_announcements.sql', '5427ba262083e9819b6bf94ac0b00e0bfba96092532fd36786e571e3646842c0');

-- Migration: 039_notify_post_author_of_shares.sql
BEGIN;

DO $share_notification$
DECLARE
    existing_function OID := to_regprocedure('impacta.notify_post_author_of_share()');
    existing_source TEXT;
    is_security_definer BOOLEAN;
    function_settings TEXT[];
    trigger_is_ready BOOLEAN;
BEGIN
    IF existing_function IS NOT NULL THEN
        SELECT proc.prosrc, proc.prosecdef, proc.proconfig
          INTO existing_source, is_security_definer, function_settings
          FROM pg_proc AS proc
         WHERE proc.oid = existing_function;

        IF NOT is_security_definer
           OR NOT COALESCE(function_settings @> ARRAY['search_path=pg_catalog, impacta'], FALSE)
           OR position('INSERT INTO impacta.notifications' IN existing_source) = 0
           OR position('NEW.user_id' IN existing_source) = 0
           OR position('post.author_id <> NEW.user_id' IN existing_source) = 0
           OR position('post_shared' IN existing_source) = 0 THEN
            RAISE EXCEPTION 'A função de notificação de partilhas já existe com uma definição diferente. Revise-a como proprietário antes de aplicar a migração.';
        END IF;

        SELECT EXISTS (
            SELECT 1
              FROM pg_trigger
             WHERE tgrelid = 'impacta.post_share_events'::regclass
               AND tgname = 'post_share_events_notify_author'
               AND tgfoid = existing_function
               AND NOT tgisinternal
               AND tgenabled <> 'D'
        ) INTO trigger_is_ready;

        IF NOT trigger_is_ready THEN
            RAISE EXCEPTION 'A função de notificação de partilhas está pronta, mas o gatilho não. Execute a migração como proprietário de post_share_events.';
        END IF;

        RETURN;
    END IF;

    EXECUTE $create_function$
        CREATE FUNCTION impacta.notify_post_author_of_share()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = pg_catalog, impacta
        AS $function$
        BEGIN
            INSERT INTO impacta.notifications (user_id, actor_id, type, entity_type, entity_id, payload)
            SELECT post.author_id,
                   NEW.user_id,
                   'post_shared',
                   'post',
                   post.id,
                   jsonb_build_object(
                       'postId', post.id,
                       'shareTarget', NEW.target,
                       'sharedPostId', NEW.shared_post_id
                   )
              FROM impacta.posts AS post
             WHERE post.id = NEW.post_id
               AND post.author_id <> NEW.user_id
               AND post.status = 'published'
               AND post.deleted_at IS NULL;

            RETURN NEW;
        END;
        $function$
    $create_function$;

    REVOKE ALL ON FUNCTION impacta.notify_post_author_of_share()
        FROM PUBLIC, impacta_app, impacta_auth, impacta_media;

    CREATE TRIGGER post_share_events_notify_author
    AFTER INSERT ON impacta.post_share_events
    FOR EACH ROW EXECUTE FUNCTION impacta.notify_post_author_of_share();
END;
$share_notification$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('039_notify_post_author_of_shares.sql', '75ebd140aafb6927dc65f98c3aa08588d5530cb716ed20c2bad949de32550803');

-- Migration: 040_cross_device_offline_library.sql
BEGIN;

-- Guarda na conta a lista de materiais marcados para acesso offline.
-- O ficheiro continua no armazenamento privado da Impacta e cada dispositivo
-- mantém a sua própria cópia local para leitura sem ligação.
CREATE TABLE IF NOT EXISTS impacta.user_offline_materials (
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    post_id UUID NOT NULL,
    media_asset_id UUID NOT NULL,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, media_asset_id),
    CONSTRAINT user_offline_materials_post_media_fk
        FOREIGN KEY (post_id, media_asset_id)
        REFERENCES impacta.post_media(post_id, media_asset_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS user_offline_materials_saved_idx
    ON impacta.user_offline_materials (user_id, saved_at DESC);

ALTER TABLE impacta.user_offline_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE impacta.user_offline_materials FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_offline_materials_owner ON impacta.user_offline_materials;
CREATE POLICY user_offline_materials_owner
    ON impacta.user_offline_materials
    FOR ALL TO impacta_app
    USING (user_id = impacta.current_request_user_id())
    WITH CHECK (user_id = impacta.current_request_user_id());

REVOKE ALL ON TABLE impacta.user_offline_materials
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT SELECT, INSERT, DELETE ON TABLE impacta.user_offline_materials TO impacta_app;

COMMENT ON TABLE impacta.user_offline_materials IS
    'Materiais que cada utilizador guardou na biblioteca sincronizada da conta.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('040_cross_device_offline_library.sql', '4c0445b05d77c19368849156fd7d915d8d33b82778b3be1955256a51235f3551');

-- Migration: 041_admin_create_institutions.sql
BEGIN;

-- Permite a criação de instituições apenas a administradores autenticados.
DROP POLICY IF EXISTS institutions_admin_create ON impacta.institutions;
CREATE POLICY institutions_admin_create
    ON impacta.institutions
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.has_privileged_role('admin'));

-- Limita a escrita às informações fornecidas pelo formulário administrativo.
GRANT INSERT (country_code, name, slug, acronym, city, region, category, website_url)
    ON impacta.institutions TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('041_admin_create_institutions.sql', '3e44266d7b7793570cacbc5e4cdf5b89de89f3a394309a45ab543f57fa956817');

-- Migration: 042_institution_directory_student_counts.sql
BEGIN;

-- Reutiliza a função quando o esquema foi carregado pelo schema.sql, que pode
-- tê-la criado com outro proprietário. Em bases novas, cria-a e limita a execução
-- à função da API; nunca devolve dados individuais dos estudantes.
DO $migration$
BEGIN
    IF to_regprocedure('impacta.get_institution_directory()') IS NULL THEN
        EXECUTE $create_function$
            CREATE FUNCTION impacta.get_institution_directory()
            RETURNS TABLE (
                institution_id UUID,
                name VARCHAR(255),
                acronym TEXT,
                country_code TEXT,
                city VARCHAR(120),
                region VARCHAR(120),
                category VARCHAR(30),
                is_verified BOOLEAN,
                logo_media_id UUID,
                student_count BIGINT
            )
            LANGUAGE sql
            STABLE
            SECURITY DEFINER
            SET search_path = pg_catalog, impacta
            AS $institution_directory$
                SELECT i.id,
                       i.name,
                       i.acronym::TEXT,
                       i.country_code::TEXT,
                       i.city,
                       i.region,
                       i.category,
                       i.is_verified,
                       i.logo_media_id,
                       COUNT(u.id)::BIGINT
                  FROM impacta.institutions AS i
                  LEFT JOIN impacta.users AS u
                    ON u.institution_id = i.id
                   AND u.account_type = 'student'
                   AND u.status = 'active'
                   AND u.deleted_at IS NULL
                 WHERE i.is_active
                 GROUP BY i.id, i.name, i.acronym, i.country_code, i.city, i.region,
                          i.category, i.is_verified, i.logo_media_id
                 ORDER BY COUNT(u.id) DESC, i.name ASC, i.id ASC
            $institution_directory$
        $create_function$;

        EXECUTE 'REVOKE ALL ON FUNCTION impacta.get_institution_directory() FROM PUBLIC, impacta_auth, impacta_media';
        EXECUTE 'GRANT EXECUTE ON FUNCTION impacta.get_institution_directory() TO impacta_app';
    ELSIF NOT has_function_privilege('impacta_app', 'impacta.get_institution_directory()', 'EXECUTE') THEN
        RAISE EXCEPTION 'A função existente impacta.get_institution_directory() não concede execução à API.';
    END IF;
END
$migration$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('042_institution_directory_student_counts.sql', 'f3f6161b12c5b959a09315995262fc38bd69bbf3601a4bf31cf07e716b16091e');

-- Migration: 043_managed_information_pages.sql
BEGIN;

CREATE TABLE IF NOT EXISTS impacta.platform_content_documents (
    slug VARCHAR(32) PRIMARY KEY CHECK (
        slug IN ('privacy', 'terms', 'cookies', 'help', 'manuals', 'technical', 'support', 'developer')
    ),
    title VARCHAR(160) NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
    summary VARCHAR(500) NOT NULL DEFAULT '' CHECK (length(summary) <= 500),
    body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 40000),
    faq_items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (
        jsonb_typeof(faq_items) = 'array' AND jsonb_array_length(faq_items) <= 50
    ),
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO impacta.platform_content_documents (slug, title, summary, body, faq_items)
VALUES
('privacy', 'Privacidade', 'Como a Impacta trata e protege os dados da tua conta e da comunidade.',
$$## Responsável e contacto
A Impacta é um projecto desenvolvido em Huambo, Angola. Para exercer direitos ou esclarecer dúvidas sobre dados pessoais, escreve para impactaa2025@gmail.com. Poderemos confirmar a titularidade da conta antes de tratar um pedido.

## Dados tratados
Podem ser tratados dados de conta e perfil (nome, utilizador, email, fotografia, instituição, curso, cidade e ligações que escolhas publicar), conteúdos que crias, mensagens e anexos, participação em comunidades, preferências e dados técnicos necessários para autenticação, segurança e funcionamento. A palavra-passe é protegida por hash Argon2id e não é guardada em texto legível.

## Finalidades e visibilidade
Usamos estes dados para criar e proteger contas, prestar as funções da plataforma, mostrar conteúdos de acordo com a visibilidade escolhida, moderar abusos e corrigir falhas. O que publicas fica visível às pessoas definidas pela opção de privacidade escolhida; mensagens e espaços privados são acessíveis aos participantes autorizados e à administração quando necessário para segurança ou suporte.

## Serviços e conservação
Os dados são processados pela instalação da Impacta e pelos serviços técnicos configurados pelo operador, incluindo alojamento, base de dados, armazenamento de ficheiros e envio de email. A localização e os prazos de cópias de segurança dependem da instalação activa. Conservamos dados enquanto a conta estiver activa e pelo período necessário para segurança, resolução de pedidos e obrigações legais. Pedidos de eliminação podem exigir retenção temporária em cópias de segurança ou de registos de segurança.

## Os teus direitos
Podes pedir acesso, correcção, actualização ou eliminação dos dados através de impactaa2025@gmail.com. Inclui o nome de utilizador e descreve o pedido. Esta informação considera a Lei n.º 22/11 de Angola e não substitui aconselhamento jurídico. Contacta-nos para obter detalhes sobre o tratamento efectivamente configurado nesta instalação.$$, '[]'::jsonb),
('terms', 'Termos de utilização', 'Regras para usar a Impacta, participar na comunidade e publicar conteúdos.',
$$## Utilização da plataforma
A Impacta é uma plataforma de aprendizagem e partilha em comunidade. Algumas funções podem ser alteradas, suspensas ou ficar temporariamente indisponíveis durante manutenção. Mantém os teus dados de acesso protegidos e fornece informação correcta sobre a tua conta.

## Respeito e segurança
Não te faças passar por outra pessoa ou instituição. Não publiques ameaças, assédio, fraude, spam, malware, conteúdo ilegal ou dados pessoais de terceiros sem autorização. Usa os canais de denúncia quando encontrares conteúdo que coloque alguém em risco.

## Conteúdos e direitos de autor
És responsável pelos direitos e permissões dos materiais que publicas. Partilha apenas conteúdos que criaste, tens autorização para distribuir ou cuja licença permita essa utilização. Indica o autor, a fonte e a licença quando forem conhecidos. Continuas titular dos direitos do teu conteúdo; autorizas a Impacta a alojá-lo e apresentá-lo às pessoas que escolheste para que o serviço funcione.

## Moderação e conta
A Impacta pode limitar ou remover conteúdos e restringir contas para proteger a comunidade, analisar denúncias ou cumprir a lei. As decisões devem ser proporcionais ao caso e podem ser revistas pelos canais de suporte. Podes pedir a desactivação ou eliminação da conta nas definições disponíveis.

## Alterações e contacto
Podemos actualizar estes termos quando o serviço ou as regras aplicáveis mudarem. A versão e a data da última alteração são apresentadas nesta página. Dúvidas e pedidos: impactaa2025@gmail.com.$$, '[]'::jsonb),
('cookies', 'Cookies e armazenamento', 'Como a sessão, as preferências e os materiais offline ficam guardados.',
$$## Sessão
O cookie impacta_session é necessário para manter a autenticação. É HttpOnly e usa SameSite=Lax; em produção deve ser usado apenas por HTTPS. A duração depende da opção de sessão escolhida. Terminar sessão revoga a sessão no servidor.

## Armazenamento no dispositivo
O navegador pode guardar preferências, estado temporário da navegação e cópias locais dos materiais que pediste para ler offline. A biblioteca associa a lista à conta; cada dispositivo precisa de descarregar a sua própria cópia para leitura sem ligação. Limpar os dados do navegador remove cópias locais e pode terminar a sessão.

## Serviços externos
A instalação pode carregar fontes e outros recursos externos necessários à interface. O operador deve manter esta página actualizada se activar ferramentas de análise, publicidade ou novos fornecedores.$$, '[]'::jsonb),
('help', 'Ajuda e perguntas frequentes', 'Respostas práticas sobre conta, publicações, comunidades e materiais.', '',
 '[{"question":"Como crio e confirmo a minha conta?","answer":"Preenche os dados pedidos no registo, cria uma palavra-passe forte e confirma o email através da mensagem recebida. Se não chegar, verifica o spam e pede o reenvio."},{"question":"Esqueci-me da palavra-passe. O que faço?","answer":"Na página de entrada, escolhe a recuperação de acesso, indica o email da conta e segue as instruções recebidas. A ligação expira por segurança."},{"question":"Como altero a visibilidade de uma publicação?","answer":"Ao criar ou editar a publicação, escolhe o público disponível e confirma a opção antes de publicar."},{"question":"Como guardo um material para ler offline?","answer":"No cartão do material, escolhe Guardar offline enquanto tens ligação. Noutro dispositivo, entra com internet e abre a biblioteca para descarregar uma cópia local."},{"question":"Como comunico um erro ou conteúdo inadequado?","answer":"Usa a denúncia junto do conteúdo ou escreve para impactaa2025@gmail.com com a página, os passos e uma descrição. Não envies palavras-passe nem códigos de acesso."},{"question":"Como peço a correcção ou eliminação dos meus dados?","answer":"Contacta impactaa2025@gmail.com a partir do email associado à conta e indica o teu nome de utilizador e o pedido."}]'::jsonb),
('manuals', 'Manuais e documentação', 'Orientações para estudantes, docentes, criadores e responsáveis.',
$$## Guia do estudante
Completa o perfil apenas com os dados que queres partilhar. Segue temas e comunidades relacionados com os teus interesses. Ao publicar dúvidas, dá contexto sem expor dados pessoais. Ao partilhar documentos, confirma a fonte e respeita os direitos de autor.

## Guia do docente ou criador
Indica o tema, o objectivo e o público do conteúdo. Identifica autor e licença de materiais de terceiros. Escolhe a visibilidade adequada e verifica os anexos antes de publicar.

## Guia de administração
Usa uma conta autorizada, confirma o contexto antes de moderar e regista decisões importantes no histórico administrativo. Consulta apenas os dados necessários para a tarefa.$$, '[]'::jsonb),
('technical', 'Informações técnicas', 'Tecnologias e requisitos gerais da versão web da Impacta.',
$$## Arquitectura
A interface é uma aplicação web em HTML, CSS e JavaScript. A API usa Node.js e Express e os dados são armazenados em PostgreSQL.

## Acesso e compatibilidade
Usa uma versão actualizada do navegador e mantém JavaScript e armazenamento local activos para as funções de sessão e biblioteca offline. A disponibilidade de notificações, ficheiros e instalação como aplicação depende do dispositivo e da configuração do servidor.

## Segurança
As ligações, o email, o armazenamento de ficheiros e as políticas da base de dados dependem da instalação activa. Para comunicar uma vulnerabilidade, contacta impactaa2025@gmail.com sem publicar detalhes exploráveis.$$, '[]'::jsonb),
('support', 'Suporte técnico', 'Como pedir ajuda e fornecer informação útil sem expor dados sensíveis.',
$$## Contacto
Escreve para impactaa2025@gmail.com e indica o nome de utilizador, a página, o dispositivo, o navegador, a hora aproximada e os passos que antecederam o problema.

## Privacidade e segurança
Se enviares uma captura de ecrã, oculta emails, documentos e dados de outras pessoas. Nunca envies palavras-passe, códigos de confirmação ou dados bancários. Para denunciar abuso, inclui a ligação do conteúdo e explica o que aconteceu.$$, '[]'::jsonb),
('developer', 'Sobre a Impacta', 'Conhece a plataforma e o trabalho por trás do projecto.',
$$## A Impacta
A Impacta é uma plataforma de aprendizagem em comunidade para publicar ideias e materiais, acompanhar temas e aproximar estudantes, docentes e criadores. O projecto é desenvolvido em Huambo, Angola.

## Desenvolvimento
A Impacta foi idealizada e desenvolvida por Abel Tabela Dengue, profissional de tecnologias de informação. Este espaço pode ser actualizado pela administração para reflectir a história, a equipa e os contactos oficiais do projecto.

## Contacto
Para falar sobre o projecto, escreve para impactaa2025@gmail.com.$$, '[]'::jsonb)
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE impacta.platform_content_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE impacta.platform_content_documents FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_content_documents_read_published ON impacta.platform_content_documents;
CREATE POLICY platform_content_documents_read_published
    ON impacta.platform_content_documents
    FOR SELECT TO impacta_app
    USING (is_published OR impacta.has_privileged_role('admin'));

DROP POLICY IF EXISTS platform_content_documents_admin_update ON impacta.platform_content_documents;
CREATE POLICY platform_content_documents_admin_update
    ON impacta.platform_content_documents
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

GRANT SELECT (slug, title, summary, body, faq_items, is_published, version, updated_by, updated_at)
    ON impacta.platform_content_documents TO impacta_app;
GRANT UPDATE (title, summary, body, faq_items, is_published, version, updated_by, updated_at)
    ON impacta.platform_content_documents TO impacta_app;

ALTER TABLE impacta.administrative_audit_log
    DROP CONSTRAINT IF EXISTS administrative_audit_log_target_type_check;
ALTER TABLE impacta.administrative_audit_log
    ADD CONSTRAINT administrative_audit_log_target_type_check
    CHECK (target_type IN ('user','post','comment','community','report','institution','role','information'));

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('043_managed_information_pages.sql', '7c1ec4be95467a3159a7e0b817dec39ff9c6b76e152592b142b8600f5609765a');

-- Migration: 044_institution_directory_profile_counts.sql
BEGIN;

-- Devolve totais agregados de perfis activos por instituição. Inclui contas
-- associadas pelo identificador e nomes personalizados iguais ao nome ou à
-- sigla da instituição; não expõe dados de utilizadores.
CREATE FUNCTION impacta.get_institution_directory_profiles_v2()
RETURNS TABLE (
    institution_id UUID,
    name VARCHAR(255),
    acronym TEXT,
    country_code TEXT,
    city VARCHAR(120),
    region VARCHAR(120),
    category VARCHAR(30),
    is_verified BOOLEAN,
    logo_media_id UUID,
    profile_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $institution_directory_profiles$
    SELECT i.id,
           i.name,
           i.acronym::TEXT,
           i.country_code::TEXT,
           i.city,
           i.region,
           i.category,
           i.is_verified,
           i.logo_media_id,
           COUNT(DISTINCT u.id)::BIGINT
      FROM impacta.institutions AS i
      LEFT JOIN impacta.users AS u
        ON u.status = 'active'
       AND u.deleted_at IS NULL
       AND (
            u.institution_id = i.id
            OR (
                u.institution_id IS NULL
                AND NULLIF(BTRIM(u.custom_institution_name), '') IS NOT NULL
                AND LOWER(REGEXP_REPLACE(BTRIM(u.custom_institution_name), '\s+', ' ', 'g'))
                    IN (
                        LOWER(REGEXP_REPLACE(BTRIM(i.name), '\s+', ' ', 'g')),
                        LOWER(BTRIM(i.acronym))
                    )
            )
       )
     WHERE i.is_active
     GROUP BY i.id, i.name, i.acronym, i.country_code, i.city, i.region,
              i.category, i.is_verified, i.logo_media_id
     ORDER BY COUNT(DISTINCT u.id) DESC, i.name ASC, i.id ASC
$institution_directory_profiles$;

REVOKE ALL ON FUNCTION impacta.get_institution_directory_profiles_v2()
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_institution_directory_profiles_v2()
    TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('044_institution_directory_profile_counts.sql', 'd0b297632473d806afd0b282604043170c299d3f359e4ed708258262066fa9d0');

-- Migration: 045_impacta_connection_mode.sql
BEGIN;

ALTER TABLE impacta.user_preferences
    ADD COLUMN IF NOT EXISTS connection_mode VARCHAR(20) NOT NULL DEFAULT 'automatic';

DO $connection_mode_constraint$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = 'impacta.user_preferences'::regclass
           AND conname = 'ck_user_preferences_connection_mode'
    ) THEN
        ALTER TABLE impacta.user_preferences
            ADD CONSTRAINT ck_user_preferences_connection_mode
            CHECK (connection_mode IN ('automatic', 'save_data', 'full_quality'));
    END IF;
END
$connection_mode_constraint$;

GRANT SELECT (connection_mode) ON impacta.user_preferences TO impacta_app;
GRANT INSERT (connection_mode) ON impacta.user_preferences TO impacta_app;
GRANT UPDATE (connection_mode) ON impacta.user_preferences TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('045_impacta_connection_mode.sql', 'daeeb26f63ddbfff483f8be6088cf666e88efae5ed4080e17d9b25bbb3fcad9f');

-- Migration: 046_learning_accessibility_offline_tools.sql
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

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('046_learning_accessibility_offline_tools.sql', 'b15331e4c7eb078df4bb79609413f696c76325d703141e1677aadd825a2bd94a');

-- Migration: 047_community_chat_muted_insert_grant.sql
BEGIN;

-- The preferences upsert explicitly supplies muted when a member silences chat.
GRANT INSERT (community_id, user_id, muted)
    ON impacta.community_chat_preferences TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('047_community_chat_muted_insert_grant.sql', '0a847b6c87e1a5e50fb2e44d039a560f5077faf7b820e45463c0ea3706e6642e');

-- Migration: 048_keep_offline_library_entries.sql
BEGIN;

-- A relacao com a publicacao serve para validar a gravacao inicial. Depois de
-- guardado, o registo pertence a biblioteca da conta ate remocao explicita.
-- Bases antigas podem ja nao ter esta constraint, por isso evita DDL nesse caso.
DO $offline_library_retention$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = to_regclass('impacta.user_offline_materials')
           AND conname = 'user_offline_materials_post_media_fk'
    ) THEN
        ALTER TABLE impacta.user_offline_materials
            DROP CONSTRAINT user_offline_materials_post_media_fk;
    END IF;
END;
$offline_library_retention$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('048_keep_offline_library_entries.sql', '19e2bbfdcc6471bf0a10c5df87d53f2ecfda6aafb8b325254fc25e0a7b2cb5d3');

-- Migration: 049_persistent_auth_rate_limits.sql
BEGIN;

-- Keep authentication throttles shared by all API processes and restarts.
-- Store an HMAC of the client subject, never the raw IP address or email.
-- Some existing installations created this table as postgres; accept that only
-- when its shape and least-privilege runtime grants are already correct.
DO $auth_rate_limit_setup$
DECLARE
    rate_table OID := to_regclass('impacta.auth_rate_limits');
    rate_owner OID;
    has_expected_columns BOOLEAN;
    has_expected_primary_key BOOLEAN;
BEGIN
    IF rate_table IS NULL THEN
        EXECUTE $create_table$
            CREATE TABLE impacta.auth_rate_limits (
                bucket              VARCHAR(48) NOT NULL,
                subject_hash        BYTEA NOT NULL CHECK (octet_length(subject_hash) = 32),
                window_started_at   TIMESTAMPTZ NOT NULL,
                attempts            INTEGER NOT NULL CHECK (attempts >= 1),
                updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                PRIMARY KEY (bucket, subject_hash)
            )
        $create_table$;
        rate_table := to_regclass('impacta.auth_rate_limits');
    END IF;

    SELECT c.relowner INTO rate_owner
      FROM pg_class c
     WHERE c.oid = rate_table AND c.relkind = 'r';
    IF rate_owner IS NULL THEN
        RAISE EXCEPTION 'impacta.auth_rate_limits exists but is not a regular table';
    END IF;

    SELECT ARRAY(
        SELECT a.attname::TEXT FROM pg_attribute a
         WHERE a.attrelid = rate_table AND a.attnum > 0 AND NOT a.attisdropped
         ORDER BY a.attnum
    ) = ARRAY['bucket', 'subject_hash', 'window_started_at', 'attempts', 'updated_at']
      INTO has_expected_columns;
    SELECT EXISTS (
        SELECT 1 FROM pg_constraint p
         WHERE p.conrelid = rate_table AND p.contype = 'p'
           AND p.conkey = ARRAY[
               (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = rate_table AND a.attname = 'bucket'),
               (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = rate_table AND a.attname = 'subject_hash')
           ]::SMALLINT[]
    ) INTO has_expected_primary_key;
    IF NOT has_expected_columns OR NOT has_expected_primary_key THEN
        RAISE EXCEPTION 'impacta.auth_rate_limits has an unexpected schema; review it before migration';
    END IF;

    IF rate_owner = (SELECT oid FROM pg_roles WHERE rolname = current_user) THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS auth_rate_limits_window_started_idx ON impacta.auth_rate_limits (window_started_at)';
        EXECUTE 'REVOKE ALL ON impacta.auth_rate_limits FROM PUBLIC, impacta_app, impacta_media';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON impacta.auth_rate_limits TO impacta_auth';
    ELSE
        IF NOT has_table_privilege('impacta_auth', rate_table, 'SELECT,INSERT,UPDATE,DELETE')
           OR has_table_privilege('impacta_app', rate_table, 'SELECT,INSERT,UPDATE,DELETE')
           OR has_table_privilege('impacta_media', rate_table, 'SELECT,INSERT,UPDATE,DELETE')
           OR EXISTS (
               SELECT 1
                 FROM pg_class c
                 CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
                WHERE c.oid = rate_table AND acl.grantee = 0
                  AND acl.privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
           ) OR EXISTS (
               SELECT 1
                 FROM pg_class c
                 CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) acl
                WHERE c.oid = rate_table
                  AND acl.grantee NOT IN (rate_owner, (SELECT oid FROM pg_roles WHERE rolname = 'impacta_auth'))
           ) THEN
            RAISE EXCEPTION 'impacta.auth_rate_limits is owned by another role and its runtime grants are not sufficiently restricted';
        END IF;
    END IF;
END;
$auth_rate_limit_setup$;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('049_persistent_auth_rate_limits.sql', '7fc51c3f10a3a78bf92c369bdac1e0c7a47727a6bfc687f7d720bb3ae1e68775');

-- Migration: 050_personalized_feed_filters.sql
BEGIN;

ALTER TABLE impacta.user_preferences
  ADD COLUMN IF NOT EXISTS feed_filters JSONB NOT NULL DEFAULT '{"categories":[]}'::jsonb;

DO $feed_filter_constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'impacta.user_preferences'::regclass
       AND conname = 'ck_user_preferences_feed_filters_object'
  ) THEN
    ALTER TABLE impacta.user_preferences
      ADD CONSTRAINT ck_user_preferences_feed_filters_object
      CHECK (jsonb_typeof(feed_filters) = 'object');
  END IF;
END
$feed_filter_constraint$;

GRANT SELECT (feed_filters) ON impacta.user_preferences TO impacta_app;
GRANT INSERT (user_id, feed_filters) ON impacta.user_preferences TO impacta_app;
GRANT UPDATE (feed_filters) ON impacta.user_preferences TO impacta_app;

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('050_personalized_feed_filters.sql', 'c1732c518d14004ad82fbe28094167c806e7b5a5051754d7beaba26bc704feee');

-- Migration: 051_jobs_marketplace.sql
BEGIN;

CREATE TABLE impacta.jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_by UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    employer_name VARCHAR(180) NOT NULL CHECK (length(btrim(employer_name)) BETWEEN 2 AND 180),
    employer_website TEXT,
    employer_location VARCHAR(180),
    employer_verified BOOLEAN NOT NULL DEFAULT FALSE,
    employer_verified_at TIMESTAMPTZ,
    title VARCHAR(180) NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 180),
    category VARCHAR(120) NOT NULL CHECK (length(btrim(category)) BETWEEN 2 AND 120),
    job_type VARCHAR(32) NOT NULL CHECK (job_type IN (
        'full_time', 'part_time', 'internship_professional', 'internship_curricular',
        'apprenticeship', 'volunteer'
    )),
    work_mode VARCHAR(16) NOT NULL CHECK (work_mode IN ('onsite', 'hybrid', 'remote')),
    city VARCHAR(120),
    province VARCHAR(120),
    description TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 30 AND 12000),
    requirements TEXT NOT NULL DEFAULT '' CHECK (length(requirements) <= 8000),
    compensation VARCHAR(180) NOT NULL CHECK (length(btrim(compensation)) BETWEEN 2 AND 180),
    internship_duration VARCHAR(120),
    application_method VARCHAR(12) NOT NULL DEFAULT 'internal' CHECK (application_method IN ('internal', 'external')),
    apply_url TEXT,
    application_deadline DATE NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'paused', 'closed')),
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_jobs_external_url CHECK (
        (application_method = 'internal' AND apply_url IS NULL)
        OR (application_method = 'external' AND apply_url IS NOT NULL)
    ),
    CONSTRAINT ck_jobs_employer_verification CHECK (
        (employer_verified = FALSE AND employer_verified_at IS NULL)
        OR (employer_verified = TRUE AND employer_verified_at IS NOT NULL)
    ),
    CONSTRAINT ck_jobs_published_timestamp CHECK ((status = 'draft') OR published_at IS NOT NULL)
);

CREATE INDEX jobs_public_listing_idx
    ON impacta.jobs (published_at DESC, id DESC)
    WHERE status = 'published';
CREATE INDEX jobs_filter_idx
    ON impacta.jobs (job_type, work_mode, province, published_at DESC)
    WHERE status = 'published';

CREATE TABLE impacta.job_saved (
    job_id UUID NOT NULL REFERENCES impacta.jobs(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (job_id, user_id)
);
CREATE INDEX job_saved_user_idx ON impacta.job_saved (user_id, saved_at DESC);

CREATE TABLE impacta.job_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES impacta.jobs(id) ON DELETE RESTRICT,
    applicant_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    application_method VARCHAR(12) NOT NULL CHECK (application_method IN ('internal', 'external')),
    candidate_name VARCHAR(150),
    candidate_email CITEXT,
    candidate_major VARCHAR(200),
    candidate_institution VARCHAR(180),
    cover_letter TEXT CHECK (length(cover_letter) <= 4000),
    resume_media_id UUID REFERENCES impacta.media_assets(id) ON DELETE SET NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'applied'
        CHECK (status IN ('applied', 'under_review', 'interview', 'offer', 'rejected', 'withdrawn')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_job_applications_submission_data CHECK (
        (application_method = 'internal' AND candidate_name IS NOT NULL AND candidate_email IS NOT NULL)
        OR (application_method = 'external' AND candidate_name IS NULL AND candidate_email IS NULL
            AND candidate_major IS NULL AND candidate_institution IS NULL
            AND cover_letter IS NULL AND resume_media_id IS NULL)
    ),
    CONSTRAINT uq_job_applications_job_applicant UNIQUE (job_id, applicant_id)
);
CREATE INDEX job_applications_candidate_idx
    ON impacta.job_applications (applicant_id, created_at DESC);
CREATE INDEX job_applications_job_status_idx
    ON impacta.job_applications (job_id, status, created_at DESC);

CREATE TABLE impacta.job_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES impacta.jobs(id) ON DELETE RESTRICT,
    reporter_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE RESTRICT,
    reason VARCHAR(24) NOT NULL CHECK (reason IN ('fraud', 'inaccurate', 'discriminatory', 'broken_link', 'other')),
    description VARCHAR(2000),
    status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    CONSTRAINT ck_job_reports_review CHECK (
        (status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL)
        OR (status <> 'pending' AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)
    ),
    CONSTRAINT uq_job_reports_reporter_job UNIQUE (job_id, reporter_id)
);
CREATE INDEX job_reports_pending_idx ON impacta.job_reports (created_at DESC) WHERE status = 'pending';

CREATE TRIGGER jobs_touch_updated_at
BEFORE UPDATE ON impacta.jobs
FOR EACH ROW EXECUTE FUNCTION impacta.touch_updated_at();
CREATE TRIGGER job_applications_touch_updated_at
BEFORE UPDATE ON impacta.job_applications
FOR EACH ROW EXECUTE FUNCTION impacta.touch_updated_at();

ALTER TABLE impacta.jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY jobs_read_published_or_admin ON impacta.jobs
    FOR SELECT TO impacta_app
    USING (
        (status = 'published' AND (application_deadline IS NULL OR application_deadline >= CURRENT_DATE))
        OR impacta.has_privileged_role('admin')
        OR EXISTS (
            SELECT 1 FROM impacta.job_applications a
             WHERE a.job_id = jobs.id AND a.applicant_id = impacta.current_request_user_id()
        )
        OR EXISTS (
            SELECT 1 FROM impacta.job_saved s
             WHERE s.job_id = jobs.id AND s.user_id = impacta.current_request_user_id()
        )
    );
CREATE POLICY jobs_create_admin ON impacta.jobs
    FOR INSERT TO impacta_app
    WITH CHECK (created_by = impacta.current_request_user_id() AND impacta.has_privileged_role('admin'));
CREATE POLICY jobs_update_admin ON impacta.jobs
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.job_saved ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_saved_read_self ON impacta.job_saved
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id());
CREATE POLICY job_saved_create_self ON impacta.job_saved
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND EXISTS (
            SELECT 1 FROM impacta.jobs j
            WHERE j.id = job_id AND j.status = 'published'
              AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)
        )
    );
CREATE POLICY job_saved_remove_self ON impacta.job_saved
    FOR DELETE TO impacta_app
    USING (user_id = impacta.current_request_user_id());

ALTER TABLE impacta.job_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_applications_read_candidate_or_admin ON impacta.job_applications
    FOR SELECT TO impacta_app
    USING (applicant_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY job_applications_create_candidate ON impacta.job_applications
    FOR INSERT TO impacta_app
    WITH CHECK (
        applicant_id = impacta.current_request_user_id()
        AND status = 'applied'
        AND EXISTS (
            SELECT 1 FROM impacta.jobs j
            WHERE j.id = job_id AND j.status = 'published'
              AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)
              AND j.application_method = job_applications.application_method
        )
        AND (application_method <> 'internal' OR resume_media_id IS NULL OR EXISTS (
            SELECT 1 FROM impacta.media_assets m
            WHERE m.id = resume_media_id AND m.uploaded_by = applicant_id
              AND m.status = 'ready' AND m.access_scope = 'private'
              AND m.requested_scope = 'private' AND m.mime_type = 'application/pdf'
              AND m.size_bytes <= 5242880
        ))
    );
CREATE POLICY job_applications_candidate_withdraw ON impacta.job_applications
    FOR UPDATE TO impacta_app
    USING (applicant_id = impacta.current_request_user_id())
    WITH CHECK (applicant_id = impacta.current_request_user_id() AND status = 'withdrawn');
CREATE POLICY job_applications_update_admin ON impacta.job_applications
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.job_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY job_reports_read_admin ON impacta.job_reports
    FOR SELECT TO impacta_app
    USING (impacta.has_privileged_role('admin'));
CREATE POLICY job_reports_create_self ON impacta.job_reports
    FOR INSERT TO impacta_app
    WITH CHECK (
        reporter_id = impacta.current_request_user_id()
        AND status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL
        AND EXISTS (SELECT 1 FROM impacta.jobs j WHERE j.id = job_id AND j.status = 'published')
    );
CREATE POLICY job_reports_review_admin ON impacta.job_reports
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

GRANT SELECT ON impacta.jobs TO impacta_app;
GRANT INSERT (created_by, employer_name, employer_website, employer_location, employer_verified,
    employer_verified_at, title, category, job_type, work_mode, city, province, description,
    requirements, compensation, internship_duration, application_method, apply_url,
    application_deadline, status, published_at) ON impacta.jobs TO impacta_app;
GRANT UPDATE (status) ON impacta.jobs TO impacta_app;

GRANT SELECT ON impacta.job_saved TO impacta_app;
GRANT INSERT (job_id, user_id) ON impacta.job_saved TO impacta_app;
GRANT DELETE ON impacta.job_saved TO impacta_app;

GRANT SELECT ON impacta.job_applications TO impacta_app;
GRANT INSERT (job_id, applicant_id, application_method, candidate_name, candidate_email,
    candidate_major, candidate_institution, cover_letter, resume_media_id, status)
    ON impacta.job_applications TO impacta_app;
GRANT UPDATE (status) ON impacta.job_applications TO impacta_app;

GRANT SELECT ON impacta.job_reports TO impacta_app;
GRANT INSERT (job_id, reporter_id, reason, description, status) ON impacta.job_reports TO impacta_app;
GRANT UPDATE (status, reviewed_at, reviewed_by) ON impacta.job_reports TO impacta_app;

CREATE FUNCTION impacta.get_job_application_resume(target_application_id UUID)
RETURNS TABLE (storage_key TEXT, original_filename VARCHAR(255), mime_type VARCHAR(120))
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
AS $$
    SELECT m.storage_key, m.original_filename, m.mime_type
      FROM impacta.job_applications ja
      JOIN impacta.media_assets m ON m.id = ja.resume_media_id
     WHERE ja.id = target_application_id
       AND ja.application_method = 'internal'
       AND m.status = 'ready' AND m.access_scope = 'private'
       AND impacta.has_privileged_role('admin')
$$;
REVOKE ALL ON FUNCTION impacta.get_job_application_resume(UUID)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_job_application_resume(UUID) TO impacta_app;

COMMENT ON TABLE impacta.jobs IS 'Vagas e estágios aprovados pela administração, com publicação autenticada e prazo explícito.';
COMMENT ON TABLE impacta.job_applications IS 'Candidaturas privadas: apenas a pessoa candidata e a administração podem consultar os dados submetidos.';
COMMENT ON TABLE impacta.job_reports IS 'Denúncias privadas de vagas para análise administrativa.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('051_jobs_marketplace.sql', '2ddee1159442aff9895140d9cca7a03f4c86f76d73e08cc87ab572b4106a91aa');

-- Migration: 052_daily_learning_games.sql
BEGIN;

CREATE TABLE IF NOT EXISTS impacta.game_preferences (
    user_id UUID PRIMARY KEY REFERENCES impacta.users(id) ON DELETE CASCADE,
    leaderboard_opt_in BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS impacta.game_attempts (
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    game_date DATE NOT NULL,
    game_type VARCHAR(12) NOT NULL CHECK (game_type IN ('quiz', 'logic')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    completed_at TIMESTAMPTZ,
    question_count SMALLINT NOT NULL CHECK (question_count BETWEEN 1 AND 10),
    answers JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(answers) = 'array'),
    score SMALLINT CHECK (score BETWEEN 0 AND 1000),
    correct_count SMALLINT CHECK (correct_count BETWEEN 0 AND question_count),
    duration_ms INTEGER CHECK (duration_ms BETWEEN 0 AND 86400000),
    PRIMARY KEY (user_id, game_date, game_type),
    CONSTRAINT ck_game_attempt_completion CHECK (
        (completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND duration_ms IS NULL)
        OR
        (completed_at IS NOT NULL AND score IS NOT NULL AND correct_count IS NOT NULL
         AND duration_ms IS NOT NULL AND completed_at >= started_at)
    )
);

CREATE INDEX IF NOT EXISTS game_attempts_daily_leaderboard_idx
    ON impacta.game_attempts (game_date DESC, game_type, score DESC, duration_ms ASC)
    WHERE completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS game_attempts_player_history_idx
    ON impacta.game_attempts (user_id, game_type, game_date DESC)
    WHERE completed_at IS NOT NULL;

-- A base local pode já conter estas tabelas, por exemplo após uma preparação
-- manual no pgAdmin. Recusa um esquema incompatível em vez de o sobrescrever.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_preferences'::regclass
           AND conname = 'game_preferences_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_preferences'::regclass
           AND conname = 'game_preferences_user_id_fkey' AND contype = 'f'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'game_attempts_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'game_attempts_user_id_fkey' AND contype = 'f'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'ck_game_attempt_completion' AND contype = 'c'
    ) THEN
        RAISE EXCEPTION 'Existing game tables do not match migration 052; no data was changed.';
    END IF;
END
$$;

ALTER TABLE impacta.game_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_preferences_read_self_or_opted_in ON impacta.game_preferences;
DROP POLICY IF EXISTS game_preferences_create_self ON impacta.game_preferences;
DROP POLICY IF EXISTS game_preferences_update_self ON impacta.game_preferences;
CREATE POLICY game_preferences_read_self_or_opted_in ON impacta.game_preferences
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR leaderboard_opt_in = TRUE);
CREATE POLICY game_preferences_create_self ON impacta.game_preferences
    FOR INSERT TO impacta_app
    WITH CHECK (user_id = impacta.current_request_user_id());
CREATE POLICY game_preferences_update_self ON impacta.game_preferences
    FOR UPDATE TO impacta_app
    USING (user_id = impacta.current_request_user_id())
    WITH CHECK (user_id = impacta.current_request_user_id());

ALTER TABLE impacta.game_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_attempts_read_self_or_leaderboard ON impacta.game_attempts;
DROP POLICY IF EXISTS game_attempts_create_self ON impacta.game_attempts;
DROP POLICY IF EXISTS game_attempts_update_own_unfinished ON impacta.game_attempts;
CREATE POLICY game_attempts_read_self_or_leaderboard ON impacta.game_attempts
    FOR SELECT TO impacta_app
    USING (
        user_id = impacta.current_request_user_id()
        OR (
            completed_at IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM impacta.game_preferences preference
                 WHERE preference.user_id = game_attempts.user_id
                   AND preference.leaderboard_opt_in = TRUE
            )
        )
    );
CREATE POLICY game_attempts_create_self ON impacta.game_attempts
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND completed_at IS NULL AND score IS NULL AND correct_count IS NULL AND duration_ms IS NULL
        AND answers = '[]'::jsonb
    );
CREATE POLICY game_attempts_update_own_unfinished ON impacta.game_attempts
    FOR UPDATE TO impacta_app
    USING (user_id = impacta.current_request_user_id() AND completed_at IS NULL)
    WITH CHECK (user_id = impacta.current_request_user_id());

REVOKE ALL ON TABLE impacta.game_preferences, impacta.game_attempts FROM PUBLIC;

GRANT SELECT (user_id, leaderboard_opt_in) ON impacta.game_preferences TO impacta_app;
GRANT INSERT (user_id, leaderboard_opt_in) ON impacta.game_preferences TO impacta_app;
GRANT UPDATE (leaderboard_opt_in) ON impacta.game_preferences TO impacta_app;

GRANT SELECT (user_id, game_date, game_type, started_at, completed_at, question_count,
    answers, score, correct_count, duration_ms) ON impacta.game_attempts TO impacta_app;
GRANT INSERT (user_id, game_date, game_type, question_count) ON impacta.game_attempts TO impacta_app;
GRANT UPDATE (answers, completed_at, score, correct_count, duration_ms)
    ON impacta.game_attempts TO impacta_app;

COMMENT ON TABLE impacta.game_attempts IS 'Tentativas dos desafios educativos diários; uma tentativa por pessoa, dia e jogo.';
COMMENT ON TABLE impacta.game_preferences IS 'Controla a participação voluntária nas classificações públicas dos jogos.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('052_daily_learning_games.sql', 'fd2555ba1f14c2be724afe4c40d7d5406949ecd2bc09f43c275805009e902a05');

-- Migration: 053_admin_game_question_bank.sql
BEGIN;

CREATE TABLE IF NOT EXISTS impacta.game_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stable_key VARCHAR(80) NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
    topic VARCHAR(80) NOT NULL CHECK (length(btrim(topic)) BETWEEN 2 AND 80),
    prompt VARCHAR(500) NOT NULL CHECK (length(btrim(prompt)) BETWEEN 8 AND 500),
    options JSONB NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) = 4),
    correct_index SMALLINT NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
    explanation VARCHAR(1200) NOT NULL CHECK (length(btrim(explanation)) BETWEEN 3 AND 1200),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS game_questions_active_key_idx
    ON impacta.game_questions (is_active, stable_key);

CREATE TABLE IF NOT EXISTS impacta.game_attempt_challenge_snapshots (
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    game_date DATE NOT NULL,
    game_type VARCHAR(12) NOT NULL CHECK (game_type = 'quiz'),
    question_snapshot JSONB NOT NULL CHECK (jsonb_typeof(question_snapshot) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, game_date, game_type)
);

INSERT INTO impacta.game_questions (stable_key, topic, prompt, options, correct_index, explanation, is_active)
VALUES
    ('db-primary-key', 'Tecnologia', 'Numa tabela relacional, para que serve principalmente uma chave primária?', '["Identificar cada registo de forma única","Ordenar automaticamente todas as colunas","Encriptar os dados da tabela","Criar uma cópia de segurança"]'::jsonb, 0, 'A chave primária identifica cada registo e não pode repetir-se.', TRUE),
    ('http-404', 'Tecnologia', 'O que indica normalmente uma resposta HTTP 404?', '["O recurso pedido não foi encontrado","A ligação foi encriptada","O servidor concluiu uma cópia de segurança","O utilizador iniciou sessão"]'::jsonb, 0, 'O código 404 indica que o servidor não encontrou o recurso pedido.', TRUE),
    ('binary-1010', 'Tecnologia', 'Qual é o valor decimal do número binário 1010?', '["10","8","12","14"]'::jsonb, 0, '1010₂ = 1×8 + 0×4 + 1×2 + 0×1 = 10.', TRUE),
    ('ram-memory', 'Tecnologia', 'Qual destas memórias perde normalmente os dados quando o computador é desligado?', '["RAM","SSD","Disco rígido","Memória USB"]'::jsonb, 0, 'A RAM é volátil: mantém os dados enquanto recebe energia.', TRUE),
    ('https-purpose', 'Tecnologia', 'Qual é uma função importante do HTTPS?', '["Proteger a comunicação entre o navegador e o servidor","Impedir todos os erros num site","Aumentar o espaço do disco","Substituir a palavra-passe do utilizador"]'::jsonb, 0, 'HTTPS usa TLS para proteger a comunicação e ajudar a confirmar a identidade do servidor.', TRUE),
    ('sql-select', 'Tecnologia', 'Que comando SQL é usado para consultar dados?', '["SELECT","RENAME","PAINT","CONNECT"]'::jsonb, 0, 'SELECT lê linhas e colunas de uma ou mais tabelas.', TRUE),
    ('percent-15', 'Matemática', 'Quanto é 15% de 200?', '["30","15","20","35"]'::jsonb, 0, '15% de 200 é 0,15 × 200 = 30.', TRUE),
    ('fraction-34', 'Matemática', 'A que número decimal corresponde 3/4?', '["0,75","0,34","1,25","0,25"]'::jsonb, 0, '3 dividido por 4 é igual a 0,75.', TRUE),
    ('rectangle-area', 'Matemática', 'Como se calcula a área de um rectângulo?', '["Comprimento × largura","Comprimento + largura","2 × comprimento + largura","Comprimento ÷ largura"]'::jsonb, 0, 'A área de um rectângulo é o produto do comprimento pela largura.', TRUE),
    ('mean-value', 'Matemática', 'Qual é a média aritmética de 4, 6 e 8?', '["6","5","7","18"]'::jsonb, 0, 'Somamos os valores e dividimos pela quantidade: (4 + 6 + 8) ÷ 3 = 6.', TRUE),
    ('inflation', 'Economia', 'O que descreve melhor a inflação?', '["A subida generalizada dos preços ao longo do tempo","A redução de todas as taxas de juro","O aumento da produção de uma única empresa","A troca de uma moeda por outra"]'::jsonb, 0, 'Inflação é o aumento sustentado do nível geral de preços, que reduz o poder de compra.', TRUE),
    ('opportunity-cost', 'Economia', 'Em economia, o custo de oportunidade é…', '["O valor da melhor alternativa de que se abdica","O preço mais alto de um produto","O total de impostos pagos por uma empresa","O custo de transportar mercadorias"]'::jsonb, 0, 'Escolher uma opção significa abdicar da melhor alternativa disponível.', TRUE),
    ('gdp', 'Economia', 'O que procura medir o Produto Interno Bruto (PIB)?', '["O valor dos bens e serviços finais produzidos no país num período","A quantidade de dinheiro guardada pelos bancos","O número de empresas registadas","A soma das exportações sem as importações"]'::jsonb, 0, 'O PIB mede o valor da produção final realizada dentro de um país num período.', TRUE),
    ('demand', 'Economia', 'Mantendo outros factores iguais, o que tende a acontecer à quantidade procurada quando o preço sobe?', '["Tende a diminuir","Tende sempre a duplicar","Não pode mudar","Transforma-se em oferta"]'::jsonb, 0, 'Pela lei da procura, um preço mais alto tende a reduzir a quantidade procurada.', TRUE),
    ('presumption-innocence', 'Cidadania e Direito', 'O que significa a presunção de inocência?', '["A pessoa é considerada inocente até a culpa ser legalmente provada","Qualquer acusação deve ser automaticamente aceite","Apenas testemunhas podem recorrer ao tribunal","Uma investigação termina sempre sem julgamento"]'::jsonb, 0, 'A presunção de inocência protege a pessoa acusada até que a culpa seja provada segundo a lei.', TRUE),
    ('data-minimization', 'Cidadania e Direito', 'Ao recolher dados pessoais, qual é uma prática prudente?', '["Recolher apenas os dados necessários para a finalidade explicada","Pedir todos os dados possíveis, mesmo sem uso previsto","Publicar os dados para facilitar o acesso","Guardar palavras-passe em texto simples"]'::jsonb, 0, 'A minimização de dados reduz exposição e limita a recolha ao que é necessário.', TRUE),
    ('angola-independence', 'Angola', 'Em que data Angola proclamou a independência?', '["11 de Novembro de 1975","4 de Fevereiro de 1961","25 de Abril de 1974","17 de Setembro de 1979"]'::jsonb, 0, 'A independência de Angola foi proclamada a 11 de Novembro de 1975.', TRUE),
    ('angola-capital', 'Angola', 'Qual é a capital de Angola?', '["Luanda","Huambo","Benguela","Lubango"]'::jsonb, 0, 'Luanda é a capital de Angola.', TRUE),
    ('photosynthesis', 'Ciências', 'Que processo permite às plantas usar luz para produzir açúcares?', '["Fotossíntese","Fermentação","Condensação","Erosão"]'::jsonb, 0, 'Na fotossíntese, as plantas usam luz, água e dióxido de carbono para produzir açúcares.', TRUE),
    ('water-formula', 'Ciências', 'Qual é a fórmula química da água?', '["H₂O","CO₂","NaCl","O₂"]'::jsonb, 0, 'Cada molécula de água contém dois átomos de hidrogénio e um de oxigénio.', TRUE),
    ('earth-rotation', 'Ciências', 'Que movimento da Terra explica a alternância entre dia e noite?', '["A rotação em torno do próprio eixo","A translação em torno do Sol","A mudança das estações","A inclinação da Lua"]'::jsonb, 0, 'A Terra roda sobre o próprio eixo aproximadamente uma vez a cada 24 horas.', TRUE),
    ('scientific-control', 'Ciências', 'Num ensaio, porque é útil manter constantes as variáveis que não estão a ser estudadas?', '["Para perceber melhor o efeito da variável que está a ser testada","Para garantir que todos os resultados serão iguais","Para evitar registar observações","Para substituir a hipótese por uma opinião"]'::jsonb, 0, 'Controlar outras variáveis ajuda a relacionar o resultado com o factor que está a ser testado.', TRUE),
    ('source-evaluation', 'Literacia', 'Qual é a melhor primeira atitude ao encontrar uma afirmação surpreendente na internet?', '["Confirmar a fonte e procurar confirmação independente","Partilhar imediatamente com toda a gente","Confiar apenas no número de gostos","Assumir que uma imagem prova a afirmação"]'::jsonb, 0, 'Verificar autoria, data e fontes independentes ajuda a avaliar a fiabilidade da informação.', TRUE),
    ('password-security', 'Literacia digital', 'Qual destas opções protege melhor as contas online?', '["Usar palavras-passe únicas e activar autenticação em dois factores","Reutilizar a mesma palavra-passe em todos os sites","Enviar a palavra-passe por mensagem","Guardar a palavra-passe num comentário público"]'::jsonb, 0, 'Palavras-passe únicas limitam o impacto de fugas; a autenticação em dois factores acrescenta uma camada de protecção.', TRUE)
ON CONFLICT (stable_key) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_stable_key_key' AND contype = 'u'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_correct_index_check' AND contype = 'c'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_questions'::regclass
          AND conname = 'game_questions_options_check' AND contype = 'c'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_attempt_challenge_snapshots'::regclass
          AND conname = 'game_attempt_challenge_snapshots_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'impacta.game_attempt_challenge_snapshots'::regclass
          AND conname = 'game_attempt_challenge_snapshots_user_id_fkey' AND contype = 'f'
    ) THEN
        RAISE EXCEPTION 'Existing game question tables do not match migration 053; no data was changed.';
    END IF;
END
$$;

ALTER TABLE impacta.game_questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_questions_read_active_or_admin ON impacta.game_questions;
DROP POLICY IF EXISTS game_questions_admin_insert ON impacta.game_questions;
DROP POLICY IF EXISTS game_questions_admin_update ON impacta.game_questions;
CREATE POLICY game_questions_read_active_or_admin ON impacta.game_questions
    FOR SELECT TO impacta_app
    USING (is_active = TRUE OR impacta.has_privileged_role('admin'));
CREATE POLICY game_questions_admin_insert ON impacta.game_questions
    FOR INSERT TO impacta_app
    WITH CHECK (impacta.has_privileged_role('admin'));
CREATE POLICY game_questions_admin_update ON impacta.game_questions
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

ALTER TABLE impacta.game_attempt_challenge_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_attempt_challenge_snapshots_read_self ON impacta.game_attempt_challenge_snapshots;
DROP POLICY IF EXISTS game_attempt_challenge_snapshots_create_self ON impacta.game_attempt_challenge_snapshots;
CREATE POLICY game_attempt_challenge_snapshots_read_self ON impacta.game_attempt_challenge_snapshots
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id());
CREATE POLICY game_attempt_challenge_snapshots_create_self ON impacta.game_attempt_challenge_snapshots
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND game_type = 'quiz'
        AND EXISTS (
            SELECT 1 FROM impacta.game_attempts attempt
             WHERE attempt.user_id = game_attempt_challenge_snapshots.user_id
               AND attempt.game_date = game_attempt_challenge_snapshots.game_date
               AND attempt.game_type = game_attempt_challenge_snapshots.game_type
               AND attempt.question_count = 5
        )
    );

GRANT SELECT (id, stable_key, topic, prompt, options, correct_index, explanation,
    is_active, created_by, updated_by, created_at, updated_at)
    ON impacta.game_questions TO impacta_app;
GRANT INSERT (topic, prompt, options, correct_index, explanation, is_active, created_by, updated_by)
    ON impacta.game_questions TO impacta_app;
GRANT UPDATE (topic, prompt, options, correct_index, explanation, is_active, updated_by, updated_at)
    ON impacta.game_questions TO impacta_app;

GRANT SELECT (user_id, game_date, game_type, question_snapshot, created_at)
    ON impacta.game_attempt_challenge_snapshots TO impacta_app;
GRANT INSERT (user_id, game_date, game_type, question_snapshot)
    ON impacta.game_attempt_challenge_snapshots TO impacta_app;

COMMENT ON TABLE impacta.game_questions IS 'Banco de perguntas educativas gerido pela administração.';
COMMENT ON TABLE impacta.game_attempt_challenge_snapshots IS 'Cópia imutável do desafio e das respostas para preservar cada tentativa diária.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('053_admin_game_question_bank.sql', '3e836b925943ce151c932de8ee5cc0cf01be432b81112c7b13ccdbed8b56376c');

-- Migration: 054_platform_suggestions_admin_audit.sql
BEGIN;

ALTER TABLE impacta.administrative_audit_log
    DROP CONSTRAINT IF EXISTS administrative_audit_log_target_type_check;
ALTER TABLE impacta.administrative_audit_log
    ADD CONSTRAINT administrative_audit_log_target_type_check CHECK (
        target_type IN (
            'user','post','comment','community','report','institution','role',
            'announcement','game_question','job','job_application','job_report','suggestion'
        )
    );

CREATE TABLE IF NOT EXISTS impacta.platform_suggestions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES impacta.users(id) ON DELETE CASCADE,
    category VARCHAR(24) NOT NULL CHECK (category IN ('feature','improvement','bug','education','other')),
    title VARCHAR(160) NOT NULL CHECK (length(btrim(title)) BETWEEN 5 AND 160),
    description VARCHAR(3000) NOT NULL CHECK (length(btrim(description)) BETWEEN 20 AND 3000),
    status VARCHAR(16) NOT NULL DEFAULT 'new'
        CHECK (status IN ('new','in_review','accepted','rejected','implemented')),
    admin_note VARCHAR(2000) CHECK (admin_note IS NULL OR length(btrim(admin_note)) <= 2000),
    reviewed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_platform_suggestions_review_state CHECK (
        (status = 'new' AND reviewed_at IS NULL)
        OR (status <> 'new' AND reviewed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS platform_suggestions_queue_idx
    ON impacta.platform_suggestions (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS platform_suggestions_user_idx
    ON impacta.platform_suggestions (user_id, created_at DESC, id DESC);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.platform_suggestions'::regclass
           AND conname = 'platform_suggestions_pkey' AND contype = 'p'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.platform_suggestions'::regclass
           AND conname = 'platform_suggestions_user_id_fkey' AND contype = 'f'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.platform_suggestions'::regclass
           AND conname = 'ck_platform_suggestions_review_state' AND contype = 'c'
    ) THEN
        RAISE EXCEPTION 'Existing platform suggestions table does not match migration 054; no data was changed.';
    END IF;
END
$$;

ALTER TABLE impacta.platform_suggestions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_suggestions_read_own_or_admin ON impacta.platform_suggestions;
DROP POLICY IF EXISTS platform_suggestions_create_own ON impacta.platform_suggestions;
DROP POLICY IF EXISTS platform_suggestions_update_admin ON impacta.platform_suggestions;
CREATE POLICY platform_suggestions_read_own_or_admin ON impacta.platform_suggestions
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY platform_suggestions_create_own ON impacta.platform_suggestions
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND status = 'new' AND reviewed_by IS NULL AND reviewed_at IS NULL AND admin_note IS NULL
    );
CREATE POLICY platform_suggestions_update_admin ON impacta.platform_suggestions
    FOR UPDATE TO impacta_app
    USING (impacta.has_privileged_role('admin'))
    WITH CHECK (impacta.has_privileged_role('admin'));

REVOKE ALL ON TABLE impacta.platform_suggestions FROM PUBLIC;
GRANT SELECT (id, user_id, category, title, description, status, admin_note, reviewed_by,
    reviewed_at, created_at, updated_at) ON impacta.platform_suggestions TO impacta_app;
GRANT INSERT (user_id, category, title, description) ON impacta.platform_suggestions TO impacta_app;
GRANT UPDATE (status, admin_note, reviewed_by, reviewed_at, updated_at)
    ON impacta.platform_suggestions TO impacta_app;

COMMENT ON TABLE impacta.platform_suggestions IS
    'Sugestões submetidas por utilizadores e fila de análise da administração.';
COMMENT ON COLUMN impacta.platform_suggestions.admin_note IS
    'Resposta visível ao autor da sugestão.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('054_platform_suggestions_admin_audit.sql', '98ee947e2b64615c47e49d75ead13fdce9e22f6cf10736f449fe2d26e6d6b52d');

-- Migration: 055_expanded_daily_game_types.sql
BEGIN;

ALTER TABLE impacta.game_attempts
    DROP CONSTRAINT IF EXISTS game_attempts_game_type_check;
ALTER TABLE impacta.game_attempts
    ADD CONSTRAINT game_attempts_game_type_check CHECK (
        game_type IN ('quiz', 'logic', 'sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens')
    );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'impacta.game_attempts'::regclass
           AND conname = 'game_attempts_game_type_check' AND contype = 'c'
    ) THEN
        RAISE EXCEPTION 'Daily game types constraint was not installed.';
    END IF;
END
$$;

COMMENT ON COLUMN impacta.game_attempts.game_type IS
    'Daily game key: quiz, logic, sumbreak, zip, patches, sudoku, tango or queens.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('055_expanded_daily_game_types.sql', 'fdd6ffeca226bbb28ecdecb5b5c0a1cfef8384caaccf272024dadd4e55a935c8');

-- Migration: 056_external_job_application_routes.sql
BEGIN;

ALTER TABLE impacta.jobs
    ADD COLUMN IF NOT EXISTS apply_email VARCHAR(254);
ALTER TABLE impacta.jobs
    ALTER COLUMN application_method SET DEFAULT 'external';

ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_external_url;
ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_application_route;
ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_application_email;
ALTER TABLE impacta.jobs
    DROP CONSTRAINT IF EXISTS ck_jobs_internal_application_owner;

-- Move legacy in-platform listings to direct employer contact. Use a verified
-- HTTPS employer site or an address explicitly present in the announcement.
UPDATE impacta.jobs
   SET apply_email = COALESCE(
           apply_email,
           lower(substring(description FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})')),
           lower(substring(requirements FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})'))
       ),
       apply_url = COALESCE(
           apply_url,
           CASE WHEN employer_website ~* '^https://' THEN employer_website END
       ),
       application_method = 'external',
       status = CASE
           WHEN status = 'published'
            AND COALESCE(apply_url, CASE WHEN employer_website ~* '^https://' THEN employer_website END) IS NULL
            AND COALESCE(
                apply_email,
                lower(substring(description FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})')),
                lower(substring(requirements FROM '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})'))
            ) IS NULL
           THEN 'paused'
           ELSE status
       END
 WHERE application_method = 'internal'
   AND lower(btrim(employer_name)) <> 'impactaao';

ALTER TABLE impacta.jobs
    ADD CONSTRAINT ck_jobs_application_route CHECK (
        (application_method = 'internal' AND lower(btrim(employer_name)) = 'impactaao'
            AND apply_url IS NULL AND apply_email IS NULL)
        OR application_method = 'external'
    );
ALTER TABLE impacta.jobs
    ADD CONSTRAINT ck_jobs_application_email CHECK (
        apply_email IS NULL OR (
            length(apply_email) BETWEEN 6 AND 254
            AND apply_email = lower(btrim(apply_email))
            AND apply_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        )
    );
DROP POLICY IF EXISTS job_applications_create_candidate ON impacta.job_applications;
CREATE POLICY job_applications_create_candidate ON impacta.job_applications
    FOR INSERT TO impacta_app
    WITH CHECK (
        applicant_id = impacta.current_request_user_id()
        AND status = 'applied'
        AND application_method = 'internal'
        AND EXISTS (
            SELECT 1 FROM impacta.jobs j
            WHERE j.id = job_id AND j.status = 'published'
              AND (j.application_deadline IS NULL OR j.application_deadline >= CURRENT_DATE)
              AND j.application_method = 'internal'
              AND lower(btrim(j.employer_name)) = 'impactaao'
        )
        AND (resume_media_id IS NULL OR EXISTS (
            SELECT 1 FROM impacta.media_assets m
            WHERE m.id = resume_media_id AND m.uploaded_by = applicant_id
              AND m.status = 'ready' AND m.access_scope = 'private'
              AND m.requested_scope = 'private' AND m.mime_type = 'application/pdf'
              AND m.size_bytes <= 5242880
        ))
    );

GRANT INSERT (apply_email) ON impacta.jobs TO impacta_app;

COMMENT ON COLUMN impacta.jobs.apply_email IS
    'Email of the recruiting entity for direct external applications; internal applications are reserved for Impactaao.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('056_external_job_application_routes.sql', '285173972b10abee6f6e529d8cf4689dca4aeb531c9b100d0e39bfc975c585a2');

-- Migration: 057_public_game_leaderboard.sql
BEGIN;

CREATE OR REPLACE FUNCTION impacta.get_public_game_leaderboard(
    p_game_type TEXT,
    p_from_date DATE,
    p_to_date DATE,
    p_scope TEXT
)
RETURNS TABLE (
    "position" BIGINT,
    user_id UUID,
    display_name TEXT,
    handle TEXT,
    avatar_media_id UUID,
    user_verified BOOLEAN,
    institution_name TEXT,
    institution_acronym TEXT,
    institution_verified BOOLEAN,
    score INTEGER,
    players_count INTEGER,
    games_played INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
SET row_security = off
AS $$
BEGIN
    IF p_game_type NOT IN ('quiz', 'logic', 'sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens')
       OR p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date
       OR p_scope NOT IN ('players', 'institutions') THEN
        RETURN;
    END IF;

    IF p_scope = 'players' THEN
        RETURN QUERY
        WITH totals AS (
            SELECT a.user_id, SUM(a.score)::INTEGER AS total_score,
                   COUNT(*)::INTEGER AS total_games,
                   SUM(a.duration_ms)::BIGINT AS total_duration
              FROM impacta.game_attempts a
              JOIN impacta.game_preferences preference
                ON preference.user_id = a.user_id
               AND preference.leaderboard_opt_in = TRUE
              JOIN impacta.users u ON u.id = a.user_id
             WHERE a.game_type = p_game_type
               AND a.game_date BETWEEN p_from_date AND p_to_date
               AND a.completed_at IS NOT NULL
               AND u.status = 'active'
               AND u.deleted_at IS NULL
               AND u.account_paused_at IS NULL
               AND u.deletion_requested_at IS NULL
             GROUP BY a.user_id
        ), ranked AS (
            SELECT ROW_NUMBER() OVER (
                       ORDER BY total_score DESC, total_games DESC, total_duration ASC, user_id
                   ) AS rank_position,
                   user_id, total_score, total_games
              FROM totals
        )
        SELECT ranked.rank_position, u.id,
               COALESCE(u.display_name, 'Membro Impactaao')::TEXT,
               COALESCE(u.handle, '')::TEXT,
               u.avatar_media_id, u.is_verified,
               NULL::TEXT, NULL::TEXT, FALSE,
               ranked.total_score, NULL::INTEGER, ranked.total_games
          FROM ranked
          JOIN impacta.users u ON u.id = ranked.user_id
         ORDER BY ranked.rank_position;
        RETURN;
    END IF;

    RETURN QUERY
    WITH eligible AS (
        SELECT a.user_id, a.score, a.duration_ms, u.institution_id
          FROM impacta.game_attempts a
          JOIN impacta.game_preferences preference
            ON preference.user_id = a.user_id
           AND preference.leaderboard_opt_in = TRUE
          JOIN impacta.users u ON u.id = a.user_id
         WHERE a.game_type = p_game_type
           AND a.game_date BETWEEN p_from_date AND p_to_date
           AND a.completed_at IS NOT NULL
           AND u.institution_id IS NOT NULL
           AND u.status = 'active'
           AND u.deleted_at IS NULL
           AND u.account_paused_at IS NULL
           AND u.deletion_requested_at IS NULL
    ), player_totals AS (
        SELECT institution_id, user_id, SUM(score)::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_games,
               SUM(duration_ms)::BIGINT AS total_duration
          FROM eligible
         GROUP BY institution_id, user_id
    ), totals AS (
        SELECT i.id AS institution_id, i.name::TEXT AS name,
               COALESCE(i.acronym, '')::TEXT AS acronym,
               i.is_verified,
               ROUND(AVG(player_totals.total_score))::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_players,
               SUM(player_totals.total_games)::INTEGER AS total_games,
               ROUND(AVG(player_totals.total_duration))::BIGINT AS average_duration
          FROM player_totals
          JOIN impacta.institutions i ON i.id = player_totals.institution_id
         GROUP BY i.id, i.name, i.acronym, i.is_verified
    ), ranked AS (
        SELECT ROW_NUMBER() OVER (
                   ORDER BY total_score DESC, total_players DESC, average_duration ASC, institution_id
               ) AS rank_position,
               name, acronym, is_verified, total_score, total_players, total_games
          FROM totals
    )
    SELECT ranked.rank_position, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID, FALSE,
           ranked.name, ranked.acronym, ranked.is_verified,
           ranked.total_score, ranked.total_players, ranked.total_games
      FROM ranked
     ORDER BY ranked.rank_position;
END;
$$;

REVOKE ALL ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    TO impacta_app;

COMMENT ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT) IS
    'Returns all completed game results from active accounts that explicitly opted into public leaderboards. The consent overrides general profile visibility for this limited ranking data.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('057_public_game_leaderboard.sql', '7dd3c996f2709d52f6d566cc80a5bb5be283e866f1c6891b65c34681b497c139');

-- Migration: 058_fix_public_game_leaderboard_ambiguity.sql
BEGIN;

CREATE OR REPLACE FUNCTION impacta.get_public_game_leaderboard(
    p_game_type TEXT,
    p_from_date DATE,
    p_to_date DATE,
    p_scope TEXT
)
RETURNS TABLE (
    "position" BIGINT,
    user_id UUID,
    display_name TEXT,
    handle TEXT,
    avatar_media_id UUID,
    user_verified BOOLEAN,
    institution_name TEXT,
    institution_acronym TEXT,
    institution_verified BOOLEAN,
    score INTEGER,
    players_count INTEGER,
    games_played INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
SET row_security = off
AS $$
BEGIN
    IF p_game_type IS NULL
       OR p_game_type NOT IN ('quiz', 'logic', 'sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens')
       OR p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date
       OR p_scope IS NULL OR p_scope NOT IN ('players', 'institutions') THEN
        RETURN;
    END IF;

    IF p_scope = 'players' THEN
        RETURN QUERY
        WITH totals AS (
            SELECT a.user_id, SUM(a.score)::INTEGER AS total_score,
                   COUNT(*)::INTEGER AS total_games,
                   SUM(a.duration_ms)::BIGINT AS total_duration
              FROM impacta.game_attempts a
              JOIN impacta.game_preferences preference
                ON preference.user_id = a.user_id
               AND preference.leaderboard_opt_in = TRUE
              JOIN impacta.users u ON u.id = a.user_id
             WHERE a.game_type = p_game_type
               AND a.game_date BETWEEN p_from_date AND p_to_date
               AND a.completed_at IS NOT NULL
               AND u.status = 'active'
               AND u.deleted_at IS NULL
               AND u.account_paused_at IS NULL
               AND u.deletion_requested_at IS NULL
             GROUP BY a.user_id
        ), ranked AS (
            SELECT ROW_NUMBER() OVER (
                       ORDER BY totals.total_score DESC, totals.total_games DESC, totals.total_duration ASC, totals.user_id
                   ) AS rank_position,
                   totals.user_id, totals.total_score, totals.total_games
              FROM totals
        )
        SELECT ranked.rank_position, u.id,
               COALESCE(u.display_name, 'Membro Impactaao')::TEXT,
               COALESCE(u.handle, '')::TEXT,
               u.avatar_media_id, u.is_verified,
               NULL::TEXT, NULL::TEXT, FALSE,
               ranked.total_score, NULL::INTEGER, ranked.total_games
          FROM ranked
          JOIN impacta.users u ON u.id = ranked.user_id
         ORDER BY ranked.rank_position;
        RETURN;
    END IF;

    RETURN QUERY
    WITH eligible AS (
        SELECT a.user_id, a.score, a.duration_ms, u.institution_id
          FROM impacta.game_attempts a
          JOIN impacta.game_preferences preference
            ON preference.user_id = a.user_id
           AND preference.leaderboard_opt_in = TRUE
          JOIN impacta.users u ON u.id = a.user_id
         WHERE a.game_type = p_game_type
           AND a.game_date BETWEEN p_from_date AND p_to_date
           AND a.completed_at IS NOT NULL
           AND u.institution_id IS NOT NULL
           AND u.status = 'active'
           AND u.deleted_at IS NULL
           AND u.account_paused_at IS NULL
           AND u.deletion_requested_at IS NULL
    ), player_totals AS (
        SELECT eligible.institution_id, eligible.user_id, SUM(eligible.score)::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_games,
               SUM(eligible.duration_ms)::BIGINT AS total_duration
          FROM eligible
         GROUP BY eligible.institution_id, eligible.user_id
    ), totals AS (
        SELECT i.id AS institution_id, i.name::TEXT AS name,
               COALESCE(i.acronym, '')::TEXT AS acronym,
               i.is_verified,
               ROUND(AVG(player_totals.total_score))::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_players,
               SUM(player_totals.total_games)::INTEGER AS total_games,
               ROUND(AVG(player_totals.total_duration))::BIGINT AS average_duration
          FROM player_totals
          JOIN impacta.institutions i ON i.id = player_totals.institution_id
         GROUP BY i.id, i.name, i.acronym, i.is_verified
    ), ranked AS (
        SELECT ROW_NUMBER() OVER (
                   ORDER BY total_score DESC, total_players DESC, average_duration ASC, institution_id
               ) AS rank_position,
               name, acronym, is_verified, total_score, total_players, total_games
          FROM totals
    )
    SELECT ranked.rank_position, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID, FALSE,
           ranked.name, ranked.acronym, ranked.is_verified,
           ranked.total_score, ranked.total_players, ranked.total_games
      FROM ranked
     ORDER BY ranked.rank_position;
END;
$$;

REVOKE ALL ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    TO impacta_app;

COMMENT ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT) IS
    'Returns all completed game results from active accounts that explicitly opted into public leaderboards. The consent overrides general profile visibility for this limited ranking data.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('058_fix_public_game_leaderboard_ambiguity.sql', '22d51faa5ea5413f7979251a39537b07fcabdd7bcfbe234c25b1801ce0e0e16e');

-- Migration: 059_include_opted_in_paused_profiles_in_game_leaderboard.sql
BEGIN;

CREATE OR REPLACE FUNCTION impacta.get_public_game_leaderboard(
    p_game_type TEXT,
    p_from_date DATE,
    p_to_date DATE,
    p_scope TEXT
)
RETURNS TABLE (
    "position" BIGINT,
    user_id UUID,
    display_name TEXT,
    handle TEXT,
    avatar_media_id UUID,
    user_verified BOOLEAN,
    institution_name TEXT,
    institution_acronym TEXT,
    institution_verified BOOLEAN,
    score INTEGER,
    players_count INTEGER,
    games_played INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
SET row_security = off
AS $$
BEGIN
    IF p_game_type IS NULL
       OR p_game_type NOT IN ('quiz', 'logic', 'sumbreak', 'zip', 'patches', 'sudoku', 'tango', 'queens')
       OR p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date
       OR p_scope IS NULL OR p_scope NOT IN ('players', 'institutions') THEN
        RETURN;
    END IF;

    IF p_scope = 'players' THEN
        RETURN QUERY
        WITH totals AS (
            SELECT a.user_id, SUM(a.score)::INTEGER AS total_score,
                   COUNT(*)::INTEGER AS total_games,
                   SUM(a.duration_ms)::BIGINT AS total_duration
              FROM impacta.game_attempts a
              JOIN impacta.game_preferences preference
                ON preference.user_id = a.user_id
               AND preference.leaderboard_opt_in = TRUE
              JOIN impacta.users u ON u.id = a.user_id
             WHERE a.game_type = p_game_type
               AND a.game_date BETWEEN p_from_date AND p_to_date
               AND a.completed_at IS NOT NULL
               AND u.status = 'active'
               AND u.deleted_at IS NULL
               AND u.deletion_requested_at IS NULL
             GROUP BY a.user_id
        ), ranked AS (
            SELECT ROW_NUMBER() OVER (
                       ORDER BY totals.total_score DESC, totals.total_games DESC, totals.total_duration ASC, totals.user_id
                   ) AS rank_position,
                   totals.user_id, totals.total_score, totals.total_games
              FROM totals
        )
        SELECT ranked.rank_position, u.id,
               COALESCE(u.display_name, 'Membro Impactaao')::TEXT,
               COALESCE(u.handle, '')::TEXT,
               u.avatar_media_id, u.is_verified,
               NULL::TEXT, NULL::TEXT, FALSE,
               ranked.total_score, NULL::INTEGER, ranked.total_games
          FROM ranked
          JOIN impacta.users u ON u.id = ranked.user_id
         ORDER BY ranked.rank_position;
        RETURN;
    END IF;

    RETURN QUERY
    WITH eligible AS (
        SELECT a.user_id, a.score, a.duration_ms, u.institution_id
          FROM impacta.game_attempts a
          JOIN impacta.game_preferences preference
            ON preference.user_id = a.user_id
           AND preference.leaderboard_opt_in = TRUE
          JOIN impacta.users u ON u.id = a.user_id
         WHERE a.game_type = p_game_type
           AND a.game_date BETWEEN p_from_date AND p_to_date
           AND a.completed_at IS NOT NULL
           AND u.institution_id IS NOT NULL
           AND u.status = 'active'
           AND u.deleted_at IS NULL
           AND u.deletion_requested_at IS NULL
    ), player_totals AS (
        SELECT eligible.institution_id, eligible.user_id, SUM(eligible.score)::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_games,
               SUM(eligible.duration_ms)::BIGINT AS total_duration
          FROM eligible
         GROUP BY eligible.institution_id, eligible.user_id
    ), totals AS (
        SELECT i.id AS institution_id, i.name::TEXT AS name,
               COALESCE(i.acronym, '')::TEXT AS acronym,
               i.is_verified,
               ROUND(AVG(player_totals.total_score))::INTEGER AS total_score,
               COUNT(*)::INTEGER AS total_players,
               SUM(player_totals.total_games)::INTEGER AS total_games,
               ROUND(AVG(player_totals.total_duration))::BIGINT AS average_duration
          FROM player_totals
          JOIN impacta.institutions i ON i.id = player_totals.institution_id
         GROUP BY i.id, i.name, i.acronym, i.is_verified
    ), ranked AS (
        SELECT ROW_NUMBER() OVER (
                   ORDER BY total_score DESC, total_players DESC, average_duration ASC, institution_id
               ) AS rank_position,
               name, acronym, is_verified, total_score, total_players, total_games
          FROM totals
    )
    SELECT ranked.rank_position, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID, FALSE,
           ranked.name, ranked.acronym, ranked.is_verified,
           ranked.total_score, ranked.total_players, ranked.total_games
      FROM ranked
     ORDER BY ranked.rank_position;
END;
$$;

REVOKE ALL ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT)
    TO impacta_app;

COMMENT ON FUNCTION impacta.get_public_game_leaderboard(TEXT, DATE, DATE, TEXT) IS
    'Returns all completed game results from active accounts that explicitly opted into public leaderboards. Explicit leaderboard consent keeps results visible during a profile pause; deleted, deactivated, and deletion-pending accounts remain excluded.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('059_include_opted_in_paused_profiles_in_game_leaderboard.sql', 'd151ce79ec9d9a5ca7fd1dc5c1c554570e31abda6f79717b43d45867a2629245');

-- Migration: 060_comment_mention_account_visibility.sql
BEGIN;

-- The runtime role must not read users.status directly. Expose only the
-- eligibility boolean needed by comment mention lookup and rendering.
CREATE OR REPLACE FUNCTION impacta.is_comment_mention_target_active(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
SET row_security = off
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM impacta.users u
         WHERE u.id = target_user_id
           AND u.status = 'active'
           AND u.deleted_at IS NULL
    )
$$;

REVOKE ALL ON FUNCTION impacta.is_comment_mention_target_active(UUID)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.is_comment_mention_target_active(UUID)
    TO impacta_app;

COMMENT ON FUNCTION impacta.is_comment_mention_target_active(UUID) IS
    'Returns only whether an account is eligible to be mentioned; keeps users.status private from the runtime role.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('060_comment_mention_account_visibility.sql', '07f99dc227bff3c46771a35a462d6a4c6880009fcc62858e5dc083e967233a24');

-- Migration: 061_account_lifecycle_follow_visibility.sql
BEGIN;

CREATE OR REPLACE FUNCTION impacta.can_follow_user(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, impacta
SET row_security = off
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM impacta.users u
         WHERE u.id = target_user_id
           AND u.status = 'active'
           AND u.deleted_at IS NULL
           AND u.profile_visibility = 'public'
           AND u.account_paused_at IS NULL
           AND u.deletion_requested_at IS NULL
    )
$$;

REVOKE ALL ON FUNCTION impacta.can_follow_user(UUID)
    FROM PUBLIC, impacta_auth, impacta_media;
GRANT EXECUTE ON FUNCTION impacta.can_follow_user(UUID) TO impacta_app;

COMMENT ON FUNCTION impacta.can_follow_user(UUID) IS
    'Allows following and public social-graph visibility only for active, public profiles that are not paused or pending deletion.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('061_account_lifecycle_follow_visibility.sql', '46b38ee15e74f85565aaa9a3832a74d3c52008389d878ff1e286b0ca5fd1c4b8');

-- Migration: 062_public_testimonials.sql
BEGIN;

ALTER TABLE impacta.administrative_audit_log
    DROP CONSTRAINT IF EXISTS administrative_audit_log_target_type_check;
ALTER TABLE impacta.administrative_audit_log
    ADD CONSTRAINT administrative_audit_log_target_type_check CHECK (
        target_type IN (
            'user','post','comment','community','report','institution','role','information',
            'announcement','game_question','job','job_application','job_report',
            'suggestion','testimonial'
        )
    );

CREATE TABLE IF NOT EXISTS impacta.user_testimonials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES impacta.users(id) ON DELETE CASCADE,
    body VARCHAR(700) NOT NULL CHECK (length(btrim(body)) BETWEEN 30 AND 700),
    headline VARCHAR(120) CHECK (headline IS NULL OR length(btrim(headline)) <= 120),
    public_name_consent BOOLEAN NOT NULL DEFAULT FALSE CHECK (public_name_consent IS TRUE),
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','approved','rejected')),
    admin_note VARCHAR(1000) CHECK (admin_note IS NULL OR length(btrim(admin_note)) <= 1000),
    reviewed_by UUID REFERENCES impacta.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_user_testimonials_review_state CHECK (
        (status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL)
        OR (status IN ('approved','rejected') AND reviewed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS user_testimonials_public_idx
    ON impacta.user_testimonials (reviewed_at DESC, id DESC)
    WHERE status = 'approved' AND public_name_consent IS TRUE;
CREATE INDEX IF NOT EXISTS user_testimonials_queue_idx
    ON impacta.user_testimonials (status, created_at DESC, id DESC);

ALTER TABLE impacta.user_testimonials ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_testimonials_read_own_or_admin ON impacta.user_testimonials;
DROP POLICY IF EXISTS user_testimonials_insert_own ON impacta.user_testimonials;
DROP POLICY IF EXISTS user_testimonials_update_own_or_admin ON impacta.user_testimonials;
CREATE POLICY user_testimonials_read_own_or_admin ON impacta.user_testimonials
    FOR SELECT TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'));
CREATE POLICY user_testimonials_insert_own ON impacta.user_testimonials
    FOR INSERT TO impacta_app
    WITH CHECK (
        user_id = impacta.current_request_user_id()
        AND status = 'pending' AND public_name_consent IS TRUE
        AND admin_note IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL
    );
CREATE POLICY user_testimonials_update_own_or_admin ON impacta.user_testimonials
    FOR UPDATE TO impacta_app
    USING (user_id = impacta.current_request_user_id() OR impacta.has_privileged_role('admin'))
    WITH CHECK (
        impacta.has_privileged_role('admin')
        OR (
            user_id = impacta.current_request_user_id()
            AND status = 'pending' AND public_name_consent IS TRUE
            AND admin_note IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL
        )
    );

REVOKE ALL ON TABLE impacta.user_testimonials FROM PUBLIC;
GRANT SELECT (id, user_id, body, headline, public_name_consent, status, admin_note,
    reviewed_by, reviewed_at, created_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT INSERT (user_id, body, headline, public_name_consent)
    ON impacta.user_testimonials TO impacta_app;
GRANT UPDATE (body, headline, public_name_consent, status, admin_note, reviewed_by,
    reviewed_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT SELECT (status) ON impacta.users TO impacta_app;

CREATE OR REPLACE FUNCTION impacta.get_public_testimonials(requested_limit INTEGER DEFAULT 8)
RETURNS TABLE (
    id UUID,
    body TEXT,
    headline TEXT,
    author_name TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = impacta, pg_temp
AS $function$
    SELECT testimonial.id,
           testimonial.body::TEXT,
           testimonial.headline::TEXT,
           user_profile.display_name::TEXT,
           testimonial.created_at
      FROM impacta.user_testimonials AS testimonial
      JOIN impacta.users AS user_profile ON user_profile.id = testimonial.user_id
     WHERE testimonial.status = 'approved'
       AND testimonial.public_name_consent IS TRUE
       AND user_profile.status = 'active'
       AND user_profile.deleted_at IS NULL
       AND user_profile.account_paused_at IS NULL
       AND user_profile.deletion_requested_at IS NULL
     ORDER BY testimonial.reviewed_at DESC, testimonial.created_at DESC, testimonial.id DESC
     LIMIT LEAST(GREATEST(COALESCE(requested_limit, 8), 1), 24)
$function$;

REVOKE ALL ON FUNCTION impacta.get_public_testimonials(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION impacta.get_public_testimonials(INTEGER) TO impacta_app;

COMMENT ON TABLE impacta.user_testimonials IS
    'Um depoimento por conta ativa; só depoimentos aprovados e com consentimento são públicos.';
COMMENT ON COLUMN impacta.user_testimonials.public_name_consent IS
    'Consentimento explícito para mostrar o nome da conta junto do depoimento aprovado.';

COMMIT;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('062_public_testimonials.sql', '61b958adda0999cc83f4ba731990bbf53a8fab48cbdda79cb72db170351b508b');

-- Migration: 063_revoke_app_user_status_read.sql
-- O estado interno da conta só deve ser consultado pela ligação de autenticação.
-- O acesso em impacta_app não é necessário para a função pública de depoimentos,
-- que é SECURITY DEFINER, e expõe informação de controlo da conta.
REVOKE SELECT (status) ON impacta.users FROM impacta_app;

INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ('063_revoke_app_user_status_read.sql', '29b1143d49526130875889d6dbf0da3902d31f0d8d167939964d02ff7e2bb8e9');

-- Ficheiro: grant-runtime.sql
-- Executar como impacta_migrator depois de npm run migrate.
-- Repetir depois de cada nova migração; os novos privilégios não são automáticos.

DO $$
BEGIN
    EXECUTE format('REVOKE CONNECT, TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
    EXECUTE format(
        'GRANT CONNECT ON DATABASE %I TO impacta_migrator, impacta_app, impacta_auth, impacta_media',
        current_database()
    );
END;
$$;

REVOKE ALL ON SCHEMA impacta FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
GRANT USAGE ON SCHEMA impacta TO impacta_app, impacta_auth, impacta_media;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA impacta
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA impacta
    FROM PUBLIC, impacta_app, impacta_auth, impacta_media;
-- O estado interno da conta fica restrito à ligação de autenticação.
REVOKE SELECT (status) ON impacta.users FROM impacta_app;
REVOKE ALL ON FUNCTION impacta.current_request_user_id(),
    impacta.has_privileged_role(VARCHAR),
    impacta.is_active_conversation_participant(UUID),
    impacta.is_conversation_manager(UUID),
    impacta.is_active_community_member(UUID),
    impacta.is_community_manager(UUID),
    impacta.can_follow_user(UUID),
    impacta.can_view_community(UUID),
    impacta.can_view_post(UUID),
    impacta.can_view_profile_social_links_v2(UUID),
    impacta.finalize_due_account_deletions_v2(),
    impacta.get_media_storage_key(UUID),
    impacta.get_top_student_institutions(),
    impacta.get_poll_results(UUID)
FROM impacta_auth, impacta_media;

GRANT EXECUTE ON FUNCTION impacta.is_admin_user_verification_document_asset(UUID)
    TO impacta_app;

-- API normal: o RLS limita as linhas e as escritas ficam restritas por coluna.
GRANT SELECT ON
    impacta.institutions,
    impacta.privileged_role_assignments,
    impacta.user_preferences,
    impacta.user_social_links,
    impacta.user_blocks,
    impacta.institution_verification_requests,
    impacta.user_verification_requests,
    impacta.user_verification_documents,
    impacta.user_two_factor_auth,
    impacta.communities,
    impacta.community_memberships,
    impacta.community_chat_settings,
    impacta.community_chat_messages,
    impacta.community_chat_preferences,
    impacta.community_chat_reactions,
    impacta.posts,
    impacta.post_media,
    impacta.post_material_events,
    impacta.user_offline_materials,
    impacta.hashtags,
    impacta.post_hashtags,
    impacta.post_likes,
    impacta.comments,
    impacta.comment_likes,
    impacta.bookmarks,
    impacta.follows,
    impacta.conversations,
    impacta.conversation_participants,
    impacta.messages,
    impacta.notifications,
    impacta.reports,
    impacta.administrative_audit_log,
    impacta.polls,
    impacta.poll_options,
    impacta.poll_votes
TO impacta_app;
GRANT SELECT, INSERT, UPDATE, DELETE
    ON impacta.user_two_factor_replay_counters TO impacta_app, impacta_auth;
GRANT INSERT (country_code, name, slug, acronym, city, region, category, website_url)
    ON impacta.institutions TO impacta_app;
GRANT UPDATE (is_active, is_verified) ON impacta.institutions TO impacta_app;

GRANT SELECT (
    id, handle, display_name, account_type, institution_id,
    custom_institution_name, custom_institution_province, academic_major,
    academic_year, graduation_year, country_code, province, municipality, city, bio, website_url,
    preferred_language, profile_visibility, avatar_media_id, cover_media_id, is_verified,
    identity_label, profile_details, account_paused_at, deletion_requested_at,
    deletion_scheduled_for, deleted_at, created_at
) ON impacta.users TO impacta_app;
GRANT SELECT (user_id, email_verified_at) ON impacta.user_credentials TO impacta_app;
GRANT SELECT (id, user_id, body, headline, public_name_consent, status, admin_note,
    reviewed_by, reviewed_at, created_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT INSERT (user_id, body, headline, public_name_consent)
    ON impacta.user_testimonials TO impacta_app;
GRANT UPDATE (body, headline, public_name_consent, status, admin_note, reviewed_by,
    reviewed_at, updated_at) ON impacta.user_testimonials TO impacta_app;
GRANT SELECT (
    id, uploaded_by, storage_provider, original_filename, mime_type, size_bytes,
    sha256, status, requested_scope, access_scope, scanned_at, created_at, deleted_at
) ON impacta.media_assets TO impacta_app;

GRANT UPDATE (
    handle, display_name, account_type, institution_id,
    custom_institution_name, custom_institution_province, academic_major,
    academic_year, graduation_year, country_code, province, municipality, city, bio, website_url,
    preferred_language, profile_visibility, identity_label, profile_details,
    account_paused_at, deletion_requested_at, deletion_scheduled_for,
    avatar_media_id, cover_media_id
) ON impacta.users TO impacta_app;

GRANT EXECUTE ON FUNCTION impacta.can_view_profile_social_links_v2(UUID),
    impacta.finalize_due_account_deletions_v2()
    TO impacta_app;

GRANT INSERT (user_id, email_notifications, push_notifications, show_social_links)
    ON impacta.user_preferences TO impacta_app;
GRANT UPDATE (email_notifications, push_notifications, show_social_links)
    ON impacta.user_preferences TO impacta_app;
GRANT INSERT (user_id, platform, url) ON impacta.user_social_links TO impacta_app;
GRANT UPDATE (url) ON impacta.user_social_links TO impacta_app;
GRANT DELETE ON impacta.user_social_links TO impacta_app;
GRANT INSERT (blocker_id, blocked_id) ON impacta.user_blocks TO impacta_app;
GRANT DELETE ON impacta.user_blocks TO impacta_app;
GRANT SELECT, INSERT, DELETE ON impacta.hidden_feed_users TO impacta_app;

GRANT INSERT (user_id, institution_id, account_type, evidence_media_id)
    ON impacta.institution_verification_requests TO impacta_app;
GRANT UPDATE (status, reviewed_by, reviewed_at, review_note)
    ON impacta.institution_verification_requests TO impacta_app;
GRANT INSERT (user_id, professional_url) ON impacta.user_verification_requests TO impacta_app;
GRANT UPDATE (status, reviewed_by, reviewed_at, review_note) ON impacta.user_verification_requests TO impacta_app;
GRANT INSERT (request_id, media_asset_id, document_type) ON impacta.user_verification_documents TO impacta_app;
GRANT INSERT (user_id, pending_secret_ciphertext, pending_secret_iv,
              pending_secret_auth_tag, pending_expires_at)
    ON impacta.user_two_factor_auth TO impacta_app;
GRANT UPDATE (pending_secret_ciphertext, pending_secret_iv, pending_secret_auth_tag,
              pending_expires_at, secret_ciphertext, secret_iv, secret_auth_tag,
              recovery_code_hashes, enabled_at, last_totp_counter,
              failed_attempts, locked_until, updated_at)
    ON impacta.user_two_factor_auth TO impacta_app;

GRANT INSERT (name, slug, description, institution_id, created_by, category, visibility,
              icon_emoji, banner_media_id)
    ON impacta.communities TO impacta_app;
GRANT UPDATE (name, description, category, visibility, icon_emoji, banner_media_id)
    ON impacta.communities TO impacta_app;
GRANT UPDATE (status) ON impacta.communities TO impacta_app;
GRANT INSERT (community_id, user_id, role, status, invited_by, notifications)
    ON impacta.community_memberships TO impacta_app;
GRANT UPDATE (notifications, status, left_at)
    ON impacta.community_memberships TO impacta_app;
GRANT INSERT (community_id, created_by)
    ON impacta.community_chat_settings TO impacta_app;
GRANT UPDATE (chat_open, closed_by, closed_at)
    ON impacta.community_chat_settings TO impacta_app;
GRANT INSERT (community_id, sender_id, body, attachment_asset_id, reply_to_message_id)
    ON impacta.community_chat_messages TO impacta_app;
GRANT UPDATE (body, edited_at, deleted_at, is_pinned)
    ON impacta.community_chat_messages TO impacta_app;
GRANT INSERT (community_id, user_id)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT UPDATE (muted, last_read_at)
    ON impacta.community_chat_preferences TO impacta_app;
GRANT INSERT (community_id, message_id, user_id, emoji)
    ON impacta.community_chat_reactions TO impacta_app;
GRANT DELETE ON impacta.community_chat_reactions TO impacta_app;

GRANT INSERT (author_id, shared_post_id, community_id, post_type, content, subject_area, language, visibility, status)
    ON impacta.posts TO impacta_app;
GRANT UPDATE (community_id, post_type, content, subject_area, language, visibility, status)
    ON impacta.posts TO impacta_app;
GRANT INSERT (post_id, media_asset_id, sort_order, alt_text) ON impacta.post_media TO impacta_app;
GRANT DELETE ON impacta.post_media TO impacta_app;
GRANT SELECT, INSERT ON impacta.post_material_events TO impacta_app;
GRANT USAGE, SELECT ON SEQUENCE impacta.post_material_events_id_seq TO impacta_app;
GRANT SELECT, INSERT, DELETE ON impacta.user_offline_materials TO impacta_app;
GRANT INSERT (tag) ON impacta.hashtags TO impacta_app;
GRANT INSERT (post_id, hashtag_id) ON impacta.post_hashtags TO impacta_app;
GRANT DELETE ON impacta.post_hashtags TO impacta_app;
GRANT INSERT (post_id, user_id) ON impacta.post_likes TO impacta_app;
GRANT DELETE ON impacta.post_likes TO impacta_app;
GRANT INSERT (post_id, author_id, parent_comment_id, content, media_asset_id) ON impacta.comments TO impacta_app;
GRANT SELECT, INSERT ON impacta.post_share_events TO impacta_app;
GRANT UPDATE (content, status) ON impacta.comments TO impacta_app;
GRANT INSERT (comment_id, user_id) ON impacta.comment_likes TO impacta_app;
GRANT DELETE ON impacta.comment_likes TO impacta_app;
GRANT INSERT (user_id, post_id, folder_name) ON impacta.bookmarks TO impacta_app;
GRANT UPDATE (folder_name) ON impacta.bookmarks TO impacta_app;
GRANT DELETE ON impacta.bookmarks TO impacta_app;
GRANT INSERT (follower_id, followed_id) ON impacta.follows TO impacta_app;
GRANT DELETE ON impacta.follows TO impacta_app;

GRANT INSERT (kind, title, created_by) ON impacta.conversations TO impacta_app;
GRANT UPDATE (title, deleted_at) ON impacta.conversations TO impacta_app;
GRANT INSERT (conversation_id, user_id, role) ON impacta.conversation_participants TO impacta_app;
GRANT UPDATE (last_read_at, left_at) ON impacta.conversation_participants TO impacta_app;
GRANT INSERT (conversation_id, sender_id, body, attachment_asset_id, reply_to_message_id)
    ON impacta.messages TO impacta_app;
GRANT UPDATE (body, deleted_at) ON impacta.messages TO impacta_app;
GRANT UPDATE (read_at) ON impacta.notifications TO impacta_app;

GRANT INSERT (reporter_id, post_id, comment_id, reported_user_id, community_id, reason, description)
    ON impacta.reports TO impacta_app;
GRANT UPDATE (status, assigned_to, resolution_note, reviewed_at)
    ON impacta.reports TO impacta_app;
GRANT INSERT (actor_user_id, action, target_type, target_id, reason,
              before_state, after_state, request_id)
    ON impacta.administrative_audit_log TO impacta_app;

GRANT INSERT (post_id, question, allow_multiple, expires_at) ON impacta.polls TO impacta_app;
GRANT UPDATE (question, allow_multiple, expires_at) ON impacta.polls TO impacta_app;
GRANT DELETE ON impacta.polls TO impacta_app;
GRANT INSERT (poll_id, label, sort_order) ON impacta.poll_options TO impacta_app;
GRANT UPDATE (label, sort_order) ON impacta.poll_options TO impacta_app;
GRANT DELETE ON impacta.poll_options TO impacta_app;
GRANT INSERT (poll_id, option_id, user_id) ON impacta.poll_votes TO impacta_app;

GRANT INSERT (uploaded_by, storage_provider, storage_key, original_filename, mime_type,
              size_bytes, sha256, requested_scope)
    ON impacta.media_assets TO impacta_app;

-- Funções de autorização e resultados agregados. Sem EXECUTE público.
GRANT EXECUTE ON FUNCTION impacta.current_request_user_id() TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.has_privileged_role(VARCHAR) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_active_conversation_participant(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_conversation_manager(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_active_community_member(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.is_community_manager(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_community_chat_media_file(UUID, UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.can_follow_user(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.can_view_community(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.can_view_post(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_media_storage_key(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_top_student_institutions() TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_poll_results(UUID) TO impacta_app;
GRANT EXECUTE ON FUNCTION impacta.get_public_testimonials(INTEGER) TO impacta_app;

-- Autenticação: credenciais e tokens só existem neste conjunto de ligações.
GRANT SELECT (id, status, suspended_until, deleted_at) ON impacta.users TO impacta_auth;
GRANT INSERT (handle, display_name, account_type, institution_id, academic_major,
              academic_year, graduation_year, country_code, province, municipality, city, bio, website_url,
              preferred_language, profile_visibility)
    ON impacta.users TO impacta_auth;
GRANT UPDATE (status, suspended_until, deleted_at) ON impacta.users TO impacta_auth;
GRANT SELECT, DELETE
    ON impacta.user_credentials, impacta.auth_tokens, impacta.user_sessions
    TO impacta_auth;
GRANT INSERT (user_id, email, password_hash) ON impacta.user_credentials TO impacta_auth;
GRANT UPDATE (email, password_hash, email_verified_at, password_changed_at)
    ON impacta.user_credentials TO impacta_auth;
GRANT SELECT, INSERT, UPDATE ON impacta.user_two_factor_auth TO impacta_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON impacta.user_two_factor_challenges TO impacta_auth;
GRANT INSERT (user_id, purpose, token_hash, expires_at, request_ip)
    ON impacta.auth_tokens TO impacta_auth;
GRANT UPDATE (used_at) ON impacta.auth_tokens TO impacta_auth;
GRANT INSERT (user_id, refresh_token_hash, rotated_from_id, ip_address,
              user_agent, device_name, expires_at)
    ON impacta.user_sessions TO impacta_auth;
GRANT UPDATE (refresh_token_hash, rotated_from_id, last_used_at, expires_at, revoked_at)
    ON impacta.user_sessions TO impacta_auth;

-- Validação de ficheiros: só consulta envios em quarentena e não altera a chave armazenada.
GRANT SELECT (id, uploaded_by, storage_provider, storage_key, original_filename,
              mime_type, size_bytes, sha256, requested_scope, access_scope,
              scanned_at, deleted_at, status, created_at)
    ON impacta.media_assets TO impacta_media;
-- Rótulo de identidade do perfil: visível e editável pela API autenticada.
GRANT SELECT (identity_label) ON impacta.users TO impacta_app;
GRANT UPDATE (identity_label) ON impacta.users TO impacta_app;


-- Ficheiro: seeds.sql
-- Dados públicos iniciais para desenvolvimento. Não cria contas nem palavras-passe.
-- Executar apenas depois de npm run migrate.
SET search_path = impacta, public;

INSERT INTO institutions (country_code, name, slug, acronym, city, category, is_verified)
VALUES
    ('AO', 'Universidade Agostinho Neto', 'universidade-agostinho-neto', 'UAN', 'Luanda', 'university', FALSE),
    ('AO', 'Universidade Católica de Angola', 'universidade-catolica-de-angola', 'UCAN', 'Luanda', 'university', FALSE),
    ('AO', 'Instituto Superior Politécnico de Tecnologias e Ciências', 'isptec', 'ISPTEC', 'Luanda', 'polytechnic', FALSE),
    ('AO', 'Instituto Superior de Tecnologias de Informação e Comunicação', 'isutic', 'ISUTIC', 'Luanda', 'institute', FALSE),
    ('AO', 'Universidade Mandume ya Ndemufayo', 'universidade-mandume-ya-ndemufayo', 'UMN', 'Lubango', 'university', FALSE),
    ('AO', 'Universidade Katyavala Bwila', 'universidade-katyavala-bwila', 'UKB', 'Benguela', 'university', FALSE),
    ('AO', 'Universidade José Eduardo dos Santos', 'universidade-jose-eduardo-dos-santos', 'UJES', 'Huambo', 'university', FALSE),
    ('AO', 'Universidade Kimpa Vita', 'universidade-kimpa-vita', 'UNIKIVI', 'Uíge', 'university', FALSE),
    ('AO', 'Universidade Lueji A''Nkonde', 'universidade-lueji-ankonde', 'ULAN', 'Dundo', 'university', FALSE),
    ('AO', 'Instituto Médio Politécnico de Luanda', 'instituto-medio-politecnico-de-luanda', 'IMPL', 'Luanda', 'high_school', FALSE),
    ('AO', 'Instituto Médio de Economia de Luanda', 'instituto-medio-de-economia-de-luanda', 'IMEL', 'Luanda', 'high_school', FALSE)
ON CONFLICT (country_code, acronym) DO NOTHING;

-- As comunidades e publicações são criadas por contas reais; não são inseridos dados de demonstração.


COMMIT;
