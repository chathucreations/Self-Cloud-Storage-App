import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schemaCollation } from '../src/db/database.js';

// Pure helper tests: no database connection is made.
test('schemaCollation uses MySQL 8 collation only on MySQL 8+', () => {
  assert.equal(schemaCollation('8.4.10'), 'utf8mb4_0900_ai_ci');
  assert.equal(schemaCollation('8.0.36-0ubuntu0.22.04.1'), 'utf8mb4_0900_ai_ci');
  assert.equal(schemaCollation('9.1.0'), 'utf8mb4_0900_ai_ci');
});

test('schemaCollation falls back to utf8mb4_unicode_ci on MariaDB and older MySQL', () => {
  // Plesk hosts commonly run MariaDB (10.x / 11.x) or older MySQL.
  assert.equal(schemaCollation('10.11.6-MariaDB-0+deb12u1'), 'utf8mb4_unicode_ci');
  assert.equal(schemaCollation('11.4.2-MariaDB'), 'utf8mb4_unicode_ci');
  assert.equal(schemaCollation('5.7.44'), 'utf8mb4_unicode_ci');
  assert.equal(schemaCollation(''), 'utf8mb4_unicode_ci');
  assert.equal(schemaCollation(undefined), 'utf8mb4_unicode_ci');
});
