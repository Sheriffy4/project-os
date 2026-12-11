# Cutover project-os на syncthing-rs (Windows)

Переключение боевых папок project-os с оригинального Go-Syncthing на наш демон.
Выполнять **синхронно с обеих сторон** в согласованное окно.

## Данные

- work (A) Device ID: `26UUSRT-73KFHL6-D7G2HR2-EZKDG7Z-AJEME3Z-2K74HY3-EMCRNHR-T7A`
- home (B) Device ID: `N4USU4K-T5DEUVI-V636B6Q-JIVV2XX-LPIUZNW-WQFKJZ6-QWGXBEO-65Q`
- Relay: work `127.0.0.1:22001`, home `91.210.46.194:22001` (UDP, уже проброшен)
- Рабочая сторона уже подготовлена:
  - конфиг: `D:\project-os\local\syncthing-rs\config.toml`
  - data: `D:\project-os\local\syncthing-rs\data` (Device ID A)
  - relay запущен на work.

## Шаг 1 (home): сгенерировать конфиг из своего Syncthing

```powershell
C:\stx\syncthing-rs.exe import-config `
  --syncthing-config <путь к config.xml домашнего Syncthing> `
  --out C:\stx\home\config-production.toml `
  --self <myID из http://127.0.0.1:8384/rest/system/status>
```

Затем в `C:\stx\home\config-production.toml`:

```toml
[relay]
address = "91.210.46.194:22001"

[[devices]]
id = "26UUSRT-73KFHL6-D7G2HR2-EZKDG7Z-AJEME3Z-2K74HY3-EMCRNHR-T7A"
name = "project-os"
addresses = ["relay"]
```

API-адрес: после остановки Go можно оставить `127.0.0.1:8384` (GUI как раньше)
или `127.0.0.1:8385`, если хотите держать оба GUI.

## Шаг 2: окно переключения

1. **Остановить Go-Syncthing на обеих сторонах**
   - work: `node D:\project-os\scripts\syncthing-control.mjs stop`
   - home: остановить процесс/службу Syncthing (как обычно это делается там).
2. **Убедиться, что порты свободны**: 8384 (GUI) и 22000 (QUIC) на обеих сторонах.
3. **Запустить наш демон на обеих сторонах**
   - work:
     ```
     F:\cargo-target\syncthing-rs\release\syncthing-rs.exe --config D:\project-os\local\syncthing-rs\config.toml --data-dir D:\project-os\local\syncthing-rs\data
     ```
   - home:
     ```
     C:\stx\syncthing-rs.exe --config C:\stx\home\config-production.toml --data-dir C:\stx\home\data
     ```
4. **Проверить** (API на 8384/8385):
   - `/rest/system/connections` → `connected=true`, `type=quic`;
   - `/rest/db/status?folder=<id>` для каждой папки → `needFiles=0`, `needBytes=0`, `state=idle`;
   - маркеры: создать `cutover-work.txt` / `cutover-home.txt` и дождаться их на другой стороне;
   - трекер: `http://127.0.0.1:4317/api/health` → ok.
5. **Не нажимать в трекере кнопки запуска/остановки Syncthing**: его control-скрипт управляет Go-бинарником и после переключения поднял бы второй движок на тех же папках. Использовать его только для остановки Go перед cutover.
   - Также трекер использует `POST/DELETE /rest/config/...` и install; наш API их пока не реализует (только GET/PATCH/PUT). Управление папками/устройствами в трекере после cutover не заработает.

## Rollback

1. Остановить наш демон на обеих сторонах.
2. Запустить Go-Syncthing на обеих сторонах (`syncthing-control.mjs start` на work,
   обычный запуск на home).
3. Индексы Go не тронуты, все папки остаются на месте.

## Известные ограничения

- Первый скан боевых папок может занять минуты.
- Файлы, удерживаемые другими программами, останутся в очереди с ошибкой, но не заблокируют остальное.
- `.stignore` применяется один в один (боевой файл исключает `.git`, `local`, БД и т.п.).
- Версии Syncthing в `.stversions` читаются нашим Versioner'ом.
