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

const host = lock.host === '0.0.0.0' ? '127.0.0.1' : (lock.host || '127.0.0.1');
const url = `http://${host}:${lock.port}/api/shutdown`;
let graceful = false;
try {
  const response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(3000) });
  if (response.status === 409) {
    console.error('Сервер занят синхронизацией; остановка отменена.');
    process.exit(1);
  }
  graceful = response.ok;
  if (graceful) {
    console.log(`Запрошена штатная остановка сервера PID ${lock.pid}.`);
  } else {
    console.log(`Сервер ответил ${response.status}; пробую SIGTERM.`);
  }
} catch {
  console.log('Штатная остановка недоступна; пробую SIGTERM.');
}

if (graceful) {
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!isProcessAlive(lock.pid) || !existsSync(lockPath)) {
      console.log('Сервер остановлен.');
      process.exit(0);
    }
  }
  console.log('Сервер не завершился за 8 с; завершаю принудительно.');
}

try {
  process.kill(Number(lock.pid), 'SIGTERM');
  console.log(`Отправлен SIGTERM серверу PID ${lock.pid} (${lock.host}:${lock.port}).`);
} catch (error) {
  console.error(`Не удалось остановить PID ${lock.pid}: ${error.message}`);
  process.exit(1);
}
