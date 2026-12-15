require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const isProduction = process.env.NODE_ENV === 'production';
const dbHost = String(process.env.DB_HOST || 'localhost').trim();
const usesLoopbackDatabase = /^(?:localhost|127\.0\.0\.1|::1|\[::1\])$/i.test(dbHost);
const migrationUser = process.env.MIGRATION_DB_USER || (!isProduction ? process.env.DB_USER : undefined);
const migrationPassword = process.env.MIGRATION_DB_PASSWORD || (!isProduction ? process.env.DB_PASSWORD : undefined);

if (!migrationUser || !migrationPassword) {
  throw new Error('Defina MIGRATION_DB_USER e MIGRATION_DB_PASSWORD para executar migrações.');
}
if (isProduction && process.env.MIGRATION_DB_SSL !== 'true' && !usesLoopbackDatabase) {
  throw new Error('MIGRATION_DB_SSL=true é obrigatório em produção quando a base não está no mesmo servidor.');
}

const pool = new Pool({
  host: dbHost,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'impacta_local',
  user: migrationUser,
  password: migrationPassword,
  ssl: process.env.MIGRATION_DB_SSL === 'true' ? { rejectUnauthorized: true } : false,
  max: 1,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 10000,
  application_name: 'impacta-migrations',
  options: '-c search_path=impacta,public -c statement_timeout=60000 -c lock_timeout=10000',
});

const migrationsDir = path.join(__dirname, 'migrations');
const ledgerTable = 'public.impacta_schema_migrations';
const advisoryLockKey = '78456321901';

// Hashes divergentes detectados no banco local para estas versões já aplicadas.
// Só os pares exactos são aceites e as migrações nunca são executadas novamente.
const approvedAppliedChecksumDrift = Object.freeze({
  '001_initial.sql': ['d4446aa44c63fdf5a545b45790af1b8db2fa6fc740b697fa155859fa67037558', '27ae8da876c1f0368719c2b1fbe70b1a50c4b2963a0e952668239b566fe222bf'],
  '002_admin_profile_and_location.sql': ['dc967088447641a8ffb8ba1d9c01d1d15b21c4363198c1d62453890d2bdfce6e', '5955583a92ce0e7736d68ae14f19a02fbf208d5b194149cbdec6b0b297baada0'],
  '003_media_processing_metadata.sql': ['978478c5790a91f9baec6b4f063fbe7ce75c4f49d44af16223717f7a480a0413', '47c938876091026c159ea022251bf66333535a7aadecd2b7e42dee572132279d'],
  '005_comment_media.sql': ['778088a3ef87a886108eacc032153333f192e8b1c394ac11312184768e690b1d', 'dbf585419657957156d44efa6b00ad95786e39738cbd5138a7e3ccef4155792a'],
  '006_post_shares_and_image_only_comments.sql': ['1999e49a5599189ec7ee26e1c4804a0f0b36bb29468cbebc7f7e79c3ac16d3cd', '2503782b4c1da2a6fb196a0efaa16d06e2e95bcb08e0e7e6a68b220e858d4c57'],
  '007_fix_media_rls_recursion.sql': ['92f8a054b3cdf25856937c33269c016dc07a22fba78917829ecea8967bbb1410', '9a9102a7a25d9f9b917ff198e4aabda1d4560f9cafe017d9f3a352dcee1bed53'],
  '009_community_member_counts.sql': ['07b5c43be35afb77baecac321b8508ff1280416df8f69e452fa7f728ebe93391', '5cd60ec77ea2ca9893d626d938de7dfb4f1b09236421d80b2fde61ff4e1618b0'],
  '010_community_chat.sql': ['e4785fbaeb6206790b6cc94dd9be1b364a527a1eea5dcac439cf950abd7cd2f9', '0ce4479585453bc402dd3e9c5521364dfe8b7957d470f62daac191802a1eeba5'],
  '011_media_worker_queue_permission.sql': ['94ae049747105b71ae7fbbabb5bb7a1d8dbcff666dbbcf2fa16d47f0eae05f8f', 'b147f3fe614efffc177ca68fff13928cc8ade946251bd51054fd60e45bd9474e'],
  '012_secure_media_scan_completion.sql': ['f27712a4a2ecc78b20f4508c7570394c2b5d5118a828b2dd4134ea94086e44b6', '40502d1c68cef5057cbcbed2f5748b9bd36ae777ce3452850a02fbaa3c1c3db6'],
  '016_comment_media_runtime_insert_grant.sql': ['18be6d7219ddcd4c861d0eb8886324eba92f4d753035868bb6d6ce20e3a923e0', '2965fef658698cb47d2d5ffaf8beaf51a14a67681a74e9223c7662325c135a8b'],
  '017_admin_console_management.sql': ['54c25677d3064c7bebe9a6a0199a2712f01023f22fb951d83341697d5a7027a1', 'd5903075d681818dc8201af99d19fb7efc7eadffc7d8e0a3f321ca24ba177326'],
  '019_user_verification_seals.sql': ['c172b1899909d381c44b2c427b2f096505ddb8617d0fb4d731dd71429ac7dd5e', 'fe37a02d6196de211d6d28a500aae06ea5291f4a878a784c67e77bb41d57b692'],
  '021_admin_only_user_verification.sql': ['ea1d9190fbfc409d6926bc94e96e6a4e7f22b6e32a4e3f610addb74f7e21edc9', '64661a4a0f12617131963b2c52c449778a07fd71a16efb08ddd0f4cc1849e84a'],
  '022_preserve_verification_media_access.sql': ['92202b4f9af81b7f45856e8e2e005e57dafc49666a3bcc28290c8753c41ee029', 'c1f3e58011911a27cafaa9cdcdeaa00b7eff46d2978ee79e61a73ef86159d8c5'],
  '024_protect_user_account_status.sql': ['f5e5f32a44c36de76e27f3caf8ca97e403e5ed405746d1d8235bdbf5b796abee', '0cf738170d193bd6ee4ee4af4c7421eb1c3e04ae44e3afb6873c4d42c2c663e5'],
  '025_media_storage_function_document_access.sql': ['33780a0cf9d60e257606354f695fe1bf8cd9e4f239f261d6fd0b00a94663cffb', 'a45bd6a3d8294d344845d7affb51f296f9f046a263250ee20e1c497dcdfe7159'],
  '026_retire_bootstrap_fiction.sql': ['cabd37d3264880f19244e37f8ceef3ccf891f0f26cce8b05a656f0236a6e7911', 'a683ee031e9e4712e5ba34273d507e5dbecb4a4f21ef93fda401096e5b02d449'],
  '028_reconcile_designated_owner_admin.sql': ['9c8e3ef126c2a3f34efe2e4a15591079472d54d2424c2d2da628cc731de057f9', 'e769f657f6201606f1438a675c0ad662c1fc6be81cb472071edaa15db1d3a1d7'],
  '029_top_active_institutions.sql': ['a86401d31669a2ece56c905f4281601d078737cfbaa83e8434d869619876603f', '7e082afb080331841dd34c27c52533d0ef357d32e6cd274698e53dfd06bd24e0'],
  '030_hashtag_create_policy_active_profile.sql': ['84db3df70b872e7755094b096439c305862b0df8071919e454b1ace26c60c1cf', '07d0e88f20f6b497c8a12a4dab2e838603c47f194242fb7276705df7ac3bc0a9'],
  '031_private_communities_discovery_and_join_requests.sql': ['aeede59d5a78e5a3e86bbe0f1e18488949fb6ff0bf4401ed72d84018433f8665', '5ee2c29798f52b375ed3fb11c0bd35deffa75eb51d83d8fcd1706599ab831e76'],
  '032_break_verification_document_rls_recursion.sql': ['e5f83b3aba595496123a0a094fd5fb1ed39702a1f3ab8d82f1798615ae85e6ed', '81dff07beadf3d60617a04dcd50b3f01783adc5ec5987de3342f1eb36aa24375'],
  '055_expanded_daily_game_types.sql': ['fdd6ffeca226bbb28ecdecb5b5c0a1cfef8384caacff272024dadd4e55a935c8', 'fdd6ffeca226bbb28ecdecb5b5c0a1cfef8384caaccf272024dadd4e55a935c8'],
});

function withoutOuterTransaction(sql) {
  const lines = sql.split(/\r?\n/);
  const isSqlLine = (line) => line.trim() && !line.trim().startsWith('--');
  const first = lines.findIndex(isSqlLine);
  if (first >= 0 && /^BEGIN\s*;\s*$/i.test(lines[first].trim())) lines.splice(first, 1);

  let last = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (isSqlLine(lines[index])) {
      last = index;
      break;
    }
  }
  if (last >= 0 && /^COMMIT\s*;\s*$/i.test(lines[last].trim())) lines.splice(last, 1);
  return lines.join('\n');
}

async function runMigrations() {
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await client.query('SELECT pg_advisory_lock($1::bigint)', [advisoryLockKey]);
    lockAcquired = true;

    const state = await client.query(
      "SELECT to_regclass('public.impacta_schema_migrations') AS ledger, " +
      "to_regclass('public.users') AS legacy_users, " +
      "to_regclass('impacta.users') AS impacta_users"
    );
    const hasLedger = state.rows[0].ledger !== null;
    if (!hasLedger && (state.rows[0].legacy_users || state.rows[0].impacta_users)) {
      throw new Error(
        'Foi encontrado um esquema sem histórico de migrações. Nada foi alterado. Faça uma cópia de segurança e prepare uma migração de compatibilidade antes de continuar.'
      );
    }

    await client.query(
      'CREATE TABLE IF NOT EXISTS ' + ledgerTable + ' (' +
      'version VARCHAR(120) PRIMARY KEY, ' +
      'checksum CHAR(64) NOT NULL, ' +
      'applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'
    );
    await client.query('REVOKE ALL ON TABLE ' + ledgerTable + ' FROM PUBLIC');

    const files = fs.readdirSync(migrationsDir)
      .filter((file) => /^\d{3,}_[a-z0-9_]+\.sql$/i.test(file))
      .sort();

    if (files.length === 0) {
      throw new Error('Não foram encontrados ficheiros de migração em backend/database/migrations.');
    }

    const appliedRows = await client.query('SELECT version, checksum FROM ' + ledgerTable);
    const applied = new Map(appliedRows.rows.map((row) => [row.version, row.checksum.trim()]));

    for (const file of files) {
      const sqlPath = path.join(migrationsDir, file);
      const sqlBuffer = fs.readFileSync(sqlPath);
      const checksum = crypto.createHash('sha256').update(sqlBuffer).digest('hex');
      const previousChecksum = applied.get(file);

      if (previousChecksum) {
        const approvedDrift = approvedAppliedChecksumDrift[file];
        if (previousChecksum !== checksum && approvedDrift
            && approvedDrift[0] === previousChecksum && approvedDrift[1] === checksum) {
          console.warn('[Impacta DB] Hash histórico reconciliado para ' + file + '; não será executada novamente.');
          continue;
        }
        if (previousChecksum !== checksum) {
          throw new Error('A migração aplicada "' + file + '" foi alterada. Crie uma nova migração; não edite migrações já aplicadas.');
        }
        continue;
      }

      console.log('[Impacta DB] A aplicar ' + file);
      await client.query('BEGIN');
      try {
        await client.query(withoutOuterTransaction(sqlBuffer.toString('utf8')));
        await client.query(
          'INSERT INTO ' + ledgerTable + ' (version, checksum) VALUES ($1, $2)',
          [file, checksum]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    console.log('[Impacta DB] Migrações concluídas.');
  } finally {
    if (lockAcquired) {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [advisoryLockKey]).catch(() => {});
    }
    client.release();
    await pool.end();
  }
}

runMigrations().catch((error) => {
  console.error('[Impacta DB] Migração interrompida:', error.message);
  process.exitCode = 1;
});
