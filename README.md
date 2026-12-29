# TaskFlow — Personal Task Manager

A responsive personal task dashboard with a React + TypeScript + Vite frontend, Express REST API, and PostgreSQL storage.

## Prerequisites

- Node.js 20 or newer and npm
- PostgreSQL 14 or newer with permission to create a database (or credentials to an existing dedicated TaskFlow database)

## Database setup

Create a **new** `taskflow` database with your PostgreSQL administrator account. For example, connect to the maintenance database and create a dedicated login and database (replace the example password before running):

```powershell
psql -U postgres -d postgres
CREATE ROLE taskflow_user WITH LOGIN PASSWORD 'replace-with-a-strong-password';
CREATE DATABASE taskflow OWNER taskflow_user;
\q
psql -U postgres -d taskflow -f server/db/schema.sql
```

Enter your PostgreSQL administrator password when prompted. These commands create a separate database and a dedicated application role; the schema script only creates TaskFlow's table and index in that database. If the role or database already exists, use your own existing dedicated database credentials instead of running the creation commands again.

Copy `server/.env.example` to `server/.env` and set `DATABASE_URL` to a connection string with your local credentials, for example `postgresql://taskflow_user:your-password@localhost:5432/taskflow`. A dedicated non-superuser database role is recommended. `PORT` and `CLIENT_ORIGIN` are optional.

## Run locally

From this folder, install dependencies once, then start both apps. If npm is configured for offline cache-only use, pass `--offline=false` on the first install:

```bash
npm install --offline=false
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The API listens on `http://localhost:4000`; its health endpoint is `GET /api/health`.

## Verify

```bash
npm test
npm run typecheck
npm run build
```

The API supports `GET /api/tasks?status=pending|completed&priority=low|medium|high`, `POST /api/tasks`, `GET /api/tasks/:id`, `PATCH /api/tasks/:id`, and `DELETE /api/tasks/:id`. The server validates requests and uses parameterized PostgreSQL queries.
