import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

function quoteIdent(name) {
  return `\`${String(name).replace(/`/g, '``')}\``;
}

/**
 * Pick the utf8mb4 collation for the schema. MySQL 8.0+ has
 * utf8mb4_0900_ai_ci; MariaDB and MySQL 5.7 (common on shared Plesk hosts) do
 * not, so they get utf8mb4_unicode_ci instead. Both are case-insensitive.
 */
export function schemaCollation(version) {
  const text = String(version ?? '');
  if (/mariadb/i.test(text)) return 'utf8mb4_unicode_ci';
  const match = /^(\d+)\./.exec(text);
  return match && Number(match[1]) >= 8 ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_unicode_ci';
}

/** Read schema.sql and return its individual statements (idempotent DDL). */
function schemaStatements(collation) {
  const statements = fs
    .readFileSync(SCHEMA_PATH, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
  if (collation === 'utf8mb4_0900_ai_ci') return statements;
  return statements.map((statement) =>
    statement.replaceAll('utf8mb4_0900_ai_ci', collation),
  );
}

function connectionOptions(config) {
  const options = {
    host: config.dbHost,
    port: config.dbPort,
    user: config.dbUser,
    password: config.dbPassword,
    timezone: 'Z', // all DATETIME values are UTC
    charset: 'utf8mb4',
    connectTimeout: 10_000,
  };
  if (config.dbSsl) {
    options.ssl = config.dbSsl;
  } else if (config.dbAllowPublicKeyRetrieval) {
    // Required for caching_sha2_password's first login over a non-TLS channel
    // (a fresh MySQL 8.4 user has no cached password hash yet).
    options.allowPublicKeyRetrieval = true;
  }
  return options;
}

function createPool(config) {
  return mysql.createPool({
    ...connectionOptions(config),
    database: config.dbName,
    waitForConnections: true,
    connectionLimit: config.dbPoolSize,
    queueLimit: 0,
    enableKeepAlive: true,
  });
}

function describeError(err, config, prefix = 'Could not connect to MySQL') {
  const hint =
    err.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED'
      ? ' Hint: enable TLS (DB_SSL=true) or allow public key retrieval on a trusted network (DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true).'
      : '';
  const wrapped = new Error(
    `${prefix} at ${config.dbHost}:${config.dbPort} ` +
      `(database "${config.dbName}", user "${config.dbUser}"): ${err.message}${hint}`,
  );
  wrapped.cause = err;
  wrapped.code = err.code;
  return wrapped;
}

/**
 * Open the MySQL connection pool and make sure the database and schema exist.
 *
 * If the configured database does not exist yet and the MySQL user is allowed
 * to create databases, it is created with utf8mb4 / utf8mb4_0900_ai_ci. The
 * schema (server/src/db/schema.sql) is applied on every boot and is idempotent.
 */
export async function openDatabase(config) {
  let pool = createPool(config);
  let collation;
  try {
    const [rows] = await pool.query('SELECT VERSION() AS version');
    collation = schemaCollation(rows[0]?.version);
  } catch (err) {
    await pool.end().catch(() => {});
    if (err.code !== 'ER_BAD_DB_ERROR') {
      throw describeError(err, config);
    }

    // Unknown database: create it, then reconnect with the database selected.
    let admin;
    try {
      admin = await mysql.createConnection(connectionOptions(config));
      const [rows] = await admin.query('SELECT VERSION() AS version');
      const dbCollation = schemaCollation(rows[0]?.version);
      await admin.query(
        `CREATE DATABASE IF NOT EXISTS ${quoteIdent(config.dbName)} ` +
          `CHARACTER SET utf8mb4 COLLATE ${dbCollation}`,
      );
    } catch (createErr) {
      throw describeError(createErr, config, 'Database does not exist and could not be created');
    } finally {
      if (admin) await admin.end().catch(() => {});
    }

    pool = createPool(config);
    try {
      const [rows] = await pool.query('SELECT VERSION() AS version');
      collation = schemaCollation(rows[0]?.version);
    } catch (err) {
      await pool.end().catch(() => {});
      throw describeError(err, config);
    }
  }

  try {
    for (const statement of schemaStatements(collation)) {
      await pool.query(statement);
    }
    await applySchemaUpgrades(pool);
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  }

  return pool;
}

/**
 * In-place upgrades for databases created by an older SelfCloud version.
 * `CREATE TABLE IF NOT EXISTS` never adds columns to existing tables, so new
 * columns are added here. Safe to run on every boot.
 */
async function applySchemaUpgrades(pool) {
  const [roleColumns] = await pool.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`,
  );
  if (Number(roleColumns[0].count) === 0) {
    await pool.query(
      "ALTER TABLE users ADD COLUMN `role` VARCHAR(20) NOT NULL DEFAULT 'user' AFTER password_hash",
    );
  }

  // Optional phone number used for SMS OTP sign-in (schema.sql creates it for
  // new installs; older tables get the column and unique index here).
  const [phoneColumns] = await pool.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'phone'`,
  );
  if (Number(phoneColumns[0].count) === 0) {
    await pool.query(
      "ALTER TABLE users ADD COLUMN phone VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER `role`",
    );
  }
  const [phoneIndexes] = await pool.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'uq_users_phone'`,
  );
  if (Number(phoneIndexes[0].count) === 0) {
    await pool.query('ALTER TABLE users ADD UNIQUE KEY uq_users_phone (phone)');
  }

  // Public share links on files (schema.sql creates them for new installs;
  // older nodes tables get the columns and unique index here).
  const [shareTokenColumns] = await pool.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'nodes' AND COLUMN_NAME = 'share_token'`,
  );
  if (Number(shareTokenColumns[0].count) === 0) {
    await pool.query(
      "ALTER TABLE nodes ADD COLUMN share_token VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER deleted_at",
    );
  }
  const [sharedAtColumns] = await pool.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'nodes' AND COLUMN_NAME = 'shared_at'`,
  );
  if (Number(sharedAtColumns[0].count) === 0) {
    await pool.query('ALTER TABLE nodes ADD COLUMN shared_at DATETIME(3) NULL AFTER share_token');
  }
  const [shareTokenIndexes] = await pool.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'nodes' AND INDEX_NAME = 'uq_nodes_share_token'`,
  );
  if (Number(shareTokenIndexes[0].count) === 0) {
    await pool.query('ALTER TABLE nodes ADD UNIQUE KEY uq_nodes_share_token (share_token)');
  }

  // There must always be a super admin when accounts exist. Upgraded
  // databases have no role values yet: the oldest account is promoted.
  const [[counts]] = await pool.query(
    "SELECT COUNT(*) AS total, COALESCE(SUM(`role` = 'super_admin'), 0) AS admins FROM users",
  );
  if (Number(counts.total) > 0 && Number(counts.admins) === 0) {
    await pool.query(
      "UPDATE users SET `role` = 'super_admin' WHERE id = " +
        '(SELECT id FROM (SELECT MIN(id) AS id FROM users) AS oldest)',
    );
  }
}

/** Close the pool, waiting for in-flight queries to finish. */
export async function closeDatabase(pool) {
  if (!pool) return;
  try {
    await pool.end();
  } catch {
    // Ignore close errors during shutdown.
  }
}

/**
 * Run `work(conn)` inside a transaction on a dedicated pooled connection.
 * Commits when the callback resolves, rolls back if it throws.
 */
export async function withTransaction(pool, work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback errors; the original error is more useful.
    }
    throw err;
  } finally {
    conn.release();
  }
}

/** True for MySQL duplicate-key errors (unique index violation, errno 1062). */
export function isDuplicateKeyError(err) {
  return Boolean(err) && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062);
}
