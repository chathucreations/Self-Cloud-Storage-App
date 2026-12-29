#!/usr/bin/env node
/**
 * Create a SelfCloud user.
 *
 *   npm run create-user -- alice "a-strong-password"
 *   NEW_USER_PASSWORD="a-strong-password" npm run create-user -- alice
 *   npm run create-user -- alice "a-strong-password" --super-admin
 *
 * The very first account on an empty server is always a super admin.
 */
import readline from 'node:readline';
import { createConfig } from '../src/config.js';
import { openDatabase, closeDatabase } from '../src/db/database.js';
import { createUser } from '../src/services/users.js';
import { validatePassword, validateUsername } from '../src/utils/names.js';
import { BlobStore } from '../src/storage/blobStore.js';

async function askHidden(question) {
  // Simple visible prompt fallback (works on every terminal incl. Windows).
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const knownFlags = new Set(['--super-admin']);
  const unknownFlag = args.find((arg) => arg.startsWith('--') && !knownFlags.has(arg));
  const positional = args.filter((arg) => !arg.startsWith('--'));
  const [usernameArg, passwordArg] = positional;
  if (!usernameArg || unknownFlag) {
    console.error('Usage: npm run create-user -- <username> [password] [--super-admin]');
    console.error('       (or set NEW_USER_PASSWORD in the environment)');
    process.exitCode = 1;
    return;
  }
  const username = validateUsername(usernameArg);
  let password = passwordArg ?? process.env.NEW_USER_PASSWORD;
  if (!password) {
    password = await askHidden(`Password for ${username} (min 8 characters): `);
  }
  validatePassword(password);

  const config = createConfig();
  const db = await openDatabase(config);
  try {
    const user = await createUser(db, username, password, {
      role: args.includes('--super-admin') ? 'super_admin' : undefined,
    });
    new BlobStore(config).ensureUserDir(user.id);
    console.log(
      `Created ${user.role === 'super_admin' ? 'super admin' : 'user'} "${user.username}" ` +
        `(id ${user.id}) in MySQL ${config.dbUser}@${config.dbHost}:${config.dbPort}/${config.dbName}`,
    );
  } finally {
    await closeDatabase(db);
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
