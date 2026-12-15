'use strict';

require('dotenv').config();

const { Pool } = require('pg');
const adminHandle = String(process.env.IMPACTA_ADMIN_HANDLE || 'abel.dengue').trim().replace(/^@/, '').toLowerCase();
const adminEmail = String(process.env.IMPACTA_ADMIN_EMAIL || '').trim().toLowerCase();
const isProduction = process.env.NODE_ENV === 'production';
const dbHost = String(process.env.DB_HOST || 'localhost').trim();
const usesLoopbackDatabase = /^(?:localhost|127\.0\.0\.1|::1|\[::1\])$/i.test(dbHost);

if (!process.env.MIGRATION_DB_USER || !process.env.MIGRATION_DB_PASSWORD) {
  throw new Error('Configure MIGRATION_DB_USER e MIGRATION_DB_PASSWORD no ambiente local ou no gestor de segredos.');
}
if (isProduction && process.env.MIGRATION_DB_SSL !== 'true' && !usesLoopbackDatabase) {
  throw new Error('MIGRATION_DB_SSL=true e obrigatorio em producao quando a base nao esta no mesmo servidor.');
}
if (isProduction && process.env.IMPACTA_BOOTSTRAP_CONFIRM !== 'IMPACTA_PRODUCTION') {
  throw new Error('Para confirmar a operacao em producao, defina IMPACTA_BOOTSTRAP_CONFIRM=IMPACTA_PRODUCTION.');
}
if (!/^[a-z0-9._]{3,30}$/.test(adminHandle)) {
  throw new Error('IMPACTA_ADMIN_HANDLE nao tem um formato valido.');
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(adminEmail)) {
  throw new Error('IMPACTA_ADMIN_EMAIL deve identificar o email confirmado do proprietario da plataforma.');
}

const pool = new Pool({
  host: dbHost,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'impacta_local',
  user: process.env.MIGRATION_DB_USER,
  password: process.env.MIGRATION_DB_PASSWORD,
  ssl: process.env.MIGRATION_DB_SSL === 'true' ? { rejectUnauthorized: true } : false,
  max: 1,
  connectionTimeoutMillis: 7000,
  application_name: 'impacta-admin-bootstrap'
});

async function run() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('impacta-admin-bootstrap', 0))");

    const account = await client.query(
      `SELECT u.id, u.status, c.email_verified_at
         FROM impacta.users u
         JOIN impacta.user_credentials c ON c.user_id = u.id
        WHERE u.handle = $1 AND c.email = $2
        FOR UPDATE OF u`,
      [adminHandle, adminEmail]
    );
    if (account.rowCount !== 1) {
      throw new Error(`A conta @${adminHandle} com o email administrativo configurado nao foi encontrada. Confirma a conta pelo fluxo normal antes de lhe atribuir o papel admin.`);
    }
    if (account.rows[0].status !== 'active' || !account.rows[0].email_verified_at) {
      throw new Error(`A conta @${adminHandle} tem de estar activa e com email confirmado; nada foi alterado.`);
    }

    const userId = account.rows[0].id;
    const existingRole = await client.query(
      `SELECT 1 FROM impacta.privileged_role_assignments
        WHERE user_id = $1 AND role = 'admin' AND revoked_at IS NULL LIMIT 1`,
      [userId]
    );
    if (existingRole.rowCount) {
      await client.query('COMMIT');
      console.log(`O papel admin ja esta activo para @${adminHandle}; nenhuma conta ou publicacao foi criada.`);
      return;
    }

    await client.query(
      `INSERT INTO impacta.privileged_role_assignments (user_id, role, reason)
       VALUES ($1, 'admin', 'Papel administrativo inicial atribuido a uma conta existente')`,
      [userId]
    );
    await client.query(
      `INSERT INTO impacta.administrative_audit_log
         (actor_user_id, action, target_type, target_id, reason, before_state, after_state)
       VALUES (NULL, 'admin_role_bootstrap', 'role', $1,
               'Papel admin atribuido a uma conta existente e confirmada',
               '{}'::jsonb, jsonb_build_object('role', 'admin'))`,
      [userId]
    );

    await client.query('COMMIT');
    console.log(`Papel admin atribuido a @${adminHandle}. Perfil, selo, credenciais e publicacoes ficaram intactos.`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((error) => {
  console.error(`[Impacta admin bootstrap] ${error.message}`);
  process.exitCode = 1;
});
