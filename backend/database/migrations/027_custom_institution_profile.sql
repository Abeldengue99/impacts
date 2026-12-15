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
