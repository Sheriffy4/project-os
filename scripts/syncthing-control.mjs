#!/usr/bin/env node
import { APP_ROOT as ROOT } from '../lib/paths.mjs';
import { loadConfig } from '../lib/sync.mjs';
import {
  ensureStarted,
  installLatest,
  isRunning,
  stopSyncthing,
  systemInfo,
} from '../lib/syncthing.mjs';

const command = process.argv[2] || 'status';

async function main() {
  const config = loadConfig(ROOT);

  if (command === 'status') {
    const info = await systemInfo({ root: ROOT, apiUrl: config.apiUrl, apiKey: config.apiKey });
    if (info.apiKey) delete info.apiKey;
    console.log(JSON.stringify(info, null, 2));
    return;
  }

  if (command === 'install') {
    const result = await installLatest({ root: ROOT, onLog: (line) => console.log(line) });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'start' || command === 'autostart') {
    if (!config.enabled) {
      if (command !== 'autostart') console.log('Синхронизация выключена в настройках трекера.');
      return;
    }
    if (await isRunning(config.apiUrl)) {
      if (command !== 'autostart') console.log(`Syncthing уже запущен: ${config.apiUrl}`);
      return;
    }
    const started = await ensureStarted({
      root: ROOT,
      apiUrl: config.apiUrl,
      apiKey: config.apiKey,
    });
    if (command !== 'autostart') {
      console.log(`Syncthing запущен: ${config.apiUrl}${started.pid ? ` (PID ${started.pid})` : ''}`);
    }
    return;
  }

  if (command === 'stop') {
    const result = await stopSyncthing({ root: ROOT, apiUrl: config.apiUrl, apiKey: config.apiKey });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'restart') {
    await stopSyncthing({ root: ROOT, apiUrl: config.apiUrl, apiKey: config.apiKey });
    await new Promise((resolve) => setTimeout(resolve, 800));
    const started = await ensureStarted({ root: ROOT, apiUrl: config.apiUrl, apiKey: config.apiKey });
    console.log(`Syncthing перезапущен: ${config.apiUrl}${started.pid ? ` (PID ${started.pid})` : ''}`);
    return;
  }

  console.error(`Неизвестная команда: ${command}`);
  console.error('Использование: node scripts/syncthing-control.mjs start|stop|restart|status|install|autostart');
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
