#!/usr/bin/env node
import { existsSync, unlinkSync } from 'node:fs';
import { DB_PATH } from '../lib/paths.mjs';
import { isProcessAlive, readServerLock } from '../lib/server-lock.mjs';

const { lockPath, lock } = readServerLock(DB_PATH);

if (!lock) {
  console.log(JSON.stringify({ running: false, db: DB_PATH, lock: lockPath }, null, 2));
  process.exit(0);
}

const alive = isProcessAlive(lock.pid);
const updatedAt = Date.parse(lock.updated_at || lock.started_at || '');
const ageSeconds = Number.isFinite(updatedAt) ? Math.round((Date.now() - updatedAt) / 1000) : null;

console.log(JSON.stringify({
  running: alive,
  db: DB_PATH,
  lock: lockPath,
  pid: lock.pid,
  url: lock.host && lock.port ? `http://${lock.host}:${lock.port}` : null,
  started_at: lock.started_at || null,
  updated_at: lock.updated_at || null,
  heartbeat_age_seconds: ageSeconds,
  stale: !alive,
}, null, 2));

if (!alive && existsSync(lockPath)) {
  unlinkSync(lockPath);
  console.log('Старая блокировка удалена.');
}
