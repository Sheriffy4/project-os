import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { APP_ROOT as ROOT } from './paths.mjs';
import {
  client,
  ensureDevice,
  ensureFolder,
  ensureStarted,
  installLatest,
  isRunning,
  setFolderType,
  stopSyncthing,
  syncthingPaths,
  systemInfo,
} from './syncthing.mjs';

const CONFIG_REL = 'local/sync.json';
const STATE_REL = 'local/sync-state.json';
const LAST_REL = 'local/last-known.json';
const APP_VERSION = '0.2.0';
const OUTBOX_DIR = 'outbox';
const OUTBOX_SNAPSHOT = 'db-snapshot.db';
const OUTBOX_MANIFEST = 'manifest.json';
const REMOTE_FRESH_MS = 120000;

const DEFAULT_OPTIONS = {
  reopenDb: true,
  stopTracker: false,
  autoBackup: true,
  keepBackups: 10,
  waitSeconds: 900,
  serveTimeoutSeconds: 900,
  heartbeatSeconds: 30,
  outboxSeconds: 300,
};

const STIGNORE = [
  '.git',
  '.gitignore',
  '.gitattributes',
  'backups',
  'local',
  'node_modules',
  'tmp_*',
  '*.log',
  'data/server.lock',
  'data/*.db',
  'data/*.db-wal',
  'data/*.db-shm',
  'sync-control/db-snapshot.db',
  'sync-control/db-snapshot.db-wal',
  'sync-control/db-snapshot.db-shm',
  'server.mjs',
  'cli.mjs',
  'package.json',
  'package-lock.json',
  'lib',
  'public',
  'scripts',
  'README.md',
  '*.cmd',
  '*.ps1',
  '*.vbs',
];

function sanitizeName(value) {
  return String(value || 'device')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'device';
}

function readJson(file, fallback) {
  try {
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function normalizeList(value) {
  return Array.isArray(value) ? value : [];
}

export function defaultConfig(root = ROOT) {
  return {
    enabled: false,
    deviceName: sanitizeName(hostname()),
    apiUrl: 'http://127.0.0.1:8384',
    apiKey: '',
    folderId: 'project-os',
    trackerFolder: '',
    remoteDevices: [],
    externalFolders: [],
    options: { ...DEFAULT_OPTIONS },
  };
}

export function loadConfig(root = ROOT) {
  const file = join(root, CONFIG_REL);
  const data = readJson(file, {});
  const defaults = defaultConfig(root);
  const config = {
    ...defaults,
    ...data,
    options: { ...defaults.options, ...(data.options || {}) },
    remoteDevices: normalizeList(data.remoteDevices).filter((item) => item?.id),
    externalFolders: normalizeList(data.externalFolders).filter((item) => item?.id && item?.path),
  };
  config.deviceName = sanitizeName(config.deviceName);
  config.folderId = config.folderId || 'project-os';
  config.apiUrl = config.apiUrl || defaults.apiUrl;
  return config;
}

export function saveConfig(root, patch) {
  const current = loadConfig(root);
  const next = {
    ...current,
    ...patch,
    options: { ...current.options, ...(patch.options || {}) },
    remoteDevices: patch.remoteDevices !== undefined ? patch.remoteDevices : current.remoteDevices,
    externalFolders: patch.externalFolders !== undefined ? patch.externalFolders : current.externalFolders,
  };
  if (patch.apiKey === '') next.apiKey = current.apiKey;
  if (!next.apiKey) {
    const paths = syncthingPaths(root);
    if (existsSync(paths.configXml)) {
      const xml = readFileSync(paths.configXml, 'utf8').match(/<apikey>([^<]+)<\/apikey>/);
      if (xml) next.apiKey = xml[1].trim();
    }
  }
  next.deviceName = sanitizeName(next.deviceName);
  next.folderId = next.folderId || 'project-os';
  writeJson(join(root, CONFIG_REL), next);
  return next;
}

export function publicConfig(config) {
  return {
    enabled: config.enabled,
    deviceName: config.deviceName,
    apiUrl: config.apiUrl,
    apiKeySet: Boolean(config.apiKey),
    folderId: config.folderId,
    trackerFolder: config.trackerFolder || '',
    remoteDevices: config.remoteDevices,
    externalFolders: config.externalFolders,
    options: config.options,
  };
}

export function trackerFolder(root, config) {
  return resolve(config.trackerFolder || root);
}

export function folderDefs(root, config) {
  const defs = [{
    id: config.folderId,
    label: 'Project OS',
    path: trackerFolder(root, config),
    tracker: true,
  }];
  for (const folder of config.externalFolders) {
    defs.push({
      id: folder.id,
      label: folder.label || folder.id,
      path: resolve(folder.path),
      tracker: false,
    });
  }
  return defs;
}

const SUGGEST_SKIP = new Set([
  'node_modules',
  '.git',
  'project-os-clean',
  'models',
  'comfyui_windows_portable_nvidia',
  'hunyuan3d',
  'llama',
  'llama1',
  'opencode',
  'github',
  'unlocker',
]);

function isInside(parent, child) {
  const a = resolve(parent).toLowerCase();
  const b = resolve(child).toLowerCase();
  return b === a || b.startsWith(a.endsWith(sep) ? a : `${a}${sep}`);
}

export function suggestExternalFolders(root, config, database) {
  const base = trackerFolder(root, config);
  const parent = dirname(base);
  const existingPaths = new Set(
    (config.externalFolders || []).map((folder) => resolve(folder.path).toLowerCase()),
  );
  const usedIds = new Set([config.folderId, ...(config.externalFolders || []).map((folder) => folder.id)]);
  const items = [];
  const seen = new Map();

  const add = (value, label, source, project) => {
    if (!value) return;
    const absolute = resolve(base, String(value));
    if (isInside(base, absolute)) return;
    if (!existsSync(absolute)) return;
    try {
      if (!statSync(absolute).isDirectory()) return;
    } catch {
      return;
    }
    const key = absolute.toLowerCase();
    if (seen.has(key)) return;
    const baseId = sanitizeName(basename(absolute));
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    const item = {
      id,
      label: label || basename(absolute),
      path: absolute,
      source,
      project: project || '',
      already: existingPaths.has(key),
    };
    seen.set(key, item);
    items.push(item);
  };

  if (database) {
    try {
      for (const row of database.prepare('SELECT name, meta_json FROM projects').all()) {
        let meta = {};
        try {
          meta = JSON.parse(row.meta_json || '{}');
        } catch {
          meta = {};
        }
        if (meta.repo) add(meta.repo, row.name || basename(String(meta.repo)), 'project', row.name || '');
      }
    } catch {
      // Проекты могут быть недоступны во время обслуживания.
    }
  }

  try {
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      if (SUGGEST_SKIP.has(entry.name.toLowerCase())) continue;
      if (entry.name.toLowerCase() === basename(base).toLowerCase()) continue;
      add(join(parent, entry.name), entry.name, 'sibling', '');
    }
  } catch {
    // Родительская папка может быть недоступна.
  }

  const filtered = items.filter(
    (item) => !items.some((other) => other !== item && isInside(other.path, item.path)),
  );
  filtered.sort((a, b) => {
    if (a.source !== b.source) return a.source === 'project' ? -1 : 1;
    return a.label.localeCompare(b.label, 'ru');
  });
  return { base, parent, suggestions: filtered.slice(0, 50) };
}

function localStateFile(root) {
  return join(root, STATE_REL);
}

export function readLocalState(root) {
  return readJson(localStateFile(root), {
    revision: 0,
    dbSha256: '',
    syncedActivityAt: '',
    syncedAt: '',
    device: '',
  });
}

export function writeLocalState(root, state) {
  writeJson(localStateFile(root), state);
}

export function readLastKnown(root) {
  return readJson(join(root, LAST_REL), null);
}

export function writeLastKnown(root, data) {
  writeJson(join(root, LAST_REL), data);
}

function controlDir(root, config) {
  return join(trackerFolder(root, config), 'sync-control');
}

const SNAPSHOT_NAME = 'db-snapshot.db';
const SNAPSHOT_REL = `sync-control/${SNAPSHOT_NAME}`;

function snapshotFile(root, config) {
  return join(controlDir(root, config), SNAPSHOT_NAME);
}

function outboxDir(root, config, device = config.deviceName) {
  return join(controlDir(root, config), OUTBOX_DIR, sanitizeName(device));
}

function outboxPaths(root, config, device = config.deviceName) {
  const dir = outboxDir(root, config, device);
  return {
    dir,
    manifest: join(dir, OUTBOX_MANIFEST),
    snapshot: join(dir, OUTBOX_SNAPSHOT),
  };
}

function isFreshStatus(status, maxAgeMs = REMOTE_FRESH_MS) {
  const ts = Date.parse(status?.updated_at || '');
  return Number.isFinite(ts) && Date.now() - ts <= maxAgeMs;
}

export function readOutbox(root, config, device) {
  if (!device) return null;
  const paths = outboxPaths(root, config, device);
  const manifest = readJson(paths.manifest, null);
  if (!manifest?.db_sha256 || !existsSync(paths.snapshot)) return null;
  const hash = sha256File(paths.snapshot);
  return {
    ...manifest,
    valid: hash === manifest.db_sha256,
    actual_sha256: hash,
    snapshotPath: paths.snapshot,
    dir: paths.dir,
    age_ms: Math.max(0, Date.now() - (Date.parse(manifest.written_at || '') || 0)),
  };
}

function sameSnapshotData(left, right) {
  if (!left || !right) return false;
  const a = left.counts || {};
  const b = right.counts || {};
  for (const key of ['projects', 'ideas', 'attachments', 'links']) {
    if (Number(a[key] || 0) !== Number(b[key] || 0)) return false;
  }
  const leftActivity = left.activity_max ?? left.activityMax ?? '';
  const rightActivity = right.activity_max ?? right.activityMax ?? '';
  return String(leftActivity) === String(rightActivity);
}

export function outboxStatuses(root, config) {
  const base = join(controlDir(root, config), OUTBOX_DIR);
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const device = entry.name;
      const item = readOutbox(root, config, device);
      return {
        device,
        self: device === sanitizeName(config.deviceName),
        ...(item || { valid: false, missing: true }),
      };
    });
}

function writeOutboxFromSnapshot(root, config, snapshotPath, meta = {}) {
  const paths = outboxPaths(root, config, config.deviceName);
  mkdirSync(paths.dir, { recursive: true });
  const temp = join(paths.dir, `db-snapshot.${Date.now()}.tmp`);
  rmSync(temp, { force: true });
  copyFileSync(snapshotPath, temp);
  const hash = sha256File(temp);
  if (meta.db_sha256 && meta.db_sha256 !== hash) {
    rmSync(temp, { force: true });
    throw new Error('Outbox: SHA-256 снимка не совпал');
  }
  rmSync(paths.snapshot, { force: true });
  renameSync(temp, paths.snapshot);
  const manifest = {
    format: 'project-os-outbox',
    version: 1,
    device: config.deviceName,
    hostname: hostname(),
    app_version: APP_VERSION,
    revision: Number(meta.revision || 0),
    db_sha256: hash,
    db_bytes: statSync(paths.snapshot).size,
    counts: meta.counts || {},
    activity_max: meta.activityMax || '',
    synced_activity_at: meta.syncedActivityAt || '',
    snapshot: OUTBOX_SNAPSHOT,
    status: 'ready',
    written_at: new Date().toISOString(),
  };
  writeJson(paths.manifest, manifest);
  return { ...manifest, snapshotPath: paths.snapshot, dir: paths.dir, valid: true };
}

export function readControlState(root, config) {
  return readJson(join(controlDir(root, config), 'state.json'), {
    revision: 0,
    writer: '',
    db_sha256: '',
    db_bytes: 0,
    counts: {},
    status: 'idle',
    updated_at: '',
  });
}

function writeControlState(root, config, state) {
  writeJson(join(controlDir(root, config), 'state.json'), state);
}

function deviceStatusFile(root, config, name) {
  return join(controlDir(root, config), `device-${sanitizeName(name)}.json`);
}

function writeDeviceStatus(root, config, status) {
  writeJson(deviceStatusFile(root, config, config.deviceName), {
    device: config.deviceName,
    hostname: hostname(),
    app_version: APP_VERSION,
    ...status,
    updated_at: new Date().toISOString(),
  });
}

export function readDeviceStatuses(root, config) {
  const dir = controlDir(root, config);
  if (!existsSync(dir)) return [];
  const result = [];
  for (const name of readdirSync(dir)) {
    if (!/^device-.*\.json$/.test(name)) continue;
    const data = readJson(join(dir, name), null);
    if (data?.device) result.push(data);
  }
  return result;
}

function requests(root, config) {
  const dir = controlDir(root, config);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^request-.*\.json$/.test(name))
    .map((name) => ({ file: join(dir, name), data: readJson(join(dir, name), null) }))
    .filter((item) => item.data);
}

export function pendingRequests(root, config) {
  const now = Date.now();
  return requests(root, config)
    .filter((item) => item.data.status === 'pending' && item.data.to === config.deviceName)
    .filter((item) => {
      const created = Date.parse(item.data.created_at || '');
      return !Number.isFinite(created) || now - created < 5 * 60 * 1000;
    })
    .map((item) => item.data);
}

export function createRequest(root, config, { to, action = 'pull' }) {
  const id = `${config.deviceName}-${Date.now()}`;
  const data = {
    id,
    from: config.deviceName,
    to,
    action,
    status: 'pending',
    created_at: new Date().toISOString(),
  };
  writeJson(join(controlDir(root, config), `request-${id}.json`), data);
  return data;
}

function markRequest(root, config, request, status) {
  writeJson(join(controlDir(root, config), `request-${request.id}.json`), {
    ...request,
    status,
    updated_at: new Date().toISOString(),
  });
}

function writeApplied(root, config, { requestId, revision, dbSha256 }) {
  if (!requestId) return;
  writeJson(join(controlDir(root, config), `applied-${requestId}.json`), {
    request_id: requestId,
    device: config.deviceName,
    revision,
    db_sha256: dbSha256,
    applied_at: new Date().toISOString(),
  });
}

function appliedFor(root, config, requestId) {
  if (!requestId) return null;
  return readJson(join(controlDir(root, config), `applied-${requestId}.json`), null);
}

function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function dbSummary(database) {
  if (!database) return { counts: {}, activityMax: '', activityCount: 0 };
  const counts = {
    projects: Number(database.prepare('SELECT COUNT(*) AS n FROM projects').get()?.n || 0),
    ideas: Number(database.prepare('SELECT COUNT(*) AS n FROM ideas').get()?.n || 0),
    attachments: Number(database.prepare('SELECT COUNT(*) AS n FROM attachments').get()?.n || 0),
    links: Number(database.prepare('SELECT COUNT(*) AS n FROM links').get()?.n || 0),
  };
  const activity = database.prepare('SELECT COUNT(*) AS n, MAX(created_at) AS max FROM activity').get();
  return {
    counts,
    activityMax: activity?.max || '',
    activityCount: Number(activity?.n || 0),
  };
}

function countsEqual(a = {}, b = {}) {
  return ['projects', 'ideas', 'attachments', 'links'].every(
    (key) => Number(a?.[key] || 0) === Number(b?.[key] || 0),
  );
}

function backupDatabase(database, root, config, prefix = 'pre-sync') {
  if (!config.options.autoBackup) return null;
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const dir = join(root, 'backups');
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `${prefix}-${stamp}-${Math.random().toString(16).slice(2, 6)}.db`);
  const escaped = target.replaceAll("'", "''");
  database.exec(`VACUUM INTO '${escaped}'`);
  const files = readdirSync(dir)
    .filter((name) => name.startsWith(`${prefix}-`) && name.endsWith('.db'))
    .map((name) => ({ name, time: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  for (const item of files.slice(config.options.keepBackups)) {
    rmSync(join(dir, item.name), { force: true });
  }
  return target;
}

function ensureStignore(folder) {
  if (!existsSync(folder)) mkdirSync(folder, { recursive: true });
  const file = join(folder, '.stignore');
  const raw = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const hadBom = raw.startsWith('\uFEFF');
  const existing = raw.replace(/^\uFEFF/, '');
  const lines = new Set(existing.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  let changed = false;
  for (const pattern of STIGNORE) {
    if (!lines.has(pattern)) {
      lines.add(pattern);
      changed = true;
    }
  }
  if (!existing || changed || hadBom) {
    const tempDir = join(folder, 'local');
    mkdirSync(tempDir, { recursive: true });
    const temp = join(tempDir, '.stignore.tmp');
    try {
      writeFileSync(temp, `${[...lines].join('\n')}\n`, 'utf8');
      renameSync(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
  }
}

export function findConflicts(root, config) {
  const base = trackerFolder(root, config);
  const found = [];
  const skip = new Set(['.git', 'node_modules', 'backups', 'local']);
  const walk = (dir) => {
    if (found.length >= 50) return;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.stignore') continue;
      if (skip.has(entry.name)) continue;
      const absolute = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.name.includes('.sync-conflict-')) {
        found.push(absolute.slice(base.length + 1).replaceAll('\\', '/'));
      }
    }
  };
  walk(base);
  return found;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class SyncManager {
  constructor({
    root = ROOT,
    dbPath,
    openApp,
    getDatabase,
    setDatabase,
    onMaintenance = () => {},
    stopServer = () => {},
    waitForDrain = async () => {},
  }) {
    this.root = root;
    this.dbPath = dbPath;
    this.openApp = openApp;
    this.getDatabase = getDatabase;
    this.setDatabase = setDatabase;
    this.onMaintenance = onMaintenance;
    this.stopServer = stopServer;
    this.waitForDrain = waitForDrain;
    this.config = loadConfig(root);
    this.job = null;
    this.maintenance = false;
    this.summary = null;
    this.startupWarning = '';
    this.timers = [];
    this.api = null;
    this.info = null;
  }

  snapshotPath() {
    return snapshotFile(this.root, this.config);
  }

  writeSnapshot() {
    const target = this.snapshotPath();
    mkdirSync(dirname(target), { recursive: true });
    rmSync(target, { force: true });
    copyFileSync(this.dbPath, target);
    const sha256 = sha256File(target);
    return { path: target, sha256, bytes: statSync(target).size };
  }

  remoteOutboxCovers(summary, local, remote = this.readRemoteOutbox()) {
    if (!remote?.valid || remote.device === this.config.deviceName) return false;
    const dirty = Boolean(summary.activityMax && summary.activityMax > (local.syncedActivityAt || ''));
    if (dirty) return false;
    return Number(remote.revision || 0) >= Number(local.revision || 0);
  }

  removeSelfOutbox() {
    const paths = outboxPaths(this.root, this.config, this.config.deviceName);
    if (!existsSync(paths.dir)) return;
    try {
      rmSync(paths.dir, { recursive: true, force: true });
      this.log('Outbox: удалён устаревший локальный snapshot');
    } catch (error) {
      this.log(`Outbox: не удалось удалить локальный snapshot: ${error.message}`);
    }
  }

  async exportOutbox() {
    if (this.maintenance) throw new Error('Синхронизация уже выполняется');
    if (this.job?.status === 'running') throw new Error('Синхронизация уже выполняется');
    const database = this.getDatabase();
    if (!database) throw new Error('База уже закрыта');
    const summary = dbSummary(database);
    const local = readLocalState(this.root);
    const control = readControlState(this.root, this.config);
    const remote = this.readRemoteOutbox();
    if (this.remoteOutboxCovers(summary, local, remote)) {
      this.removeSelfOutbox();
      this.log(`Outbox не требуется: ${remote.device} revision ${remote.revision} уже содержит актуальное состояние.`);
      return { manifest: null, skipped: true, remote };
    }
    const paths = outboxPaths(this.root, this.config, this.config.deviceName);
    mkdirSync(paths.dir, { recursive: true });
    const temp = join(paths.dir, `db-snapshot.${Date.now()}.tmp`);
    rmSync(temp, { force: true });
    const escaped = temp.replaceAll("'", "''");
    try {
      database.exec(`VACUUM INTO '${escaped}'`);
    } catch (error) {
      rmSync(temp, { force: true });
      throw new Error(`Не удалось создать outbox snapshot: ${error.message}`);
    }
    const tempHash = sha256File(temp);
    const existing = readOutbox(this.root, this.config, this.config.deviceName);
    const sameOutbox = Boolean(existing?.valid && existing.db_sha256 === tempHash);
    const dirty = Boolean(summary.activityMax && summary.activityMax > (local.syncedActivityAt || ''));
    const revision = sameOutbox
      ? Number(existing.revision || 0)
      : !dirty
        ? Math.max(Number(control.revision || 0), Number(local.revision || 0))
        : Math.max(Number(control.revision || 0), Number(local.revision || 0)) + 1;
    const manifest = writeOutboxFromSnapshot(this.root, this.config, temp, {
      revision,
      counts: summary.counts,
      activityMax: summary.activityMax,
      syncedActivityAt: local.syncedActivityAt || '',
      db_sha256: tempHash,
    });
    rmSync(temp, { force: true });
    writeLocalState(this.root, {
      revision,
      dbSha256: manifest.db_sha256,
      syncedActivityAt: summary.activityMax || new Date().toISOString(),
      syncedAt: new Date().toISOString(),
      device: this.config.deviceName,
    });
    this.log(`Outbox опубликован: revision ${revision}, ${manifest.db_sha256.slice(0, 12)}`);
    return { manifest, legacy: null };
  }

  async autoOutbox() {
    if (!this.config.enabled || this.maintenance || this.job?.status === 'running') return;
    const database = this.getDatabase();
    if (!database) return;
    const summary = dbSummary(database);
    const local = readLocalState(this.root);
    const dirty = Boolean(summary.activityMax && summary.activityMax > (local.syncedActivityAt || ''));
    const remote = this.readRemoteOutbox();
    if (this.remoteOutboxCovers(summary, local, remote)) {
      this.removeSelfOutbox();
      return;
    }
    // Do not publish a clean, smaller DB over a remote that is known to be ahead.
    const remoteAhead = readDeviceStatuses(this.root, this.config)
      .filter((item) => item.device !== this.config.deviceName)
      .some((item) => {
        const counts = item.counts || {};
        return Number(counts.ideas || 0) > Number(summary.counts.ideas || 0)
          || Number(counts.attachments || 0) > Number(summary.counts.attachments || 0);
      });
    if (!dirty && remoteAhead) {
      // A clean local DB must not advertise a stale snapshot over a larger remote.
      this.removeSelfOutbox();
      return;
    }
    try {
      await this.exportOutbox();
    } catch (error) {
      this.log(`Outbox: ${error.message}`);
    }
  }

  async applyIncomingSnapshot(control) {
    if (!this.config.enabled) return false;
    if (!control?.writer || control.writer === this.config.deviceName || !control.db_sha256) return false;
    const snapshot = this.snapshotPath();
    if (!existsSync(snapshot)) return false;
    const snapshotHash = sha256File(snapshot);
    if (snapshotHash !== control.db_sha256) {
      this.startupWarning = 'Снимок базы с другого устройства повреждён: SHA-256 не совпал.';
      return false;
    }
    const local = readLocalState(this.root);
    const database = this.getDatabase();
    if (database) {
      try {
        database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch {
        // Если checkpoint не удался, ниже проверим активность.
      }
    }
    const summary = database ? dbSummary(database) : null;
    const current = existsSync(this.dbPath) ? sha256File(this.dbPath) : '';
    if (current === snapshotHash) {
      writeLocalState(this.root, {
        revision: Math.max(Number(local.revision || 0), Number(control.revision || 0)),
        dbSha256: snapshotHash,
        syncedActivityAt: control.updated_at || new Date().toISOString(),
        syncedAt: new Date().toISOString(),
        device: control.writer,
      });
      return false;
    }
    const empty = !summary || Number(summary.counts.projects || 0) === 0;
    const lastKnown = readLastKnown(this.root);
    const dirty = Boolean(summary?.activityMax && summary.activityMax > (local.syncedActivityAt || ''));
    const clean = Boolean(current)
      && (current === local.dbSha256 || current === lastKnown?.dbSha256)
      && !dirty;
    const newer = Number(control.revision || 0) > Number(local.revision || 0);
    if (!empty && !(clean && newer)) {
      this.startupWarning = 'Получен снимок базы с другого устройства, но локальная база содержит изменения. Автоматически не применяю.';
      return false;
    }
    if (database) {
      if (this.config.options.autoBackup) backupDatabase(database, this.root, this.config, 'pre-apply');
      try {
        database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch {
        // Не критично.
      }
      database.close();
      this.setDatabase(null);
    }
    const rollback = `${this.dbPath}.pre-apply`;
    if (existsSync(this.dbPath)) copyFileSync(this.dbPath, rollback);
    try {
      copyFileSync(snapshot, this.dbPath);
      rmSync(`${this.dbPath}-wal`, { force: true });
      rmSync(`${this.dbPath}-shm`, { force: true });
      const applied = sha256File(this.dbPath);
      if (applied !== snapshotHash) throw new Error('SHA-256 базы после применения снимка не совпал');
      const db = this.openApp();
      this.setDatabase(db);
      const appliedSummary = dbSummary(db);
      rmSync(rollback, { force: true });
      writeLocalState(this.root, {
        revision: Number(control.revision || 0),
        dbSha256: applied,
        syncedActivityAt: control.updated_at || new Date().toISOString(),
        syncedAt: new Date().toISOString(),
        device: control.writer,
      });
      writeLastKnown(this.root, {
        dbSha256: applied,
        dbBytes: statSync(this.dbPath).size,
        counts: appliedSummary.counts,
        activityMax: appliedSummary.activityMax,
        closedAt: new Date().toISOString(),
        revision: Number(control.revision || 0),
      });
      this.startupWarning = `Применена база с устройства ${control.writer}.`;
      return true;
    } catch (error) {
      if (existsSync(rollback)) {
        copyFileSync(rollback, this.dbPath);
        rmSync(rollback, { force: true });
      }
      if (!this.getDatabase()) {
        try {
          this.setDatabase(this.openApp());
        } catch {
          // Сервер сообщит об ошибке открытия базы.
        }
      }
      throw error;
    }
  }

  async init() {
    this.config = loadConfig(this.root);
    if (this.config.enabled) {
      try {
        ensureStignore(trackerFolder(this.root, this.config));
      } catch {
        // Создастся при первой синхронизации.
      }
    }
    const known = readLastKnown(this.root);
    const control = readControlState(this.root, this.config);
    try {
      await this.applyIncomingSnapshot(control);
    } catch (error) {
      this.startupWarning = `Не удалось применить снимок базы: ${error.message}`;
    }
    const database = this.getDatabase();
    if (database) {
      try {
        database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch {
        // WAL может отсутствовать или быть занят — это не блокирует старт.
      }
    }
    if (existsSync(this.dbPath)) {
      try {
        const hash = sha256File(this.dbPath);
        if (control.db_sha256 && control.db_sha256 === hash && control.writer) {
          writeLocalState(this.root, {
            revision: Number(control.revision || 0),
            dbSha256: hash,
            syncedActivityAt: control.updated_at || new Date().toISOString(),
            syncedAt: new Date().toISOString(),
            device: control.writer,
          });
        } else if (known?.dbSha256 && hash !== known.dbSha256) {
          this.startupWarning = 'База изменилась вне трекера (после копирования/синхронизации). Проверьте последнюю синхронизацию.';
        }
      } catch {
        // Проверка не критична для запуска.
      }
    }
    if (this.config.enabled) this.startTimers();
  }

  startTimers() {
    this.stopTimers();
    const heartbeat = setInterval(() => {
      this.heartbeat().catch((error) => console.warn('[sync] heartbeat:', error.message));
    }, Math.max(10, Number(this.config.options.heartbeatSeconds) || 30) * 1000);
    heartbeat.unref?.();
    const watcher = setInterval(() => {
      this.watchRequests().catch((error) => console.warn('[sync] watcher:', error.message));
    }, 5000);
    watcher.unref?.();
    const outboxSeconds = Math.max(0, Number(this.config.options.outboxSeconds) || 0);
    const outboxTimer = outboxSeconds > 0
      ? setInterval(() => {
        this.autoOutbox().catch((error) => console.warn('[sync] outbox:', error.message));
      }, Math.max(60, outboxSeconds) * 1000)
      : null;
    outboxTimer?.unref?.();
    this.timers = [heartbeat, watcher, ...(outboxTimer ? [outboxTimer] : [])];
    this.heartbeat().catch(() => {});
    // Publish immediately so a freshly started second PC has an outbox
    // without waiting for the full outboxSeconds interval.
    this.autoOutbox().catch((error) => console.warn('[sync] outbox:', error.message));
  }

  stopTimers() {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
  }

  setConfig(patch) {
    this.config = saveConfig(this.root, patch);
    if (this.config.enabled) this.startTimers();
    else this.stopTimers();
    return this.config;
  }

  log(message) {
    const line = `${new Date().toISOString()} ${message}`;
    console.log(`[sync] ${message}`);
    if (this.job) {
      this.job.log.push(line);
      if (this.job.log.length > 200) this.job.log.shift();
    }
  }

  step(key, label, status = 'pending', detail = '') {
    if (!this.job) return;
    let step = this.job.steps.find((item) => item.key === key);
    if (!step) {
      step = { key, label, status, detail };
      this.job.steps.push(step);
    }
    step.status = status;
    step.detail = detail;
  }

  setProgress(value) {
    if (this.job) this.job.progress = Math.max(0, Math.min(100, Math.round(value)));
  }

  publicJob() {
    if (!this.job) return null;
    return JSON.parse(JSON.stringify(this.job));
  }

  async status() {
    const config = this.config;
    const paths = syncthingPaths(this.root);
    const info = await systemInfo({
      root: this.root,
      apiUrl: config.apiUrl,
      apiKey: config.apiKey,
    });
    const syncthing = { ...info, apiKey: undefined };
    const folders = [];
    if (info.running && info.apiKey) {
      const api = client({ apiUrl: config.apiUrl, apiKey: info.apiKey });
      for (const def of folderDefs(this.root, config)) {
        let status = null;
        let completion = null;
        try {
          status = await api.folderStatus(def.id);
        } catch (error) {
          status = { error: error.message };
        }
        try {
          completion = await api.completion(def.id);
        } catch {
          completion = null;
        }
        folders.push({ ...def, status, completion });
      }
    } else {
      for (const def of folderDefs(this.root, config)) folders.push({ ...def, status: null, completion: null });
    }
    const devices = readDeviceStatuses(this.root, config);
    const self = devices.find((item) => item.device === config.deviceName) || null;
    const remote = devices.filter((item) => item.device !== config.deviceName);
    return {
      configured: config.enabled,
      config: publicConfig(config),
      installed: info.installed,
      binary: paths.binary,
      syncthing,
      folders,
      control: {
        self,
        remote,
        remoteFresh: isFreshStatus(remote[0]),
        state: readControlState(this.root, config),
        lastApplied: readLocalState(this.root),
        lastKnown: readLastKnown(this.root),
      },
      outbox: outboxStatuses(this.root, config),
      remoteOutbox: this.readRemoteOutbox(),
      job: this.publicJob(),
      maintenance: this.maintenance,
      conflicts: findConflicts(this.root, config),
      startupWarning: this.startupWarning,
      currentSummary: this.summary,
    };
  }

  outboxStatuses() {
    return outboxStatuses(this.root, this.config);
  }

  remoteDeviceNames() {    const names = new Set();
    for (const device of this.config.remoteDevices || []) {
      if (device?.name) names.add(sanitizeName(device.name));
    }
    for (const status of readDeviceStatuses(this.root, this.config)) {
      if (status.device && status.device !== this.config.deviceName) names.add(sanitizeName(status.device));
    }
    names.delete(sanitizeName(this.config.deviceName));
    return [...names];
  }

  readRemoteOutbox() {
    let best = null;
    for (const device of this.remoteDeviceNames()) {
      const item = readOutbox(this.root, this.config, device);
      if (!item?.valid) continue;
      if (!best || Number(item.revision || 0) > Number(best.revision || 0)
        || (Number(item.revision || 0) === Number(best.revision || 0)
          && String(item.written_at || '') > String(best.written_at || ''))) {
        best = item;
      }
    }
    return best;
  }

  remoteIsFresh(status) {
    return isFreshStatus(status);
  }

  async remoteStatus() {
    const devices = readDeviceStatuses(this.root, this.config);
    return devices.find((item) => item.device !== this.config.deviceName) || null;
  }

  async prepareSetup() {
    const started = await ensureStarted({
      root: this.root,
      apiUrl: this.config.apiUrl,
      apiKey: this.config.apiKey,
    });
    this.config.apiKey = started.apiKey || this.config.apiKey;
    const api = client({ apiUrl: this.config.apiUrl, apiKey: this.config.apiKey });
    const info = await api.status();
    this.info = info;
    this.api = api;
    for (const remote of this.config.remoteDevices) {
      await ensureDevice(api, remote.id, remote.name || '');
    }
    for (const def of folderDefs(this.root, this.config)) {
      const remoteIds = this.config.remoteDevices.map((item) => item.id);
      if (def.tracker) ensureStignore(def.path);
      mkdirSync(def.path, { recursive: true });
      await ensureFolder(api, {
        id: def.id,
        label: def.label,
        path: def.path,
        remoteDevices: remoteIds,
      });
    }
    return { api, info };
  }

  async startSyncthing() {
    const started = await ensureStarted({
      root: this.root,
      apiUrl: this.config.apiUrl,
      apiKey: this.config.apiKey,
    });
    if (started.apiKey) {
      this.config = saveConfig(this.root, { apiKey: started.apiKey });
    }
    return started;
  }

  async stopSyncthing() {
    return stopSyncthing({ root: this.root, apiUrl: this.config.apiUrl, apiKey: this.config.apiKey });
  }

  async installSyncthing() {
    return installLatest({ root: this.root, onLog: (message) => this.log(message) });
  }

  suggestFolders() {
    return suggestExternalFolders(this.root, this.config, this.getDatabase());
  }

  async removeDevice(id) {
    if (!id) throw new Error('Нужен Device ID');
    if (!(this.config.remoteDevices || []).some((device) => device.id === id)) {
      throw new Error('Устройство не найдено в настройках');
    }
    try {
      const started = await ensureStarted({
        root: this.root,
        apiUrl: this.config.apiUrl,
        apiKey: this.config.apiKey,
      });
      const api = client({ apiUrl: this.config.apiUrl, apiKey: started.apiKey || this.config.apiKey });
      await api.deleteDevice(id);
    } catch (error) {
      if (!/404|not found/i.test(error.message)) this.log(`Устройство ${id}: ${error.message}`);
    }
    this.config = saveConfig(this.root, {
      remoteDevices: this.config.remoteDevices.filter((device) => device.id !== id),
    });
    return { ok: true };
  }

  async removeFolder(id) {
    if (!id) throw new Error('Нужен ID папки');
    if (id === this.config.folderId) throw new Error('Нельзя убрать основную папку трекера');
    try {
      const started = await ensureStarted({
        root: this.root,
        apiUrl: this.config.apiUrl,
        apiKey: this.config.apiKey,
      });
      const api = client({ apiUrl: this.config.apiUrl, apiKey: started.apiKey || this.config.apiKey });
      await api.deleteFolder(id);
    } catch (error) {
      if (!/404|not found/i.test(error.message)) this.log(`Папка ${id}: ${error.message}`);
    }
    this.config = saveConfig(this.root, {
      externalFolders: this.config.externalFolders.filter((folder) => folder.id !== id),
    });
    return { ok: true };
  }

  async heartbeat() {
    if (!this.config.enabled || this.maintenance || this.job?.status === 'running') return;
    const database = this.getDatabase();
    if (!database) return;
    const summary = dbSummary(database);
    const state = readLocalState(this.root);
    const dirty = Boolean(summary.activityMax && summary.activityMax > (state.syncedActivityAt || ''));
    writeDeviceStatus(this.root, this.config, {
      syncthing_id: this.info?.myID || '',
      db_open: true,
      db_sha256: state.dbSha256 || '',
      db_bytes: existsSync(this.dbPath) ? statSync(this.dbPath).size : 0,
      revision: Number(state.revision || 0),
      dirty,
      last_activity_at: summary.activityMax,
      counts: summary.counts,
      status: 'idle',
    });
  }

  async watchRequests() {
    if (!this.config.enabled || this.maintenance || this.job?.status === 'running') return;
    const request = pendingRequests(this.root, this.config)[0];
    if (!request) return;
    markRequest(this.root, this.config, request, 'accepted');
    await this.startJob({ direction: 'serve', request });
  }

  decideAuto(summary, state, remote, control) {
    const conflict = () => {
      const remoteCounts = remote?.counts || {};
      return {
        error: `Базы разошлись: здесь ${summary.counts.ideas ?? '?'} идей и ${summary.counts.attachments ?? '?'} вложений, на ${remote?.device || 'втором ПК'} — ${remoteCounts.ideas ?? '?'} и ${remoteCounts.attachments ?? '?'}. Автоматическая синхронизация остановлена, чтобы не потерять данные. Сначала слейте изменения.`,
      };
    };
    const selfDirty = Boolean(summary.activityMax && summary.activityMax > (state.syncedActivityAt || ''));
    const remoteOutbox = this.readRemoteOutbox();
    // The peer's device status can stay dirty after its outbox was already
    // applied here. Same logical state and revision means nothing to do.
    if (!selfDirty && remoteOutbox?.valid
      && sameSnapshotData({ counts: summary.counts, activity_max: summary.activityMax }, remoteOutbox)
      && Number(remoteOutbox.revision || 0) <= Number(state.revision || 0)) {
      return { direction: 'check' };
    }
    if (!remote) return { direction: summary.counts.ideas ? 'push' : 'check' };
    if (!isFreshStatus(remote)) {
      return { direction: selfDirty ? 'push' : 'check', offline: true };
    }
    if (!summary.counts.projects) return { direction: 'pull' };
    if (!remote.counts?.projects) return { direction: 'push' };

    const baseTime = [control.updated_at, state.syncedAt]
      .filter(Boolean)
      .sort()
      .pop() || '';
    const selfActivity = summary.activityMax || '';
    const remoteActivity = remote.last_activity_at || '';
    const selfChanged = Boolean(baseTime && selfActivity > baseTime);
    const remoteChanged = Boolean(baseTime && remoteActivity > baseTime);
    if (selfChanged && remoteChanged) return conflict();
    if (selfChanged) return { direction: 'push' };
    if (remoteChanged) return { direction: 'pull' };

    if (baseTime) {
      const selfBehind = control.writer !== this.config.deviceName
        && Number(state.revision || 0) < Number(control.revision || 0);
      const remoteBehind = control.writer !== remote.device
        && Number(remote.revision || 0) < Number(control.revision || 0);
      if (selfBehind && !remoteBehind) return { direction: 'pull' };
      if (remoteBehind && !selfBehind) return { direction: 'push' };
    }

    const remoteDirty = Boolean(remote.dirty);
    if (selfDirty && remoteDirty) return conflict();
    if (selfDirty) return { direction: 'push' };
    if (remoteDirty) return { direction: 'pull' };
    return { direction: 'check' };
  }

  async startJob(options = {}) {
    if (this.maintenance) {
      const error = new Error('Идёт синхронизация или база закрыта. Дождитесь завершения.');
      error.status = 409;
      throw error;
    }
    if (this.job?.status === 'running') {
      const error = new Error('Синхронизация уже выполняется');
      error.status = 409;
      throw error;
    }
    const direction = ['auto', 'push', 'pull', 'check', 'serve'].includes(options.direction)
      ? options.direction
      : 'auto';
    if (direction === 'auto' && !options.force) {
      const database = this.getDatabase();
      if (database) {
        const summary = dbSummary(database);
        const state = readLocalState(this.root);
        const remote = await this.remoteStatus();
        const control = readControlState(this.root, this.config);
        const decision = this.decideAuto(summary, state, remote, control);
        if (decision.error) {
          const error = new Error(decision.error);
          error.status = 409;
          throw error;
        }
      }
    }
    this.job = {
      id: `sync-${Date.now()}`,
      status: 'running',
      direction,
      startedAt: new Date().toISOString(),
      progress: 0,
      steps: [],
      log: [],
      error: '',
      dbSha256: '',
      revision: 0,
      requestId: options.request?.id || '',
      stopRequested: false,
      restartRecommended: false,
    };
    const runner = direction === 'serve' && options.request
      ? this.serveFromRequest(options.request)
      : this.runJob({ ...options, direction });
    runner.catch((error) => {
      this.log(`Ошибка: ${error.message}`);
      if (this.job) {
        this.job.status = 'error';
        this.job.error = error.message;
        this.job.finishedAt = new Date().toISOString();
      }
      this.restoreAfterFailure(error).catch(() => {});
    });
    return this.publicJob();
  }

  async restoreFolderTypes() {
    if (!this.api) return;
    for (const def of folderDefs(this.root, this.config)) {
      try {
        await this.api.updateFolder(def.id, { type: 'sendreceive' });
      } catch {
        // Syncthing мог не успеть применить тип; следующий job повторит.
      }
    }
  }

  async restoreAfterFailure(error) {
    if (!this.maintenance) return;
    this.log(`Восстановление после ошибки: ${error.message}`);
    await this.restoreFolderTypes();
    const backup = this.job?.backupPath;
    try {
      if (this.getDatabase()) {
        this.maintenance = false;
        this.onMaintenance(false, null);
        return;
      }
      if (backup && existsSync(backup)) {
        copyFileSync(backup, this.dbPath);
        rmSync(`${this.dbPath}-wal`, { force: true });
        rmSync(`${this.dbPath}-shm`, { force: true });
        this.log('База восстановлена из pre-sync backup.');
      }
      if (!this.getDatabase()) {
        const db = this.openApp();
        this.setDatabase(db);
      }
      this.maintenance = false;
      this.onMaintenance(false, null);
      const summary = dbSummary(this.getDatabase());
      writeDeviceStatus(this.root, this.config, {
        db_open: true,
        db_sha256: readLocalState(this.root).dbSha256 || '',
        db_bytes: existsSync(this.dbPath) ? statSync(this.dbPath).size : 0,
        revision: readLocalState(this.root).revision || 0,
        dirty: true,
        last_activity_at: summary.activityMax,
        counts: summary.counts,
        status: 'error',
      });
    } catch (restoreError) {
      this.log(`Не удалось восстановить базу: ${restoreError.message}`);
    }
  }

  async runJob(options) {
    const config = this.config;
    if (!config.enabled) throw new Error('Синхронизация не включена');
    if (!existsSync(this.dbPath)) throw new Error('База данных не найдена');

    this.step('setup', 'Проверка Syncthing и папок', 'running');
    const { api, info } = await this.prepareSetup();
    this.step('setup', 'Проверка Syncthing и папок', 'done', info?.myID || '');
    this.setProgress(5);

    const database = this.getDatabase();
    if (!database) throw new Error('База уже закрыта');
    const summary = dbSummary(database);
    this.summary = summary;
    const state = readLocalState(this.root);
    const control = readControlState(this.root, config);
    const remote = await this.remoteStatus();
    const remoteFresh = isFreshStatus(remote);
    const remoteOutbox = this.readRemoteOutbox();
    try {
      database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      // Хэш главного файла может быть чуть старее WAL; это проверяется ниже по SHA снимка.
    }
    const localHash = sha256File(this.dbPath);
    const selfDirty = Boolean(summary.activityMax && summary.activityMax > (state.syncedActivityAt || ''));
    const localRevision = Number(state.revision || 0);
    const remoteRevision = Number(remoteOutbox?.revision || 0);
    const remoteNewer = remoteRevision > localRevision;
    const remoteSameState = Boolean(remoteOutbox?.valid
      && sameSnapshotData({ counts: summary.counts, activity_max: summary.activityMax }, remoteOutbox));
    // VACUUM can produce a different file hash for the same database content.
    // Only compare hashes when the logical snapshot is different and the remote
    // revision is at least as new as ours.
    const outboxDiff = Boolean(remoteOutbox?.valid
      && remoteRevision >= localRevision
      && !remoteSameState
      && remoteOutbox.db_sha256 !== localHash);
    const outboxCanPull = Boolean(outboxDiff && !selfDirty && remoteNewer);
    // Same revision with different content is a divergence, not a pull.
    const outboxConflict = Boolean(outboxDiff && (selfDirty || !remoteNewer));
    let offlinePull = false;
    let offlinePush = false;
    let direction = options.direction;
    const automatic = options.direction === 'auto';
    if (!automatic && direction === 'pull' && selfDirty && !options.force) {
      throw new Error('Локальная база содержит изменения. Pull перезапишет их. Используйте force или сделайте push.');
    }
    if (!automatic && direction === 'push' && remote?.dirty && remoteFresh && !options.force) {
      throw new Error('На втором устройстве есть изменения. Push перезапишет их. Используйте force или сделайте pull.');
    }
    if (direction === 'push' && remote?.db_open && remoteFresh && !options.force) {
      this.log('Второй трекер держит базу; изменения уйдут в outbox и применятся при следующей синхронизации на нём.');
    }
    if (direction === 'auto') {
      if (outboxCanPull) {
        direction = 'pull';
        offlinePull = true;
        this.log(`Найден outbox ${remoteOutbox.device} revision ${remoteOutbox.revision}; живой запрос не нужен.`);
      } else if (outboxConflict) {
        throw new Error('Локальная база и outbox второго ПК разошлись. Нужен merge, автоматический pull остановлен.');
      } else {
        const decision = this.decideAuto(summary, state, remote, control);
        if (decision.error) throw new Error(decision.error);
        direction = decision.direction;
        if (direction === 'push' && !remoteFresh) offlinePush = true;
      }
    }
    if (direction === 'pull' && outboxCanPull) offlinePull = true;
    if (direction === 'pull' && !outboxCanPull && !remoteFresh) {
      throw new Error('Второй трекер offline, а готового outbox-snapshot нет. Включите его или дождитесь синхронизации outbox.');
    }
    if (direction === 'push' && !remoteFresh) offlinePush = true;
    const reopenDb = options.reopenDb !== undefined ? Boolean(options.reopenDb) : Boolean(config.options.reopenDb);
    const stopTracker = options.stopTracker !== undefined ? Boolean(options.stopTracker) : Boolean(config.options.stopTracker);
    this.job.direction = direction;
    this.job.offline = offlinePull || offlinePush;
    this.job.outbox = offlinePull && remoteOutbox
      ? { device: remoteOutbox.device, revision: remoteOutbox.revision, db_sha256: remoteOutbox.db_sha256 }
      : null;
    this.log(`Направление: ${direction}${offlinePull ? ' (outbox)' : ''}${offlinePush ? ' (outbox push)' : ''}`);

    this.step('backup', 'Резервная копия базы', 'running');
    this.job.backupPath = backupDatabase(database, this.root, config, 'pre-sync');
    this.step('backup', 'Резервная копия базы', 'done', this.job.backupPath ? basename(this.job.backupPath) : 'выключена');
    this.setProgress(12);

    this.step('close', 'Закрытие SQLite', 'running');
    this.maintenance = true;
    this.onMaintenance(true, {
      jobId: this.job.id,
      direction,
      error: 'Идёт синхронизация. База временно закрыта.',
    });
    await this.waitForDrain(5000);
    try {
      database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      // Не критично.
    }
    database.close();
    this.setDatabase(null);
    rmSync(`${this.dbPath}-wal`, { force: true });
    rmSync(`${this.dbPath}-shm`, { force: true });
    const liveHash = sha256File(this.dbPath);
    let dbSha256 = liveHash;
    let dbBytes = statSync(this.dbPath).size;
    let pushedSnapshot = null;
    if (direction === 'push') {
      const snapshot = this.writeSnapshot();
      pushedSnapshot = snapshot;
      dbSha256 = snapshot.sha256;
      dbBytes = snapshot.bytes;
    }
    this.job.dbSha256 = dbSha256;
    this.step('close', 'Закрытие SQLite', 'done', dbSha256.slice(0, 12));
    this.setProgress(20);

    const revision = Math.max(Number(control.revision || 0), Number(state.revision || 0)) + 1;
    this.job.revision = revision;
    writeDeviceStatus(this.root, config, {
      syncthing_id: info?.myID || '',
      db_open: false,
      db_sha256: dbSha256,
      db_bytes: dbBytes,
      revision,
      dirty: false,
      last_activity_at: summary.activityMax,
      counts: summary.counts,
      status: direction === 'pull' ? 'pulling' : 'pushing',
    });

    if (direction === 'push') {
      writeControlState(this.root, config, {
        revision,
        writer: config.deviceName,
        db_sha256: dbSha256,
        db_bytes: dbBytes,
        snapshot: SNAPSHOT_REL,
        snapshot_sha256: dbSha256,
        snapshot_bytes: dbBytes,
        counts: summary.counts,
        status: 'ready',
        request_id: options.request?.id || '',
        updated_at: new Date().toISOString(),
      });
      if (pushedSnapshot) {
        const outbox = writeOutboxFromSnapshot(this.root, config, pushedSnapshot.path, {
          revision,
          counts: summary.counts,
          activityMax: summary.activityMax,
          syncedActivityAt: state.syncedActivityAt || '',
          db_sha256: dbSha256,
        });
        this.job.outbox = {
          device: outbox.device,
          revision: outbox.revision,
          db_sha256: outbox.db_sha256,
          written_at: outbox.written_at,
        };
        this.log(`Outbox ${outbox.device} готов: revision ${outbox.revision}, ${outbox.db_sha256.slice(0, 12)}`);
      }
    }

    if (direction === 'pull') {
      this.step('request', 'Запрос к удалённому трекеру', 'running');
      if (offlinePull && remoteOutbox) {
        this.step('request', 'Запрос к удалённому трекеру', 'done',
          `outbox ${remoteOutbox.device} revision ${remoteOutbox.revision}`);
      } else if (remoteFresh && remote?.db_open) {
        const request = createRequest(this.root, config, { to: remote.device, action: 'pull' });
        this.job.requestId = request.id;
        this.log(`Отправлен запрос ${request.id} на ${remote.device}`);
        try {
          await api.scan(config.folderId);
        } catch (error) {
          this.log(`Не удалось отправить запрос через Syncthing: ${error.message}`);
        }
        await this.waitFor(
          'Ответ удалённого трекера',
          async () => {
            const remoteState = readControlState(this.root, config);
            const remoteDevice = await this.remoteStatus();
            return remoteState.request_id === request.id && remoteState.status === 'ready'
              ? true
              : remoteDevice && remoteDevice.db_open === false && remoteDevice.db_sha256
                ? true
                : false;
          },
          60000,
          1000,
        );
        this.step('request', 'Запрос к удалённому трекеру', 'done', request.id);
      } else {
        this.step('request', 'Запрос к удалённому трекеру', 'done',
          'второй трекер offline/closed — используем готовый snapshot');
      }
      this.setProgress(28);
    }

    this.step('scan', 'Запуск Syncthing scan', 'running');
    const defs = folderDefs(this.root, config);
    const syncDefs = defs.filter((def) => def.tracker);
    for (const def of syncDefs) {
      try {
        await api.updateFolder(def.id, { type: direction === 'push' ? 'sendonly' : 'receiveonly' });
      } catch (error) {
        this.log(`Не удалось переключить ${def.id}: ${error.message}`);
      }
      await api.scan(def.id);
    }
    this.step('scan', 'Запуск Syncthing scan', 'done');
    this.setProgress(34);

    this.step('wait', 'Ожидание передачи', 'running');
    const waitMs = Math.max(30, Number(config.options.waitSeconds) || 900) * 1000;
    if (direction === 'push') {
      if (offlinePush || !remoteFresh || remote?.db_open) {
        this.step('wait', 'Ожидание передачи', 'done',
          'outbox готов; второй ПК применит при следующей синхронизации');
      } else {
        const remoteId = config.remoteDevices[0]?.id || '';
        if (!remoteId) {
          this.log('Не задан ID второго устройства — невозможно подтвердить доставку. Добавьте устройство в настройках.');
        }
        await this.waitFor('Доставка на второе устройство', async () => {
          if (remoteId) {
            const completions = await Promise.all(syncDefs.map(async (def) => {
              try {
                const value = await api.completion(def.id, remoteId);
                return Number(value?.completion || 0) >= 99.99 && value?.remoteState !== 'notSharing';
              } catch {
                return false;
              }
            }));
            return completions.every(Boolean);
          }
          const statuses = await Promise.all(syncDefs.map(async (def) => {
            try {
              const value = await api.folderStatus(def.id);
              return value?.needBytes === 0 && value?.needFiles === 0;
            } catch {
              return false;
            }
          }));
          return statuses.every(Boolean);
        }, waitMs, 1500);
        this.step('wait', 'Ожидание передачи', 'done', remoteId ? 'второе устройство получило данные' : 'локальный scan завершён');
      }
    } else if (direction === 'pull') {
      await this.waitFor('Получение данных', async () => {
        const statuses = await Promise.all(syncDefs.map(async (def) => {
          try {
            const value = await api.folderStatus(def.id);
            return value?.needBytes === 0 && value?.needFiles === 0 && value?.state !== 'syncing';
          } catch {
            return false;
          }
        }));
        return statuses.every(Boolean);
      }, waitMs, 1500);
      this.step('wait', 'Получение данных', 'done');
    } else {
      this.step('wait', 'Ожидание передачи', 'done', 'нечего передавать');
    }
    this.setProgress(68);

    for (const def of syncDefs) {
      try {
        await api.updateFolder(def.id, { type: 'sendreceive' });
      } catch {
        // Оставляем как есть.
      }
    }

    this.step('verify', 'Проверка контрольной суммы', 'running');
    let appliedState = null;
    if (direction === 'pull') {
      let currentOutbox = remoteOutbox;
      // The publisher may have written a newer outbox while we were scanning.
      // Re-read the newest valid manifest immediately before apply.
      if (offlinePull) {
        const latest = this.readRemoteOutbox();
        if (latest?.valid) currentOutbox = latest;
        if (currentOutbox) {
          this.job.outbox = {
            device: currentOutbox.device,
            revision: currentOutbox.revision,
            db_sha256: currentOutbox.db_sha256,
            written_at: currentOutbox.written_at,
          };
        }
      }
      const remoteState = readControlState(this.root, config);
      const stateIsRemote = Boolean(remoteState.writer && remoteState.writer !== config.deviceName);
      const expected = offlinePull && currentOutbox
        ? currentOutbox.db_sha256
        : stateIsRemote
          ? remoteState.db_sha256
          : '';
      if (!expected) {
        throw new Error('Нет готового снимка базы: ни в outbox, ни в control state. Включите второй трекер или дождитесь outbox.');
      }
      const incoming = offlinePull && currentOutbox ? currentOutbox.snapshotPath : this.snapshotPath();
      let hash = '';
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        if (existsSync(incoming)) {
          hash = sha256File(incoming);
          if (hash === expected) break;
        }
        await sleep(500);
      }
      if (!existsSync(incoming) || hash !== expected) {
        throw new Error('Снимок базы не получен или SHA-256 не совпал. Изменения не применены.');
      }
      // Copy to a private file first: the shared outbox can be replaced by
      // the publisher while we read it. Apply only after the stable copy passes.
      const stableIncoming = `${this.dbPath}.incoming-${this.job.id}`;
      rmSync(stableIncoming, { force: true });
      copyFileSync(incoming, stableIncoming);
      const stableHash = sha256File(stableIncoming);
      if (stableHash !== expected) {
        rmSync(stableIncoming, { force: true });
        throw new Error('Outbox обновился во время копирования. Повторите синхронизацию.');
      }
      copyFileSync(stableIncoming, this.dbPath);
      rmSync(stableIncoming, { force: true });
      rmSync(`${this.dbPath}-wal`, { force: true });
      rmSync(`${this.dbPath}-shm`, { force: true });
      const appliedHash = sha256File(this.dbPath);
      if (appliedHash !== expected) {
        throw new Error('SHA-256 базы после применения снимка не совпал. Изменения не применены.');
      }
      appliedState = {
        revision: offlinePull && currentOutbox
          ? Number(currentOutbox.revision || revision)
          : Number(remoteState.revision || revision),
        dbSha256: appliedHash,
        syncedActivityAt: offlinePull && currentOutbox
          ? (currentOutbox.activity_max || currentOutbox.written_at || new Date().toISOString())
          : (remoteState.updated_at || new Date().toISOString()),
        syncedAt: new Date().toISOString(),
        device: offlinePull && currentOutbox
          ? (currentOutbox.device || '')
          : (remoteState.writer || ''),
      };
      writeLocalState(this.root, appliedState);
      writeApplied(this.root, config, {
        requestId: this.job.requestId,
        revision: appliedState.revision,
        dbSha256: appliedHash,
      });
      this.log(`Применён снимок базы ${appliedHash.slice(0, 12)}${offlinePull ? ' из outbox' : ''}`);
    } else if (direction === 'push') {
      appliedState = {
        revision,
        dbSha256,
        syncedActivityAt: summary.activityMax || new Date().toISOString(),
        syncedAt: new Date().toISOString(),
        device: config.deviceName,
      };
      writeLocalState(this.root, appliedState);
    } else {
      appliedState = {
        revision: Number(control.revision || 0),
        dbSha256,
        syncedActivityAt: state.syncedActivityAt || '',
        syncedAt: state.syncedAt || '',
        device: state.device || '',
      };
    }
    this.step('verify', 'Проверка контрольной суммы', 'done', appliedState.dbSha256.slice(0, 12));
    this.setProgress(82);

    this.step('open', 'Открытие базы', 'running');
    if (reopenDb && !stopTracker) {
      const db = this.openApp();
      this.setDatabase(db);
      this.maintenance = false;
      this.onMaintenance(false, null);
      this.job.restartRecommended = direction === 'pull';
      writeDeviceStatus(this.root, config, {
        syncthing_id: info?.myID || '',
        db_open: true,
        db_sha256: appliedState.dbSha256,
        db_bytes: statSync(this.dbPath).size,
        revision: appliedState.revision,
        dirty: direction === 'check'
          ? Boolean(summary.activityMax && summary.activityMax > (state.syncedActivityAt || ''))
          : false,
        last_activity_at: summary.activityMax,
        counts: summary.counts,
        status: 'idle',
      });
      this.step('open', 'Открытие базы', 'done', 'база открыта');
    } else {
      this.step('open', 'Открытие базы', 'done', 'остаётся закрытой');
    }
    this.setProgress(100);
    this.job.status = 'completed';
    this.job.finishedAt = new Date().toISOString();
    this.log('Синхронизация завершена.');

    if (stopTracker) {
      this.job.stopRequested = true;
      this.log('Трекер будет остановлен по завершении.');
      setTimeout(() => this.stopServer(), 1500);
    }
  }

  async waitFor(label, predicate, timeoutMs, intervalMs = 1000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await predicate()) return true;
      this.setProgress(Math.min(66, 34 + ((Date.now() - started) / timeoutMs) * 30));
      await sleep(intervalMs);
    }
    throw new Error(`${label}: таймаут ${Math.round(timeoutMs / 1000)} с`);
  }

  async serveFromRequest(request) {
    const config = this.config;
    if (!config.enabled) throw new Error('Синхронизация не включена');
    this.step('setup', 'Проверка Syncthing', 'running');
    const { api, info } = await this.prepareSetup();
    this.step('setup', 'Проверка Syncthing', 'done', info?.myID || '');
    this.setProgress(5);
    const database = this.getDatabase();
    if (!database) throw new Error('База уже закрыта');
    const summary = dbSummary(database);
    this.summary = summary;
    this.job.backupPath = backupDatabase(database, this.root, config, 'pre-serve');
    this.step('backup', 'Резервная копия базы', 'done', this.job.backupPath ? basename(this.job.backupPath) : 'выключена');
    this.step('close', 'Закрытие SQLite', 'running');
    this.maintenance = true;
    this.onMaintenance(true, { jobId: this.job.id, direction: 'serve', error: 'Удалённый ПК забирает базу.' });
    await this.waitForDrain(5000);
    try {
      database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {}
    database.close();
    this.setDatabase(null);
    rmSync(`${this.dbPath}-wal`, { force: true });
    rmSync(`${this.dbPath}-shm`, { force: true });
    const snapshot = this.writeSnapshot();
    const dbSha256 = snapshot.sha256;
    const dbBytes = snapshot.bytes;
    const state = readLocalState(this.root);
    const control = readControlState(this.root, config);
    const revision = Math.max(Number(control.revision || 0), Number(state.revision || 0)) + 1;
    this.job.revision = revision;
    writeDeviceStatus(this.root, config, {
      syncthing_id: info?.myID || '',
      db_open: false,
      db_sha256: dbSha256,
      db_bytes: dbBytes,
      revision,
      dirty: false,
      last_activity_at: summary.activityMax,
      counts: summary.counts,
      status: 'serving',
    });
    writeControlState(this.root, config, {
      revision,
      writer: config.deviceName,
      db_sha256: dbSha256,
      db_bytes: dbBytes,
      snapshot: SNAPSHOT_REL,
      snapshot_sha256: dbSha256,
      snapshot_bytes: dbBytes,
      counts: summary.counts,
      status: 'ready',
      request_id: request.id,
      updated_at: new Date().toISOString(),
    });
    this.step('close', 'Закрытие SQLite', 'done', dbSha256.slice(0, 12));
    for (const def of folderDefs(this.root, config).filter((item) => item.tracker)) {
      try {
        await api.updateFolder(def.id, { type: 'sendonly' });
      } catch {}
      await api.scan(def.id);
    }
    this.step('wait', 'Ожидание получателя', 'running');
    let applied = null;
    try {
      await this.waitFor('Получатель применил базу', async () => {
        applied = appliedFor(this.root, config, request.id);
        if (applied) return true;
        const requester = readDeviceStatuses(this.root, config)
          .find((item) => item.device === request.from);
        if (requester
          && requester.db_sha256 === dbSha256
          && Number(requester.revision || 0) >= revision) {
          applied = { revision, db_sha256: dbSha256, device: requester.device };
          return true;
        }
        return false;
      }, Math.max(60, Number(config.options.serveTimeoutSeconds) || 900) * 1000, 1500);
      this.step('wait', 'Ожидание получателя', 'done');
    } catch (error) {
      this.step('wait', 'Ожидание получателя', 'warning', 'получатель не подтвердил применение');
      this.log(error.message);
    }
    if (applied) markRequest(this.root, config, request, 'completed');
    writeLocalState(this.root, {
      revision: Number(applied?.revision || revision),
      dbSha256,
      syncedActivityAt: summary.activityMax || new Date().toISOString(),
      syncedAt: new Date().toISOString(),
      device: config.deviceName,
    });
    for (const def of folderDefs(this.root, config).filter((item) => item.tracker)) {
      try {
        await api.updateFolder(def.id, { type: 'sendreceive' });
      } catch {}
    }
    if (config.options.reopenDb) {
      const db = this.openApp();
      this.setDatabase(db);
      this.maintenance = false;
      this.onMaintenance(false, null);
      writeDeviceStatus(this.root, config, {
        syncthing_id: info?.myID || '',
        db_open: true,
        db_sha256: dbSha256,
        db_bytes: statSync(this.dbPath).size,
        revision,
        dirty: false,
        last_activity_at: summary.activityMax,
        counts: summary.counts,
        status: 'idle',
      });
    }
    this.job.status = 'completed';
    this.job.finishedAt = new Date().toISOString();
    this.setProgress(100);
    this.log('Удалённая синхронизация завершена.');
  }

  async reopen() {
    if (this.job?.status === 'running') throw new Error('Синхронизация ещё выполняется');
    if (this.getDatabase()) return { opened: false, reason: 'already open' };
    const db = this.openApp();
    this.setDatabase(db);
    this.maintenance = false;
    this.onMaintenance(false, null);
    const state = readLocalState(this.root);
    const summary = dbSummary(db);
    writeDeviceStatus(this.root, this.config, {
      db_open: true,
      db_sha256: state.dbSha256 || '',
      db_bytes: existsSync(this.dbPath) ? statSync(this.dbPath).size : 0,
      revision: Number(state.revision || 0),
      dirty: false,
      last_activity_at: summary.activityMax,
      counts: summary.counts,
      status: 'idle',
    });
    return { opened: true };
  }

  async shutdown() {
    if (this.job?.status === 'running') {
      this.log('Остановка во время синхронизации отложена до завершения.');
      return false;
    }
    const database = this.getDatabase();
    if (!database) return true;
    try {
      await this.waitForDrain(5000);
      const summary = dbSummary(database);
      const autoBackupPath = this.config.options.autoBackup
        ? backupDatabase(database, this.root, this.config, 'auto-stop')
        : null;
      let snapshot = null;
      let snapshotTarget = '';
      if (this.config.enabled) {
        snapshotTarget = join(this.root, `tmp_shutdown-outbox-${process.pid}.db`);
        rmSync(snapshotTarget, { force: true });
        try {
          if (autoBackupPath) {
            copyFileSync(autoBackupPath, snapshotTarget);
          } else {
            const escaped = snapshotTarget.replaceAll("'", "''");
            database.exec(`VACUUM INTO '${escaped}'`);
          }
          snapshot = { sha256: sha256File(snapshotTarget), bytes: statSync(snapshotTarget).size };
        } catch (error) {
          rmSync(snapshotTarget, { force: true });
          this.log(`Не удалось создать снимок при остановке: ${error.message}`);
        }
      }
      try {
        database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch {}
      database.close();
      this.setDatabase(null);
      const hash = existsSync(this.dbPath) ? sha256File(this.dbPath) : '';
      const dbBytes = existsSync(this.dbPath) ? statSync(this.dbPath).size : 0;
      const local = readLocalState(this.root);
      const dirty = Boolean(summary.activityMax && summary.activityMax > (local.syncedActivityAt || ''));
      const control = readControlState(this.root, this.config);
      const remote = this.readRemoteOutbox();
      const covered = this.remoteOutboxCovers(summary, local, remote);
      const revision = Math.max(Number(control.revision || 0), Number(local.revision || 0)) + (dirty ? 1 : 0);
      writeLastKnown(this.root, {
        dbSha256: hash,
        dbBytes,
        counts: summary.counts,
        activityMax: summary.activityMax,
        closedAt: new Date().toISOString(),
        revision: local.revision || 0,
      });
      if (snapshot && covered) {
        this.removeSelfOutbox();
        this.log(`Outbox при остановке не требуется: ${remote.device} revision ${remote.revision} актуален.`);
      } else if (snapshot) {
        try {
          const outbox = writeOutboxFromSnapshot(this.root, this.config, snapshotTarget, {
            revision,
            counts: summary.counts,
            activityMax: summary.activityMax,
            syncedActivityAt: local.syncedActivityAt || '',
            db_sha256: snapshot.sha256,
          });
          this.log(`Outbox при остановке: revision ${outbox.revision}, ${outbox.db_sha256.slice(0, 12)}`);
        } catch (error) {
          this.log(`Не удалось записать outbox при остановке: ${error.message}`);
        }
      }
      if (snapshotTarget) {
        rmSync(snapshotTarget, { force: true });
        rmSync(`${snapshotTarget}-wal`, { force: true });
        rmSync(`${snapshotTarget}-shm`, { force: true });
      }
      writeDeviceStatus(this.root, this.config, {
        db_open: false,
        db_sha256: hash,
        db_bytes: dbBytes,
        revision: local.revision || 0,
        dirty,
        last_activity_at: summary.activityMax,
        counts: summary.counts,
        status: 'stopped',
      });
      return true;
    } catch (error) {
      this.log(`Ошибка остановки: ${error.message}`);
      return false;
    }
  }
}

export { ensureStignore, controlDir, dbSummary, sha256File, writeOutboxFromSnapshot, outboxPaths, isFreshStatus };
