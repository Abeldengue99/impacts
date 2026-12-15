'use strict';

// Correcção única da base local, onde o esquema do selo e da autenticação de
// dois factores foi instalado antes de as migrações 019 e 020 serem registadas.
// O script recusa deliberadamente qualquer ambiente que não seja impacta_local.
require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const databaseName = process.env.DB_NAME || 'impacta_local';
if (process.env.NODE_ENV === 'production' || databaseName !== 'impacta_local') {
  throw new Error('Reconciliação bloqueada: este utilitário só pode ser usado na base local impacta_local.');
}

const migrationUser = process.env.MIGRATION_DB_USER || process.env.DB_USER;
const migrationPassword = process.env.MIGRATION_DB_PASSWORD || process.env.DB_PASSWORD;
if (!migrationUser || !migrationPassword) {
  throw new Error('Configure as credenciais do papel impacta_migrator no backend/.env.');
}

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: databaseName,
  user: migrationUser,
  password: migrationPassword,
  ssl: process.env.MIGRATION_DB_SSL === 'true' ? { rejectUnauthorized: true } : false,
  max: 1,
  connectionTimeoutMillis: 5000,
  application_name: 'impacta-local-security-reconcile',
  options: '-c search_path=impacta,public -c statement_timeout=60000 -c lock_timeout=10000'
});

const migrationsDir = path.join(__dirname, 'migrations');
const lockKey = '78456321901';

function checksum(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(migrationsDir, file))).digest('hex');
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function getMigrationStatement(sql, startMarker, endMarker) {
  const start = sql.indexOf(startMarker);
  const end = start < 0 ? -1 : sql.indexOf(endMarker, start);
  requireValue(start >= 0 && end >= 0, 'A migração 021 não tem o formato esperado; nada foi reconciliado.');
  return sql.slice(start, end + endMarker.length);
}

async function reconcile() {
  const client = await pool.connect();
  let lockAcquired = false;
  try {
    await client.query('SELECT pg_advisory_lock($1::bigint)', [lockKey]);
    lockAcquired = true;
    await client.query('BEGIN');

    const state = await client.query(
      "SELECT current_database() AS database, to_regclass('public.impacta_schema_migrations') AS ledger"
    );
    requireValue(state.rows[0].database === 'impacta_local' && state.rows[0].ledger,
      'A base local não tem o histórico esperado; nada foi reconciliado.');

    const ledgerRows = await client.query(
      'SELECT version, checksum FROM public.impacta_schema_migrations ORDER BY version'
    );
    const priorMigrations = fs.readdirSync(migrationsDir)
      .filter((file) => /^0(?:0[1-9]|1[0-8])_[a-z0-9_]+\.sql$/i.test(file))
      .sort();
    requireValue(ledgerRows.rows.length === priorMigrations.length,
      'O histórico local não corresponde exactamente às migrações 001–018; nada foi reconciliado.');
    for (let index = 0; index < priorMigrations.length; index += 1) {
      const file = priorMigrations[index];
      const row = ledgerRows.rows[index];
      requireValue(row.version === file && row.checksum.trim() === checksum(file),
        'O histórico local diverge das migrações 001–018; nada foi reconciliado.');
    }

    const expectedColumns = {
      user_verification_requests: 'id:uuid,user_id:uuid,status:character varying(16),professional_url:character varying(500),submitted_at:timestamp with time zone,reviewed_by:uuid,reviewed_at:timestamp with time zone,review_note:character varying(1000)',
      user_verification_documents: 'id:uuid,request_id:uuid,media_asset_id:uuid,document_type:character varying(20),created_at:timestamp with time zone',
      user_two_factor_auth: 'user_id:uuid,secret_ciphertext:bytea,secret_iv:bytea,secret_auth_tag:bytea,pending_secret_ciphertext:bytea,pending_secret_iv:bytea,pending_secret_auth_tag:bytea,pending_expires_at:timestamp with time zone,recovery_code_hashes:text[],enabled_at:timestamp with time zone,failed_attempts:smallint,locked_until:timestamp with time zone,created_at:timestamp with time zone,updated_at:timestamp with time zone',
      user_two_factor_challenges: 'id:uuid,user_id:uuid,challenge_hash:bytea,remember:boolean,request_ip:text,user_agent:text,expires_at:timestamp with time zone,consumed_at:timestamp with time zone,attempts:smallint,created_at:timestamp with time zone'
    };
    const columns = await client.query(
      `SELECT c.relname AS table_name,
              string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) AS columns
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE n.nspname = 'impacta' AND c.relname = ANY($1::text[])
        GROUP BY c.relname`, [Object.keys(expectedColumns)]
    );
    requireValue(columns.rows.length === Object.keys(expectedColumns).length &&
      columns.rows.every((row) => row.columns === expectedColumns[row.table_name]),
      'As colunas existentes de selos/MFA diferem do estado conhecido; nada foi reconciliado.');

    const rls = await client.query(
      `SELECT c.relname, c.relrowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'impacta' AND c.relname = ANY($1::text[])`, [Object.keys(expectedColumns)]
    );
    requireValue(rls.rows.length === 4 && rls.rows.every((row) => row.relrowsecurity),
      'O RLS esperado para selos/MFA não está activo; nada foi reconciliado.');

    const indexes = await client.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'impacta'
        AND indexname = ANY($1::text[])`, [[
        'user_verification_one_pending_idx', 'user_verification_queue_idx',
        'user_verification_owner_idx', 'user_verification_documents_request_idx',
        'user_two_factor_challenge_expiry_idx'
      ]]
    );
    requireValue(indexes.rows.length === 5, 'Faltam índices de selos/MFA; nada foi reconciliado.');

    const expectedPolicies = new Set([
      'user_verification_request_read_owner_admin:SELECT',
      'user_verification_request_submit_self:INSERT',
      'user_verification_request_review_admin:UPDATE',
      'user_verification_documents_read_owner_admin:SELECT',
      'user_verification_documents_submit_self:INSERT',
      'user_two_factor_owner_read:SELECT', 'user_two_factor_owner_insert:INSERT',
      'user_two_factor_owner_update:UPDATE', 'user_two_factor_auth_service:ALL',
      'user_two_factor_challenges_auth_service:ALL'
    ]);
    const policies = await client.query(
      `SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'impacta'
        AND tablename = ANY($1::text[])`, [[
        'user_verification_requests', 'user_verification_documents',
        'user_two_factor_auth', 'user_two_factor_challenges'
      ]]
    );
    requireValue(policies.rows.length === expectedPolicies.size && policies.rows.every((row) =>
      expectedPolicies.has(`${row.policyname}:${row.cmd}`)),
      'As políticas RLS de selos/MFA diferem do estado conhecido; nada foi reconciliado.');

    const requiredConstraints = [
      'ck_user_verification_review', 'ck_user_verification_url',
      'user_verification_requests_status_check', 'user_verification_documents_document_type_check',
      'ck_mfa_secret_cipher_parts', 'ck_mfa_pending_cipher_parts', 'ck_mfa_enabled_has_secret',
      'user_two_factor_auth_failed_attempts_check', 'user_two_factor_challenges_attempts_check'
    ];
    const constraints = await client.query(
      `SELECT conname FROM pg_constraint WHERE connamespace = 'impacta'::regnamespace
        AND conname = ANY($1::text[])`, [requiredConstraints]
    );
    requireValue(constraints.rows.length === requiredConstraints.length,
      'As restrições de selos/MFA diferem do estado conhecido; nada foi reconciliado.');

    const objects = await client.query(
      `SELECT
         EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
                  WHERE c.oid='impacta.users'::regclass AND t.tgname='users_notify_verification_change' AND NOT t.tgisinternal) AS badge_trigger,
         EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
                  WHERE c.oid='impacta.user_verification_requests'::regclass AND t.tgname='user_verification_requests_notify_rejection' AND NOT t.tgisinternal) AS rejection_trigger,
         EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='impacta' AND tablename='media_assets'
                  AND policyname='media_ready_or_authorized_read' AND qual LIKE '%user_verification_documents%') AS private_document_policy,
         EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='impacta.notifications'::regclass
                  AND conname='notifications_type_check' AND pg_get_constraintdef(oid) LIKE '%verification_update%') AS notification_type,
         EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                  WHERE n.nspname='impacta' AND p.proname='get_media_storage_key'
                    AND p.prosecdef AND p.prosrc LIKE '%institution_verification_requests%'
                    AND p.prosrc LIKE '%c.media_asset_id%') AS legacy_media_function,
         EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                  WHERE n.nspname='impacta' AND p.proname='notify_user_verification_change'
                    AND p.prosecdef AND p.prosrc LIKE '%verification_update%') AS badge_notify_function,
         EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                  WHERE n.nspname='impacta' AND p.proname='notify_user_verification_rejection'
                    AND p.prosecdef AND p.prosrc LIKE '%NEW.status%') AS rejection_notify_function,
         NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                      WHERE n.nspname='impacta' AND p.proname='set_user_verification_status') AS protected_function_absent,
         has_column_privilege('impacta_app','impacta.user_two_factor_auth','pending_secret_ciphertext','INSERT') AS api_can_enroll,
         has_table_privilege('impacta_auth','impacta.user_two_factor_auth','UPDATE') AS auth_can_verify,
         has_table_privilege('impacta_auth','impacta.user_two_factor_challenges','DELETE') AS auth_can_clean_challenges,
         has_column_privilege('impacta_migrator','impacta.users','is_verified','UPDATE') AS migrator_can_create_guarded_function`
    );
    const objectState = objects.rows[0];
    requireValue(Object.values(objectState).every(Boolean),
      'Funções, gatilhos, permissões ou políticas diferem do estado conhecido; nada foi reconciliado.');

    const newVersions = ['019_user_verification_seals.sql', '020_user_two_factor_auth.sql', '021_admin_only_user_verification.sql'];
    const versionExists = await client.query(
      'SELECT version FROM public.impacta_schema_migrations WHERE version = ANY($1::text[])', [newVersions]
    );
    requireValue(versionExists.rowCount === 0, 'Uma migração 019–021 já tem registo; nada foi reconciliado.');

    const securityMigration = fs.readFileSync(path.join(migrationsDir, newVersions[2]), 'utf8');
    const functionSql = getMigrationStatement(
      securityMigration, 'CREATE FUNCTION impacta.set_user_verification_status(', '$$;'
    );
    await client.query(functionSql);
    for (const pattern of [
      /REVOKE ALL ON FUNCTION impacta\.set_user_verification_status\(UUID, BOOLEAN\)[\s\S]*?;/i,
      /GRANT EXECUTE ON FUNCTION impacta\.set_user_verification_status\(UUID, BOOLEAN\)[\s\S]*?;/i,
      /REVOKE UPDATE \(is_verified\) ON impacta\.users FROM impacta_app\s*;/i
    ]) {
      const match = securityMigration.match(pattern);
      requireValue(match, 'A migração 021 não tem as permissões esperadas; nada foi reconciliado.');
      await client.query(match[0]);
    }

    for (const version of newVersions) {
      await client.query(
        'INSERT INTO public.impacta_schema_migrations (version, checksum) VALUES ($1, $2)',
        [version, checksum(version)]
      );
    }
    await client.query('COMMIT');
    console.log('[Impacta DB] Histórico local reconciliado; a API já não pode atribuir directamente o selo.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    if (lockAcquired) {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey]).catch(() => {});
    }
    client.release();
    await pool.end();
  }
}

reconcile().catch((error) => {
  console.error('[Impacta DB] Reconciliação interrompida:', error.message);
  process.exitCode = 1;
});
