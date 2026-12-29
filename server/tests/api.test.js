import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { createConfig } from '../src/config.js';
import { openDatabase, closeDatabase } from '../src/db/database.js';
import { createUser, setUserPassword, setUserRole } from '../src/services/users.js';
import { createApp } from '../src/app.js';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

// Dedicated test database on the configured MySQL server, dropped before and
// after the run so the real "storage" database is never touched.
const TEST_DB_NAME = process.env.TEST_DB_NAME || 'selfcloud_test';

async function dropTestDatabase(cfg) {
  const admin = await mysql.createConnection({
    host: cfg.dbHost,
    port: cfg.dbPort,
    user: cfg.dbUser,
    password: cfg.dbPassword,
  });
  try {
    await admin.query(`DROP DATABASE IF EXISTS \`${TEST_DB_NAME}\``);
  } finally {
    await admin.end();
  }
}

let tmpDir;
let config;
let db;
let server;
let base;
let token;

// In-memory SMS transport: integration tests capture messages and never send
// real SMS. Each entry is { recipient, message }.
const smsMessages = [];
const smsSender = {
  configured: true,
  provider: 'test',
  failNext: false,
  async send({ recipient, message }) {
    if (this.failNext) {
      this.failNext = false;
      const err = new Error('simulated SMS outage');
      throw err;
    }
    smsMessages.push({ recipient, message });
  },
};

function lastOtpCode() {
  const last = smsMessages[smsMessages.length - 1];
  assert.ok(last, 'expected an SMS to have been sent');
  const match = /code is (\d{6})/i.exec(last.message);
  assert.ok(match, `expected a 6-digit code in "${last?.message}"`);
  return match[1];
}

function wrongCodeFor(code) {
  return code === '000000' ? '111111' : '000000';
}

async function api(method, route, { auth = true, body, headers = {}, raw = false } = {}) {
  const finalHeaders = { ...headers };
  if (auth && token) finalHeaders.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${base}${route}`, { method, headers: finalHeaders, body: payload });
  if (raw) return res;
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { res, data, status: res.status };
}

function fileForm(content, filename, fields = {}) {
  const form = new FormData();
  form.append('file', new Blob([content]), filename);
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  return form;
}

async function upload(content, filename, folderId, extra = {}) {
  const fields = {};
  if (folderId !== undefined) fields.folderId = folderId;
  Object.assign(fields, extra);
  const { res, data } = await api('POST', '/api/files/upload', {
    body: fileForm(content, filename, fields),
  });
  return { res, data };
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selfcloud-test-'));
  config = createConfig({
    dataDir: tmpDir,
    port: 0,
    host: '127.0.0.1',
    maxFileSizeMb: 1,
    tokenTtlDays: 1,
    adminUsername: '',
    adminPassword: '',
    logRequests: false,
    loginRateLimitEnabled: false,
    trustProxy: false,
    corsOrigins: '',
    publicBaseUrl: '',
    dbName: TEST_DB_NAME,
    // Never pick up a real SMS_API_TOKEN from server/.env during tests.
    smsEnabled: true,
    smsApiToken: '',
    otpTtlSeconds: 600,
    otpCooldownSeconds: 60,
    otpMaxAttempts: 3,
  });
  await dropTestDatabase(config);
  db = await openDatabase(config);
  await createUser(db, 'alice', 'correct-horse-battery');
  // Inject the fake SMS sender: no real SMS can ever be sent by the suite.
  const app = createApp({ config, db, smsSender });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'alice', password: 'correct-horse-battery' },
  });
  assert.equal(login.status, 200);
  token = login.data.token;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) await closeDatabase(db);
  if (config) await dropTestDatabase(config);
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('health, auth and bearer enforcement', async () => {
  const health = await api('GET', '/api/health', { auth: false });
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  const anon = await api('GET', '/api/files', { auth: false });
  assert.equal(anon.status, 401);
  assert.equal(anon.data.error.code, 'unauthorized');

  const badHeader = await api('GET', '/api/files', {
    auth: false,
    headers: { Authorization: 'Basic YWxpY2U6d3Jvbmc=' },
  });
  assert.equal(badHeader.status, 401);

  const bad = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'alice', password: 'wrong-password' },
  });
  assert.equal(bad.status, 401);
  assert.equal(bad.data.error.code, 'invalid_credentials');

  const wrongUser = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'nobody', password: 'wrong-password' },
  });
  assert.equal(wrongUser.status, 401);

  const me = await api('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'alice');
  assert.ok(me.data.session.expiresAt);

  const root = await api('GET', '/api/files');
  assert.equal(root.status, 200);
  assert.equal(root.data.folder.id, 'root');
  assert.equal(root.data.folder.name, 'My Drive');
  assert.deepEqual(root.data.items, []);
  assert.equal(root.data.breadcrumb[0].id, 'root');
});

test('folders: create, validation, duplicates, rename, move and cycle protection', async () => {
  const docs = await api('POST', '/api/folders', { body: { name: 'Documents' } });
  assert.equal(docs.status, 201);
  assert.equal(docs.data.type, 'folder');
  assert.equal(docs.data.parentId, null);
  assert.equal(docs.data.version, 1);
  assert.equal(docs.data.syncStatus, 'synced');

  const duplicate = await api('POST', '/api/folders', { body: { name: 'documents' } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.error.code, 'name_conflict');

  for (const badName of ['..', '.', '../etc', 'a/b', 'a\\b', '', '   ', 'x'.repeat(201), 42]) {
    const bad = await api('POST', '/api/folders', { body: { name: badName } });
    assert.equal(bad.status, 400, `expected 400 for ${JSON.stringify(badName)}`);
    assert.equal(bad.data.error.code, 'invalid_name');
  }

  const y2025 = await api('POST', '/api/folders', {
    body: { name: '2025', parentId: docs.data.id },
  });
  assert.equal(y2025.status, 201);
  assert.equal(y2025.data.parentId, docs.data.id);

  const inside = await api('GET', `/api/files?folderId=${encodeURIComponent(y2025.data.id)}`);
  assert.equal(inside.status, 200);
  assert.deepEqual(
    inside.data.breadcrumb.map((c) => c.name),
    ['My Drive', 'Documents', '2025'],
  );
  assert.equal(inside.data.folder.id, y2025.data.id);

  const cycle = await api('POST', `/api/files/${docs.data.id}/move`, {
    body: { parentId: y2025.data.id },
  });
  assert.equal(cycle.status, 400);
  assert.equal(cycle.data.error.code, 'invalid_move');

  const selfMove = await api('PATCH', `/api/files/${docs.data.id}`, {
    body: { parentId: docs.data.id },
  });
  assert.equal(selfMove.status, 400);

  const renamed = await api('PATCH', `/api/files/${y2025.data.id}`, {
    body: { name: 'Archive 2025', expectedVersion: 1 },
  });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.name, 'Archive 2025');
  assert.equal(renamed.data.version, 2);

  const stale = await api('PATCH', `/api/files/${y2025.data.id}`, {
    body: { name: 'Stale', expectedVersion: 1 },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.error.code, 'version_conflict');

  const noop = await api('PATCH', `/api/files/${y2025.data.id}`, { body: {} });
  assert.equal(noop.status, 400);
  assert.equal(noop.data.error.code, 'nothing_to_update');

  const unknown = await api('GET', '/api/files/does-not-exist');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.error.code, 'node_not_found');

  const badParent = await api('POST', '/api/folders', {
    body: { name: 'Nope', parentId: 'missing-folder' },
  });
  assert.equal(badParent.status, 404);
  assert.equal(badParent.data.error.code, 'folder_not_found');
});

test('uploads, metadata, list sorting/search and conflict handling', async () => {
  const docs = (await api('GET', '/api/files')).data.items.find((i) => i.name === 'Documents');
  assert.ok(docs);

  const first = await upload('hello world', 'hello.txt', docs.id, {
    clientModifiedAt: '2025-01-02T03:04:05.000Z',
  });
  assert.equal(first.res.status, 201);
  assert.equal(first.data.name, 'hello.txt');
  assert.equal(first.data.size, 11);
  assert.equal(first.data.hash, sha256('hello world'));
  assert.equal(first.data.mimeType, 'text/plain');
  assert.equal(first.data.parentId, docs.id);
  assert.equal(first.data.version, 1);
  assert.equal(first.data.modifiedAt, '2025-01-02T03:04:05.000Z');
  assert.equal(first.data.syncStatus, 'synced');

  const folderId = first.data.parentId;
  const y2025 = (await api('GET', `/api/files?folderId=${encodeURIComponent(folderId)}`)).data.items.find(
    (i) => i.type === 'folder',
  );

  const inSub = await upload('nested', 'photo.png', y2025.id);
  assert.equal(inSub.res.status, 201);
  assert.equal(inSub.data.mimeType, 'image/png');

  // Yellow/green listing: folders first, then files sorted by name.
  const listed = await api('GET', `/api/files?folderId=${encodeURIComponent(y2025.id)}&sort=name&order=asc`);
  assert.equal(listed.status, 200);
  assert.equal(listed.data.items[0].name, 'photo.png');
  assert.equal(listed.data.total, 1);

  const sortedDesc = await api('GET', `/api/files?folderId=${encodeURIComponent(folderId)}&sort=size&order=desc`);
  assert.equal(sortedDesc.data.items[0].type, 'folder');
  assert.equal(sortedDesc.data.items[1].name, 'hello.txt');

  const onlyFolders = await api('GET', `/api/files?folderId=${encodeURIComponent(folderId)}&type=folder`);
  assert.equal(onlyFolders.data.items.length, 1);
  assert.equal(onlyFolders.data.items[0].type, 'folder');

  const search = await api('GET', '/api/files?search=hello');
  assert.equal(search.status, 200);
  assert.equal(search.data.items.length, 1);
  assert.equal(search.data.items[0].name, 'hello.txt');
  assert.equal(search.data.folder, null);

  const wildcardSearch = await api('GET', '/api/files?search=%25');
  assert.equal(wildcardSearch.status, 200);
  assert.equal(wildcardSearch.data.items.length, 0, 'LIKE wildcard must be escaped');

  // Duplicate upload auto-renames; overwrite replaces content and bumps version.
  const duplicate = await upload('second copy', 'hello.txt', folderId);
  assert.equal(duplicate.res.status, 201);
  assert.equal(duplicate.data.name, 'hello (1).txt');
  assert.notEqual(duplicate.data.id, first.data.id);

  const overwritten = await upload('HELLO WORLD UPDATED', 'hello.txt', folderId, { overwrite: 'true' });
  assert.equal(overwritten.res.status, 200);
  assert.equal(overwritten.data.id, first.data.id);
  assert.equal(overwritten.data.name, 'hello.txt');
  assert.equal(overwritten.data.version, 2);
  assert.equal(overwritten.data.size, 19);
  const downloadAfter = await api('GET', `/api/files/${first.data.id}/download`, { raw: true });
  assert.equal(await downloadAfter.text(), 'HELLO WORLD UPDATED');

  const count = (await api('GET', `/api/files?folderId=${encodeURIComponent(folderId)}&type=file`)).data.total;
  assert.equal(count, 2);

  // Upload filename traversal attempts are reduced to a safe basename.
  const traversal = await upload('safe', '../../evil.txt', folderId);
  assert.equal(traversal.res.status, 201);
  assert.equal(traversal.data.name, 'evil.txt');
  assert.equal(traversal.data.parentId, folderId);
  const backslash = await upload('safe2', '..\\..\\win.txt', folderId);
  assert.equal(backslash.data.name, 'win.txt');
  assert.throws(() => fs.accessSync(path.join(tmpDir, 'evil.txt')));

  // Rename and move a file through both endpoints.
  const renamed = await api('PATCH', `/api/files/${first.data.id}`, { body: { name: 'greeting.txt' } });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.name, 'greeting.txt');
  assert.equal(renamed.data.version, 3);

  const moved = await api('POST', `/api/files/${first.data.id}/move`, {
    body: { parentId: docs.id },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.parentId, docs.id);
  assert.equal(moved.data.name, 'greeting.txt');

  const clash = await api('PATCH', `/api/files/${first.data.id}`, {
    body: { name: 'photo.png', parentId: y2025.id },
  });
  assert.equal(clash.status, 409);
  assert.equal(clash.data.error.code, 'name_conflict');

  const noTarget = await api('POST', `/api/files/${first.data.id}/move`, { body: {} });
  assert.equal(noTarget.status, 400);
  assert.equal(noTarget.data.error.code, 'parent_required');

  const missingFile = await api('POST', '/api/files/upload', {
    body: fileForm('x', 'x.txt', { folderId: 'no-such-folder' }),
  });
  assert.equal(missingFile.status, 404);
  assert.equal(missingFile.data.error.code, 'folder_not_found');

  const noFile = await api('POST', '/api/files/upload', {
    body: new FormData(),
  });
  assert.equal(noFile.status, 400);
  assert.equal(noFile.data.error.code, 'file_required');
});

test('downloads: headers, inline allowlist, range requests and auth', async () => {
  const docs = (await api('GET', '/api/files')).data.items.find((i) => i.name === 'Documents');
  const y2025 = (await api('GET', `/api/files?folderId=${encodeURIComponent(docs.id)}`)).data.items.find(
    (i) => i.type === 'folder',
  );
  const greeting = (await api('GET', `/api/files?folderId=${encodeURIComponent(docs.id)}&search=greeting`)).data.items[0];
  assert.ok(greeting);

  const anon = await api('GET', `/api/files/${greeting.id}/download`, { auth: false });
  assert.equal(anon.status, 401);

  const attachment = await api('GET', `/api/files/${greeting.id}/download`, { raw: true });
  assert.equal(attachment.status, 200);
  assert.match(attachment.headers.get('content-disposition'), /^attachment;/);
  assert.match(attachment.headers.get('content-disposition'), /filename\*=UTF-8''greeting\.txt/);
  assert.match(attachment.headers.get('content-type'), /^text\/plain/);
  assert.equal(attachment.headers.get('x-content-type-options'), 'nosniff');

  const png = (await api('GET', `/api/files?folderId=${encodeURIComponent(y2025.id)}`)).data.items.find(
    (i) => i.name === 'photo.png',
  );
  const inlineImage = await api('GET', `/api/files/${png.id}/download?inline=1`, { raw: true });
  assert.match(inlineImage.headers.get('content-disposition'), /^inline;/);
  assert.equal(inlineImage.headers.get('content-type'), 'image/png');

  // Range request support for media/PDF seeking.
  const range = await api('GET', `/api/files/${greeting.id}/download`, {
    raw: true,
    headers: { Range: 'bytes=0-4' },
  });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), 'HELLO');
  assert.match(range.headers.get('content-range'), /^bytes 0-4\/19$/);

  // Active content (HTML/SVG) is always forced to attachment even with inline=1.
  const html = await upload('<script>alert(1)</script>', 'xss.html', docs.id);
  const htmlDownload = await api('GET', `/api/files/${html.data.id}/download?inline=1`, { raw: true });
  assert.match(htmlDownload.headers.get('content-disposition'), /^attachment;/);
  const svg = await upload('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'xss.svg', docs.id);
  assert.equal(svg.data.mimeType, 'image/svg+xml');
  const svgDownload = await api('GET', `/api/files/${svg.data.id}/download?inline=1`, { raw: true });
  assert.match(svgDownload.headers.get('content-disposition'), /^attachment;/);

  // Non-ASCII filenames survive Content-Disposition encoding.
  const unicode = await upload('unicode', 'résumé 日本.pdf', docs.id);
  assert.equal(unicode.data.name, 'résumé 日本.pdf');
  const unicodeDownload = await api('GET', `/api/files/${unicode.data.id}/download?inline=1`, { raw: true });
  assert.match(unicodeDownload.headers.get('content-disposition'), /^inline;/);
  assert.match(unicodeDownload.headers.get('content-disposition'), /filename\*=UTF-8''r%C3%A9sum%C3%A9%20%E6%97%A5%E6%9C%AC\.pdf/);

  const folderAsFile = await api('GET', `/api/files/${docs.id}/download`);
  assert.equal(folderAsFile.status, 400);
  assert.equal(folderAsFile.data.error.code, 'not_a_file');

  const missing = await upload('temporary', 'vanishing.txt', docs.id);
  await api('DELETE', `/api/files/${missing.data.id}`);
  const gone = await api('GET', `/api/files/${missing.data.id}/download`);
  assert.equal(gone.status, 404);
});

test('upload size limit and malformed input errors', async () => {
  const oversize = Buffer.alloc(1024 * 1024 + 64, 65);
  const { res, data } = await upload(oversize, 'too-big.bin');
  assert.equal(res.status, 413);
  assert.equal(data.error.code, 'file_too_large');
  assert.equal(data.error.details.maxBytes, 1024 * 1024);

  const malformed = await api('POST', '/api/files/upload', {
    headers: { 'Content-Type': 'application/json' },
    body: '{not json',
  });
  // malformed body is sent as JSON string with content-type JSON via helper
  const direct = await fetch(`${base}/api/files/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{not json',
  });
  assert.equal(direct.status, 400);
  assert.equal((await direct.json()).error.code, 'invalid_json');
  assert.ok(malformed.status >= 400);

  const badJson = await fetch(`${base}/api/folders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{bad',
  });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error.code, 'invalid_json');

  const unknown = await api('GET', '/api/nope');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.error.code, 'not_found');

  const badSort = await api('GET', '/api/files?sort=password');
  assert.equal(badSort.status, 400);
  assert.equal(badSort.data.error.code, 'invalid_sort');

  const badDate = await upload('x', 'bad-date.txt', undefined, { clientModifiedAt: 'not-a-date' });
  assert.equal(badDate.res.status, 400);
  assert.equal(badDate.data.error.code, 'invalid_date');

  // Failed uploads leave no temp files behind.
  const leftovers = fs.readdirSync(config.tmpDir);
  assert.deepEqual(leftovers, []);
});

test('change feed: cursor paging, upserts and deletes', async () => {
  const firstPage = await api('GET', '/api/sync/changes?cursor=0&limit=2');
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.data.changes.length, 2);
  assert.equal(firstPage.data.hasMore, true);
  assert.equal(firstPage.data.nextCursor, firstPage.data.changes[1].seq);
  assert.equal(firstPage.data.changes[0].action, 'upsert');
  assert.ok(firstPage.data.changes[0].item.id);
  assert.equal(firstPage.data.changes[0].seq < firstPage.data.changes[1].seq, true);

  // Walk the rest of the feed and verify cursor monotonicity + snapshot shape.
  let cursor = firstPage.data.nextCursor;
  const all = [...firstPage.data.changes];
  let guard = 0;
  while (guard < 100) {
    guard += 1;
    const page = await api('GET', `/api/sync/changes?cursor=${cursor}&limit=50`);
    all.push(...page.data.changes);
    cursor = page.data.nextCursor;
    if (!page.data.hasMore) break;
  }
  for (let i = 1; i < all.length; i += 1) {
    assert.ok(all[i].seq > all[i - 1].seq);
  }
  const docsFolder = all.find((c) => c.action === 'upsert' && c.item.name === 'Documents');
  assert.ok(docsFolder);

  // A no-op poll at head returns no changes and keeps the cursor at head.
  const head = (await api('GET', `/api/sync/changes?cursor=${cursor}`)).data;
  assert.equal(head.changes.length, 0);
  assert.equal(head.hasMore, false);
  assert.equal(head.nextCursor, head.latestCursor);

  // New mutations appear after the stored cursor.
  const created = await api('POST', '/api/folders', { body: { name: 'Sync Feed Test' } });
  const afterCreate = await api('GET', `/api/sync/changes?cursor=${cursor}`);
  assert.equal(afterCreate.data.changes.length, 1);
  assert.equal(afterCreate.data.changes[0].action, 'upsert');
  assert.equal(afterCreate.data.changes[0].item.id, created.data.id);
  assert.equal(afterCreate.data.changes[0].item.changeSeq, afterCreate.data.changes[0].seq);

  const newCursor = afterCreate.data.nextCursor;
  const deleted = await api('DELETE', `/api/files/${created.data.id}`);
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.data.deletedIds, [created.data.id]);
  const afterDelete = await api('GET', `/api/sync/changes?cursor=${newCursor}`);
  assert.equal(afterDelete.data.changes.length, 1);
  assert.equal(afterDelete.data.changes[0].action, 'delete');
  assert.equal(afterDelete.data.changes[0].id, created.data.id);
  assert.ok(afterDelete.data.changes[0].deletedAt);

  const invalidCursor = await api('GET', '/api/sync/changes?cursor=-5');
  assert.equal(invalidCursor.status, 200);
});

test('folder tree deletion, non-empty guard and blob cleanup', async () => {
  const tree = await api('POST', '/api/folders', { body: { name: 'Tree' } });
  const child = await api('POST', '/api/folders', { body: { name: 'Child', parentId: tree.data.id } });
  const grandchild = await api('POST', '/api/folders', {
    body: { name: 'Grandchild', parentId: child.data.id },
  });
  const f1 = await upload('one', 'one.txt', tree.data.id);
  const f2 = await upload('two', 'two.txt', grandchild.data.id);

  const blocked = await api('DELETE', `/api/files/${tree.data.id}`);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error.code, 'folder_not_empty');
  assert.equal(blocked.data.error.details.descendantCount, 4);

  const cursorBefore = (await api('GET', '/api/sync/changes?limit=1&cursor=999999')).data.latestCursor;
  const removed = await api('DELETE', `/api/files/${tree.data.id}?recursive=true`);
  assert.equal(removed.status, 200);
  assert.equal(removed.data.deleted, true);
  assert.equal(removed.data.id, tree.data.id);
  assert.equal(removed.data.deletedIds.length, 5);
  assert.ok(removed.data.deletedIds.includes(grandchild.data.id));
  assert.equal(removed.data.blobKeys, undefined, 'internal blob keys must not leak');

  for (const id of [tree.data.id, child.data.id, grandchild.data.id, f1.data.id, f2.data.id]) {
    const meta = await api('GET', `/api/files/${id}`);
    assert.equal(meta.status, 404);
  }
  const rootItems = (await api('GET', '/api/files')).data.items;
  assert.equal(rootItems.some((i) => i.name === 'Tree'), false);

  const deltas = (await api('GET', `/api/sync/changes?cursor=${cursorBefore}`)).data.changes;
  assert.equal(deltas.length, 5);
  assert.ok(deltas.every((c) => c.action === 'delete'));

  // Soft-deleted names can be reused.
  const again = await api('POST', '/api/folders', { body: { name: 'Tree' } });
  assert.equal(again.status, 201);

  const rootDelete = await api('DELETE', '/api/files/root');
  assert.equal(rootDelete.status, 400);
});

test('sync compare: backup mode creates folders, uploads changes and ignores remote extras', async () => {
  const scope = await api('POST', '/api/folders', { body: { name: 'Phone Backup' } });
  const scopeId = scope.data.id;

  const existing = await upload('old content', 'a.txt', scopeId);
  await upload('remote only', 'remote-only.txt', scopeId);

  const contentA = 'new content A';
  const contentB = 'new content B';
  const localItems = [
    { path: 'a.txt', type: 'file', hash: sha256(contentA), size: Buffer.byteLength(contentA), modifiedAt: '2025-02-01T00:00:00.000Z' },
    { path: 'sub/b.txt', type: 'file', hash: sha256(contentB), size: Buffer.byteLength(contentB) },
    { path: 'empty-folder', type: 'folder' },
  ];

  const compare = await api('POST', '/api/sync/compare', {
    body: { folderId: scopeId, mode: 'backup', localItems },
  });
  assert.equal(compare.status, 200);
  assert.equal(compare.data.mode, 'backup');
  assert.equal(compare.data.scopeFolder.id, scopeId);
  assert.ok(compare.data.folders.some((f) => f.id === scopeId && f.path === ''));
  assert.deepEqual(
    compare.data.toCreateFolders.map((f) => f.path).sort(),
    ['empty-folder', 'sub'],
  );
  assert.equal(compare.data.toUpload.length, 2);
  const uploadA = compare.data.toUpload.find((u) => u.path === 'a.txt');
  assert.equal(uploadA.reason, 'modified');
  assert.equal(uploadA.existingId, existing.data.id);
  assert.equal(uploadA.overwrite, true);
  const uploadB = compare.data.toUpload.find((u) => u.path === 'sub/b.txt');
  assert.equal(uploadB.reason, 'new');
  assert.equal(uploadB.overwrite, false);
  assert.equal(uploadB.parentPath, 'sub');
  assert.equal(compare.data.toDownload.length, 0);
  assert.deepEqual(compare.data.remoteOnly.map((r) => r.path), ['remote-only.txt']);
  assert.equal(compare.data.conflicts.length, 0);
  assert.ok(compare.data.cursor > 0);

  // Apply the plan like the Android worker does: folders shallow-first, then uploads.
  const folderIds = new Map(compare.data.folders.map((f) => [f.path, f.id]));
  for (const folder of compare.data.toCreateFolders) {
    const parentPath = folder.path.includes('/') ? folder.path.slice(0, folder.path.lastIndexOf('/')) : '';
    const created = await api('POST', '/api/folders', {
      body: { name: folder.path.split('/').pop(), parentId: folderIds.get(parentPath) },
    });
    assert.equal(created.status, 201);
    folderIds.set(folder.path, created.data.id);
  }
  const contentByPath = { 'a.txt': contentA, 'sub/b.txt': contentB };
  for (const item of compare.data.toUpload) {
    const uploaded = await upload(contentByPath[item.path], item.name, folderIds.get(item.parentPath), {
      overwrite: String(item.overwrite),
      ...(item.modifiedAt ? { clientModifiedAt: item.modifiedAt } : {}),
    });
    assert.ok([200, 201].includes(uploaded.res.status), JSON.stringify(uploaded.data));
  }

  const compareAgain = await api('POST', '/api/sync/compare', {
    body: { folderId: scopeId, mode: 'backup', localItems },
  });
  assert.equal(compareAgain.data.toCreateFolders.length, 0);
  assert.equal(compareAgain.data.toUpload.length, 0);
  assert.equal(compareAgain.data.unchanged, 2);
  assert.ok(compareAgain.data.folders.some((f) => f.path === 'sub'));
  assert.ok(compareAgain.data.folders.some((f) => f.path === 'empty-folder'));

  const afterA = await api('GET', `/api/files/${existing.data.id}`);
  assert.equal(afterA.data.size, Buffer.byteLength(contentA));
  assert.equal(afterA.data.hash, sha256(contentA));
  assert.equal(afterA.data.modifiedAt, '2025-02-01T00:00:00.000Z');
  assert.equal(afterA.data.version, 2);
  const downloadA = await api('GET', `/api/files/${existing.data.id}/download`, { raw: true });
  assert.equal(await downloadA.text(), contentA);
});

test('sync compare: validation, sanitization and mtime fallback', async () => {
  const scope = await api('POST', '/api/folders', { body: { name: 'Compare Rules' } });
  const scopeId = scope.data.id;
  const remote = await upload('12345', 'known.txt', scopeId, {
    clientModifiedAt: '2025-03-01T00:00:00.000Z',
  });

  // Path traversal and malformed entries become conflicts, never uploads.
  const bad = await api('POST', '/api/sync/compare', {
    body: {
      folderId: scopeId,
      localItems: [
        { path: '../escape.txt', hash: sha256('x'), size: 1 },
        { path: 'a/../../b.txt', hash: sha256('x'), size: 1 },
        { path: '/absolute.txt', hash: sha256('x'), size: 1 },
        { path: 'dir//double.txt', hash: sha256('x'), size: 1 },
        { path: 'badhash.txt', hash: 'not-a-hash', size: 1 },
        { path: 'ok.txt', type: 'file', size: 1, hash: 'f'.repeat(64) },
      ],
    },
  });
  assert.equal(bad.status, 200);
  assert.equal(bad.data.toUpload.length, 1);
  assert.equal(bad.data.toUpload[0].path, 'ok.txt');
  assert.ok(bad.data.conflicts.length >= 5);
  assert.ok(bad.data.conflicts.every((c) => c.reason !== undefined));

  const wrongMode = await api('POST', '/api/sync/compare', {
    body: { folderId: scopeId, mode: 'fast', localItems: [] },
  });
  assert.equal(wrongMode.status, 400);
  assert.equal(wrongMode.data.error.code, 'invalid_mode');

  const notArray = await api('POST', '/api/sync/compare', {
    body: { folderId: scopeId, localItems: 'nope' },
  });
  assert.equal(notArray.status, 400);
  assert.equal(notArray.data.error.code, 'invalid_items');

  const missingScope = await api('POST', '/api/sync/compare', {
    body: { folderId: 'missing-scope', localItems: [] },
  });
  assert.equal(missingScope.status, 404);

  // Without a local hash, equal size and a local mtime older than the remote
  // mtime count as unchanged; a newer local mtime triggers an upload.
  const older = await api('POST', '/api/sync/compare', {
    body: {
      folderId: scopeId,
      localItems: [{ path: 'known.txt', type: 'file', size: 5, modifiedAt: '2025-02-01T00:00:00.000Z' }],
    },
  });
  assert.equal(older.data.unchanged, 1);
  assert.equal(older.data.toUpload.length, 0);

  const newer = await api('POST', '/api/sync/compare', {
    body: {
      folderId: scopeId,
      localItems: [{ path: 'known.txt', type: 'file', size: 5, modifiedAt: '2025-04-01T00:00:00.000Z' }],
    },
  });
  assert.equal(newer.data.toUpload.length, 1);
  assert.equal(newer.data.toUpload[0].existingId, remote.data.id);
  assert.equal(newer.data.toUpload[0].overwrite, true);

  // Names are canonicalized the same way as stored server names.
  const canonical = await api('POST', '/api/sync/compare', {
    body: {
      folderId: scopeId,
      localItems: [{ path: 'folder /file .txt.', type: 'file', size: 2, hash: sha256('hi') }],
    },
  });
  assert.equal(canonical.data.toUpload[0].path, 'folder/file .txt');
  assert.equal(canonical.data.toUpload[0].name, 'file .txt');
  assert.deepEqual(canonical.data.toCreateFolders.map((f) => f.path), ['folder']);

  // File/folder collision at the same path is reported, and its children are not uploaded.
  const clash = await upload('x', 'blocked', scopeId);
  const blockedCompare = await api('POST', '/api/sync/compare', {
    body: {
      folderId: scopeId,
      localItems: [
        { path: 'blocked', type: 'folder' },
        { path: 'blocked/child.txt', type: 'file', size: 1, hash: sha256('c') },
      ],
    },
  });
  assert.equal(blockedCompare.data.toCreateFolders.some((f) => f.path === 'blocked'), false);
  assert.equal(blockedCompare.data.toUpload.some((u) => u.path === 'blocked/child.txt'), false);
  assert.ok(blockedCompare.data.conflicts.some((c) => c.path === 'blocked' && c.reason === 'type_mismatch'));
  assert.ok(blockedCompare.data.conflicts.some((c) => c.remoteId === clash.data.id));

  // Duplicate local paths (case-insensitive) are conflicts.
  const dup = await api('POST', '/api/sync/compare', {
    body: {
      folderId: scopeId,
      localItems: [
        { path: 'dup.txt', type: 'file', size: 1, hash: sha256('1') },
        { path: 'DUP.txt', type: 'file', size: 2, hash: sha256('22') },
      ],
    },
  });
  assert.equal(dup.data.toUpload.length, 1);
  assert.ok(dup.data.conflicts.some((c) => c.reason === 'duplicate_local_path'));
});

test('sync compare: two-way mode downloads remote-only and newer remote files', async () => {
  const scope = await api('POST', '/api/folders', { body: { name: 'Two Way' } });
  const scopeId = scope.data.id;
  const remoteNewer = await upload('remote newer', 'remote-newer.txt', scopeId, {
    clientModifiedAt: '2025-06-01T00:00:00.000Z',
  });
  const localNewer = await upload('old remote', 'local-newer.txt', scopeId, {
    clientModifiedAt: '2025-01-01T00:00:00.000Z',
  });
  const equalTime = await upload('same time remote', 'equal.txt', scopeId, {
    clientModifiedAt: '2025-05-01T00:00:00.000Z',
  });
  await upload('only on the server', 'remote-only.txt', scopeId);

  const result = await api('POST', '/api/sync/compare', {
    body: {
      folderId: scopeId,
      mode: 'two-way',
      localItems: [
        {
          path: 'remote-newer.txt',
          type: 'file',
          size: 100,
          hash: sha256('local older'),
          modifiedAt: '2025-05-01T00:00:00.000Z',
        },
        {
          path: 'local-newer.txt',
          type: 'file',
          size: 100,
          hash: sha256('local newer'),
          modifiedAt: '2025-07-01T00:00:00.000Z',
        },
        {
          path: 'equal.txt',
          type: 'file',
          size: 100,
          hash: sha256('different equal'),
          modifiedAt: '2025-05-01T00:00:00.000Z',
        },
        { path: 'local-only.txt', type: 'file', size: 3, hash: sha256('new') },
      ],
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.mode, 'two-way');
  assert.deepEqual(
    result.data.toUpload.map((u) => u.path).sort(),
    ['local-newer.txt', 'local-only.txt'],
  );
  const uploadLocalNewer = result.data.toUpload.find((u) => u.path === 'local-newer.txt');
  assert.equal(uploadLocalNewer.existingId, localNewer.data.id);
  const downloadPaths = result.data.toDownload.map((d) => d.path).sort();
  assert.deepEqual(downloadPaths, ['remote-newer.txt', 'remote-only.txt']);
  const remoteDownload = result.data.toDownload.find((d) => d.path === 'remote-newer.txt');
  assert.equal(remoteDownload.reason, 'modified_remote');
  assert.equal(remoteDownload.item.id, remoteNewer.data.id);
  assert.ok(result.data.conflicts.some((c) => c.path === 'equal.txt' && c.reason === 'conflict'));
  assert.ok(result.data.conflicts.some((c) => c.remoteId === equalTime.data.id));
});

test('web UI is served and logout revokes the token', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const csp = page.headers.get('content-security-policy');
  assert.ok(csp);
  // A plain-HTTP LAN deployment must not be rewritten to https:// by the CSP.
  assert.doesNotMatch(csp, /upgrade-insecure-requests/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /img-src[^;]*https:\/\/avatars\.githubusercontent\.com/);
  const html = await page.text();
  assert.match(html, /SelfCloud/);
  assert.match(html, /Buddhika Chathuranga/);
  assert.match(html, /Senior Software Engineer/);

  const script = await fetch(`${base}/app.js`);
  assert.equal(script.status, 200);
  const css = await fetch(`${base}/styles.css`);
  assert.equal(css.status, 200);

  const logout = await api('POST', '/api/auth/logout');
  assert.equal(logout.status, 204);
  const afterLogout = await api('GET', '/api/files');
  assert.equal(afterLogout.status, 401);
  const afterLogoutMe = await api('GET', '/api/auth/me');
  assert.equal(afterLogoutMe.status, 401);

  // Logging in again creates a fresh working token.
  const relogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'alice', password: 'correct-horse-battery' },
  });
  token = relogin.data.token;
  const meAgain = await api('GET', '/api/auth/me');
  assert.equal(meAgain.status, 200);
});

test('concurrent mutations keep the change feed gap-free and names unique', async () => {
  const headBefore = (await api('GET', '/api/sync/changes?cursor=999999999&limit=1')).data.latestCursor;

  // Eight independent creations in parallel must all succeed and produce eight
  // consecutive change ids (the change counter serializes committing writers).
  const names = Array.from({ length: 8 }, (_, i) => `Parallel ${i}`);
  const created = await Promise.all(
    names.map((name) => api('POST', '/api/folders', { body: { name } })),
  );
  for (const result of created) assert.equal(result.status, 201);

  // Racing for the same name: exactly one wins, the rest get name_conflict.
  const race = await Promise.all(
    Array.from({ length: 5 }, () => api('POST', '/api/folders', { body: { name: 'Race' } })),
  );
  assert.equal(race.filter((r) => r.status === 201).length, 1);
  const conflicts = race.filter((r) => r.status === 409);
  assert.equal(conflicts.length, 4);
  assert.ok(conflicts.every((r) => r.data.error.code === 'name_conflict'));

  const deltas = (await api('GET', `/api/sync/changes?cursor=${headBefore}&limit=500`)).data.changes;
  assert.equal(deltas.length, 9, 'failed duplicate creates must not emit changes');
  assert.ok(deltas.every((c) => c.action === 'upsert'));
  for (let i = 1; i < deltas.length; i += 1) {
    assert.equal(deltas[i].seq, deltas[i - 1].seq + 1, 'change ids must be consecutive');
  }
});

test('dashboard: per-user totals, type breakdown, recent files and activity', async () => {
  const anon = await api('GET', '/api/dashboard', { auth: false });
  assert.equal(anon.status, 401);

  // A fresh user must see zeroed totals and none of alice's items.
  await createUser(db, 'bob', 'bob-password-123');
  const bobLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'bob', password: 'bob-password-123' },
  });
  assert.equal(bobLogin.status, 200);
  const aliceToken = token;
  token = bobLogin.data.token;

  const empty = await api('GET', '/api/dashboard');
  assert.equal(empty.status, 200);
  assert.equal(empty.data.user.username, 'bob');
  assert.ok(empty.data.user.createdAt);
  assert.ok(empty.data.session.expiresAt);
  assert.equal(empty.data.storage.usedBytes, 0);
  assert.equal(empty.data.storage.fileCount, 0);
  assert.equal(empty.data.storage.folderCount, 0);
  assert.deepEqual(
    empty.data.storage.types.map((t) => t.kind),
    ['images', 'videos', 'audio', 'documents', 'archives', 'other'],
  );
  assert.ok(empty.data.storage.types.every((t) => t.count === 0 && t.bytes === 0));
  assert.deepEqual(empty.data.recentFiles, []);
  assert.deepEqual(empty.data.activity, []);
  assert.equal(empty.data.activityCount, 0);
  assert.equal(empty.data.limits.maxUploadBytes, config.maxFileSizeBytes);
  assert.equal(empty.data.server.version, '1.0.0');
  assert.ok(empty.data.server.time);

  // Seed bob's drive: a folder, two documents, an image and an archive.
  const docs = await api('POST', '/api/folders', { body: { name: 'Docs' } });
  assert.equal(docs.status, 201);
  const txt = await upload('hello dashboard', 'notes.txt', docs.data.id);
  const pdf = await upload('%PDF-1.4 fake', 'report.pdf');
  const png = await upload('fake-image-bytes', 'photo.png', undefined, {
    clientModifiedAt: '2025-02-01T00:00:00.000Z',
  });
  const zip = await upload('PK fake zip', 'backup.zip', docs.data.id);
  assert.equal(txt.res.status, 201);
  assert.equal(pdf.res.status, 201);
  assert.equal(png.res.status, 201);
  assert.equal(zip.res.status, 201);

  // Rename a file so there is an update event and it becomes the newest file.
  const renamed = await api('PATCH', `/api/files/${txt.data.id}`, { body: { name: 'notes-final.txt' } });
  assert.equal(renamed.status, 200);

  const dash = await api('GET', '/api/dashboard');
  assert.equal(dash.status, 200);
  const totalBytes = [txt, pdf, png, zip].reduce((sum, u) => sum + Number(u.data.size), 0);
  assert.equal(dash.data.storage.usedBytes, totalBytes);
  assert.equal(dash.data.storage.fileCount, 4);
  assert.equal(dash.data.storage.folderCount, 1);

  const kinds = Object.fromEntries(dash.data.storage.types.map((t) => [t.kind, t]));
  assert.equal(kinds.documents.count, 2);
  assert.equal(kinds.documents.bytes, Number(txt.data.size) + Number(pdf.data.size));
  assert.equal(kinds.images.count, 1);
  assert.equal(kinds.images.bytes, Number(png.data.size));
  assert.equal(kinds.archives.count, 1);
  assert.equal(kinds.archives.bytes, Number(zip.data.size));
  assert.equal(kinds.videos.count, 0);
  assert.equal(kinds.audio.count, 0);
  assert.equal(kinds.other.count, 0);

  // Most recently updated file first; the renamed file reflects its new name.
  assert.equal(dash.data.recentFiles.length, 4);
  assert.equal(dash.data.recentFiles[0].name, 'notes-final.txt');
  assert.ok(dash.data.recentFiles.every((f) => f.type === 'file' && f.syncStatus === 'synced'));
  const photo = dash.data.recentFiles.find((f) => f.name === 'photo.png');
  assert.equal(photo.modifiedAt, '2025-02-01T00:00:00.000Z');

  // Activity newest first: rename + 3 later uploads + folder create + 1st upload.
  assert.equal(dash.data.activityCount, 6);
  assert.equal(dash.data.activity.length, 6);
  assert.equal(dash.data.activity[0].action, 'upsert');
  assert.equal(dash.data.activity[0].id, txt.data.id);
  assert.equal(dash.data.activity[0].name, 'notes-final.txt');
  assert.equal(dash.data.activity[0].version, 2);
  assert.ok(dash.data.activity.every((entry, i, arr) => i === 0 || arr[i - 1].seq > entry.seq));
  assert.ok(dash.data.activity.every((entry) => typeof entry.at === 'string' && entry.at.endsWith('Z')));

  // Deleting a file adds a delete event and reduces totals.
  const del = await api('DELETE', `/api/files/${txt.data.id}`);
  assert.equal(del.status, 200);
  const afterDelete = await api('GET', '/api/dashboard');
  assert.equal(afterDelete.data.storage.fileCount, 3);
  assert.equal(afterDelete.data.storage.usedBytes, totalBytes - Number(txt.data.size));
  assert.equal(afterDelete.data.activity[0].action, 'delete');
  assert.equal(afterDelete.data.activity[0].id, txt.data.id);
  assert.equal(afterDelete.data.activityCount, 7);

  // Alice's dashboard is unaffected by bob's activity.
  token = aliceToken;
  const aliceDash = await api('GET', '/api/dashboard');
  assert.equal(aliceDash.status, 200);
  assert.equal(aliceDash.data.user.username, 'alice');
  assert.ok(aliceDash.data.storage.fileCount > 0, 'alice still sees her own files');
  assert.ok(aliceDash.data.storage.folderCount >= 1);
  assert.ok(aliceDash.data.recentFiles.every((f) => f.id !== txt.data.id));
});

test('super admin: user management, roles and per-user storage folders', async () => {
  // Alice was the first account created in this test database -> super admin.
  const aliceMe = await api('GET', '/api/auth/me');
  assert.equal(aliceMe.status, 200);
  assert.equal(aliceMe.data.user.role, 'super_admin');
  const aliceId = aliceMe.data.user.id;
  const aliceToken = token;

  // Later accounts created without an explicit role are regular users.
  const eve = await createUser(db, 'eve', 'eve-password-123');
  assert.equal(eve.role, 'user');
  assert.ok(eve.createdAt);

  const listing = await api('GET', '/api/admin/users');
  assert.equal(listing.status, 200);
  assert.equal(listing.data.totals.userCount, listing.data.users.length);
  assert.ok(listing.data.totals.superAdminCount >= 1);
  const aliceEntry = listing.data.users.find((u) => u.username === 'alice');
  assert.equal(aliceEntry.role, 'super_admin');
  assert.equal(aliceEntry.isSelf, true);
  assert.ok(aliceEntry.storage.folderCount >= 1);
  assert.ok(aliceEntry.folders.some((f) => f.name === 'Documents'));
  assert.ok(aliceEntry.storage.usedBytes > 0);
  assert.ok(aliceEntry.activeSessions >= 1);
  assert.ok(listing.data.server.version);

  // Create a user through the admin API.
  const created = await api('POST', '/api/admin/users', {
    body: { username: 'dave', password: 'dave-password-123' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.user.username, 'dave');
  assert.equal(created.data.user.role, 'user');
  assert.ok(created.data.user.createdAt);
  const daveId = created.data.user.id;
  const daveDir = path.join(config.blobsDir, 'users', String(daveId));
  assert.ok(fs.existsSync(daveDir), 'creating a user creates their personal storage folder');

  const duplicate = await api('POST', '/api/admin/users', {
    body: { username: 'dave', password: 'dave-password-123' },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.error.code, 'user_exists');
  const short = await api('POST', '/api/admin/users', {
    body: { username: 'shorty', password: 'short' },
  });
  assert.equal(short.status, 400);
  assert.equal(short.data.error.code, 'invalid_password');
  const badRole = await api('POST', '/api/admin/users', {
    body: { username: 'nope', password: 'nope-password-1', role: 'root' },
  });
  assert.equal(badRole.status, 400);
  assert.equal(badRole.data.error.code, 'invalid_role');

  // Dave signs in, gets his own empty drive and cannot use the admin API.
  const daveLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'dave', password: 'dave-password-123' },
  });
  assert.equal(daveLogin.status, 200);
  assert.equal(daveLogin.data.user.role, 'user');
  let daveToken = daveLogin.data.token;
  token = daveToken;
  const daveRoot = await api('GET', '/api/files');
  assert.deepEqual(daveRoot.data.items, []);
  const deniedList = await api('GET', '/api/admin/users');
  assert.equal(deniedList.status, 403);
  assert.equal(deniedList.data.error.code, 'forbidden');
  const deniedCreate = await api('POST', '/api/admin/users', {
    body: { username: 'intruder', password: 'intruder-password-1' },
  });
  assert.equal(deniedCreate.status, 403);
  const deniedDelete = await api('DELETE', `/api/admin/users/${aliceId}`);
  assert.equal(deniedDelete.status, 403);

  // Dave's upload lands in blobs/users/<daveId>/..., not in Alice's folder.
  const daveFolder = await api('POST', '/api/folders', { body: { name: 'Dave Docs' } });
  assert.equal(daveFolder.status, 201);
  const daveUpload = await upload('dave secret', 'secret.txt', daveFolder.data.id);
  assert.equal(daveUpload.res.status, 201);
  const daveFiles = fs
    .readdirSync(daveDir, { recursive: true })
    .filter((entry) => fs.statSync(path.join(daveDir, entry)).isFile());
  assert.equal(daveFiles.length, 1);
  assert.equal(fs.readFileSync(path.join(daveDir, daveFiles[0]), 'utf8'), 'dave secret');
  const aliceDir = path.join(config.blobsDir, 'users', String(aliceId));
  assert.ok(fs.existsSync(aliceDir));
  const aliceEntries = fs.readdirSync(aliceDir, { recursive: true });
  assert.equal(
    aliceEntries.some((entry) => entry.endsWith(path.basename(daveFiles[0]))),
    false,
    "Dave's blob must not be inside Alice's folder",
  );

  // The admin listing shows each user's own folders and totals.
  token = aliceToken;
  const list2 = await api('GET', '/api/admin/users');
  const daveEntry = list2.data.users.find((u) => u.id === daveId);
  assert.equal(daveEntry.storage.fileCount, 1);
  assert.equal(daveEntry.storage.folderCount, 1);
  assert.equal(daveEntry.storage.usedBytes, daveUpload.data.size);
  assert.deepEqual(daveEntry.folders.map((f) => f.name), ['Dave Docs']);

  // Resetting Dave's password revokes his sessions and the old password.
  const reset = await api('PUT', `/api/admin/users/${daveId}/password`, {
    body: { password: 'dave-new-password-1' },
  });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.revokedSessions, 1);
  const oldTokenMe = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${daveToken}` },
  });
  assert.equal(oldTokenMe.status, 401);
  const oldLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'dave', password: 'dave-password-123' },
  });
  assert.equal(oldLogin.status, 401);
  const newLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'dave', password: 'dave-new-password-1' },
  });
  assert.equal(newLogin.status, 200);
  daveToken = newLogin.data.token;

  // Promote Dave -> super admin, he can list; nobody can change their own role.
  const promote = await api('PATCH', `/api/admin/users/${daveId}`, {
    body: { role: 'super_admin' },
  });
  assert.equal(promote.status, 200);
  assert.equal(promote.data.user.role, 'super_admin');
  token = daveToken;
  const daveAdminList = await api('GET', '/api/admin/users');
  assert.equal(daveAdminList.status, 200);
  const selfRole = await api('PATCH', `/api/admin/users/${daveId}`, { body: { role: 'user' } });
  assert.equal(selfRole.status, 400);
  assert.equal(selfRole.data.error.code, 'cannot_change_own_role');
  token = aliceToken;
  const demote = await api('PATCH', `/api/admin/users/${daveId}`, { body: { role: 'user' } });
  assert.equal(demote.status, 200);
  assert.equal(demote.data.user.role, 'user');

  // Super admin auto-login ("Login as"): issues a session for the target user
  // while keeping the admin's own session valid. Regular users are refused.
  token = daveToken;
  const deniedImpersonate = await api('POST', `/api/admin/users/${eve.id}/impersonate`);
  assert.equal(deniedImpersonate.status, 403);
  assert.equal(deniedImpersonate.data.error.code, 'forbidden');
  token = aliceToken;
  const selfImpersonate = await api('POST', `/api/admin/users/${aliceId}/impersonate`);
  assert.equal(selfImpersonate.status, 400);
  assert.equal(selfImpersonate.data.error.code, 'cannot_impersonate_self');
  const missingImpersonate = await api('POST', '/api/admin/users/999999/impersonate');
  assert.equal(missingImpersonate.status, 404);
  assert.equal(missingImpersonate.data.error.code, 'user_not_found');
  const impersonated = await api('POST', `/api/admin/users/${daveId}/impersonate`);
  assert.equal(impersonated.status, 200);
  assert.equal(impersonated.data.tokenType, 'Bearer');
  assert.ok(impersonated.data.token);
  assert.ok(impersonated.data.expiresAt);
  assert.equal(impersonated.data.user.id, daveId);
  assert.equal(impersonated.data.user.username, 'dave');
  assert.equal(impersonated.data.user.role, 'user');
  assert.deepEqual(impersonated.data.impersonatedBy, { id: aliceId, username: 'alice' });
  const impToken = impersonated.data.token;
  const impMe = await api('GET', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${impToken}` },
  });
  assert.equal(impMe.status, 200);
  assert.equal(impMe.data.user.username, 'dave');
  assert.equal(impMe.data.user.role, 'user');
  const impRoot = await api('GET', '/api/files', {
    auth: false,
    headers: { Authorization: `Bearer ${impToken}` },
  });
  assert.equal(impRoot.status, 200);
  assert.deepEqual(impRoot.data.items.map((item) => item.name), ['Dave Docs']);
  const impAdmin = await api('GET', '/api/admin/users', {
    auth: false,
    headers: { Authorization: `Bearer ${impToken}` },
  });
  assert.equal(impAdmin.status, 403);
  // The admin's original token is untouched and still points at Alice.
  const aliceStill = await api('GET', '/api/auth/me');
  assert.equal(aliceStill.status, 200);
  assert.equal(aliceStill.data.user.username, 'alice');
  // Revoking the impersonated session does not sign the admin out.
  const impLogout = await api('POST', '/api/auth/logout', {
    auth: false,
    headers: { Authorization: `Bearer ${impToken}` },
  });
  assert.equal(impLogout.status, 204);
  const impGone = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${impToken}` },
  });
  assert.equal(impGone.status, 401);
  const stillAlice = await api('GET', '/api/auth/me');
  assert.equal(stillAlice.status, 200);
  assert.equal(stillAlice.data.user.username, 'alice');

  // The last super admin can never be demoted.
  await assert.rejects(
    () => setUserRole(db, aliceId, 'user'),
    (err) => err.status === 409 && err.code === 'last_super_admin',
  );

  // Self-deletion is refused; deleting Dave removes his blobs and blocks login.
  const selfDelete = await api('DELETE', `/api/admin/users/${aliceId}`);
  assert.equal(selfDelete.status, 400);
  assert.equal(selfDelete.data.error.code, 'cannot_delete_self');
  const missingDelete = await api('DELETE', '/api/admin/users/999999');
  assert.equal(missingDelete.status, 404);
  const removed = await api('DELETE', `/api/admin/users/${daveId}`);
  assert.equal(removed.status, 200);
  assert.equal(removed.data.deleted, true);
  assert.equal(removed.data.removedFiles, 1);
  assert.equal(fs.existsSync(daveDir), false, "Dave's folder is removed with the account");
  const goneToken = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${daveToken}` },
  });
  assert.equal(goneToken.status, 401);
  const goneLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'dave', password: 'dave-new-password-1' },
  });
  assert.equal(goneLogin.status, 401);
  const after = await api('GET', '/api/admin/users');
  assert.equal(after.data.users.some((u) => u.id === daveId), false);
  // Alice's own files are untouched.
  const aliceDash = await api('GET', '/api/dashboard');
  assert.ok(aliceDash.data.storage.fileCount > 0);
});

test('set-password rotates the password and revokes existing sessions', async () => {
  await createUser(db, 'carol', 'carol-initial-pass');
  const before = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'carol', password: 'carol-initial-pass' },
  });
  assert.equal(before.status, 200);
  const oldToken = before.data.token;
  const oldMe = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${oldToken}` },
  });
  assert.equal(oldMe.status, 200);

  // Invalid inputs are rejected before touching the account.
  await assert.rejects(() => setUserPassword(db, 'carol', 'short'), (err) => err.code === 'invalid_password');
  await assert.rejects(
    () => setUserPassword(db, 'nobody', 'a-valid-password-1'),
    (err) => err.status === 404 && err.code === 'user_not_found',
  );

  const updated = await setUserPassword(db, 'carol', 'carol-new-strong-pass');
  assert.equal(updated.username, 'carol');
  assert.equal(updated.revokedSessions, 1);

  // The existing token stops working immediately.
  const revoked = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${oldToken}` },
  });
  assert.equal(revoked.status, 401);

  // The old password fails; the new one signs in.
  const oldLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'carol', password: 'carol-initial-pass' },
  });
  assert.equal(oldLogin.status, 401);
  const newLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'carol', password: 'carol-new-strong-pass' },
  });
  assert.equal(newLogin.status, 200);
  assert.ok(newLogin.data.token);
  const newMe = await api('GET', '/api/auth/me', { auth: false, headers: { Authorization: `Bearer ${newLogin.data.token}` } });
  assert.equal(newMe.status, 200);
  assert.equal(newMe.data.user.username, 'carol');
});

test('profile: edit username and phone, duplicate and invalid input handling', async () => {
  const created = await createUser(db, 'profileuser', 'profile-pass-123');
  assert.equal(created.phone, null);
  const login = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'profileuser', password: 'profile-pass-123' },
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.phone, null);
  let userToken = login.data.token;

  // The signed-in user starts with no phone number.
  let me = await api('GET', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'profileuser');
  assert.equal(me.data.user.phone, null);

  // Empty patch is rejected.
  const empty = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${userToken}` },
    body: {},
  });
  assert.equal(empty.status, 400);
  assert.equal(empty.data.error.code, 'nothing_to_update');

  // Invalid phone formats are rejected with a helpful error code.
  for (const badPhone of ['abc', '12', '0703268696x', 12345, '+']) {
    const bad = await api('PATCH', '/api/auth/me', {
      auth: false,
      headers: { Authorization: `Bearer ${userToken}` },
      body: { phone: badPhone },
    });
    assert.equal(bad.status, 400, `expected 400 for ${JSON.stringify(badPhone)}`);
    assert.equal(bad.data.error.code, 'invalid_phone');
  }

  // Local Sri Lankan format and formatted international input both normalize
  // to digits-only E.164 without the plus.
  const updated = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${userToken}` },
    body: { username: 'profile-user', phone: '+94 70 326 8696' },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.username, 'profile-user');
  assert.equal(updated.data.user.phone, '94703268696');
  assert.equal(updated.data.user.role, 'user');
  assert.ok(updated.data.user.createdAt);

  me = await api('GET', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(me.data.user.username, 'profile-user');
  assert.equal(me.data.user.phone, '94703268696');

  // The existing token stays valid and the new username is the login name.
  const oldNameLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'profileuser', password: 'profile-pass-123' },
  });
  assert.equal(oldNameLogin.status, 401);
  const newNameLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'profile-user', password: 'profile-pass-123' },
  });
  assert.equal(newNameLogin.status, 200);
  userToken = newNameLogin.data.token;

  // A local-format number that normalizes to the same value is a no-op.
  const samePhone = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${userToken}` },
    body: { phone: '0703268696', username: 'profile-user' },
  });
  assert.equal(samePhone.status, 200);
  assert.equal(samePhone.data.user.phone, '94703268696');

  // Another account cannot take the same username or phone number.
  const bobLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'bob', password: 'bob-password-123' },
  });
  assert.equal(bobLogin.status, 200);
  const bobToken = bobLogin.data.token;

  const takenUsername = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${bobToken}` },
    body: { username: 'profile-user' },
  });
  assert.equal(takenUsername.status, 409);
  assert.equal(takenUsername.data.error.code, 'username_taken');

  const takenPhone = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${bobToken}` },
    body: { phone: '0703268696' },
  });
  assert.equal(takenPhone.status, 409);
  assert.equal(takenPhone.data.error.code, 'phone_taken');

  // A user may keep their own username/phone (case-only username change works).
  const own = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${bobToken}` },
    body: { username: 'Bob', phone: '94771234567' },
  });
  assert.equal(own.status, 200);
  assert.equal(own.data.user.username, 'Bob');
  assert.equal(own.data.user.phone, '94771234567');

  // Clearing the phone number with null or "" stores NULL and frees it.
  const cleared = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${bobToken}` },
    body: { phone: '' },
  });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.user.phone, null);
  assert.equal(cleared.data.user.username, 'Bob');

  // Admin listings include the phone number; unauthenticated edits are refused.
  const anonPatch = await api('PATCH', '/api/auth/me', {
    auth: false,
    body: { username: 'hacker' },
  });
  assert.equal(anonPatch.status, 401);
  const adminLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'alice', password: 'correct-horse-battery' },
  });
  assert.equal(adminLogin.status, 200);
  const adminList = await api('GET', '/api/admin/users', {
    auth: false,
    headers: { Authorization: `Bearer ${adminLogin.data.token}` },
  });
  assert.equal(adminList.status, 200);
  const entry = adminList.data.users.find((u) => u.username === 'profile-user');
  assert.ok(entry);
  assert.equal(entry.phone, '94703268696');
});

test('SMS OTP login: request, cooldown, generic unknown-number answer, verify and replay protection', async () => {
  const created = await createUser(db, 'otpuser', 'otp-pass-123');
  const profileLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'otpuser', password: 'otp-pass-123' },
  });
  assert.equal(profileLogin.status, 200);
  const profileToken = profileLogin.data.token;
  const linked = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${profileToken}` },
    body: { username: 'otpuser', phone: '0712345678' },
  });
  assert.equal(linked.status, 200);
  assert.equal(linked.data.user.phone, '94712345678');

  smsMessages.length = 0;

  // Unknown numbers get the same generic response and no SMS.
  const unknown = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '0771234567' },
  });
  assert.equal(unknown.status, 200);
  assert.deepEqual(unknown.data, { ok: true, expiresInSeconds: 600, resendAfterSeconds: 60 });
  assert.equal(smsMessages.length, 0);

  // Invalid phone is rejected before any SMS is attempted.
  const invalid = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: 'not-a-phone' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.error.code, 'invalid_phone');
  assert.equal(smsMessages.length, 0);

  // A known phone receives exactly one SMS with a 6-digit code.
  const requested = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '0712345678' },
  });
  assert.equal(requested.status, 200);
  assert.deepEqual(requested.data, { ok: true, expiresInSeconds: 600, resendAfterSeconds: 60 });
  assert.equal(smsMessages.length, 1);
  assert.equal(smsMessages[0].recipient, '94712345678');
  assert.match(smsMessages[0].message, /SelfCloud: Your sign-in code is \d{6}\. It expires in 10 minutes\./);
  const code = lastOtpCode();

  // Immediate resend is refused with the remaining cooldown; no extra SMS.
  const cooldown = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '94712345678' },
  });
  assert.equal(cooldown.status, 429);
  assert.equal(cooldown.data.error.code, 'otp_cooldown');
  assert.ok(cooldown.data.error.details.retryAfterSeconds >= 1);
  assert.ok(cooldown.data.error.details.retryAfterSeconds <= 60);
  assert.equal(smsMessages.length, 1);

  // A wrong code counts an attempt and leaves the code usable.
  const wrong = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '0712345678', code: wrongCodeFor(code) },
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.error.code, 'invalid_otp');
  assert.equal(wrong.data.error.details.attemptsRemaining, 2);

  // Malformed codes are rejected without consuming an attempt.
  const malformed = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '0712345678', code: '12ab' },
  });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.data.error.code, 'invalid_otp');

  // The right code signs in and returns the normal session payload.
  const verified = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '+94 71 234 5678', code },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.data.tokenType, 'Bearer');
  assert.ok(verified.data.token);
  assert.ok(verified.data.expiresAt);
  assert.equal(verified.data.user.username, 'otpuser');
  assert.equal(verified.data.user.phone, '94712345678');
  assert.equal(verified.data.user.role, 'user');
  const otpToken = verified.data.token;

  const otpMe = await api('GET', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${otpToken}` },
  });
  assert.equal(otpMe.status, 200);
  assert.equal(otpMe.data.user.username, 'otpuser');
  assert.equal(otpMe.data.user.phone, '94712345678');
  const otpRoot = await api('GET', '/api/files', {
    auth: false,
    headers: { Authorization: `Bearer ${otpToken}` },
  });
  assert.equal(otpRoot.status, 200);
  assert.equal(otpRoot.data.folder.id, 'root');
  assert.equal(otpRoot.data.folder.name, 'My Drive');

  // Codes are single-use: replaying the same code fails.
  const replay = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94712345678', code },
  });
  assert.equal(replay.status, 401);
  assert.equal(replay.data.error.code, 'otp_expired');

  // OTP sessions are ordinary sessions: logout revokes only that token.
  const otpLogout = await api('POST', '/api/auth/logout', {
    auth: false,
    headers: { Authorization: `Bearer ${otpToken}` },
  });
  assert.equal(otpLogout.status, 204);
  const otpAfterLogout = await api('GET', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${otpToken}` },
  });
  assert.equal(otpAfterLogout.status, 401);

  // Wrong phone with a valid-looking code is refused without leaking accounts.
  const otherPhone = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '0771234567', code },
  });
  assert.equal(otherPhone.status, 401);
  assert.equal(otherPhone.data.error.code, 'invalid_otp');

  // The password token from before OTP login is still valid.
  const stillThere = await api('GET', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${profileToken}` },
  });
  assert.equal(stillThere.status, 200);
  assert.equal(stillThere.data.user.username, 'otpuser');
});

test('SMS OTP login: expiry, attempt limit, resend, phone change and SMS failure', async () => {
  const created = await createUser(db, 'otpuser2', 'otp-pass-456');
  assert.ok(created.id);
  const profileLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'otpuser2', password: 'otp-pass-456' },
  });
  assert.equal(profileLogin.status, 200);
  const profileToken = profileLogin.data.token;
  const linked = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${profileToken}` },
    body: { phone: '94770001122' },
  });
  assert.equal(linked.status, 200);
  smsMessages.length = 0;

  // Request a code, then force it to look expired in the database.
  const first = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '0770001122' },
  });
  assert.equal(first.status, 200);
  const firstCode = lastOtpCode();
  const past = new Date(Date.now() - 120_000);
  await db.execute('UPDATE otp_codes SET created_at = ?, expires_at = ? WHERE user_id = ?', [
    past,
    past,
    created.id,
  ]);
  const expired = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94770001122', code: firstCode },
  });
  assert.equal(expired.status, 401);
  assert.equal(expired.data.error.code, 'otp_expired');

  // Cooldown has elapsed, so a new code can be requested. The earlier code is
  // invalidated when the new one is issued.
  const second = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '94770001122' },
  });
  assert.equal(second.status, 200);
  assert.equal(smsMessages.length, 2);
  const secondCode = lastOtpCode();

  // Exhaust the attempt limit (config.otpMaxAttempts = 3) with wrong codes.
  const wrong1 = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94770001122', code: wrongCodeFor(secondCode) },
  });
  assert.equal(wrong1.status, 401);
  assert.equal(wrong1.data.error.code, 'invalid_otp');
  const wrong2 = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94770001122', code: wrongCodeFor(secondCode) },
  });
  assert.equal(wrong2.status, 401);
  assert.equal(wrong2.data.error.details.attemptsRemaining, 1);
  // Pick a wrong code that differs from both the real code and the other guesses.
  const thirdGuess =
    ['000000', '111111', '222222', '333333'].find(
      (candidate) => candidate !== secondCode && candidate !== wrongCodeFor(secondCode),
    ) || '999999';
  const wrong3 = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94770001122', code: thirdGuess },
  });
  assert.equal(wrong3.status, 429);
  assert.equal(wrong3.data.error.code, 'otp_attempts_exceeded');

  // The correct code no longer works after the attempt limit invalidated it.
  const lockedOut = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94770001122', code: secondCode },
  });
  assert.equal(lockedOut.status, 401);

  // Still inside the SMS cooldown right after the second request.
  const cooling = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '94770001122' },
  });
  assert.equal(cooling.status, 429);
  assert.equal(cooling.data.error.code, 'otp_cooldown');

  // Move the latest request back in time so the cooldown is over.
  await db.execute('UPDATE otp_codes SET created_at = ? WHERE user_id = ?', [past, created.id]);

  // A failed SMS send returns 502 and does not leave a cooldown lock behind.
  smsSender.failNext = true;
  const failedSend = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '94770001122' },
  });
  assert.equal(failedSend.status, 502);
  assert.equal(failedSend.data.error.code, 'sms_failed');
  const rowsAfterFailure = await db.execute(
    'SELECT COUNT(*) AS count FROM otp_codes WHERE user_id = ? AND consumed_at IS NULL',
    [created.id],
  );
  assert.equal(Number(rowsAfterFailure[0][0].count), 0);

  // The next request works immediately (no cooldown was recorded).
  const third = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '94770001122' },
  });
  assert.equal(third.status, 200);
  assert.equal(smsMessages.length, 3);
  const thirdCode = lastOtpCode();

  // Only the newest code is accepted: a code from an earlier request fails.
  if (secondCode !== thirdCode) {
    const oldCode = await api('POST', '/api/auth/otp/verify', {
      auth: false,
      body: { phone: '94770001122', code: secondCode },
    });
    assert.equal(oldCode.status, 401);
    assert.equal(oldCode.data.error.code, 'invalid_otp');
  }

  // Changing the phone number invalidates codes sent to the old number.
  const changed = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${profileToken}` },
    body: { phone: '94770009988' },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.user.phone, '94770009988');
  const afterChange = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94770001122', code: thirdCode },
  });
  assert.equal(afterChange.status, 401);

  // Clear the per-account cooldown, then the new number can request and verify
  // a fresh code.
  await db.execute('UPDATE otp_codes SET created_at = ? WHERE user_id = ?', [past, created.id]);
  const onNewNumber = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '0770009988' },
  });
  assert.equal(onNewNumber.status, 200);
  assert.equal(smsMessages.length, 4);
  assert.equal(smsMessages[3].recipient, '94770009988');
  const verified = await api('POST', '/api/auth/otp/verify', {
    auth: false,
    body: { phone: '94770009988', code: lastOtpCode() },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.data.user.username, 'otpuser2');
  assert.equal(verified.data.user.phone, '94770009988');

  // When SMS is not configured, requests fail clearly without touching accounts.
  smsSender.configured = false;
  try {
    const unconfigured = await api('POST', '/api/auth/otp/request', {
      auth: false,
      body: { phone: '94770009988' },
    });
    assert.equal(unconfigured.status, 503);
    assert.equal(unconfigured.data.error.code, 'sms_not_configured');
  } finally {
    smsSender.configured = true;
  }
});

test('public share links: enable, copy link, anonymous access, revoke, delete and ownership', async () => {
  await createUser(db, 'shareuser', 'share-pass-123');
  const otherLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'shareuser', password: 'share-pass-123' },
  });
  assert.equal(otherLogin.status, 200);
  const otherToken = otherLogin.data.token;
  const asOther = (method, route, opts = {}) =>
    api(method, route, {
      ...opts,
      auth: false,
      headers: { Authorization: `Bearer ${otherToken}`, ...(opts.headers ?? {}) },
    });

  // New files start private and the state endpoint reports that.
  const note = await upload('public hello', 'share-note.txt');
  assert.equal(note.res.status, 201);
  assert.equal(note.data.isPublic, false);
  const noteId = note.data.id;

  const initial = await api('GET', `/api/files/${noteId}/share`);
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.data, { fileId: noteId, shared: false, shareUrl: null, sharedAt: null });

  // Made-up or malformed tokens look the same to anonymous visitors.
  const fakeToken = 'A'.repeat(32);
  const fakePage = await api('GET', `/s/${fakeToken}`, { auth: false, raw: true });
  assert.equal(fakePage.status, 404);
  assert.match(fakePage.headers.get('content-type'), /^text\/html/);
  assert.match(await fakePage.text(), /Link not available/);
  const malformed = await api('GET', '/s/not-a-token', { auth: false, raw: true });
  assert.equal(malformed.status, 404);
  const fakeDownload = await api('GET', `/s/${fakeToken}/download`, { auth: false });
  assert.equal(fakeDownload.status, 404);
  assert.equal(fakeDownload.data.error.code, 'share_not_found');

  // Only files can be shared: folders, root and unknown ids are rejected.
  const docs = (await api('GET', '/api/files')).data.items.find((i) => i.name === 'Documents');
  for (const notAFile of [docs.id, 'root']) {
    const rejected = await api('POST', `/api/files/${notAFile}/share`);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.error.code, 'not_a_file');
  }
  const unknown = await api('POST', '/api/files/does-not-exist/share');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.error.code, 'node_not_found');
  const anonShare = await api('POST', `/api/files/${noteId}/share`, { auth: false });
  assert.equal(anonShare.status, 401);

  // Enabling returns an absolute link for this server; sharing is idempotent.
  const enabled = await api('POST', `/api/files/${noteId}/share`);
  assert.equal(enabled.status, 200);
  assert.equal(enabled.data.shared, true);
  assert.equal(enabled.data.fileId, noteId);
  assert.match(enabled.data.shareUrl, new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/s/[A-Za-z0-9_-]{32}$`));
  assert.ok(enabled.data.sharedAt);
  const shareUrl = enabled.data.shareUrl;
  const tokenPath = new URL(shareUrl).pathname; // /s/<token>
  const again = await api('POST', `/api/files/${noteId}/share`);
  assert.equal(again.status, 200);
  assert.equal(again.data.shareUrl, shareUrl);
  assert.equal(again.data.sharedAt, enabled.data.sharedAt);

  // Sharing is metadata only: version and change feed are unchanged, so sync
  // clients never re-download a file just because it was shared.
  const meta = await api('GET', `/api/files/${noteId}`);
  assert.equal(meta.status, 200);
  assert.equal(meta.data.isPublic, true);
  assert.equal(meta.data.version, 1);
  const feedBefore = await api('GET', '/api/sync/changes?cursor=0&limit=500');
  const noteChange = feedBefore.data.changes.filter((c) => c.item?.id === noteId);
  assert.equal(noteChange.length, 1);
  assert.equal(noteChange[0].action, 'upsert');
  const listed = await api('GET', '/api/files?type=file&search=share-note');
  assert.equal(listed.data.items[0].isPublic, true);
  const state = await api('GET', `/api/files/${noteId}/share`);
  assert.equal(state.data.shared, true);
  assert.equal(state.data.shareUrl, shareUrl);

  // Anonymous visitors get a self-contained HTML page with no private data.
  const page = await api('GET', tokenPath, { auth: false, raw: true });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  const html = await page.text();
  assert.match(html, /share-note\.txt/);
  assert.match(html, /Shared file/);
  assert.match(html, /Buddhika Chathuranga/);
  assert.match(html, /https:\/\/avatars\.githubusercontent\.com\/u\/185432816\?v=4/);
  assert.ok(html.includes(`href="${tokenPath}/download"`));
  assert.ok(html.includes(`src="${tokenPath}/download?inline=1"`));
  assert.doesNotMatch(html, /alice|shareuser|storage_key/i);

  // Anonymous download streams the file as an attachment with no-store caching.
  const download = await api('GET', `${tokenPath}/download`, { auth: false, raw: true });
  assert.equal(download.status, 200);
  assert.equal(await download.text(), 'public hello');
  assert.match(download.headers.get('content-disposition'), /^attachment;.*share-note\.txt/);
  assert.equal(download.headers.get('cache-control'), 'no-store');
  assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
  assert.match(download.headers.get('x-robots-tag'), /noindex/);
  const inline = await api('GET', `${tokenPath}/download?inline=1`, { auth: false, raw: true });
  assert.equal(inline.status, 200);
  assert.match(inline.headers.get('content-disposition'), /^inline;/);
  const range = await api('GET', `${tokenPath}/download`, {
    auth: false,
    raw: true,
    headers: { Range: 'bytes=0-5' },
  });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), 'public');

  // Active content (HTML) is never rendered inline through a share link, and
  // file names with HTML characters are escaped on the share page.
  const evil = await upload('<script>alert(1)</script>', 'evil<img src=x onerror=alert(1)>.html');
  assert.equal(evil.res.status, 201);
  const evilShare = await api('POST', `/api/files/${evil.data.id}/share`);
  assert.equal(evilShare.status, 200);
  const evilPath = new URL(evilShare.data.shareUrl).pathname;
  const evilPage = await api('GET', evilPath, { auth: false, raw: true });
  assert.equal(evilPage.status, 200);
  const evilHtml = await evilPage.text();
  assert.ok(!evilHtml.includes('<img src=x'), 'file name must be HTML-escaped');
  assert.ok(evilHtml.includes('evil&lt;img src=x onerror=alert(1)&gt;.html'));
  assert.ok(!evilHtml.includes('<script>alert(1)</script>'));
  const evilDownload = await api('GET', `${evilPath}/download?inline=1`, { auth: false, raw: true });
  assert.equal(evilDownload.status, 200);
  assert.match(evilDownload.headers.get('content-disposition'), /^attachment;/);
  await api('DELETE', `/api/files/${evil.data.id}`);

  // Another account cannot see or change someone else's share.
  const otherList = await asOther('GET', '/api/files');
  assert.ok(!otherList.data.items.some((item) => item.id === noteId));
  assert.equal((await asOther('GET', `/api/files/${noteId}/share`)).status, 404);
  assert.equal((await asOther('POST', `/api/files/${noteId}/share`)).status, 404);
  assert.equal((await asOther('DELETE', `/api/files/${noteId}/share`)).status, 404);

  // Overwriting the shared file keeps the same link and serves the new bytes.
  const overwritten = await upload('public hello v2', 'share-note.txt', undefined, { overwrite: 'true' });
  assert.equal(overwritten.res.status, 200);
  assert.equal(overwritten.data.id, noteId);
  assert.equal(overwritten.data.isPublic, true);
  const afterOverwrite = await api('GET', `${tokenPath}/download`, { auth: false, raw: true });
  assert.equal(afterOverwrite.status, 200);
  assert.equal(await afterOverwrite.text(), 'public hello v2');
  assert.equal((await api('GET', `/api/files/${noteId}/share`)).data.shareUrl, shareUrl);

  // Revoking kills the link immediately (page and download) and is idempotent.
  const revoked = await api('DELETE', `/api/files/${noteId}/share`);
  assert.equal(revoked.status, 200);
  assert.deepEqual(revoked.data, { fileId: noteId, shared: false, shareUrl: null, sharedAt: null });
  assert.equal((await api('GET', tokenPath, { auth: false, raw: true })).status, 404);
  assert.equal((await api('GET', `${tokenPath}/download`, { auth: false })).status, 404);
  assert.equal((await api('GET', `/api/files/${noteId}`)).data.isPublic, false);
  const revokeAgain = await api('DELETE', `/api/files/${noteId}/share`);
  assert.equal(revokeAgain.status, 200);
  assert.equal(revokeAgain.data.shared, false);

  // Re-sharing creates a brand new token; the old link stays dead.
  const reshared = await api('POST', `/api/files/${noteId}/share`);
  assert.equal(reshared.status, 200);
  assert.notEqual(reshared.data.shareUrl, shareUrl);
  assert.equal((await api('GET', tokenPath, { auth: false, raw: true })).status, 404);
  const newPath = new URL(reshared.data.shareUrl).pathname;
  assert.equal((await api('GET', newPath, { auth: false, raw: true })).status, 200);

  // Deleting the file revokes its link too.
  const deletedFile = await api('DELETE', `/api/files/${noteId}`);
  assert.equal(deletedFile.status, 200);
  assert.equal((await api('GET', newPath, { auth: false, raw: true })).status, 404);
  assert.equal((await api('GET', `${newPath}/download`, { auth: false })).status, 404);
  const [tokenRows] = await db.execute('SELECT share_token FROM nodes WHERE id = ?', [noteId]);
  assert.equal(tokenRows[0].share_token, null, 'deleting a node clears its share token');

  // PUBLIC_BASE_URL overrides the origin used in share links.
  const customApp = createApp({
    config: { ...config, publicBaseUrl: 'https://files.example.com' },
    db,
    smsSender,
  });
  const customServer = await new Promise((resolve) => {
    const s = customApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const customBase = `http://127.0.0.1:${customServer.address().port}`;
    const login = await fetch(`${customBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'correct-horse-battery' }),
    });
    assert.equal(login.status, 200);
    const { token: customToken } = await login.json();
    const customFile = await upload('custom base', 'custom-base.txt');
    const customShare = await fetch(`${customBase}/api/files/${customFile.data.id}/share`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customToken}` },
    });
    const customShareData = await customShare.json();
    assert.equal(customShare.status, 200);
    assert.match(customShareData.shareUrl, /^https:\/\/files\.example\.com\/s\/[A-Za-z0-9_-]{32}$/);
    await fetch(`${customBase}/api/files/${customFile.data.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${customToken}` },
    });
  } finally {
    await new Promise((resolve) => customServer.close(resolve));
  }
});

test('super admin: SMS/OTP settings API hides the token, validates input and applies live', async () => {
  // A regular account cannot read or change SMS settings.
  const regular = await createUser(db, 'smsviewer', 'smsviewer-pass-123');
  assert.ok(regular.id);
  const regularLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'smsviewer', password: 'smsviewer-pass-123' },
  });
  const regularToken = regularLogin.data.token;
  const asRegular = (method, route, body) =>
    api(method, route, {
      auth: false,
      headers: { Authorization: `Bearer ${regularToken}` },
      body,
    });
  assert.equal((await api('GET', '/api/admin/sms', { auth: false })).status, 401);
  assert.equal((await asRegular('GET', '/api/admin/sms')).status, 403);
  assert.equal((await asRegular('PUT', '/api/admin/sms', { enabled: false })).status, 403);

  // Initially the server has no token (env + admin both empty).
  const initial = await api('GET', '/api/admin/sms');
  assert.equal(initial.status, 200);
  assert.equal(initial.data.sms.configured, false);
  assert.equal(initial.data.sms.enabled, true);
  assert.equal(initial.data.sms.apiUrl, 'https://sms.serverclub.lk/api/http/sms/send');
  assert.equal(initial.data.sms.senderId, 'SC-Dev');
  assert.equal(initial.data.sms.apiTokenConfigured, false);
  assert.equal(initial.data.sms.apiTokenSource, 'none');
  assert.equal(initial.data.sms.timeoutMs, 10000);
  assert.equal(initial.data.sms.otpTtlSeconds, 600);
  assert.equal(initial.data.sms.otpCooldownSeconds, 60);
  assert.equal(initial.data.sms.otpMaxAttempts, 3);
  assert.equal(initial.data.sms.env.apiTokenConfigured, false);
  assert.equal(Object.hasOwn(initial.data.sms, 'apiToken'), false);

  // Validation errors are specific and never persist anything.
  const badEnabled = await api('PUT', '/api/admin/sms', { body: { enabled: 'yes' } });
  assert.equal(badEnabled.status, 400);
  assert.equal(badEnabled.data.error.code, 'invalid_sms_enabled');
  const badUrl = await api('PUT', '/api/admin/sms', { body: { apiUrl: 'ftp://example.test/sms' } });
  assert.equal(badUrl.status, 400);
  assert.equal(badUrl.data.error.code, 'invalid_sms_api_url');
  const badTimeout = await api('PUT', '/api/admin/sms', { body: { timeoutMs: 10 } });
  assert.equal(badTimeout.status, 400);
  assert.equal(badTimeout.data.error.code, 'invalid_sms_timeout');
  const badTtl = await api('PUT', '/api/admin/sms', { body: { otpTtlSeconds: 5 } });
  assert.equal(badTtl.status, 400);
  assert.equal(badTtl.data.error.code, 'invalid_otp_ttl');
  const badCooldown = await api('PUT', '/api/admin/sms', { body: { otpCooldownSeconds: -1 } });
  assert.equal(badCooldown.status, 400);
  assert.equal(badCooldown.data.error.code, 'invalid_otp_cooldown');
  const badAttempts = await api('PUT', '/api/admin/sms', { body: { otpMaxAttempts: 0 } });
  assert.equal(badAttempts.status, 400);
  assert.equal(badAttempts.data.error.code, 'invalid_otp_max_attempts');
  const badToken = await api('PUT', '/api/admin/sms', { body: { apiToken: 'abc\ndef' } });
  assert.equal(badToken.status, 400);
  assert.equal(badToken.data.error.code, 'invalid_sms_token');
  const both = await api('PUT', '/api/admin/sms', {
    body: { apiToken: 'some-token', removeApiToken: true },
  });
  assert.equal(both.status, 400);
  assert.equal(both.data.error.code, 'invalid_sms_token');
  assert.equal((await api('PUT', '/api/admin/sms', { body: {} })).status, 400);
  assert.equal(
    (await api('PUT', '/api/admin/sms', { body: { unknownField: 1 } })).data.error.code,
    'nothing_to_update',
  );

  // Saving a token + settings enables SMS without exposing the secret anywhere.
  const secret = 'test-admin-token-secret-xyz-123';
  const saved = await api('PUT', '/api/admin/sms', {
    body: {
      enabled: true,
      apiUrl: 'https://sms.example.test/send',
      senderId: 'SelfCloud',
      timeoutMs: 5000,
      otpTtlSeconds: 300,
      otpCooldownSeconds: 30,
      otpMaxAttempts: 4,
      apiToken: secret,
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.sms.configured, true);
  assert.equal(saved.data.sms.enabled, true);
  assert.equal(saved.data.sms.apiUrl, 'https://sms.example.test/send');
  assert.equal(saved.data.sms.senderId, 'SelfCloud');
  assert.equal(saved.data.sms.timeoutMs, 5000);
  assert.equal(saved.data.sms.otpTtlSeconds, 300);
  assert.equal(saved.data.sms.otpCooldownSeconds, 30);
  assert.equal(saved.data.sms.otpMaxAttempts, 4);
  assert.equal(saved.data.sms.apiTokenConfigured, true);
  assert.equal(saved.data.sms.apiTokenSource, 'admin');
  assert.equal(saved.data.sms.updatedBy, 'alice');
  assert.ok(saved.data.sms.updatedAt);
  assert.equal(Object.hasOwn(saved.data.sms, 'apiToken'), false);
  assert.equal(JSON.stringify(saved.data).includes(secret), false);
  assert.equal(config.smsConfigured, true);
  assert.equal(config.smsApiToken, secret);
  assert.equal(config.otpTtlSeconds, 300);

  // GET returns the saved values and still never the token.
  const fetched = await api('GET', '/api/admin/sms');
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.sms.apiTokenSource, 'admin');
  assert.equal(fetched.data.sms.apiTokenConfigured, true);
  assert.equal(JSON.stringify(fetched.data).includes(secret), false);
  const [storedRows] = await db.execute('SELECT api_token, updated_by FROM sms_settings WHERE id = 1');
  assert.equal(storedRows[0].api_token, secret);
  const [aliceRows] = await db.execute("SELECT id FROM users WHERE username = 'alice'");
  assert.equal(Number(storedRows[0].updated_by), Number(aliceRows[0].id));

  // OTP requests now use the admin values immediately (TTL/cooldown in response).
  const otpUser = await createUser(db, 'otpsettings', 'otpsettings-pass-1');
  const otpLogin = await api('POST', '/api/auth/login', {
    auth: false,
    body: { username: 'otpsettings', password: 'otpsettings-pass-1' },
  });
  const otpLink = await api('PATCH', '/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${otpLogin.data.token}` },
    body: { phone: '0765554433' },
  });
  assert.equal(otpLink.status, 200);
  smsMessages.length = 0;
  const requested = await api('POST', '/api/auth/otp/request', {
    auth: false,
    body: { phone: '0765554433' },
  });
  assert.equal(requested.status, 200);
  assert.deepEqual(requested.data, { ok: true, expiresInSeconds: 300, resendAfterSeconds: 30 });
  assert.equal(smsMessages.length, 1);
  assert.match(smsMessages[0].message, /expires in 5 minutes/);
  assert.ok(otpUser.id);

  // A blank token field keeps the saved token; other fields can change alone.
  const keepToken = await api('PUT', '/api/admin/sms', {
    body: { apiToken: '', otpMaxAttempts: 5 },
  });
  assert.equal(keepToken.status, 200);
  assert.equal(keepToken.data.sms.otpMaxAttempts, 5);
  assert.equal(keepToken.data.sms.apiTokenConfigured, true);
  assert.equal(keepToken.data.sms.apiTokenSource, 'admin');

  // Disabling keeps the token but makes SMS unconfigured.
  const disabled = await api('PUT', '/api/admin/sms', { body: { enabled: false } });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.data.sms.enabled, false);
  assert.equal(disabled.data.sms.configured, false);
  assert.equal(disabled.data.sms.apiTokenConfigured, true);
  assert.equal(config.smsConfigured, false);
  assert.equal(config.smsEnabled, false);

  // Removing the admin token clears it (no env fallback in tests).
  const removed = await api('PUT', '/api/admin/sms', { body: { removeApiToken: true } });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.sms.apiTokenConfigured, false);
  assert.equal(removed.data.sms.apiTokenSource, 'none');
  assert.equal(removed.data.sms.configured, false);
  const [clearedRows] = await db.execute('SELECT api_token FROM sms_settings WHERE id = 1');
  assert.equal(clearedRows[0].api_token, null);

  // Restore the shared config for any test that runs after this one.
  const restored = await api('PUT', '/api/admin/sms', {
    body: {
      enabled: true,
      apiUrl: 'https://sms.serverclub.lk/api/http/sms/send',
      senderId: 'SC-Dev',
      timeoutMs: 10000,
      otpTtlSeconds: 600,
      otpCooldownSeconds: 60,
      otpMaxAttempts: 3,
    },
  });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.sms.configured, false);
});
