#!/usr/bin/env node
import { existsSync, unlinkSync } from 'node:fs';
import { DB_PATH } from '../lib/paths.mjs';
import { isProcessAlive, readServerLock } from '../lib/server-lock.mjs';

const { lockPath, lock } = readServerLock(DB_PATH);

if (!lock) {
  console.log(`Сервер не запущен: ${lockPath} не найден.`);
  process.exit(0);
}

if (!isProcessAlive(lock.pid)) {
  if (existsSync(lockPath)) unlinkSync(lockPath);
  console.log(`Сервер уже не работает (PID ${lock.pid}); старая блокировка удалена.`);
  process.exit(0);
}

try {
  process.kill(Number(lock.pid), 'SIGTERM');
  console.log(`Отправлен SIGTERM серверу PID ${lock.pid} (${lock.host}:${lock.port}).`);
} catch (error) {
  console.error(`Не удалось остановить PID ${lock.pid}: ${error.message}`);
  process.exit(1);
}
