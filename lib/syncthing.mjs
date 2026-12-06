import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { APP_ROOT as ROOT } from './paths.mjs';

const DEFAULT_API = 'http://127.0.0.1:8384';
const USER_AGENT = 'project-os-sync/0.1';

export class SyncthingError extends Error {
  constructor(message, code = 'SYNCTHING_ERROR') {
    super(message);
    this.code = code;
  }
}

export function syncthingPaths(root = ROOT) {
  const home = join(root, 'local', 'syncthing');
  const binary = process.platform === 'win32'
    ? join(home, 'syncthing.exe')
    : join(home, 'syncthing');
  return {
    home,
    binary,
    configHome: join(home, 'config'),
    configXml: join(home, 'config', 'config.xml'),
    versionFile: join(home, 'version.json'),
  };
}

export function readApiKey(configXml) {
  if (!existsSync(configXml)) return '';
  try {
    const text = readFileSync(configXml, 'utf8');
    const match = text.match(/<apikey>([^<]+)<\/apikey>/);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}

export function readInstalledVersion(root = ROOT) {
  const { versionFile } = syncthingPaths(root);
  if (!existsSync(versionFile)) return null;
  try {
    return JSON.parse(readFileSync(versionFile, 'utf8'));
  } catch {
    return null;
  }
}

async function fetchJson(url, { method = 'GET', apiKey = '', body, timeout = 5000 } = {}) {
  const headers = { 'User-Agent': USER_AGENT };
  if (apiKey) headers['X-API-Key'] = apiKey;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const message = typeof data === 'object' && data?.error ? data.error : `HTTP ${response.status}`;
    throw new SyncthingError(`Syncthing: ${message}`, 'SYNCTHING_HTTP');
  }
  return data;
}

export async function health(apiUrl = DEFAULT_API) {
  try {
    return await fetchJson(`${apiUrl.replace(/\/$/, '')}/rest/noauth/health`, { timeout: 1500 });
  } catch {
    return null;
  }
}

export async function isRunning(apiUrl = DEFAULT_API) {
  return Boolean(await health(apiUrl));
}

function waitForHealth(apiUrl, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      if (await isRunning(apiUrl)) {
        resolve(true);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new SyncthingError('Syncthing не ответил за 15 секунд', 'SYNCTHING_START_TIMEOUT'));
        return;
      }
      setTimeout(tick, 350);
    };
    tick();
  });
}

export async function ensureStarted({ root = ROOT, apiUrl = DEFAULT_API, apiKey = '' } = {}) {
  if (await isRunning(apiUrl)) {
    const paths = syncthingPaths(root);
    return { running: true, started: false, apiUrl, apiKey: apiKey || readApiKey(paths.configXml) };
  }
  const paths = syncthingPaths(root);
  if (!existsSync(paths.binary)) {
    throw new SyncthingError(
      'Syncthing не установлен. Нажмите «Установить Syncthing» в настройках синхронизации.',
      'SYNCTHING_NOT_INSTALLED',
    );
  }
  mkdirSync(paths.configHome, { recursive: true });
  const guiAddress = apiUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const args = [
    'serve',
    `--home=${paths.configHome}`,
    `--gui-address=${guiAddress}`,
    '--no-browser',
  ];
  const hiddenLauncher = join(root, 'syncthing-hidden.vbs');
  const useHiddenLauncher = process.platform === 'win32' && existsSync(hiddenLauncher);
  const child = useHiddenLauncher
    ? spawn('wscript.exe', [hiddenLauncher, paths.binary, ...args], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    : spawn(paths.binary, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
  child.unref();
  await waitForHealth(apiUrl);
  return {
    running: true,
    started: true,
    apiUrl,
    apiKey: apiKey || readApiKey(paths.configXml),
    pid: useHiddenLauncher ? null : child.pid,
  };
}

export function client({ apiUrl = DEFAULT_API, apiKey = '' } = {}) {
  const base = apiUrl.replace(/\/$/, '');
  const request = (path, options = {}) => fetchJson(`${base}${path}`, { timeout: 30000, ...options, apiKey });
  return {
    apiUrl: base,
    apiKey,
    request,
    health: () => fetchJson(`${base}/rest/noauth/health`, { timeout: 1500 }),
    status: () => request('/rest/system/status', { timeout: 15000 }),
    version: () => request('/rest/system/version', { timeout: 15000 }),
    connections: () => request('/rest/system/connections', { timeout: 15000 }),
    folders: () => request('/rest/config/folders', { timeout: 15000 }),
    devices: () => request('/rest/config/devices', { timeout: 15000 }),
    defaultFolder: () => request('/rest/config/defaults/folder', { timeout: 15000 }),
    defaultDevice: () => request('/rest/config/defaults/device', { timeout: 15000 }),
    folderStatus: (folder) => request(`/rest/db/status?folder=${encodeURIComponent(folder)}`, { timeout: 30000 }),
    completion: (folder, device = '') => {
      const query = new URLSearchParams({ folder });
      if (device) query.set('device', device);
      return request(`/rest/db/completion?${query.toString()}`, { timeout: 30000 });
    },
    scan: (folder) => request(`/rest/db/scan?folder=${encodeURIComponent(folder)}`, { method: 'POST', timeout: 30000 }),
    shutdown: () => request('/rest/system/shutdown', { method: 'POST', timeout: 15000 }),
    addDevice: (device) => request('/rest/config/devices', { method: 'POST', body: device, timeout: 30000 }),
    updateDevice: (id, patch) => request(`/rest/config/devices/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch, timeout: 30000 }),
    deleteDevice: (id) => request(`/rest/config/devices/${encodeURIComponent(id)}`, { method: 'DELETE', timeout: 30000 }),
    addFolder: (folder) => request('/rest/config/folders', { method: 'POST', body: folder, timeout: 30000 }),
    updateFolder: (id, patch) => request(`/rest/config/folders/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch, timeout: 30000 }),
    deleteFolder: (id) => request(`/rest/config/folders/${encodeURIComponent(id)}`, { method: 'DELETE', timeout: 30000 }),
    pendingDevices: () => request('/rest/cluster/pending/devices', { timeout: 15000 }),
    pendingFolders: () => request('/rest/cluster/pending/folders', { timeout: 15000 }),
  };
}

export async function systemInfo({ root = ROOT, apiUrl = DEFAULT_API, apiKey = '' } = {}) {
  const paths = syncthingPaths(root);
  const running = await isRunning(apiUrl);
  if (!running) {
    return {
      running: false,
      installed: existsSync(paths.binary),
      binary: paths.binary,
      apiUrl,
      apiKey: '',
      deviceId: '',
      version: readInstalledVersion(root),
    };
  }
  const key = apiKey || readApiKey(paths.configXml);
  const api = client({ apiUrl, apiKey: key });
  try {
    const [status, version, connections, folders, devices] = await Promise.all([
      api.status(),
      api.version(),
      api.connections(),
      api.folders(),
      api.devices(),
    ]);
    return {
      running: true,
      installed: true,
      binary: paths.binary,
      apiUrl,
      apiKey: key,
      deviceId: status?.myID || '',
      uptime: status?.uptime || 0,
      version,
      connections,
      folders,
      devices,
    };
  } catch (error) {
    return {
      running: true,
      installed: true,
      binary: paths.binary,
      apiUrl,
      apiKey: key,
      error: error.message,
    };
  }
}

export async function ensureDevice(api, deviceId, name = '') {
  if (!deviceId) return null;
  const devices = await api.devices();
  const existing = devices.find((item) => item.deviceID === deviceId);
  if (existing) {
    if (name && existing.name !== name) await api.updateDevice(deviceId, { name });
    return existing;
  }
  const defaults = await api.defaultDevice();
  const device = {
    ...defaults,
    deviceID: deviceId,
    name: name || deviceId.slice(0, 7),
  };
  await api.addDevice(device);
  return device;
}

export async function ensureFolder(api, { id, label, path, remoteDevices = [] }) {
  if (!id) throw new SyncthingError('Не задан ID папки Syncthing');
  const folders = await api.folders();
  const existing = folders.find((folder) => folder.id === id);
  if (!existing) {
    const defaults = await api.defaultFolder();
    const devices = Array.isArray(defaults.devices) ? [...defaults.devices] : [];
    for (const remote of remoteDevices) {
      if (remote && !devices.some((item) => item.deviceID === remote)) {
        devices.push({ deviceID: remote, introducedBy: '', encryptionPassword: '' });
      }
    }
    const folder = {
      ...defaults,
      id,
      label: label || id,
      path,
      type: 'sendreceive',
      rescanIntervalS: 60,
      fsWatcherEnabled: true,
      devices,
    };
    await api.addFolder(folder);
    return folder;
  }
  const patch = {
    label: label || existing.label || id,
    path,
    type: existing.type || 'sendreceive',
    rescanIntervalS: 60,
    fsWatcherEnabled: true,
  };
  const devices = Array.isArray(existing.devices) ? [...existing.devices] : [];
  for (const remote of remoteDevices) {
    if (remote && !devices.some((item) => item.deviceID === remote)) {
      devices.push({ deviceID: remote, introducedBy: '', encryptionPassword: '' });
    }
  }
  if (devices.length !== (existing.devices || []).length) patch.devices = devices;
  await api.updateFolder(id, patch);
  return { ...existing, ...patch };
}

export async function setFolderType(api, folderId, type) {
  return api.updateFolder(folderId, { type });
}

export async function stopSyncthing({ root = ROOT, apiUrl = DEFAULT_API, apiKey = '' } = {}) {
  if (!(await isRunning(apiUrl))) return { stopped: false, reason: 'not running' };
  const paths = syncthingPaths(root);
  const api = client({ apiUrl, apiKey: apiKey || readApiKey(paths.configXml) });
  try {
    await api.shutdown();
    return { stopped: true };
  } catch (error) {
    return { stopped: false, error: error.message };
  }
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function downloadFile(url, target) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) throw new SyncthingError(`Не удалось скачать ${url}: HTTP ${response.status}`, 'SYNCTHING_DOWNLOAD');
  const buffer = Buffer.from(await response.arrayBuffer());
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, buffer);
  return buffer;
}

function extractZip(zip, destination) {
  if (process.platform !== 'win32') {
    throw new SyncthingError('Автоустановка Syncthing реализована для Windows. Установите Syncthing вручную.', 'SYNCTHING_PLATFORM');
  }
  const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    `Expand-Archive -LiteralPath ${quote(zip)} -DestinationPath ${quote(destination)} -Force`,
  ], { stdio: 'pipe', windowsHide: true });
}

function findFile(dir, name) {
  for (const entry of readdirSync(dir)) {
    const absolute = join(dir, entry);
    const stat = statSync(absolute);
    if (stat.isDirectory()) {
      const found = findFile(absolute, name);
      if (found) return found;
    } else if (entry.toLowerCase() === name.toLowerCase()) {
      return absolute;
    }
  }
  return null;
}

export async function installLatest({ root = ROOT, onLog = () => {} } = {}) {
  if (process.platform !== 'win32') {
    throw new SyncthingError('Автоустановка Syncthing реализована для Windows. Скачайте Syncthing с syncthing.net.', 'SYNCTHING_PLATFORM');
  }
  const paths = syncthingPaths(root);
  mkdirSync(paths.home, { recursive: true });
  onLog('Получение информации о последнем релизе Syncthing…');
  const releaseResponse = await fetch('https://api.github.com/repos/syncthing/syncthing/releases/latest', {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!releaseResponse.ok) throw new SyncthingError(`GitHub API: HTTP ${releaseResponse.status}`, 'SYNCTHING_DOWNLOAD');
  const release = await releaseResponse.json();
  const asset = (release.assets || []).find((item) => /^syncthing-windows-amd64-.*\.zip$/i.test(item.name));
  if (!asset) throw new SyncthingError('В релизе Syncthing не найден архив для Windows amd64', 'SYNCTHING_DOWNLOAD');
  const checksumAsset = (release.assets || []).find((item) => item.name === 'sha256sum.txt.asc');
  let expected = '';
  if (checksumAsset) {
    onLog('Проверка контрольной суммы…');
    const checksumResponse = await fetch(checksumAsset.browser_download_url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    const checksumText = await checksumResponse.text();
    const line = checksumText.split('\n').find((item) => item.trim().endsWith(asset.name));
    if (line) expected = line.trim().split(/\s+/)[0].toLowerCase();
  }
  const zipPath = join(paths.home, asset.name);
  onLog(`Скачивание ${asset.name}…`);
  const buffer = await downloadFile(asset.browser_download_url, zipPath);
  const actual = sha256(buffer);
  if (expected && actual !== expected) {
    rmSync(zipPath, { force: true });
    throw new SyncthingError('SHA-256 архива Syncthing не совпал. Установка отменена.', 'SYNCTHING_CHECKSUM');
  }
  const extractDir = join(paths.home, 'extract');
  rmSync(extractDir, { recursive: true, force: true });
  mkdirSync(extractDir, { recursive: true });
  onLog('Распаковка…');
  extractZip(zipPath, extractDir);
  const binary = findFile(extractDir, 'syncthing.exe');
  if (!binary) throw new SyncthingError('В архиве Syncthing не найден syncthing.exe', 'SYNCTHING_INSTALL');
  copyFileSync(binary, paths.binary);
  for (const name of ['LICENSE.txt', 'AUTHORS.txt']) {
    const source = findFile(extractDir, name);
    if (source) copyFileSync(source, join(paths.home, name));
  }
  writeFileSync(paths.versionFile, JSON.stringify({
    version: release.tag_name || release.name || '',
    asset: asset.name,
    sha256: actual,
    installed_at: new Date().toISOString(),
  }, null, 2), 'utf8');
  rmSync(extractDir, { recursive: true, force: true });
  onLog(`Syncthing ${release.tag_name || ''} установлен.`);
  return { version: release.tag_name || '', asset: asset.name, binary: paths.binary, sha256: actual };
}
