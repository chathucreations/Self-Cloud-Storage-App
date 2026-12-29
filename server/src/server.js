import { createConfig } from './config.js';
import { openDatabase, closeDatabase } from './db/database.js';
import { bootstrapAdmin } from './services/users.js';
import { createApp } from './app.js';
import { BlobStore } from './storage/blobStore.js';

async function main() {
  const config = createConfig();
  const db = await openDatabase(config);
  const firstAdmin = await bootstrapAdmin(db, config);
  if (firstAdmin) new BlobStore(config).ensureUserDir(firstAdmin.id);

  const app = createApp({ config, db });
  const server = app.listen(config.port, config.host, () => {
    console.log(`SelfCloud listening on http://${config.host}:${config.port}`);
    console.log(`MySQL: ${config.dbUser}@${config.dbHost}:${config.dbPort}/${config.dbName}`);
    console.log(`Data directory (blobs): ${config.dataDir}`);
    console.log(`Max upload size: ${config.maxFileSizeMb} MB`);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n${signal} received, shutting down...`);
    const force = setTimeout(() => {
      closeDatabase(db).finally(() => process.exit(1));
    }, 10_000);
    force.unref();
    server.close(async () => {
      clearTimeout(force);
      await closeDatabase(db);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(`[selfcloud] Failed to start: ${err.message}`);
  if (process.env.DEBUG) console.error(err);
  process.exit(1);
});
