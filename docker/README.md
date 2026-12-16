# SmartScanner MySQL + Docker Setup

This setup runs **MySQL 8.4** and the **SmartScanner Web UI** in Docker while keeping `scanner-bridge` on your Windows host so it can access your USB WIA scanner (Canon LiDE 300) and `D:\SKM OCR Smart Scanner` `.jpg` images.

## 1. Install Docker Desktop (Windows)
Docker was not found on this PC yet. Install **Docker Desktop for Windows** (with WSL 2 enabled, since `wsl.exe` is already available) and start it.

## 2. Create Local Secrets File
```powershell
Copy-Item .env.docker.example .env.docker
```
Edit `.env.docker` (gitignored) and set strong values for `MYSQL_ROOT_PASSWORD` and `MYSQL_PASSWORD`.

## 3. Start MySQL + Web UI
```powershell
docker compose --env-file .env.docker up -d
```
- MySQL: `127.0.0.1:3306` (`smartscanner` database, initialized automatically from `docker/mysql/init.sql`)
- SmartScanner Web UI: `http://127.0.0.1:8080`

Optional phpMyAdmin viewer:
```powershell
docker compose --env-file .env.docker --profile tools up -d
```
- phpMyAdmin: `http://127.0.0.1:8081`

## 4. Connect SmartScanner Bridge to MySQL
1. Open **Settings → MySQL Database (Docker)** in SmartScanner.
2. Enter the matching `MYSQL_PASSWORD` into **Update MySQL Password (local only)** — stored strictly in gitignored `scanner-bridge/.env.local`.
3. Click **Save MySQL Config** → **Test MySQL**.
4. Click **Sync Records → MySQL** to copy existing D-drive / SQLite records into MySQL.
5. Optionally select **MySQL (Docker)** as the active save mode.

## Backup
```powershell
docker exec smartscanner-mysql sh -c 'exec mysqldump -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"' > smartscanner_backup.sql
```
