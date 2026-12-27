import { createGcloudAdcProvider } from '../google/auth.js';
import { GoogleDocsClient } from '../google/docs-client.js';
import { CommentWatcher } from './comment-watcher.js';
import { buildBridgeServer } from './server.js';
import { createHarnessRunner, prepareAgentFolder, SessionManager } from './session-manager.js';
import { CompanionStore, defaultDataDir } from './store.js';

async function main() {
  const port = Number(process.env['LDOCS_COMPANION_PORT'] ?? 43120);
  const store = await CompanionStore.open(defaultDataDir());
  const install = await store.ensureInstall(port);
  const docs = new GoogleDocsClient(createGcloudAdcProvider());
  const sessions = new SessionManager({
    runner: createHarnessRunner(await prepareAgentFolder(store.dataDir)),
  });
  const watcher = new CommentWatcher({ docs, store, sessions });

  const app = await buildBridgeServer({
    store,
    docs,
    sessions,
    watcher,
    secret: install.secret,
  });

  const address = await app.listen({ host: '127.0.0.1', port });
  const actualPort = (app.server.address() as { port?: number } | null)?.port ?? port;
  if (actualPort !== install.port) {
    await store.ensureInstall(actualPort);
  }

  console.log(`ldocs-companion bridge listening on ${address}`);
  console.log(`Pairing token (paste into Chrome side panel once): ${install.secret}`);
  console.log(`Config directory: ${store.dataDir}`);

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main();
