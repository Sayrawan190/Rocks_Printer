# Print Hub

A responsive shared 3D-printer management system for Abdullah, Basil, and Saleh, plus Rocks, their team.

## Included

- English and Arabic interface with instant RTL/LTR switching
- Password login, PostgreSQL sessions, password changes, and one active Admin
- Queue-only print start flow with pause, resume, live countdown, finish, fail, and cancel
- Filament inventory, ownership, low-stock alerts, and usage logs
- Favorites, print history, search, filters, user/global statistics
- Maintenance records with multi-user payment validation
- Persistent in-app notifications with read/unread state
- Model links or private STL/3MF uploads for queue requests; uploaded files are available to the Admin only
- Optional read-only guest view, off by default; the Admin turns it on and chooses what guests see
- Dark/light mode, responsive desktop and mobile layouts
- JSON export/import and Admin reset controls

## Requirements

- Node.js 18 or newer
- PostgreSQL 14 or newer

## Setup

1. Create a PostgreSQL database named `print_hub`.
2. Copy `.env.example` to `.env` and update `DATABASE_URL` and `SESSION_SECRET`.
3. From the `Final` folder, install packages:

   ```bash
   npm install
   ```

4. Create the tables and sample data:

   **PowerShell:**

   ```powershell
   psql "$env:DATABASE_URL" -f database/schema.sql
   psql "$env:DATABASE_URL" -f database/seed.sql
   ```

   **Command Prompt:**

   ```bat
   psql "%DATABASE_URL%" -f database/schema.sql
   psql "%DATABASE_URL%" -f database/seed.sql
   ```

   You can also paste both SQL files into pgAdmin Query Tool, running `schema.sql` first.

5. Start the app:

   ```bash
   npm start
   ```

6. Open [http://localhost:3000](http://localhost:3000).

## Default accounts

| Username | Password | Initial role |
|---|---|---|
| Abdullah | `1234` | Admin |
| Basil | `1234` | Member |
| Saleh | `1234` | Member |

Rocks is the team, not an account: prints and filament can be under its name, but nobody signs in as it. The Admin adds prints for anyone; members add their own or Rocks prints.

Change each password from Account Settings after the first login.

## Project structure

```text
Final/
├── database/
│   ├── schema.sql
│   └── seed.sql
├── public/
│   ├── index.html
│   ├── style.css
│   └── app.js
├── .env.example
├── db.js
├── package.json
└── server.js
```

All application records are stored in PostgreSQL. The browser only keeps the display theme and a small language fallback.

## Model-file storage

When deployed with Docker Compose, model uploads are saved in the persistent `uploads-data` volume on the local server. The default quota is 10 GB and the default file limit is 100 MB. When an upload exceeds the quota, the app removes attached files from the oldest completed, failed, or canceled requests first; it never removes files for pending or active prints. Override `UPLOAD_MAX_BYTES` or `UPLOAD_QUOTA_BYTES` only if needed.

## Dokploy

The repository includes production Docker images, a persistent PostgreSQL service, health checks, and a GitHub CI workflow. Follow the Arabic deployment guide in [DOKPLOY.md](DOKPLOY.md).
