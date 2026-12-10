# Миграционный прогон syncthing-rs: work ↔ home

Проверяем нашей утилитой синхронизацию реальной папки project-os между рабочим
и домашним ПК через relay. **Оригинальный Syncthing не трогать.**

## Данные связи

- Device ID work (A): `26UUSRT-73KFHL6-D7G2HR2-EZKDG7Z-AJEME3Z-2K74HY3-EMCRNHR-T7A`
- Device ID home (B): `N4USU4K-T5DEUVI-V636B6Q-JIVV2XX-LPIUZNW-WQFKJZ6-QWGXBEO-65Q`
  (сохранится, если использовать прежний data-dir `C:\stx\home\data`)
- Relay (UDP): `91.210.46.194:22001`
- ID папки: `project-os-vault`

## 1. Обновить дистрибутив

```powershell
git -C C:\project-os pull
Expand-Archive 'C:\project-os\artifacts\syncthing-rs\syncthing-rs-0.0.1-windows-x64.zip' C:\stx -Force
```

Если project-os лежит в другом месте, взять его оттуда. Архив содержит все
бинарники; конфиг и data-dir не перезаписываются.

## 2. Остановить текущий демон

```powershell
Get-Process syncthing-rs -ErrorAction SilentlyContinue | Stop-Process -Force
```

Нельзя запускать два демона с одним data-dir.

## 3. Подготовить папку

```powershell
New-Item -ItemType Directory -Force C:\stx\migration | Out-Null
if (Test-Path C:\stx\migration\vault) { Remove-Item C:\stx\migration\vault -Recurse -Force }
Copy-Item '<PROJECT_OS>\projects\syncthing-rs\vault' C:\stx\migration\vault -Recurse
```

`<PROJECT_OS>` — путь project-os на домашнем ПК. Если vault там нет, просто
создать пустую папку:

```powershell
New-Item -ItemType Directory -Force C:\stx\migration\vault | Out-Null
```

И добавить маркер:

```powershell
Set-Content C:\stx\migration\vault\from-home-migration.txt 'home migration marker' -Encoding UTF8
```

## 4. Конфиг `C:\stx\home\config-migration.toml`

```toml
device_name = "home"
listen = "quic://0.0.0.0:22951"

[api]
address = "127.0.0.1:8385"
gui = true
api_key = ""

[discovery]
server = ""
lan = false

[relay]
address = "91.210.46.194:22001"

[[folders]]
id = "project-os-vault"
path = "C:/stx/migration/vault"
folder_type = "send-receive"
rescan_interval_secs = 2
watcher_enabled = true
watcher_delay_ms = 500
max_recv_kbps = 0
max_send_kbps = 0
paused = false

[[devices]]
id = "26UUSRT-73KFHL6-D7G2HR2-EZKDG7Z-AJEME3Z-2K74HY3-EMCRNHR-T7A"
name = "project-os"
addresses = ["relay"]
```

## 5. Запуск

```powershell
C:\stx\syncthing-rs.exe --config C:\stx\home\config-migration.toml --data-dir C:\stx\home\data
```

Держать процесс запущенным.

## 6. Что прислать обратно

1. `/rest/system/connections` для A: `connected`, `type`, `syncStatus`.
2. `/rest/db/status?folder=project-os-vault`: `localFiles`, `needFiles`, `needBytes`.
3. Появился ли `from-project-os-migration.txt` в `C:\stx\migration\vault`.
4. Любые ошибки из лога.

## 7. Как понять, что прогон успешен

- `connected: true`, `type: quic`;
- `needFiles = 0` на обеих сторонах;
- на home есть `from-project-os-migration.txt`, на work есть `from-home-migration.txt`;
- количество файлов в папках совпадает.

Это репетиция миграции: если она пройдёт, переключение project-os с
оригинального Syncthing на syncthing-rs делается по `docs/migration.md`.
