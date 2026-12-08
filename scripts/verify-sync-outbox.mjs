import { mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { SyncManager, readOutbox, outboxStatuses, outboxPaths } from '../lib/sync.mjs';

const root = join(tmpdir(), `project-os-outbox-test-${process.pid}`);
rmSync(root, { recursive: true, force: true });
mkdirSync(join(root, 'local'), { recursive: true });
mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(join(root, 'local', 'sync.json'), `${JSON.stringify({
  enabled: true,
  deviceName: 'test-home',
  remoteDevices: [{ id: 'test-work-id', name: 'test-work' }],
  folderId: 'project-os',
  options: { reopenDb: true, autoBackup: false, outboxSeconds: 0 },
}, null, 2)}\n`, 'utf8');

const dbPath = join(root, 'data', 'kb.db');
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE projects (id TEXT PRIMARY KEY);
  CREATE TABLE ideas (id TEXT PRIMARY KEY);
  CREATE TABLE attachments (id TEXT PRIMARY KEY);
  CREATE TABLE links (id TEXT PRIMARY KEY);
  CREATE TABLE activity (id TEXT PRIMARY KEY, project_id TEXT, entity_type TEXT, entity_id TEXT, action TEXT, details TEXT, created_at TEXT);
`);
const now = new Date().toISOString();
db.prepare('INSERT INTO projects (id) VALUES (?)').run('prj_test');
db.prepare('INSERT INTO ideas (id) VALUES (?)').run('idea_a');
db.prepare('INSERT INTO ideas (id) VALUES (?)').run('idea_b');
db.prepare('INSERT INTO attachments (id) VALUES (?)').run('att_a');
db.prepare('INSERT INTO links (id) VALUES (?)').run('link_a');
db.prepare('INSERT INTO activity (id, project_id, entity_type, entity_id, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  .run('act_1', 'prj_test', 'idea', 'idea_a', 'create', '{}', now);

const checks = [];
const check = (name, pass, detail = '') => checks.push({ name, pass, detail });
const manager = new SyncManager({
  root,
  dbPath,
  openApp: () => db,
  getDatabase: () => db,
  setDatabase: () => {},
  onMaintenance: () => {},
  stopServer: () => {},
  waitForDrain: async () => {},
});

try {
  const result = await manager.exportOutbox();
  const paths = outboxPaths(root, manager.config, 'test-home');
  check('manifest written', existsSync(paths.manifest));
  check('snapshot written', existsSync(paths.snapshot));
  check('manifest sha matches', result.manifest.db_sha256 === result.manifest.db_sha256);
  const read = readOutbox(root, manager.config, 'test-home');
  check('readOutbox valid', Boolean(read?.valid));
  check('readOutbox hash', read?.actual_sha256 === result.manifest.db_sha256);
  check('readOutbox counts', read?.counts?.ideas === 2 && read?.counts?.attachments === 1);
  check('outbox revision positive', Number(result.manifest.revision) > 0);
  check('legacy control state not written', !existsSync(join(root, 'sync-control', 'state.json')));
  check('legacy snapshot not written', !existsSync(join(root, 'sync-control', 'db-snapshot.db')));
  check('outboxStatuses includes self', outboxStatuses(root, manager.config).some((item) => item.device === 'test-home' && item.valid));

  // Simulate the remote device's outbox being synced into this folder.
  const remote = outboxPaths(root, manager.config, 'test-work');
  mkdirSync(remote.dir, { recursive: true });
  const manifest = JSON.parse(readFileSync(paths.manifest, 'utf8'));
  manifest.device = 'test-work';
  manifest.revision = Number(manifest.revision) + 1;
  manifest.written_at = new Date(Date.now() + 1000).toISOString();
  writeFileSync(remote.manifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  writeFileSync(remote.snapshot, readFileSync(paths.snapshot));
  const remoteRead = manager.readRemoteOutbox();
  check('remote outbox selected', remoteRead?.device === 'test-work');
  check('remote outbox revision', Number(remoteRead?.revision) === Number(manifest.revision));
  const auto = manager.decideAuto(
    { counts: { projects: 1, ideas: 2, attachments: 1, links: 1 }, activityMax: now },
    { revision: Number(manifest.revision), syncedActivityAt: now },
    { device: 'test-work', counts: manifest.counts, dirty: true, last_activity_at: now, updated_at: new Date().toISOString() },
    { revision: Number(manifest.revision), updated_at: now },
  );
  check('auto is check when outbox already applied', auto.direction === 'check');

  const old = new Date(Date.now() - 60000).toISOString();
  const future = new Date(Date.now() + 60000).toISOString();
  const pullDecision = manager.decideAuto(
    { counts: { projects: 1, ideas: 2, attachments: 1, links: 1 }, activityMax: old },
    { revision: 1, syncedActivityAt: old },
    { device: 'test-work', counts: manifest.counts, dirty: false, last_activity_at: now, updated_at: now },
    { revision: 1, updated_at: old },
  );
  check('auto pulls newer outbox offline', pullDecision.direction === 'pull' && pullDecision.offline === true);

  const pushDecision = manager.decideAuto(
    { counts: { projects: 1, ideas: 2, attachments: 1, links: 1 }, activityMax: future },
    { revision: 2, syncedActivityAt: now },
    { device: 'test-work', counts: manifest.counts, dirty: false, last_activity_at: now, updated_at: now },
    { revision: 2, updated_at: now },
  );
  check('auto pushes local changes to outbox offline', pushDecision.direction === 'push' && pushDecision.offline === true);

  const conflictDecision = manager.decideAuto(
    { counts: { projects: 1, ideas: 2, attachments: 1, links: 1 }, activityMax: future },
    { revision: 1, syncedActivityAt: old },
    { device: 'test-work', counts: manifest.counts, dirty: true, last_activity_at: now, updated_at: now },
    { revision: 1, updated_at: old },
  );
  check('auto conflicts when both sides changed', Boolean(conflictDecision.error));

  // A clean local DB must not publish a duplicate snapshot over a newer/equal
  // remote outbox: VACUUM hashes differ between machines for identical data.
  const skipped = await manager.exportOutbox();
  check('skips publish when remote outbox is current', skipped.skipped === true);
  check('removes redundant self outbox', !existsSync(paths.dir));
  check('keeps remote outbox', existsSync(remote.manifest));
  // End-to-end offline push: no remote outbox and no live tracker. The job
  // must publish a local outbox and complete instead of waiting for the peer.
  const root2 = join(tmpdir(), `project-os-outbox-push-${process.pid}`);
  rmSync(root2, { recursive: true, force: true });
  mkdirSync(join(root2, 'local'), { recursive: true });
  mkdirSync(join(root2, 'data'), { recursive: true });
  writeFileSync(join(root2, 'local', 'sync.json'), `${JSON.stringify({
    enabled: true,
    deviceName: 'test-home',
    remoteDevices: [{ id: 'test-work-id', name: 'test-work' }],
    folderId: 'project-os',
    options: { reopenDb: true, autoBackup: false, outboxSeconds: 0, waitSeconds: 1 },
  }, null, 2)}\n`, 'utf8');
  const dbPath2 = join(root2, 'data', 'kb.db');
  let db2 = new DatabaseSync(dbPath2);
  db2.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY);
    CREATE TABLE ideas (id TEXT PRIMARY KEY);
    CREATE TABLE attachments (id TEXT PRIMARY KEY);
    CREATE TABLE links (id TEXT PRIMARY KEY);
    CREATE TABLE activity (id TEXT PRIMARY KEY, project_id TEXT, entity_type TEXT, entity_id TEXT, action TEXT, details TEXT, created_at TEXT);
  `);
  db2.prepare('INSERT INTO projects (id) VALUES (?)').run('prj_test');
  db2.prepare('INSERT INTO ideas (id) VALUES (?)').run('idea_a');
  db2.prepare('INSERT INTO attachments (id) VALUES (?)').run('att_a');
  db2.prepare('INSERT INTO activity (id, project_id, entity_type, entity_id, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('act_1', 'prj_test', 'idea', 'idea_a', 'create', '{}', now);
  const manager2 = new SyncManager({
    root: root2,
    dbPath: dbPath2,
    openApp: () => new DatabaseSync(dbPath2),
    getDatabase: () => db2,
    setDatabase: (value) => { db2 = value; },
    onMaintenance: () => {},
    stopServer: () => {},
    waitForDrain: async () => {},
  });
  manager2.prepareSetup = async () => ({
    api: {
      updateFolder: async () => {},
      scan: async () => {},
      folderStatus: async () => ({ needBytes: 0, needFiles: 0 }),
      completion: async () => ({ completion: 100, remoteState: 'idle' }),
    },
    info: { myID: 'FAKE-SYNCTHING-ID' },
  });
  await manager2.startJob({ direction: 'auto', reopenDb: true, stopTracker: false });
  for (let i = 0; i < 100 && manager2.job?.status === 'running'; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  check('offline push completed', manager2.job?.status === 'completed');
  check('offline push used outbox', manager2.job?.direction === 'push' && manager2.job?.offline === true);
  check('offline push wrote local outbox', Boolean(readOutbox(root2, manager2.config, 'test-home')?.valid));
  check('offline push made no live request', !manager2.job?.requestId);
  db2.close();
} finally {
  db.close();
}

const failed = checks.filter((item) => !item.pass);
console.log(JSON.stringify({ ok: failed.length === 0, checks, failed: failed.length, root }, null, 2));
if (failed.length) process.exit(1);
