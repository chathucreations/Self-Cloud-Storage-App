import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { createConfig } from '../src/config.js';
import { openDatabase, closeDatabase } from '../src/db/database.js';

// Upgrading a database created before users.role existed: the column is added
// on boot and the oldest account becomes the super admin.
const MIGRATION_DB = `${process.env.TEST_DB_NAME || 'selfcloud_test'}_migration`;

test('openDatabase upgrades a pre-role users table and promotes the oldest account', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selfcloud-migrate-'));
  const config = createConfig({
    dataDir: tmpDir,
    dbName: MIGRATION_DB,
    port: 0,
    host: '127.0.0.1',
    logRequests: false,
    loginRateLimitEnabled: false,
  });
  const admin = await mysql.createConnection({
    host: config.dbHost,
    port: config.dbPort,
    user: config.dbUser,
    password: config.dbPassword,
  });
  let db;
  try {
    await admin.query(`DROP DATABASE IF EXISTS \`${MIGRATION_DB}\``);
    // utf8mb4_unicode_ci (not utf8mb4_0900_ai_ci) so this test also runs on MariaDB.
    await admin.query(`CREATE DATABASE \`${MIGRATION_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await admin.query(`USE \`${MIGRATION_DB}\``);
    await admin.query(`
      CREATE TABLE users (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        username VARCHAR(64) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        created_at DATETIME(3) NOT NULL,
        PRIMARY KEY (id),
        UNIQUE KEY uq_users_username (username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await admin.query(
      "INSERT INTO users (username, password_hash, created_at) VALUES ('oldadmin', 'x', NOW(3)), ('member', 'y', NOW(3))",
    );

    db = await openDatabase(config);

    const [columns] = await db.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
          AND COLUMN_NAME IN ('role', 'phone')`,
    );
    assert.deepEqual(columns.map((c) => c.COLUMN_NAME).sort(), ['phone', 'role']);

    const [phoneIndex] = await db.query(
      `SELECT COUNT(*) AS count FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
          AND INDEX_NAME = 'uq_users_phone' AND NON_UNIQUE = 0`,
    );
    assert.equal(Number(phoneIndex[0].count), 1, 'phone column must be unique');

    // The OTP table is created on upgraded databases too.
    const [otpColumns] = await db.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'otp_codes'`,
    );
    assert.ok(otpColumns.some((c) => c.COLUMN_NAME === 'code_hash'));
    assert.ok(otpColumns.some((c) => c.COLUMN_NAME === 'consumed_at'));

    // Upgraded rows default to no phone number.
    const [phoneRows] = await db.query('SELECT username, phone FROM users ORDER BY id');
    assert.ok(phoneRows.every((row) => row.phone === null));

    const [rows] = await db.query('SELECT username, `role` FROM users ORDER BY id');
    assert.deepEqual(
      rows.map((row) => [row.username, row.role]),
      [
        ['oldadmin', 'super_admin'],
        ['member', 'user'],
      ],
    );
  } finally {
    if (db) await closeDatabase(db);
    await admin.query(`DROP DATABASE IF EXISTS \`${MIGRATION_DB}\``).catch(() => {});
    await admin.end().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
