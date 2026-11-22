import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

const HEARTBEAT_MS = 30_000;
const STALE_MS = 120_000;

export function isProcessAlive(pid) {
  const value = Number(pid);
  if (!Number.isInteger(value) || value <= 0) return false;
  try {
    process.kill(value, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function readServerLock(dbPath) {
  const lockPath = join(dirname(dbPath), 'server.lock');
  if (!existsSync(lockPath)) return { lockPath, lock: null };
  try {
    return { lockPath, lock: JSON.parse(readFileSync(lockPath, 'utf8')) };
  } catch {
    return { lockPath, lock: null };
  }
}

export function acquireServerLock({ dbPath, host, port, staleMs = STALE_MS }) {
  const lockPath = join(dirname(dbPath), 'server.lock');
  mkdirSync(dirname(lockPath), { recursive: true });

  const existing = readServerLock(dbPath).lock;
  if (existing) {
    const updatedAt = Date.parse(existing.updated_at || existing.started_at || '');
    const age = Number.isFinite(updatedAt) ? Date.now() - updatedAt : Infinity;
    if (isProcessAlive(existing.pid) && age < staleMs) {
      const where = existing.host && existing.port ? `${existing.host}:${existing.port}` : 'неизвестный адрес';
      const error = new Error(
        `Project OS уже запущен: PID ${existing.pid}, ${where}.\n` +
        `База: ${existing.db || dbPath}\n` +
        'Закройте второй экземпляр сервера или запустите его с другим KB_DB.',
      );
      error.code = 'SERVER_ALREADY_RUNNING';
      throw error;
    }
  }

  const write = () => {
    const now = new Date().toISOString();
    const data = {
      pid: process.pid,
      host,
      port,
      db: dbPath,
      started_at: now,
      updated_at: now,
    };
    writeFileSync(lockPath, JSON.stringify(data, null, 2), 'utf8');
  };
  write();

  const heartbeat = setInterval(() => {
    try {
      const current = readServerLock(dbPath).lock;
      if (!current || Number(current.pid) !== process.pid) return;
      current.updated_at = new Date().toISOString();
      writeFileSync(lockPath, JSON.stringify(current, null, 2), 'utf8');
    } catch {
      // Блокировку не обновляем, если файл уже удалён.
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    clearInterval(heartbeat);
    try {
      const current = readServerLock(dbPath).lock;
      if (current && Number(current.pid) === process.pid) unlinkSync(lockPath);
    } catch {
      // Уже удалено или нет прав — не мешает остановке.
    }
  };

  return { lockPath, release };
}
