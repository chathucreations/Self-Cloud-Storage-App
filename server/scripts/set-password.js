#!/usr/bin/env node
/**
 * Change a SelfCloud user's password and sign that user out everywhere.
 *
 *   npm run set-password -- admin "a-new-strong-password"
 *   NEW_USER_PASSWORD="a-new-strong-password" npm run set-password -- admin
 *   npm run set-password -- admin          # prompts for the password
 *
 * In Docker Compose:
 *   docker compose exec selfcloud node scripts/set-password.js admin "new-password"
 */
import readline from 'node:readline';
import { createConfig } from '../src/config.js';
import { openDatabase, closeDatabase } from '../src/db/database.js';
import { setUserPassword } from '../src/services/users.js';
import { validatePassword, validateUsername } from '../src/utils/names.js';

async function ask(question) {
  // Simple visible prompt (works on every terminal incl. Windows).
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const [, , usernameArg, passwordArg] = process.argv;
  if (!usernameArg) {
    console.error('Usage: npm run set-password -- <username> [new-password]');
    console.error('       (or set NEW_USER_PASSWORD in the environment)');
    process.exitCode = 1;
    return;
  }
  const username = validateUsername(usernameArg);
  let password = passwordArg ?? process.env.NEW_USER_PASSWORD;
  if (!password) {
    password = await ask(`New password for ${username} (min 8 characters): `);
    const confirm = await ask('Repeat the new password: ');
    if (password !== confirm) {
      throw new Error('Passwords do not match.');
    }
  }
  validatePassword(password);

  const config = createConfig();
  const db = await openDatabase(config);
  try {
    const user = await setUserPassword(db, username, password);
    console.log(
      `Password updated for "${user.username}" (id ${user.id}) in MySQL ` +
        `${config.dbUser}@${config.dbHost}:${config.dbPort}/${config.dbName}. ` +
        `${user.revokedSessions} active session(s) revoked.`,
    );
  } finally {
    await closeDatabase(db);
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
