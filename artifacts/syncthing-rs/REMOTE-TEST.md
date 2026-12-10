# Удалённый тест syncthing-rs через relay

Два ПК за NAT связываются через прозрачный UDP relay. Сторона A (этот ПК,
project-os) уже настроена. Стороне B (домашний ПК) нужно запустить демон и
сообщить свой Device ID.

- Публичный адрес сети стороны A: `91.210.46.194`
- Relay (UDP): `91.210.46.194:22001`
- Device ID стороны A: `26UUSRT-73KFHL6-D7G2HR2-EZKDG7Z-AJEME3Z-2K74HY3-EMCRNHR-T7A`
- ID общей папки: `remote-test`

## 1. Скачать дистрибутив

Файлы лежат в репозитории project-os: https://github.com/Sheriffy4/project-os
в каталоге `artifacts/syncthing-rs/`.

```powershell
git clone https://github.com/Sheriffy4/project-os.git C:\project-os
# если репозиторий уже есть:
# git -C C:\project-os pull
Expand-Archive 'C:\project-os\artifacts\syncthing-rs\syncthing-rs-0.0.1-windows-x64.zip' C:\stx -Force
```

Rust не нужен, в архиве готовые exe.

## 2. Конфиг стороны B

Создать `C:\stx\home\config.toml`:

```toml
device_name = "home"
listen = "quic://127.0.0.1:22951"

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
id = "remote-test"
path = "C:/stx/home/folder"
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

Порты 22951 и 8385 выбраны, чтобы не мешать оригинальному Syncthing
(22000/8384). Оригинальный Syncthing не трогать.

Создать папку и файл для проверки:

```powershell
New-Item -ItemType Directory -Force C:\stx\home\folder | Out-Null
Set-Content C:\stx\home\folder\from-home.txt 'hello from home'
```

## 3. Получить и сообщить Device ID стороны B

```powershell
C:\stx\stx.exe device-id --identity C:\stx\home\device.key
```

Сообщить этот ID пользователю: он передаст его на сторону A, и там добавят
устройство в конфиг. Без этого шага соединение не установится (сторона A
отклоняет незнакомые устройства).

## 4. Запуск

```powershell
C:\stx\syncthing-rs.exe --config C:\stx\home\config.toml --data-dir C:\stx\home\data
```

Держать процесс запущенным. Ожидаемые строки в логе:

```
relaying through udp://91.210.46.194:22001
connected to 26UUSRT-...        # если B дозванивается
```

или входящее соединение, если дозванивается сторона A.

Проверка синхронизации:
- в `C:\stx\home\folder` появляется `from-project-os.txt`;
- `from-home.txt` появляется на стороне A.

GUI стороны B: http://127.0.0.1:8385

## Что сообщить обратно

1. Device ID стороны B (обязательно).
2. Запущен ли процесс и что в логе (строки `relaying`, `connected`).
3. Появился ли `from-project-os.txt` после того, как сторона A добавит B.
