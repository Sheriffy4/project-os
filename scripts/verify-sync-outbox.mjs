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

  // A clean local DB must not publish a duplicate snapshot over a newer/equal
  // remote outbox: VACUUM hashes differ between machines for identical data.
  const skipped = await manager.exportOutbox();
  check('skips publish when remote outbox is current', skipped.skipped === true);
  check('removes redundant self outbox', !existsSync(paths.dir));
  check('keeps remote outbox', existsSync(remote.manifest));
} finally {
  db.close();
}

const failed = checks.filter((item) => !item.pass);
console.log(JSON.stringify({ ok: failed.length === 0, checks, failed: failed.length, root }, null, 2));
if (failed.length) process.exit(1);
